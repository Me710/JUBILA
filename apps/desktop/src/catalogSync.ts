/**
 * Mise à jour du catalogue libre depuis Internet : au démarrage, toutes les
 * six heures et au retour de la connexion. Hors ligne, rien ne change : le
 * catalogue intégré et la bibliothèque locale suffisent pour la messe.
 */

import { isPublishedCatalog, planSync } from "@jubila/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { inTauri } from "./bridge";
import { library } from "./library";
import { forcedOffline } from "./onlineMode";

const HOSTED = "https://web-production-db1208b5.up.railway.app/catalog/catalog.json";
export const CATALOG_URL: string =
  import.meta.env.VITE_JUBILA_CATALOG_URL ?? (inTauri ? HOSTED : `${import.meta.env.BASE_URL}catalog/catalog.json`);
export const SYNC_EVERY_MS = 6 * 60 * 60 * 1000;

export interface CatalogStatus {
  state: "idle" | "syncing" | "ok" | "offline" | "error";
  /** Dernière vérification réussie. */
  checkedAt?: number;
  version?: string;
  count?: number;
  added?: number;
  updated?: number;
  keptLocal?: number;
}

const KEY = "jubila.catalog";
const load = (): CatalogStatus => {
  try {
    return { ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as CatalogStatus), state: "idle" };
  } catch {
    return { state: "idle" };
  }
};

export async function syncCatalog(url = CATALOG_URL): Promise<CatalogStatus> {
  let body: unknown;
  try {
    // « no-cache » revalide avec l'ETag : un catalogue inchangé ne coûte qu'un 304.
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) return { ...load(), state: "error" };
    body = await res.json();
  } catch {
    return { ...load(), state: "offline" };
  }
  if (!isPublishedCatalog(body)) return { ...load(), state: "error" };
  const plan = planSync(await library.list(), body, library.removedIds());
  for (const song of [...plan.added, ...plan.updated]) await library.upsert(song);
  const status: CatalogStatus = {
    state: "ok",
    checkedAt: Date.now(),
    version: body.version,
    count: body.count,
    added: plan.added.length,
    updated: plan.updated.length,
    keptLocal: plan.keptLocal.length,
  };
  localStorage.setItem(KEY, JSON.stringify(status));
  return status;
}

/** Synchronise en arrière-plan et rappelle `onChange` quand la bibliothèque a bougé. */
export function useCatalogSync(onChange: () => void) {
  const [status, setStatus] = useState<CatalogStatus>(load);
  const running = useRef(false);
  const changed = useRef(onChange);
  changed.current = onChange;

  const syncNow = useCallback(async () => {
    if (running.current) return;
    if (forcedOffline()) return setStatus((s) => ({ ...s, state: "offline" }));
    running.current = true;
    setStatus((s) => ({ ...s, state: "syncing" }));
    const next = await syncCatalog();
    running.current = false;
    setStatus(next);
    if ((next.added ?? 0) + (next.updated ?? 0) > 0 && next.state === "ok") changed.current();
  }, []);

  useEffect(() => {
    const due = Date.now() - (load().checkedAt ?? 0) >= SYNC_EVERY_MS;
    // Au démarrage : tout de suite si la dernière vérification date, sinon au prochain créneau.
    const first = window.setTimeout(() => void syncNow(), due ? 1500 : SYNC_EVERY_MS - (Date.now() - (load().checkedAt ?? 0)));
    const every = window.setInterval(() => void syncNow(), SYNC_EVERY_MS);
    const online = () => void syncNow();
    window.addEventListener("online", online);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
      window.removeEventListener("online", online);
    };
  }, [syncNow]);

  return { status, syncNow };
}

export function describeStatus(s: CatalogStatus, now = Date.now()): string {
  if (s.state === "syncing") return "Recherche de nouveaux chants…";
  const when = s.checkedAt ? ago(now - s.checkedAt) : null;
  const base = s.version ? `Catalogue en ligne : ${s.count} chants` : "Catalogue intégré";
  if (s.state === "offline") return `${base} · hors ligne${when ? `, vérifié ${when}` : ""}`;
  if (s.state === "error") return `${base} · serveur indisponible, nouvel essai plus tard`;
  if (!when) return base;
  const news = (s.added ?? 0) + (s.updated ?? 0);
  return `${base} · à jour ${when}${news ? ` (${s.added} nouveaux, ${s.updated} mis à jour)` : ""}`;
}

function ago(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`;
}
