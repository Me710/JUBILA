import { useMemo, useState } from "react";
import { formatDate, newEvent, type ParishEvent, type PlanEntry, today } from "./events";

interface Props {
  events: ParishEvent[];
  currentId: string | null;
  currentPlan: PlanEntry[];
  titleOf(songId: string): string;
  onOpen(event: ParishEvent): void;
  onCreate(event: ParishEvent): void;
  onDelete(id: string): void;
  onClose(): void;
}

/** Préparer un événement, retrouver l'historique, réutiliser une playlist. */
export function EventsDialog({ events, currentId, currentPlan, titleOf, onOpen, onCreate, onDelete, onClose }: Props) {
  const [name, setName] = useState("");
  const [date, setDate] = useState(today());
  const [fromCurrent, setFromCurrent] = useState(currentId === null && currentPlan.length > 0);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const now = today();

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? events.filter((e) => e.name.toLowerCase().includes(f) || e.plan.some((p) => titleOf(p.songId).toLowerCase().includes(f))) : events;
  }, [events, filter, titleOf]);
  const upcoming = shown.filter((e) => e.date >= now).reverse();
  const past = shown.filter((e) => e.date < now);

  const row = (e: ParishEvent) => (
    <li key={e.id} className={e.id === currentId ? "event-row current" : "event-row"}>
      <div className="event-main">
        <strong>{e.name}</strong>
        <span className="muted">
          {formatDate(e.date)} · {e.plan.length} chant{e.plan.length > 1 ? "s" : ""}
        </span>
        {e.plan.length > 0 && <span className="event-songs">{e.plan.map((p) => titleOf(p.songId)).join(" · ")}</span>}
      </div>
      <div className="event-actions">
        {e.id === currentId ? (
          <span className="badge">Ouvert</span>
        ) : (
          <button className="btn ghost" onClick={() => onOpen(e)}>Ouvrir</button>
        )}
        <button className="btn ghost" onClick={() => onCreate(newEvent(`${e.name} (copie)`, today(), e.plan))} title="Nouvel événement avec la même playlist">
          Réutiliser
        </button>
        {e.id !== currentId && (
          <button className={confirm === e.id ? "btn danger" : "icon"} onClick={() => (confirm === e.id ? onDelete(e.id) : setConfirm(e.id))} aria-label="Supprimer">
            {confirm === e.id ? "Confirmer" : "🗑"}
          </button>
        )}
      </div>
    </li>
  );

  return (
    <div className="modal-backdrop" role="dialog" aria-modal aria-label="Événements" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal events">
        <header className="modal-head">
          <h2>Événements et playlists</h2>
          <button className="link" onClick={onClose} aria-label="Fermer">×</button>
        </header>
        <form
          className="event-new"
          onSubmit={(ev) => {
            ev.preventDefault();
            onCreate(newEvent(name, date, fromCurrent ? currentPlan : []));
          }}
        >
          <input placeholder="Nouvel événement : Messe de minuit, veillée, mariage…" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required aria-label="Date" />
          {currentPlan.length > 0 && (
            <label className="check">
              <input type="checkbox" checked={fromCurrent} onChange={(e) => setFromCurrent(e.target.checked)} /> reprendre le plan actuel
            </label>
          )}
          <button className="btn" type="submit">Créer</button>
        </form>
        <div className="events-body">
          {events.length > 3 && <input className="search" type="search" placeholder="Chercher un événement ou un chant…" value={filter} onChange={(e) => setFilter(e.target.value)} />}
          {events.length === 0 && <p className="hint">Aucun événement pour l'instant. Créez-en un pour préparer sa playlist ; il restera dans l'historique.</p>}
          {upcoming.length > 0 && (
            <>
              <h3>À venir</h3>
              <ul>{upcoming.map(row)}</ul>
            </>
          )}
          {past.length > 0 && (
            <>
              <h3>Historique</h3>
              <ul>{past.map(row)}</ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
