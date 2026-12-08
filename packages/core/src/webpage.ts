/**
 * Extraire les paroles d'une page web (site de paroles, blogue paroissial…).
 *
 * Sans DOM, pour tourner aussi bien dans la régie que dans les tests : la page
 * est découpée en blocs (paragraphes, div, cellules), les `<br>` deviennent des
 * retours à la ligne, puis on garde la plus longue suite de blocs qui
 * « ressemble » à un chant : beaucoup de lignes courtes, peu de liens.
 */

import { structureLyrics } from "./lookup.js";
import type { Song } from "./model.js";
import { slugify } from "./opensong.js";

const JUNK = /<(script|style|noscript|template|svg|nav|header|footer|aside|form|select|button|iframe)\b[\s\S]*?<\/\1\s*>/gi;
const COMMENTS = /<!--[\s\S]*?-->/g;
const BLOCK = /<\/?(p|div|section|article|main|td|th|tr|li|ul|ol|dd|dt|pre|blockquote|h[1-6]|table|tbody|figure|center)\b[^>]*>/gi;
const SEP = "\u0000";

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  hellip: "…", ndash: "–", mdash: "—", laquo: "«", raquo: "»", oelig: "œ", OElig: "Œ", aelig: "æ", ccedil: "ç",
  eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", agrave: "à", acirc: "â", icirc: "î", iuml: "ï", ocirc: "ô",
  ugrave: "ù", ucirc: "û", uuml: "ü", Eacute: "É", Egrave: "È", Ecirc: "Ê", Agrave: "À", Ccedil: "Ç",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code] ?? m;
  });
}

const stripTags = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, ""));

interface Segment {
  lines: string[];
  links: number;
  chars: number;
}

/** Un bloc ressemble-t-il à des paroles ? */
function lyricScore(s: Segment): number {
  const text = s.lines.filter(Boolean);
  if (text.length === 0) return 0;
  const short = text.filter((l) => l.length <= 90).length / text.length;
  const linkHeavy = s.links > 0 && s.links >= text.length / 2;
  const prose = text.some((l) => l.length > 160);
  if (linkHeavy || prose || short < 0.8) return 0;
  return text.length;
}

export function segments(html: string): Segment[] {
  const cleaned = html
    .replace(COMMENTS, "")
    .replace(/<head\b[\s\S]*?<\/head>/i, SEP)
    // Les titres de la page ne font pas partie des paroles.
    .replace(/<h[1-6]\b[\s\S]*?<\/h[1-6]\s*>/gi, SEP)
    .replace(JUNK, SEP)
    // Les retours à la ligne du source HTML ne sont que des espaces ; seuls les <br> comptent.
    .replace(/\s*\n\s*/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(BLOCK, SEP);
  return cleaned.split(SEP).map((chunk) => {
    const links = (chunk.match(/<a\b/gi) ?? []).length;
    const raw = stripTags(chunk)
      .split("\n")
      .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim());
    // Une ligne vide (deux <br> de suite) sépare deux couplets : on la garde, une seule fois.
    const lines = raw.filter(
      (l, k) => l !== "" || (k > 0 && raw[k - 1] !== "" && raw.slice(k).some(Boolean) && raw.slice(0, k).some(Boolean)),
    );
    return { lines, links, chars: lines.join("").length };
  });
}

/** Titre de la page, débarrassé des « Paroles de », « - Lyrics », nom du site… */
export function pageTitle(html: string): string {
  const og = /<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1]
    ?? /<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:title["']/i.exec(html)?.[1];
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const raw = decodeEntities(stripTags(og ?? h1 ?? title ?? "")).replace(/\s+/g, " ").trim();
  return raw
    .replace(/^(les\s+)?paroles?\s+(de|du|des|d['’])\s*/i, "")
    .replace(/\s*[-–—|:]\s*(paroles?|lyrics?|traduction)\b.*$/i, "")
    .replace(/\s+(paroles?|lyrics)$/i, "")
    .replace(/\s*[|–—]\s*[^|–—]+$/, (m) => (m.length < 40 ? "" : m))
    .trim();
}

/**
 * Paroles extraites d'une page HTML : la meilleure suite de blocs « lyriques »,
 * avec une ligne vide entre les blocs (couplets). `null` si rien de crédible.
 */
export function extractLyrics(html: string): string | null {
  const segs = segments(html);
  let best: { start: number; end: number; lines: number } | null = null;
  let start = -1;
  let lines = 0;
  let gap = 0;
  const close = (end: number) => {
    if (start >= 0 && (!best || lines > best.lines)) best = { start, end, lines };
  };
  segs.forEach((s, i) => {
    if (!s.lines.some(Boolean)) {
      // Les blocs vides (balises imbriquées) ne coupent pas une suite.
      if (start >= 0) gap++;
      return;
    }
    const score = lyricScore(s);
    if (score > 0) {
      if (start < 0) start = i;
      lines += score;
      gap = 0;
    } else {
      close(i - 1 - gap);
      start = -1;
      lines = 0;
      gap = 0;
    }
  });
  close(segs.length - 1);
  const found = best as { start: number; end: number; lines: number } | null;
  if (!found || found.lines < 3) return null;
  return segs
    .slice(found.start, found.end + 1)
    .filter((s) => s.lines.some(Boolean))
    .map((s) => s.lines.join("\n"))
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n");
}

/** Chant local à partir d'une page web, avec l'adresse comme source. */
export function songFromWebPage(html: string, url: string): Song | null {
  const text = extractLyrics(html);
  if (!text) return null;
  const title = pageTitle(html) || "Chant importé";
  const { sections, order } = structureLyrics(text);
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    /* adresse brute */
  }
  return {
    id: slugify(title),
    title,
    aka: [],
    credits: { lyricists: [], composers: [], source: `${host} — ${url}` },
    themes: [],
    moments: [],
    sections,
    order,
    revision: 0,
  };
}
