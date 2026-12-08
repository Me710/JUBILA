/**
 * Statistiques de projection : combien de fois chaque chant a été chanté
 * (projeté), sur une période, pour une paroisse.
 */

export interface PlayRecord {
  songId: string;
  title: string;
  /** Horodatage (ms). */
  at: number;
  eventId?: string;
  parish?: string;
}

export interface StatsQuery {
  from?: number;
  to?: number;
  /** Paroisse ; absent = toutes. */
  parish?: string;
}

export interface SongCount {
  songId: string;
  title: string;
  count: number;
  last: number;
}

export interface StatsSummary {
  plays: number;
  songs: number;
  events: number;
  top: SongCount[];
}

/** Ne compte pas deux fois le même chant repris dans le même quart d'heure. */
export const REPLAY_WINDOW_MS = 15 * 60_000;

export function shouldRecord(history: readonly PlayRecord[], next: PlayRecord): boolean {
  for (let i = history.length - 1; i >= 0; i--) {
    const p = history[i]!;
    if (next.at - p.at > REPLAY_WINDOW_MS) break;
    if (p.songId === next.songId) return false;
  }
  return true;
}

export function summarize(plays: readonly PlayRecord[], q: StatsQuery = {}): StatsSummary {
  const kept = plays.filter(
    (p) => (q.from === undefined || p.at >= q.from) && (q.to === undefined || p.at < q.to) && (!q.parish || p.parish === q.parish),
  );
  const bySong = new Map<string, SongCount>();
  for (const p of kept) {
    const c = bySong.get(p.songId) ?? { songId: p.songId, title: p.title, count: 0, last: 0 };
    c.count++;
    if (p.at >= c.last) {
      c.last = p.at;
      c.title = p.title;
    }
    bySong.set(p.songId, c);
  }
  const top = [...bySong.values()].sort((a, b) => b.count - a.count || b.last - a.last || a.title.localeCompare(b.title, "fr"));
  return { plays: kept.length, songs: bySong.size, events: new Set(kept.map((p) => p.eventId).filter(Boolean)).size, top };
}

/** Export tableur (séparateur « ; », comme l'attend Excel en français). */
export function statsCsv(top: readonly SongCount[]): string {
  const esc = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return ["Rang;Chant;Projections;Dernière fois", ...top.map((s, i) => `${i + 1};${esc(s.title)};${s.count};${new Date(s.last).toISOString().slice(0, 10)}`)].join("\n");
}
