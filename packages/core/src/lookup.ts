/**
 * Trouver un chant hors du catalogue : paroles collées depuis n'importe quel
 * site, ou recherche dans LRCLIB (base de paroles ouverte, https://lrclib.net).
 *
 * Ces chants vont uniquement dans la bibliothèque locale de l'utilisateur :
 * jamais dans le catalogue partagé. Leur provenance est conservée dans les
 * crédits, et la projection publique d'un chant protégé demande une licence
 * (SECLI au Canada francophone, CCLI ou One License pour l'anglais).
 */

import type { Section, Song } from "./model.js";
import { slugify } from "./opensong.js";
import { normalize } from "./search.js";

const CHORUS_LABEL = /^\s*[[(]?\s*(refrain|chorus|r|ref|réf)\s*\.?\s*\d*\s*[\])]?\s*:?\s*$/i;
const VERSE_LABEL = /^\s*[[(]?\s*(couplet|verse|strophe|v|c)\s*\.?\s*\d*\s*[\])]?\s*:?\s*$/i;
const OTHER_LABEL = /^\s*\[[^\]]*\]\s*$/;

interface Block {
  lines: string[];
  chorus: boolean;
}

/**
 * Découpe un texte brut en couplets et refrain : un bloc par paragraphe ; un
 * paragraphe répété ou annoncé « Refrain » devient le refrain `C`.
 */
export function structureLyrics(text: string): { sections: Section[]; order: string[] } {
  const blocks: Block[] = [];
  let current: Block | null = null;
  let nextIsChorus = false;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      current = null;
      continue;
    }
    if (CHORUS_LABEL.test(line)) {
      current = null;
      nextIsChorus = true;
      continue;
    }
    if (VERSE_LABEL.test(line) || OTHER_LABEL.test(line)) {
      current = null;
      nextIsChorus = false;
      continue;
    }
    if (!current) {
      current = { lines: [], chorus: nextIsChorus };
      nextIsChorus = false;
      blocks.push(current);
    }
    current.lines.push(line);
  }
  const key = (b: Block) => normalize(b.lines.join(" "));
  const counts = new Map<string, number>();
  for (const b of blocks) counts.set(key(b), (counts.get(key(b)) ?? 0) + 1);
  const chorusKey = blocks.find((b) => b.chorus)?.lines.length
    ? key(blocks.find((b) => b.chorus)!)
    : [...counts].find(([, n]) => n > 1)?.[0];

  const sections: Section[] = [];
  const order: string[] = [];
  let verse = 0;
  let chorusAdded = false;
  for (const b of blocks) {
    if (chorusKey !== undefined && key(b) === chorusKey) {
      if (!chorusAdded) sections.push({ id: "C", kind: "chorus", slides: [b.lines] });
      chorusAdded = true;
      order.push("C");
      continue;
    }
    // Un refrain abrégé (« Refrain » seul, sans texte) est déjà géré ci-dessus.
    verse++;
    sections.push({ id: `V${verse}`, kind: "verse", number: verse, slides: [b.lines] });
    order.push(`V${verse}`);
  }
  return { sections, order };
}

/** Chant local construit à partir de paroles collées. */
export function songFromText(input: { title: string; text: string; author?: string; source?: string }): Song {
  const { sections, order } = structureLyrics(input.text);
  return {
    id: slugify(input.title || "chant"),
    title: input.title.trim(),
    aka: [],
    credits: {
      lyricists: input.author ? [input.author] : [],
      composers: [],
      ...(input.source && { source: input.source }),
    },
    themes: [],
    moments: [],
    sections,
    order,
    revision: 0,
  };
}

/** Réponse de `GET https://lrclib.net/api/search`. */
export interface LrclibTrack {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string | null;
  duration?: number | null;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

export const LRCLIB_API = "https://lrclib.net/api";

export function lrclibSearchUrl(query: string, base = LRCLIB_API): string {
  return `${base}/search?q=${encodeURIComponent(query.trim())}`;
}

/** Paroles sans minutage : `plainLyrics`, sinon `syncedLyrics` débarrassé des horodatages. */
export function lrclibText(track: LrclibTrack): string {
  if (track.plainLyrics?.trim()) return track.plainLyrics;
  return (track.syncedLyrics ?? "")
    .split("\n")
    .map((l) => l.replace(/^(\s*\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\])+/, "").trim())
    .join("\n");
}

export function lrclibUsable(track: LrclibTrack): boolean {
  return !track.instrumental && lrclibText(track).trim().length > 0;
}

export function songFromLrclib(track: LrclibTrack): Song {
  const album = track.albumName ? ` (${track.albumName})` : "";
  return songFromText({
    title: track.trackName,
    text: lrclibText(track),
    source: `LRCLIB n° ${track.id} — ${track.artistName}${album}`,
  });
}
