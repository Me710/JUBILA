/**
 * Recherche tolérante : insensible à la casse, aux accents, à la ponctuation
 * et aux petites fautes (similarité par trigrammes).
 *
 * Côté bureau, la même normalisation alimente l'index SQLite FTS5 ;
 * cette implémentation en mémoire sert à la télécommande et aux tests.
 */

import type { Song } from "./model.js";

/** « Ô Seigneur, à toi la gloire ! » → « o seigneur a toi la gloire » */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[œ]/g, "oe")
    .replace(/[æ]/g, "ae")
    .toLowerCase()
    .replace(/[’']/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function trigrams(text: string): Set<string> {
  const grams = new Set<string>();
  for (const word of normalize(text).split(" ")) {
    if (!word) continue;
    const padded = `  ${word} `;
    for (let i = 0; i + 3 <= padded.length; i++) grams.add(padded.slice(i, i + 3));
  }
  return grams;
}

/** Part des trigrammes de la requête présents dans le texte, entre 0 et 1. */
export function similarity(query: string, text: string): number {
  const q = trigrams(query);
  if (q.size === 0) return 0;
  const t = trigrams(text);
  let hits = 0;
  for (const g of q) if (t.has(g)) hits++;
  return hits / q.size;
}

export interface SearchHit {
  song: Song;
  score: number;
  /** Ligne de paroles qui correspond le mieux, pour l'aperçu. */
  matchedLine?: string;
}

const TITLE_WEIGHT = 1.0;
const LYRIC_WEIGHT = 0.85;

export function searchSongs(songs: Song[], query: string, limit = 20, threshold = 0.5): SearchHit[] {
  const q = normalize(query);
  if (!q) return [];
  const hits: SearchHit[] = [];
  for (const song of songs) {
    const titles = [song.title, ...song.aka];
    let score = Math.max(...titles.map((t) => (normalize(t).includes(q) ? 1 : similarity(q, t)))) * TITLE_WEIGHT;
    let matchedLine: string | undefined;
    for (const section of song.sections) {
      for (const line of section.slides.flat()) {
        const s = (normalize(line).includes(q) ? 1 : similarity(q, line)) * LYRIC_WEIGHT;
        if (s > score) {
          score = s;
          matchedLine = line;
        }
      }
    }
    if (score >= threshold) hits.push({ song, score, ...(matchedLine !== undefined && { matchedLine }) });
  }
  return hits.sort((a, b) => b.score - a.score || a.song.title.localeCompare(b.song.title, "fr")).slice(0, limit);
}
