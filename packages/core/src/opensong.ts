/**
 * Import et export du format de chant OpenSong.
 *
 * Référence : https://opensong.org/development/file-formats/
 * Un chant est un fichier XML de racine `<song>` ; les paroles vivent dans
 * `<lyrics>` avec une syntaxe ligne par ligne :
 *
 *   [V1]          en-tête de section (V couplet, C refrain, B pont, P pré-refrain, T final…)
 *   .G   D/F#     ligne d'accords (ignorée en projection)
 *    paroles      ligne de paroles (commence par une espace)
 *   1 paroles     sous un en-tête sans numéro (`[V]`), ligne du couplet 1
 *   ;commentaire  note pour les musiciens
 *   ||            saut de diapositive ; `|` dans une ligne = saut de ligne
 */

import { XMLBuilder, XMLParser } from "fast-xml-parser";
import type { Section, SectionKind, Song } from "./model.js";

const KIND_BY_LETTER: Record<string, SectionKind> = {
  V: "verse",
  C: "chorus",
  B: "bridge",
  P: "prechorus",
  T: "tag",
  I: "intro",
  O: "outro",
};

const LETTER_BY_KIND: Record<SectionKind, string> = {
  verse: "V",
  chorus: "C",
  bridge: "B",
  prechorus: "P",
  tag: "T",
  intro: "I",
  outro: "O",
  other: "",
};

export class OpenSongParseError extends Error {}

interface SectionDraft {
  id: string;
  kind: SectionKind;
  number?: number;
  slides: string[][];
  notes: string[];
}

function classifyHeader(raw: string): { kind: SectionKind; number?: number; id: string } {
  const id = raw.trim();
  const match = /^([A-Za-z])(\d+)?$/.exec(id);
  if (match) {
    const letter = match[1]!.toUpperCase();
    const kind = KIND_BY_LETTER[letter] ?? "other";
    const number = match[2] !== undefined ? Number(match[2]) : undefined;
    return { kind, id: kind === "other" ? id : `${letter}${number ?? ""}`, ...(number !== undefined && { number }) };
  }
  return { kind: "other", id };
}

/** Nettoie une ligne de paroles : soulignés d'extension, espaces multiples. */
function cleanLyric(line: string): string {
  return line.replace(/_+/g, "").replace(/\s{2,}/g, " ").trim();
}

/**
 * Découpe le champ `<lyrics>` d'OpenSong en sections.
 * Exportée pour pouvoir être testée et réutilisée par l'éditeur.
 */
export function parseOpenSongLyrics(lyrics: string): Section[] {
  const drafts = new Map<string, SectionDraft>();
  const appearance: string[] = [];
  let current: SectionDraft | undefined;

  const ensure = (id: string, kind: SectionKind, number?: number): SectionDraft => {
    let draft = drafts.get(id);
    if (!draft) {
      draft = { id, kind, slides: [[]], notes: [], ...(number !== undefined && { number }) };
      drafts.set(id, draft);
      appearance.push(id);
    }
    return draft;
  };

  const pushLine = (draft: SectionDraft, text: string) => {
    // `||` force une nouvelle diapositive, `|` un saut de ligne.
    const chunks = text.split("||");
    chunks.forEach((chunk, index) => {
      if (index > 0) draft.slides.push([]);
      for (const piece of chunk.split("|")) {
        const cleaned = cleanLyric(piece);
        if (cleaned) draft.slides[draft.slides.length - 1]!.push(cleaned);
      }
    });
  };

  for (const rawLine of lyrics.replace(/\r\n?/g, "\n").split("\n")) {
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(rawLine);
    if (header) {
      const { kind, id, number } = classifyHeader(header[1]!);
      current = ensure(id, kind, number);
      continue;
    }
    if (rawLine.trim() === "") continue;
    const first = rawLine[0];
    if (first === ".") continue; // accords
    if (first === ";") {
      current ??= ensure("V", "verse");
      current.notes.push(rawLine.slice(1).trim());
      continue;
    }
    current ??= ensure("V", "verse");
    // Couplets multiples sous un en-tête sans numéro : « 1 paroles », « 2 paroles »…
    const multi = /^(\d)(.*)$/.exec(rawLine);
    if (multi && current.number === undefined && current.kind !== "other") {
      const n = Number(multi[1]);
      const letter = LETTER_BY_KIND[current.kind];
      pushLine(ensure(`${letter}${n}`, current.kind, n), multi[2]!);
      continue;
    }
    pushLine(current, first === " " ? rawLine.slice(1) : rawLine);
  }

  // Une section vide (ex. `[V]` répartie en V1, V2) transmet ses notes à la section suivante.
  const sections: Section[] = [];
  let carried: string[] = [];
  for (const id of appearance) {
    const { notes, ...rest } = drafts.get(id)!;
    const slides = rest.slides.filter((s) => s.length > 0);
    const allNotes = [...carried, ...notes];
    if (slides.length === 0) {
      carried = allNotes;
      continue;
    }
    carried = [];
    sections.push({ ...rest, slides, ...(allNotes.length > 0 && { notes: allNotes }) });
  }
  return sections;
}

