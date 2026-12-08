/**
 * Format `.chant` : un fichier texte par chant, lisible et modifiable par
 * n'importe quel contributeur, sans outil.
 *
 * ```text
 * ---
 * id: salve-regina
 * title: Salve Regina
 * language: la
 * lyricists: Hermann Contract (attribué)
 * source: Antienne mariale, Liber usualis
 * license: domaine-public
 * moments: marial ; envoi
 * order: V
 * ---
 * [V]
 * Salve, Regina, mater misericordiae,
 * ```
 *
 * L'en-tête est fait de lignes `clé: valeur` ; les listes sont séparées par
 * `;` (les titres contiennent souvent des virgules). Les paroles suivent la
 * syntaxe simplifiée d'OpenSong : `[V1]`, `[C]`, `||` pour couper une
 * diapositive, `;` pour une note aux musiciens.
 */

import {
  CATALOG_LICENSES,
  LITURGICAL_MOMENTS,
  type CatalogLicense,
  type LiturgicalMoment,
  type Song,
} from "../model.js";
import { parsePlainLyrics } from "../opensong.js";

/** Nom du catalogue officiel, inscrit dans l'origine des chants. */
export const CATALOG_NAME = "jubila";

const KNOWN_KEYS = [
  "id",
  "title",
  "aka",
  "language",
  "lyricists",
  "composers",
  "source",
  "license",
  "copyright",
  "themes",
  "moments",
  "key",
  "order",
  "revision",
] as const;
type Key = (typeof KNOWN_KEYS)[number];

export class ChantFormatError extends Error {
  constructor(
    message: string,
    readonly problems: string[] = [message],
  ) {
    super(message);
    this.name = "ChantFormatError";
  }
}

interface RawChant {
  fields: Partial<Record<Key, string>>;
  lyrics: string;
}

function split(text: string): RawChant {
  const normalized = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(normalized);
  if (!match) throw new ChantFormatError("Le fichier doit commencer par un en-tête entre deux lignes « --- ».");
  const fields: Partial<Record<Key, string>> = {};
  const problems: string[] = [];
  match[1]!.split("\n").forEach((line, i) => {
    if (!line.trim() || line.trimStart().startsWith("#")) return;
    const sep = line.indexOf(":");
    const key = line.slice(0, sep).trim() as Key;
    if (sep < 0) problems.push(`En-tête, ligne ${i + 2} : « clé: valeur » attendu.`);
    else if (!KNOWN_KEYS.includes(key)) problems.push(`En-tête : clé inconnue « ${key} ».`);
    else if (fields[key] !== undefined) problems.push(`En-tête : clé « ${key} » en double.`);
    else fields[key] = line.slice(sep + 1).trim();
  });
  if (problems.length) throw new ChantFormatError(problems[0]!, problems);
  return { fields, lyrics: match[2]! };
}

const list = (value: string | undefined) =>
  (value ?? "")
    .split(";")
    .map((v) => v.trim())
    .filter(Boolean);

/**
 * Vérifie un fichier `.chant` sans lever d'exception : renvoie la liste des
 * problèmes, vide si le fichier est publiable dans le catalogue.
 */
export function validateChant(text: string, expectedId?: string): string[] {
  let raw: RawChant;
  try {
    raw = split(text);
  } catch (e) {
    return e instanceof ChantFormatError ? e.problems : [String(e)];
  }
  const { fields, lyrics } = raw;
  const problems: string[] = [];
  for (const key of ["id", "title", "lyricists", "source", "license", "moments"] as const) {
    if (!fields[key]) problems.push(`Champ obligatoire manquant : ${key}.`);
  }
  if (fields.id && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(fields.id))
    problems.push(`Identifiant « ${fields.id} » : minuscules, chiffres et tirets seulement.`);
  if (expectedId && fields.id && fields.id !== expectedId)
    problems.push(`L'identifiant « ${fields.id} » doit correspondre au nom du fichier (« ${expectedId} »).`);
  const license = fields.license as CatalogLicense | undefined;
  if (license && !CATALOG_LICENSES.includes(license))
    problems.push(`Licence « ${license} » refusée : ${CATALOG_LICENSES.join(", ")}.`);
  if (license && license !== "domaine-public" && !fields.copyright)
    problems.push("Un texte qui n'est pas dans le domaine public doit indiquer son « copyright ».");
  for (const m of list(fields.moments))
    if (!LITURGICAL_MOMENTS.includes(m as LiturgicalMoment)) problems.push(`Moment liturgique inconnu : « ${m} ».`);
  if (fields.revision && !/^[1-9]\d*$/.test(fields.revision)) problems.push("« revision » doit être un entier positif.");
  if (problems.length) return problems;

  const sections = parsePlainLyrics(lyrics);
  if (sections.length === 0) return ["Aucune parole après l'en-tête."];
  const ids = new Set(sections.map((s) => s.id));
  const order = (fields.order ?? "").split(/\s+/).filter(Boolean);
  for (const id of order) if (!ids.has(id)) problems.push(`L'ordre cite « ${id} », qui n'existe pas dans les paroles.`);
  if (order.length)
    for (const id of ids) if (!order.includes(id)) problems.push(`La section « ${id} » n'apparaît pas dans l'ordre.`);
  return problems;
}

/** Lit un fichier `.chant` valide et le convertit en chant de la bibliothèque. */
export function parseChant(text: string, options: { hash?: string } = {}): Song {
  const problems = validateChant(text);
  if (problems.length) throw new ChantFormatError(problems[0]!, problems);
  const { fields, lyrics } = split(text);
  const sections = parsePlainLyrics(lyrics);
  const order = (fields.order ?? "").split(/\s+/).filter(Boolean);
  const license = fields.license as CatalogLicense;
  return {
    id: fields.id!,
    title: fields.title!,
    aka: list(fields.aka),
    credits: {
      lyricists: list(fields.lyricists),
      composers: list(fields.composers),
      ...(fields.copyright && { copyright: fields.copyright }),
      ...(license === "domaine-public" && { publicDomain: true }),
      source: fields.source!,
      license,
    },
    ...(fields.key && { key: fields.key }),
    ...(fields.language && { language: fields.language }),
    themes: list(fields.themes),
    moments: list(fields.moments) as LiturgicalMoment[],
    sections,
    order: order.length ? order : sections.map((s) => s.id),
    revision: fields.revision ? Number(fields.revision) : 1,
    ...(options.hash && { origin: { catalog: CATALOG_NAME, hash: options.hash } }),
  };
}
