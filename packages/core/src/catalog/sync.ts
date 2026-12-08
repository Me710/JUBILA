/**
 * Synchronisation avec le catalogue en ligne.
 *
 * Règles, dans l'ordre :
 * 1. un chant absent localement est ajouté, sauf si la paroisse l'a supprimé ;
 * 2. un chant venu du catalogue et jamais retouché est mis à jour quand son
 *    empreinte change ;
 * 3. un chant créé ou modifié par la paroisse (sans `origin`) n'est jamais
 *    écrasé, même s'il porte le même identifiant.
 */

import type { Song } from "../model.js";
import { CATALOG_NAME, parseChant } from "./chant.js";

/** Catalogue tel que publié en ligne par `scripts/build-catalog.mjs`. */
export interface PublishedCatalog {
  format: 1;
  name: string;
  version: string;
  count: number;
  songs: { id: string; hash: string; text: string }[];
}

export interface SyncPlan {
  added: Song[];
  updated: Song[];
  /** Chants de la paroisse qui portent l'identifiant d'un chant du catalogue. */
  keptLocal: string[];
  /** Entrées illisibles, ignorées sans bloquer le reste. */
  invalid: string[];
  unchanged: number;
}

export function isPublishedCatalog(value: unknown): value is PublishedCatalog {
  const v = value as PublishedCatalog;
  return (
    typeof v === "object" &&
    v !== null &&
    v.format === 1 &&
    typeof v.version === "string" &&
    Array.isArray(v.songs) &&
    v.songs.every((s) => typeof s?.id === "string" && typeof s.hash === "string" && typeof s.text === "string")
  );
}

export function planSync(local: readonly Song[], remote: PublishedCatalog, removed: Iterable<string> = []): SyncPlan {
  const byId = new Map(local.map((s) => [s.id, s]));
  const gone = new Set(removed);
  const plan: SyncPlan = { added: [], updated: [], keptLocal: [], invalid: [], unchanged: 0 };
  for (const entry of remote.songs) {
    const mine = byId.get(entry.id);
    if (!mine && gone.has(entry.id)) continue;
    if (mine && !mine.origin) {
      plan.keptLocal.push(entry.id);
      continue;
    }
    if (mine?.origin?.catalog === CATALOG_NAME && mine.origin.hash === entry.hash) {
      plan.unchanged++;
      continue;
    }
    let song: Song;
    try {
      song = parseChant(entry.text, { hash: entry.hash });
    } catch {
      plan.invalid.push(entry.id);
      continue;
    }
    if (song.id !== entry.id) {
      plan.invalid.push(entry.id);
      continue;
    }
    if (mine) plan.updated.push({ ...song, revision: Math.max(song.revision, mine.revision + 1) });
    else plan.added.push(song);
  }
  return plan;
}
