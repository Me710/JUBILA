import {
  buildSlides,
  LITURGICAL_MOMENTS,
  type LiturgicalMoment,
  normalize,
  OpenSongParseError,
  parseOpenSong,
  similarity,
  type Song,
  THEMES,
  type ThemeId,
} from "@jubila/core";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bridge, inTauri } from "./bridge";
import { library } from "./library";
import { describeStatus, useCatalogSync } from "./catalogSync";
import { MOMENT_LABELS } from "./moments";
import { PairingDialog } from "./PairingDialog";
import { SlideView } from "./SlideView";
import { SongEditor } from "./SongEditor";
import { FindSongDialog } from "./FindSongDialog";
import { EventsDialog } from "./EventsDialog";
import { StatsDialog } from "./StatsDialog";
import { scheduleSync } from "./sharedStats";
import { formatDate, loadEvents, type ParishEvent, type PlanEntry, recordPlay, saveEvents } from "./events";
import { useOnlineMode } from "./onlineMode";
import { useSnapshot } from "./useSnapshot";


function usePersistent<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value]);
  return [value, setValue] as const;
}

/** Ligne de paroles la plus proche de la requête, pour l'aperçu des résultats. */
function bestLine(song: Song, query: string): string | undefined {
  const q = normalize(query);
  let best: { line: string; score: number } | undefined;
  for (const line of song.sections.flatMap((s) => s.slides.flat())) {
    const score = normalize(line).includes(q) ? 1 : similarity(q, line);
    if (!best || score > best.score) best = { line, score };
  }
  const titleScore = Math.max(...[song.title, ...song.aka].map((t) => (normalize(t).includes(q) ? 1 : similarity(q, t))));
  return best && best.score > titleScore ? best.line : undefined;
}

type Editing = { song: Song | null; isNew?: boolean } | null;

