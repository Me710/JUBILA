import { statsCsv, summarize } from "@jubila/core";
import { useMemo, useState } from "react";
import { loadPlays, parishName, setParishName } from "./events";

type Period = "year" | "12m" | "month" | "all";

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
  const parishes = useMemo(() => [...new Set(plays.map((p) => p.parish).filter((p): p is string => !!p))].sort(), [plays]);
  const [period, setPeriod] = useState<Period>("year");
  const [parish, setParish] = useState("");
  const [myParish, setMyParish] = useState(parishName);
  const s = useMemo(() => summarize(plays, { ...range(period), ...(parish && { parish }) }), [plays, period, parish]);
  const max = s.top[0]?.count ?? 1;

  const exportCsv = () => {
    const blob = new Blob([`﻿${statsCsv(s.top)}`], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `jubila-statistiques-${period}${parish ? `-${parish}` : ""}.csv`;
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
          <button className="btn ghost" onClick={exportCsv} disabled={s.top.length === 0}>Exporter (CSV)</button>
        </div>
        <div className="stats-kpis">
          <div><strong>{s.plays}</strong><span>projections</span></div>
          <div><strong>{s.songs}</strong><span>chants différents</span></div>
          <div><strong>{s.events}</strong><span>événements</span></div>
        </div>
        <div className="stats-body">
          {s.top.length === 0 ? (
            <p className="hint">Rien sur cette période. Chaque chant projeté pendant une célébration est compté ici, une fois par passage.</p>
          ) : (
            <ol className="stats-list">
              {s.top.slice(0, 50).map((t, i) => (
                <li key={t.songId}>
                  <span className="rank">{i + 1}</span>
                  <span className="name">{t.title}</span>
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
          <span className="muted">Les comptes restent sur cet appareil.</span>
        </footer>
      </div>
    </div>
  );
}
