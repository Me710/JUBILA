import { statsCsv, summarize } from "@jubila/core";
import { useEffect, useMemo, useState } from "react";
import { loadPlays, parishName, setParishName } from "./events";
import { useOnlineMode } from "./onlineMode";
import { fetchSharedStats, type SharedStats, setShareEnabled, shareEnabled, syncPlays } from "./sharedStats";

type Period = "year" | "12m" | "month" | "all";
type Scope = "device" | "shared";

interface Row {
  key: string;
  title: string;
  count: number;
  last: number;
  parishes?: number;
}

function range(period: Period): { from?: number; to?: number } {
  const now = new Date();
  if (period === "year") return { from: new Date(now.getFullYear(), 0, 1).getTime() };
  if (period === "month") return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime() };
  if (period === "12m") return { from: new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()).getTime() };
  return {};
}

/** Chants les plus chantés : par période et par paroisse, exportables. */
export function StatsDialog({ onClose }: { onClose(): void }) {
  const plays = useMemo(loadPlays, []);
  const { online } = useOnlineMode();
  const [scope, setScope] = useState<Scope>("device");
  const [period, setPeriod] = useState<Period>("year");
  const [parish, setParish] = useState("");
  const [myParish, setMyParish] = useState(parishName);
  const [share, setShare] = useState(shareEnabled);
  const [shareNote, setShareNote] = useState("");
  const [shared, setShared] = useState<SharedStats | null>(null);
  const [sharedError, setSharedError] = useState("");

  const localParishes = useMemo(() => [...new Set(plays.map((p) => p.parish).filter((p): p is string => !!p))].sort(), [plays]);
  const parishes = scope === "shared" ? (shared?.parishes ?? []) : localParishes;
  const local = useMemo(() => summarize(plays, { ...range(period), ...(parish && { parish }) }), [plays, period, parish]);

  useEffect(() => {
    if (scope !== "shared") return;
    let live = true;
    setSharedError("");
    fetchSharedStats({ ...range(period), ...(parish && { parish }) })
      .then((s) => live && setShared(s))
      .catch((e: unknown) => live && (setShared(null), setSharedError(e instanceof Error ? e.message : String(e))));
    return () => {
      live = false;
    };
  }, [scope, period, parish, online]);

  const rows: Row[] =
    scope === "shared"
      ? (shared?.top ?? []).map((t) => ({ key: t.title, ...t }))
      : local.top.map((t) => ({ key: t.songId, title: t.title, count: t.count, last: t.last }));
  const kpis =
    scope === "shared"
      ? [[shared?.plays ?? 0, "projections"], [shared?.songs ?? 0, "chants différents"], [shared?.parishes.length ?? 0, "paroisses"]]
      : [[local.plays, "projections"], [local.songs, "chants différents"], [local.events, "événements"]];
  const max = rows[0]?.count ?? 1;

  const toggleShare = async (on: boolean) => {
    if (on && !myParish.trim()) {
      setShareNote("Indiquez d'abord le nom de la paroisse.");
      return;
    }
    setParishName(myParish);
    setShare(on);
    setShareEnabled(on);
    setShareNote("");
    if (!on) return;
    try {
      const r = await syncPlays();
      setShareNote(r.skipped === "offline" ? "Envoi au retour de la connexion." : `${r.sent} projection${r.sent > 1 ? "s" : ""} partagée${r.sent > 1 ? "s" : ""}.`);
    } catch (e) {
      setShareNote(e instanceof Error ? e.message : String(e));
    }
  };

  const exportCsv = () => {
    const top = rows.map((r) => ({ songId: r.key, title: r.title, count: r.count, last: r.last }));
    const blob = new Blob([`\ufeff${statsCsv(top)}`], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `jubila-statistiques-${scope === "shared" ? "toutes-paroisses-" : ""}${period}${parish ? `-${parish}` : ""}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal aria-label="Statistiques" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal stats">
        <header className="modal-head">
          <h2>Chants les plus chantés</h2>
          <button className="link" onClick={onClose} aria-label="Fermer">×</button>
        </header>
        <div className="stats-bar">
          <div className="seg" role="group" aria-label="Portée">
            <button className={scope === "device" ? "on" : ""} onClick={() => (setScope("device"), setParish(""))}>Cet appareil</button>
            <button className={scope === "shared" ? "on" : ""} onClick={() => (setScope("shared"), setParish(""))}>Toutes les paroisses</button>
          </div>
          <div className="seg" role="group" aria-label="Période">
            {([["month", "Ce mois"], ["year", "Cette année"], ["12m", "12 derniers mois"], ["all", "Tout"]] as const).map(([k, label]) => (
              <button key={k} className={period === k ? "on" : ""} onClick={() => setPeriod(k)}>{label}</button>
            ))}
          </div>
          {parishes.length > 1 && (
            <select value={parish} onChange={(e) => setParish(e.target.value)} aria-label="Paroisse">
              <option value="">Toutes les paroisses</option>
              {parishes.map((p) => <option key={p}>{p}</option>)}
            </select>
          )}
          <button className="btn ghost" onClick={exportCsv} disabled={rows.length === 0}>Exporter (CSV)</button>
        </div>
        <div className="stats-kpis">
          {kpis.map(([n, label]) => (
            <div key={label}><strong>{n}</strong><span>{label}</span></div>
          ))}
        </div>
        <div className="stats-body">
          {scope === "shared" && sharedError ? (
            <p className="hint">{sharedError}</p>
          ) : scope === "shared" && !shared ? (
            <p className="hint">Chargement du palmarès…</p>
          ) : rows.length === 0 ? (
            <p className="hint">
              {scope === "shared"
                ? "Aucune paroisse n'a encore partagé de projection sur cette période."
                : "Rien sur cette période. Chaque chant projeté pendant une célébration est compté ici, une fois par passage."}
            </p>
          ) : (
            <ol className="stats-list">
              {rows.slice(0, 50).map((t, i) => (
                <li key={t.key}>
                  <span className="rank">{i + 1}</span>
                  <span className="name">
                    {t.title}
                    {t.parishes !== undefined && t.parishes > 1 && <small> · {t.parishes} paroisses</small>}
                  </span>
                  <span className="bar"><span style={{ width: `${(t.count / max) * 100}%` }} /></span>
                  <span className="n">{t.count}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <footer className="modal-foot stats-foot">
          <label>
            Paroisse de cet appareil{" "}
            <input value={myParish} placeholder="ex. Saint-Jean-Baptiste" onChange={(e) => setMyParish(e.target.value)} onBlur={() => setParishName(myParish)} />
          </label>
          <label className="share">
            <input type="checkbox" checked={share} onChange={(e) => void toggleShare(e.target.checked)} />
            Partager avec toutes les paroisses
          </label>
          <span className="muted">
            {shareNote ||
              (share
                ? "Seuls la paroisse, le titre et la date de chaque projection sont envoyés."
                : "Les comptes restent sur cet appareil.")}
          </span>
        </footer>
      </div>
    </div>
  );
}
