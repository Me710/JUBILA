/**
 * Accès à la bibliothèque de chants.
 *
 * Application de bureau : SQLite côté Rust (`crates/library`), recherche FTS5.
 * Navigateur : catalogue intégré + chants de la paroisse dans le stockage local,
 * recherche en TypeScript. Dans les deux cas, le catalogue du domaine public
 * est ajouté sans écraser un chant modifié par la paroisse.
 */

import { PUBLIC_DOMAIN_CATALOG, searchSongs, type Song } from "@jubila/core";
import { inTauri } from "./bridge";

export interface Hit {
  id: string;
  score: number;
}

export interface LibraryStore {
  list(): Promise<Song[]>;
  upsert(song: Song): Promise<void>;
  remove(id: string): Promise<void>;
  search(query: string, limit: number): Promise<Hit[]>;
  /** Chants du catalogue supprimés par la paroisse : ni réinstallés ni resynchronisés. */
  removedIds(): string[];
}

const KEY_SONGS = "jubila.songs";
const KEY_REMOVED = "jubila.removed";

const read = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));
const removedIds = () => read<string[]>(KEY_REMOVED, []);
const markRemoved = (id: string) => write(KEY_REMOVED, [...new Set([...removedIds(), id])]);
const unmarkRemoved = (id: string) => write(KEY_REMOVED, removedIds().filter((x) => x !== id));

function tauriStore(): LibraryStore {
  const call = async <T>(cmd: string, args?: Record<string, unknown>) => {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<T>(cmd, args);
  };
  let seeded: Promise<unknown> | null = null;
  const ready = () => {
    const removed = new Set(removedIds());
    return (seeded ??= call("library_seed", { songs: PUBLIC_DOMAIN_CATALOG.filter((s) => !removed.has(s.id)) }));
  };
  return {
    async list() {
      await ready();
      return call<Song[]>("library_list");
    },
    async upsert(song) {
      await call("library_upsert", { song });
      unmarkRemoved(song.id);
    },
    async remove(id) {
      await call("library_remove", { id });
      markRemoved(id);
    },
    async search(query, limit) {
      return call<Hit[]>("library_search", { query, limit });
    },
    removedIds,
  };
}

function browserStore(): LibraryStore {
  const all = (): Song[] => {
    const removed = new Set(read<string[]>(KEY_REMOVED, []));
    const merged = new Map(PUBLIC_DOMAIN_CATALOG.map((s) => [s.id, s]));
    read<Song[]>(KEY_SONGS, []).forEach((s) => merged.set(s.id, s));
    return [...merged.values()]
      .filter((s) => !removed.has(s.id))
      .sort((a, b) => a.title.localeCompare(b.title, "fr"));
  };
  return {
    async list() {
      return all();
    },
    async upsert(song) {
      const songs = read<Song[]>(KEY_SONGS, []).filter((s) => s.id !== song.id);
      write(KEY_SONGS, [...songs, song]);
      unmarkRemoved(song.id);
    },
    async remove(id) {
      write(KEY_SONGS, read<Song[]>(KEY_SONGS, []).filter((s) => s.id !== id));
      markRemoved(id);
    },
    async search(query, limit) {
      return searchSongs(all(), query, limit).map((h) => ({ id: h.song.id, score: h.score }));
    },
    removedIds,
  };
}

export const library: LibraryStore = inTauri ? tauriStore() : browserStore();