/** Résout l'ordre `<presentation>` : `V` désigne V1, V2… quand seuls des couplets numérotés existent. */
function resolveOrder(presentation: string, sections: Section[]): string[] {
  const ids = new Set(sections.map((s) => s.id));
  const order: string[] = [];
  for (const token of presentation.split(/\s+/).filter(Boolean)) {
    const { id } = classifyHeader(token);
    if (ids.has(id)) {
      order.push(id);
      continue;
    }
    const expanded = sections.filter((s) => s.id.startsWith(id) && /^\d+$/.test(s.id.slice(id.length)));
    order.push(...expanded.map((s) => s.id));
  }
  return order;
}

function asText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "object" && "#text" in (value as Record<string, unknown>)) {
    return String((value as Record<string, unknown>)["#text"]);
  }
  return typeof value === "object" ? "" : String(value);
}

function splitPeople(value: string): string[] {
  return value
    .split(/\s*(?:,|;|&|\bet\b|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: false,
  parseTagValue: false,
  processEntities: true,
});

/** Lit un fichier chant OpenSong (XML) et le convertit en `Song`. */
export function parseOpenSong(xml: string, options: { id?: string } = {}): Song {
  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xml) as Record<string, unknown>;
  } catch (error) {
    throw new OpenSongParseError(`XML invalide : ${(error as Error).message}`);
  }
  const song = doc["song"] as Record<string, unknown> | undefined;
  if (!song || typeof song !== "object") {
    throw new OpenSongParseError("Racine <song> absente : ce n'est pas un chant OpenSong.");
  }

  const title = asText(song["title"]).trim();
  if (!title) throw new OpenSongParseError("Chant sans titre.");

  const sections = parseOpenSongLyrics(asText(song["lyrics"]));
  const order = resolveOrder(asText(song["presentation"]), sections);
  const author = asText(song["author"]).trim();
  const copyright = asText(song["copyright"]).trim();
  const ccli = asText(song["ccli"]).trim();
  const key = asText(song["key"]).trim();
  const aka = asText(song["aka"]).trim();
  const themes = [asText(song["theme"]), asText(song["alttheme"])]
    .flatMap((t) => t.split(/[;,]/))
    .map((t) => t.trim())
    .filter(Boolean);

  return {
    id: options.id ?? slugify(title),
    title,
    aka: aka ? [aka] : [],
    credits: {
      lyricists: splitPeople(author),
      composers: [],
      ...(copyright && { copyright }),
      ...(ccli && { ccli }),
    },
    ...(key && { key }),
    themes,
    moments: [],
    sections,
    order,
    revision: 1,
  };
}

/** Sérialise un `Song` au format OpenSong, pour l'export ou l'aller-retour. */
export function toOpenSong(song: Song): string {
  const lyrics = sectionsToLyrics(song.sections, { indent: true });

  const people = [...new Set([...song.credits.lyricists, ...song.credits.composers])].join(", ");
  const builder = new XMLBuilder({ format: true, indentBy: "  ", suppressEmptyNode: false });
  const body = builder.build({
    song: {
      title: song.title,
      author: people,
      copyright: song.credits.copyright ?? "",
      presentation: song.order.join(" "),
      ccli: song.credits.ccli ?? "",
      theme: song.themes.join("; "),
      key: song.key ?? "",
      aka: song.aka[0] ?? "",
      lyrics,
    },
  }) as string;
  return `<?xml version="1.0" encoding="UTF-8"?>\n${body}`;
}

/**
 * Sections → texte éditable : `[V1]`, lignes de paroles, `||` entre diapositives,
 * `;` pour les notes. Avec `indent`, chaque ligne de paroles commence par une
 * espace, comme l'exige le format de fichier OpenSong.
 */
export function sectionsToLyrics(sections: Section[], options: { indent?: boolean } = {}): string {
  const pad = options.indent ? " " : "";
  return sections
    .map((section) => {
      const header = `[${section.id}]`;
      const notes = (section.notes ?? []).map((n) => `;${n}`);
      const body = section.slides.map((slide) => slide.map((l) => `${pad}${l}`).join("\n")).join(`\n${pad}||\n`);
      return [header, ...notes, body].join("\n");
    })
    .join("\n\n");
}

/**
 * Lit un texte saisi à la main (éditeur, catalogue) : les lignes n'ont pas
 * besoin de commencer par une espace, et un chiffre en début de ligne reste
 * du texte (« 3 fois saint »), contrairement au format de fichier OpenSong.
 */
export function parsePlainLyrics(text: string): Section[] {
  const prepared = text
    .replace(/\r\n?/g, "\n")
    .trim()
    .split("\n")
    .map((line) => line.trim())
    .map((line) =>
      line === "" || line.startsWith("[") || line.startsWith(";") || line.startsWith(".") || line === "||"
        ? line
        : ` ${line}`,
    )
    .join("\n");
  return parseOpenSongLyrics(prepared);
}
