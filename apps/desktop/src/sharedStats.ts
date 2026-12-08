/**
 * Statistiques partagées entre paroisses : sur accord explicite, la régie
 * envoie ses projections (paroisse, titre, date) au serveur Jubila ; le
 * palmarès de toutes les paroisses est consultable par tous.
 * Hors ligne ou sans accord, rien ne part.
 */

import { inTauri } from "./bridge";
import { loadPlays, parishName } from "./events";
import { forcedOffline } from "./onlineMode";

const HOSTED_API = "https://web-production-db1208b5.up.railway.app/api";
export const API: string = import.meta.env.VITE_JUBILA_API_URL ?? (inTauri ? HOSTED_API : `${import.meta.env.BASE_URL}api`);

const SHARE = "jubila.shareStats";
const DEVICE = "jubila.deviceId";
const SENT = "jubila.playsSentUntil";
const BATCH = 500;

export const shareEnabled = () => localStorage.getItem(SHARE) === "1";
export function setShareEnabled(on: boolean) {
  localStorage.setItem(SHARE, on ? "1" : "0");
  if (on) scheduleSync(0);
}

function deviceId(): string {
  let id = localStorage.getItem(DEVICE);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE, id);
  }
  return id;
}

export interface SyncResult {
  sent: number;
  skipped?: "disabled" | "offline" | "no-parish";
}

let running: Promise<SyncResult> | null = null;

/** Envoie les projections pas encore partagées, par lots. */
export function syncPlays(): Promise<SyncResult> {
  running ??= doSync().finally(() => (running = null));
  return running;
}

async function doSync(): Promise<SyncResult> {
  if (!shareEnabled()) return { sent: 0, skipped: "disabled" };
  if (forcedOffline() || !navigator.onLine) return { sent: 0, skipped: "offline" };
  const parish = parishName();
  if (!parish) return { sent: 0, skipped: "no-parish" };
  const since = Number(localStorage.getItem(SENT) ?? 0);
  const pending = loadPlays().filter((p) => p.at > since).sort((a, b) => a.at - b.at);
  let sent = 0;
  for (let i = 0; i < pending.length; i += BATCH) {
    const chunk = pending.slice(i, i + BATCH);
    const res = await fetch(`${API}/plays`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: deviceId(), parish, plays: chunk.map(({ songId, title, at }) => ({ songId, title, at })) }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? `Envoi refusé (${res.status}).`);
    }
    localStorage.setItem(SENT, String(chunk.at(-1)!.at));
    sent += chunk.length;
  }
  return { sent };
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Regroupe les envois : un chant projeté ne déclenche pas une requête à lui seul. */
export function scheduleSync(delay = 60_000) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncPlays().catch(() => undefined), delay);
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

export async function fetchSharedStats(q: { from?: number; to?: number; parish?: string }): Promise<SharedStats> {
  if (forcedOffline()) throw new Error("Mode hors ligne : le palmarès partagé n'est pas consulté.");
  const params = new URLSearchParams();
  if (q.from !== undefined) params.set("from", String(q.from));
  if (q.to !== undefined) params.set("to", String(q.to));
  if (q.parish) params.set("parish", q.parish);
  let res: Response;
  try {
    res = await fetch(`${API}/stats?${params}`);
  } catch {
    throw new Error("Pas de connexion au serveur Jubila.");
  }
  const body = (await res.json().catch(() => ({}))) as SharedStats & { error?: string };
  if (!res.ok) throw new Error(body.error ?? "Palmarès partagé indisponible.");
  return body;
}
