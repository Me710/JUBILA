/**
 * Statistiques partagées : chaque régie qui l'accepte envoie ses projections
 * (paroisse, titre, date) ; tout le monde peut consulter le palmarès.
 *
 * Rien d'autre n'est stocké : ni paroles, ni adresse IP, ni nom de personne.
 * L'identifiant d'appareil est un UUID tiré au hasard par la régie ; il sert
 * seulement à ignorer les envois répétés.
 */

/** Le minimum commun à pg.Pool et à PGlite (tests). */
export interface Db {
  query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

export interface SharedPlay {
  songId: string;
  title: string;
  at: number;
}

export interface PlaysBatch {
  deviceId: string;
  parish: string;
  plays: SharedPlay[];
}

export interface SharedTop {
  title: string;
  count: number;
  parishes: number;
  last: number;
}

export interface SharedStats {
  plays: number;
  songs: number;
  parishes: string[];
  top: SharedTop[];
}

export class StatsError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const MAX_BATCH = 500;
const DAY = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Clé de regroupement : « Saint-Jean » et « saint jean » désignent la même paroisse. */
export function keyOf(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Valide un envoi ; les lignes douteuses sont écartées plutôt que de tout refuser. */
export function parseBatch(body: unknown, now = Date.now()): PlaysBatch {
  const b = (body ?? {}) as Record<string, unknown>;
  const deviceId = clean(b.deviceId, 36);
  if (!UUID.test(deviceId)) throw new StatsError("Identifiant d'appareil invalide.");
  const parish = clean(b.parish, 100);
  if (!keyOf(parish)) throw new StatsError("Indiquez le nom de la paroisse.");
  if (!Array.isArray(b.plays)) throw new StatsError("Aucune projection à enregistrer.");
  if (b.plays.length > MAX_BATCH) throw new StatsError(`${MAX_BATCH} projections au plus par envoi.`, 413);
  const plays: SharedPlay[] = [];
  for (const raw of b.plays as Record<string, unknown>[]) {
    const songId = clean(raw?.songId, 100);
    const title = clean(raw?.title, 200);
    const at = Number(raw?.at);
    if (!songId || !keyOf(title) || !Number.isFinite(at)) continue;
    if (at < now - 400 * DAY || at > now + 10 * 60_000) continue;
    plays.push({ songId, title, at: Math.floor(at) });
  }
  return { deviceId, parish, plays };
}

export async function migrate(db: Db) {
  await db.query(`
    create table if not exists plays (
      device_id   uuid        not null,
      song_id     text        not null,
      at          timestamptz not null,
      title       text        not null,
      title_key   text        not null,
      parish      text        not null,
      parish_key  text        not null,
      received_at timestamptz not null default now(),
      primary key (device_id, song_id, at)
    )`);
  await db.query("create index if not exists plays_at on plays (at)");
  await db.query("create index if not exists plays_parish_at on plays (parish_key, at)");
}

/** Enregistre un lot ; renvoie le nombre de projections nouvelles. */
export async function ingest(db: Db, batch: PlaysBatch): Promise<number> {
  if (batch.plays.length === 0) return 0;
  const params: unknown[] = [batch.deviceId, batch.parish, keyOf(batch.parish)];
  const values = batch.plays.map((p) => {
    params.push(p.songId, new Date(p.at).toISOString(), p.title, keyOf(p.title));
    const n = params.length;
    return `($1, $${n - 3}, $${n - 2}, $${n - 1}, $${n}, $2, $3)`;
  });
  const { rows } = await db.query<{ n: number }>(
    `with ins as (
       insert into plays (device_id, song_id, at, title, title_key, parish, parish_key)
       values ${values.join(", ")}
       on conflict do nothing returning 1)
     select count(*)::int as n from ins`,
    params,
  );
  return rows[0]?.n ?? 0;
}

export interface SharedQuery {
  from?: number;
  to?: number;
  parish?: string;
  limit?: number;
}

/** Palmarès : un même chant est regroupé par titre, d'une paroisse à l'autre. */
export async function sharedStats(db: Db, q: SharedQuery = {}): Promise<SharedStats> {
  const params: unknown[] = [];
  const where: string[] = [];
  if (q.from !== undefined) where.push(`at >= $${params.push(new Date(q.from).toISOString())}`);
  if (q.to !== undefined) where.push(`at < $${params.push(new Date(q.to).toISOString())}`);
  if (q.parish && keyOf(q.parish)) where.push(`parish_key = $${params.push(keyOf(q.parish))}`);
  const filter = where.length ? `where ${where.join(" and ")}` : "";
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 200);

  const [top, totals, parishes] = await Promise.all([
    db.query<{ title: string; count: number; parishes: number; last: Date | string }>(
      `select (array_agg(title order by at desc))[1] as title, count(*)::int as count,
              count(distinct parish_key)::int as parishes, max(at) as last
         from plays ${filter}
        group by title_key
        order by count desc, last desc
        limit ${limit}`,
      params,
    ),
    db.query<{ plays: number; songs: number }>(
      `select count(*)::int as plays, count(distinct title_key)::int as songs from plays ${filter}`,
      params,
    ),
    db.query<{ parish: string }>(
      `select (array_agg(parish order by received_at desc))[1] as parish from plays group by parish_key order by 1`,
    ),
  ]);
  return {
    plays: totals.rows[0]?.plays ?? 0,
    songs: totals.rows[0]?.songs ?? 0,
    parishes: parishes.rows.map((r) => r.parish),
    top: top.rows.map((r) => ({ title: r.title, count: r.count, parishes: r.parishes, last: new Date(r.last).getTime() })),
  };
}