export function Regie() {
  const [songs, setSongs] = useState<Song[]>([]);
  const [plan, setPlan] = usePersistent<PlanEntry[]>("jubila.plan", []);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<string[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [pairingOpen, setPairingOpen] = useState(false);
  const [finding, setFinding] = useState<string | null>(null);
  const [events, setEvents] = useState<ParishEvent[]>(loadEvents);
  const [currentEventId, setCurrentEventId] = usePersistent<string | null>("jubila.currentEvent", null);
  const [eventsOpen, setEventsOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const mode = useOnlineMode();
  const currentEvent = events.find((e) => e.id === currentEventId) ?? null;
  const searchRef = useRef<HTMLInputElement>(null);
  const snapshot = useSnapshot();

  const refresh = useCallback(async () => setSongs(await library.list()), []);
  const catalog = useCatalogSync(() => void refresh());
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const byId = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs]);

  // Recherche : SQLite FTS5 dans l'application de bureau, TypeScript dans le navigateur.
  useEffect(() => {
    if (!query.trim()) {
      setHits(null);
      return;
    }
    let current = true;
    void library.search(query, 30).then((h) => current && setHits(h.map((x) => x.id)));
    return () => {
      current = false;
    };
  }, [query, songs]);

  const results = useMemo(() => (hits ? hits.flatMap((id) => byId.get(id) ?? []) : songs), [hits, byId, songs]);

  // Chaque modification du plan est envoyée au moteur, qui la diffuse à la projection et aux téléphones.
  useEffect(() => {
    const items = plan.flatMap((entry) => {
      const song = byId.get(entry.songId);
      return song ? [{ title: song.title, slides: buildSlides(song) }] : [];
    });
    if (songs.length > 0) void bridge.send({ type: "loadPlan", items });
  }, [plan, byId, songs.length]);

  // Le plan d'un événement ouvert y est enregistré au fil des modifications.
  useEffect(() => {
    if (!currentEventId) return;
    setEvents((all) => {
      const target = all.find((e) => e.id === currentEventId);
      if (!target || JSON.stringify(target.plan) === JSON.stringify(plan)) return all;
      const next = all.map((e) => (e.id === currentEventId ? { ...e, plan, updatedAt: Date.now() } : e));
      saveEvents(next);
      return next;
    });
  }, [plan, currentEventId]);

  const updateEvents = (next: ParishEvent[]) => {
    saveEvents(next);
    setEvents(loadEvents());
  };
  const openEvent = (event: ParishEvent) => {
    setCurrentEventId(event.id);
    setPlan(event.plan);
    setEventsOpen(false);
    setNotice(`Événement « ${event.name} » ouvert.`);
  };

  // Statistiques partagées : rattrape au démarrage ce qui n'a pas pu partir.
  useEffect(() => scheduleSync(5_000), []);

  // Statistiques : un chant compte quand il arrive à l'écran (pas en écran noir).
  const liveItem = snapshot?.cursor?.item ?? null;
  const liveBlack = snapshot?.black ?? false;
  useEffect(() => {
    if (liveItem === null || liveBlack) return;
    const entry = plan[liveItem];
    const song = entry && byId.get(entry.songId);
    if (song && recordPlay({ songId: song.id, title: song.title, ...(currentEventId && { eventId: currentEventId }) })) scheduleSync();
    // Seul le passage à un autre chant compte, pas chaque modification du plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveItem, liveBlack]);

  const addToPlan = (song: Song) =>
    setPlan((p) => [...p, { key: crypto.randomUUID(), songId: song.id, moment: song.moments[0] ?? "" }]);
  const move = (index: number, delta: number) =>
    setPlan((p) => {
      const next = [...p];
      const [entry] = next.splice(index, 1);
      next.splice(Math.max(0, Math.min(next.length, index + delta)), 0, entry!);
      return next;
    });

  const saveSong = async (song: Song) => {
    await library.upsert(song);
    await refresh();
    setEditing(null);
    setNotice(`« ${song.title} » enregistré.`);
  };

  const deleteSong = async (id: string) => {
    const title = byId.get(id)?.title ?? id;
    await library.remove(id);
    setPlan((p) => p.filter((e) => e.songId !== id));
    await refresh();
    setEditing(null);
    setNotice(`« ${title} » supprimé.`);
  };

  const onImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    let ok = 0;
    const failed: string[] = [];
    for (const file of files) {
      try {
        await library.upsert(parseOpenSong(await file.text()));
        ok++;
      } catch (error) {
        failed.push(`${file.name}${error instanceof OpenSongParseError ? ` (${error.message})` : ""}`);
      }
    }
    await refresh();
    setNotice(
      `${ok} chant${ok > 1 ? "s" : ""} importé${ok > 1 ? "s" : ""}` +
        (failed.length ? ` · ${failed.length} ignoré${failed.length > 1 ? "s" : ""} : ${failed.join(", ")}` : ""),
    );
  };

  const theme = snapshot?.theme ?? { id: "classique" as ThemeId, scale: 1 };
  const setTheme = (id: ThemeId, scale: number) =>
    void bridge.send({ type: "setTheme", id, scale: Math.round(scale * 10) / 10 });

  const modalOpen = editing !== null || pairingOpen || finding !== null || eventsOpen || statsOpen;
  const onKey = useCallback(
    (event: KeyboardEvent) => {
      if (modalOpen) return;
      const typing =
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement ||
        event.target instanceof HTMLTextAreaElement;
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (typing) return;
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(event.key)) {
        event.preventDefault();
        void bridge.send({ type: "next" });
      } else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) {
        event.preventDefault();
        void bridge.send({ type: "previous" });
      } else if (event.key.toLowerCase() === "b") {
        void bridge.send({ type: "black", on: !snapshot?.black });
      }
    },
    [snapshot?.black, modalOpen],
  );
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  const cursor = snapshot?.cursor ?? null;

  return (
    <div className="regie">
      <header className="topbar">
        <div className="brand">
          <img className="brand-mark" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" aria-hidden /> Jubila
        </div>
        <div className="topbar-actions">
          <button
            className={`mode-toggle ${mode.online ? "on" : "off"}`}
            onClick={() => mode.setForcedOffline(!mode.forced)}
            title={mode.forced ? "Passer en ligne : recherche, import et mise à jour du catalogue" : "Passer hors ligne : bibliothèque locale seulement"}
          >
            <span className="dot" aria-hidden /> {mode.forced ? "Hors ligne" : mode.network ? "En ligne" : "Pas de réseau"}
          </button>
          <button className="btn ghost" onClick={() => setEventsOpen(true)}>Événements</button>
          <button className="btn ghost" onClick={() => setStatsOpen(true)}>Statistiques</button>
          <button className="btn ghost" onClick={() => setFinding(query)}>Trouver un chant</button>
          <button className="btn ghost" onClick={() => setPairingOpen(true)}>Relier un téléphone</button>
          {!inTauri && (
            <a
              className="btn ghost"
              href="https://github.com/Me710/JUBILA/releases/latest"
              target="_blank"
              rel="noreferrer"
              title="Installer la régie sur Windows, macOS ou Linux : projection sur le second écran, télécommande en réseau local, fonctionnement hors ligne"
            >
              Télécharger l'app
            </a>
          )}
          <button className="btn" onClick={() => void bridge.openProjection()}>Ouvrir la projection</button>
        </div>
      </header>
      {notice && (
        <div className="notice" role="status">
          {notice}
          <button className="link" onClick={() => setNotice(null)} aria-label="Fermer">×</button>
        </div>
      )}

      <section className="panel library" aria-label="Bibliothèque">
        <div className="lib-head">
          <h2>Bibliothèque <span className="count">{songs.length}</span></h2>
          <span className="lib-actions">
            <button className="link" onClick={() => setEditing({ song: null })}>＋ Nouveau</button>
            <label className="link">
              Importer OpenSong
              <input type="file" multiple hidden onChange={onImport} />
            </label>
          </span>
        </div>
        <div className={`catalog-status ${catalog.status.state}`} role="status">
          <span>{describeStatus(catalog.status)}</span>
          <button className="link" disabled={catalog.status.state === "syncing"} onClick={() => void catalog.syncNow()}>
            Mettre à jour
          </button>
        </div>
        <input
          ref={searchRef}
          className="search"
          type="search"
          placeholder="Titre ou bribe de paroles…  ( / )"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && results[0]) addToPlan(results[0]);
          }}
        />
        <ul className="list">
          {results.map((song) => {
            const line = query.trim() ? bestLine(song, query) : undefined;
            return (
              <li key={song.id} className="song-item">
                <button className="song-row" onClick={() => addToPlan(song)} title="Ajouter au plan">
                  <span className="song-title">{song.title}</span>
                  <span className="song-meta">{line ? `« ${line} »` : song.credits.lyricists.join(", ")}</span>
                  <span className="add" aria-hidden>＋</span>
                </button>
                <button className="icon edit" onClick={() => setEditing({ song })} aria-label={`Modifier ${song.title}`}>✎</button>
              </li>
            );
          })}
          {results.length === 0 && (
            <li className="empty">
              Aucun chant ne correspond.{" "}
              <button className="link accent" onClick={() => setFinding(query)}>Chercher « {query} » en ligne</button>
              {" ou "}
              <button className="link accent" onClick={() => setEditing({ song: null })}>créer un chant</button>
            </li>
          )}
          {query.trim() && results.length > 0 && (
            <li className="more">
              <button className="link" onClick={() => setFinding(query)}>Pas le bon ? Chercher « {query} » en ligne</button>
            </li>
          )}
        </ul>
      </section>

      <section className="panel plan" aria-label="Plan de célébration">
        <div className="plan-title">
          <h2>{currentEvent ? currentEvent.name : "Plan de célébration"}</h2>
          {currentEvent ? (
            <span className="muted">
              {formatDate(currentEvent.date)} ·{" "}
              <button className="link" onClick={() => setCurrentEventId(null)} title="Le plan reste affiché mais n'est plus enregistré dans l'événement">
                fermer l'événement
              </button>
            </span>
          ) : (
            <button className="link accent" onClick={() => setEventsOpen(true)}>Enregistrer comme événement</button>
          )}
        </div>
        {plan.length === 0 && <p className="empty">Cherchez un chant à gauche et appuyez sur Entrée pour l'ajouter.</p>}
        <ol className="plan-list">
          {plan.map((entry, index) => {
            const song = byId.get(entry.songId);
            const summary = snapshot?.items[index];
            return (
              <li key={entry.key} className={cursor?.item === index ? "plan-item live" : "plan-item"}>
                <div className="plan-head">
                  <select
                    value={entry.moment}
                    aria-label="Moment de la célébration"
                    onChange={(e) =>
                      setPlan((p) => p.map((x) => (x.key === entry.key ? { ...x, moment: e.target.value as LiturgicalMoment } : x)))
                    }
                  >
                    <option value="">Moment…</option>
                    {LITURGICAL_MOMENTS.map((m) => (
                      <option key={m} value={m}>{MOMENT_LABELS[m]}</option>
                    ))}
                  </select>
                  <strong>{song?.title ?? "Chant introuvable"}</strong>
                  <span className="plan-tools">
                    {song && <button className="icon" onClick={() => setEditing({ song })} aria-label="Modifier le chant">✎</button>}
                    <button className="icon" onClick={() => move(index, -1)} aria-label="Monter">↑</button>
                    <button className="icon" onClick={() => move(index, 1)} aria-label="Descendre">↓</button>
                    <button className="icon" onClick={() => setPlan((p) => p.filter((x) => x.key !== entry.key))} aria-label="Retirer">✕</button>
                  </span>
                </div>
                <div className="chips">
                  {summary?.labels.map((label, slide) => (
                    <button
                      key={slide}
                      className={cursor?.item === index && cursor.slide === slide ? "chip on" : "chip"}
                      onClick={() => void bridge.send({ type: "goto", item: index, slide })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="panel live-panel" aria-label="Direct">
        <h2>En direct</h2>
        <div className="preview">
          <SlideView slide={snapshot?.current ?? null} black={snapshot?.black ?? false} theme={theme} compact />
        </div>
        <div className="controls">
          <button className="btn ghost" onClick={() => void bridge.send({ type: "previous" })}>← Précédent</button>
          <button className="btn primary" onClick={() => void bridge.send({ type: "next" })}>Suivant →</button>
          <button
            className={snapshot?.black ? "btn danger" : "btn ghost"}
            onClick={() => void bridge.send({ type: "black", on: !snapshot?.black })}
          >
            {snapshot?.black ? "Rallumer" : "Écran noir"}
          </button>
        </div>
        <div className="theme-bar">
          <select aria-label="Thème de projection" value={theme.id} onChange={(e) => setTheme(e.target.value as ThemeId, theme.scale)}>
            {THEMES.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
          <div className="scale" role="group" aria-label="Taille du texte">
            <button className="icon" onClick={() => setTheme(theme.id, theme.scale - 0.1)} aria-label="Texte plus petit">A−</button>
            <span>{Math.round(theme.scale * 100)} %</span>
            <button className="icon" onClick={() => setTheme(theme.id, theme.scale + 0.1)} aria-label="Texte plus grand">A+</button>
          </div>
        </div>
        <h3>À suivre</h3>
        <div className="preview small">
          <SlideView slide={snapshot?.next ?? null} black={false} theme={theme} compact />
        </div>
        <p className="hint">Flèches ou espace pour avancer · B pour l'écran noir · / pour chercher</p>
      </section>

      {editing && (
        <SongEditor
          song={editing.song}
          existingIds={new Set(byId.keys())}
          onSave={(s) => void saveSong(s)}
          onDelete={(id) => void deleteSong(id)}
          onClose={() => setEditing(null)}
          isNew={editing.isNew ?? false}
        />
      )}
      {finding !== null && (
        <FindSongDialog
          initialQuery={finding}
          onClose={() => setFinding(null)}
          onPick={(song) => {
            setFinding(null);
            setEditing({ song, isNew: true });
          }}
        />
      )}
      {pairingOpen && <PairingDialog onClose={() => setPairingOpen(false)} />}
      {eventsOpen && (
        <EventsDialog
          events={events}
          currentId={currentEventId}
          currentPlan={plan}
          titleOf={(id) => byId.get(id)?.title ?? "Chant supprimé"}
          onOpen={openEvent}
          onCreate={(event) => {
            updateEvents([event, ...events]);
            openEvent(event);
          }}
          onDelete={(id) => updateEvents(events.filter((e) => e.id !== id))}
          onClose={() => setEventsOpen(false)}
        />
      )}
      {statsOpen && <StatsDialog onClose={() => setStatsOpen(false)} />}
    </div>
  );
}
