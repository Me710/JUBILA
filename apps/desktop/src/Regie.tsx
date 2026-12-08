import {
  buildSlides,
  LITURGICAL_MOMENTS,
  type LiturgicalMoment,
  OpenSongParseError,
  parseOpenSong,
  PUBLIC_DOMAIN_CATALOG,
  searchSongs,
  type Song,
} from "@cantique/core";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bridge } from "./bridge";
import { SlideView } from "./SlideView";
import { useSnapshot } from "./useSnapshot";

const MOMENT_LABELS: Record<LiturgicalMoment, string> = {
  entree: "Entrée",
  penitentiel: "Préparation pénitentielle",
  gloria: "Gloire à Dieu",
  psaume: "Psaume",
  acclamation: "Acclamation",
  "priere-universelle": "Prière universelle",
  offertoire: "Offertoire",
  sanctus: "Sanctus",
  anamnese: "Anamnèse",
  agnus: "Agneau de Dieu",
  communion: "Communion",
  "action-de-graces": "Action de grâces",
  envoi: "Envoi",
  marial: "Chant marial",
  louange: "Louange",
};

interface PlanEntry {
  key: string;
  songId: string;
  moment: LiturgicalMoment | "";
}

// Phase 0 : stockage local du navigateur. La phase 1 passe à SQLite côté Rust.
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

export function Regie() {
  // Bibliothèque = catalogue libre livré avec l'app + chants importés par la paroisse.
  const [imported, setImported] = usePersistent<Song[]>("cantique.imported", []);
  const library = useMemo(() => {
    const merged = new Map(PUBLIC_DOMAIN_CATALOG.map((s) => [s.id, s]));
    imported.forEach((s) => merged.set(s.id, s));
    return [...merged.values()];
  }, [imported]);
  const [plan, setPlan] = usePersistent<PlanEntry[]>("cantique.plan", []);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const snapshot = useSnapshot();

  const byId = useMemo(() => new Map(library.map((s) => [s.id, s])), [library]);
  const results = useMemo(
    () =>
      query.trim()
        ? searchSongs(library, query, 30)
        : [...library].sort((a, b) => a.title.localeCompare(b.title, "fr")).map((song) => ({ song, score: 1 })),
    [library, query],
  );

  // Chaque modification du plan est envoyée au moteur, qui la diffuse à la projection.
  useEffect(() => {
    const items = plan.flatMap((entry) => {
      const song = byId.get(entry.songId);
      return song ? [{ title: song.title, slides: buildSlides(song) }] : [];
    });
    void bridge.send({ type: "loadPlan", items });
  }, [plan, byId]);

  const addToPlan = (song: Song) =>
    setPlan((p) => [...p, { key: crypto.randomUUID(), songId: song.id, moment: song.moments[0] ?? "" }]);
  const move = (index: number, delta: number) =>
    setPlan((p) => {
      const next = [...p];
      const [entry] = next.splice(index, 1);
      next.splice(Math.max(0, Math.min(next.length, index + delta)), 0, entry!);
      return next;
    });

  const onImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    const imported: Song[] = [];
    const failed: string[] = [];
    for (const file of files) {
      try {
        imported.push(parseOpenSong(await file.text()));
      } catch (error) {
        failed.push(`${file.name}${error instanceof OpenSongParseError ? ` (${error.message})` : ""}`);
      }
    }
    setImported((lib) => {
      const merged = new Map(lib.map((s) => [s.id, s]));
      imported.forEach((s) => merged.set(s.id, s));
      return [...merged.values()];
    });
    setNotice(
      `${imported.length} chant${imported.length > 1 ? "s" : ""} importé${imported.length > 1 ? "s" : ""}` +
        (failed.length ? ` · ${failed.length} ignoré${failed.length > 1 ? "s" : ""} : ${failed.join(", ")}` : ""),
    );
  };

  const onKey = useCallback((event: KeyboardEvent) => {
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement;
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
  }, [snapshot?.black]);
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  const cursor = snapshot?.cursor ?? null;

  return (
    <div className="regie">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden>♪</span> Cantique
        </div>
        <div className="topbar-actions">
          <label className="btn ghost">
            Importer OpenSong
            <input type="file" multiple hidden onChange={onImport} />
          </label>
          <button className="btn" onClick={() => void bridge.openProjection()}>
            Ouvrir la projection
          </button>
        </div>
      </header>
      {notice && (
        <div className="notice" role="status">
          {notice}
          <button className="link" onClick={() => setNotice(null)} aria-label="Fermer">×</button>
        </div>
      )}

      <section className="panel library" aria-label="Bibliothèque">
        <h2>Bibliothèque <span className="count">{library.length}</span></h2>
        <input
          ref={searchRef}
          className="search"
          type="search"
          placeholder="Titre ou bribe de paroles…  ( / )"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && results[0]) addToPlan(results[0].song);
          }}
        />
        <ul className="list">
          {results.map(({ song, ...hit }) => (
            <li key={song.id}>
              <button className="song-row" onClick={() => addToPlan(song)} title="Ajouter au plan">
                <span className="song-title">{song.title}</span>
                <span className="song-meta">
                  {"matchedLine" in hit && hit.matchedLine ? `« ${hit.matchedLine} »` : song.credits.lyricists.join(", ")}
                </span>
                <span className="add" aria-hidden>＋</span>
              </button>
            </li>
          ))}
          {results.length === 0 && <li className="empty">Aucun chant ne correspond.</li>}
        </ul>
      </section>

      <section className="panel plan" aria-label="Plan de célébration">
        <h2>Plan de célébration</h2>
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
          <SlideView slide={snapshot?.current ?? null} black={snapshot?.black ?? false} compact />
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
        <h3>À suivre</h3>
        <div className="preview small">
          <SlideView slide={snapshot?.next ?? null} black={false} compact />
        </div>
        <p className="hint">Flèches ou espace pour avancer · B pour l'écran noir · / pour chercher</p>
      </section>
    </div>
  );
}
