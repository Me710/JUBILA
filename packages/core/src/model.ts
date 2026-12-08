/**
 * Modèle de données d'un chant.
 *
 * Un chant est un ensemble de sections (couplets, refrain…) et un ordre de
 * présentation qui référence ces sections par leur identifiant (ex. `R C1 R C2 R`).
 * Chaque section est découpée en diapositives, chaque diapositive en lignes.
 */

export type SectionKind =
  | "verse"
  | "chorus"
  | "bridge"
  | "prechorus"
  | "tag"
  | "intro"
  | "outro"
  | "other";

export interface Section {
  /** Identifiant stable, unique dans le chant (ex. `V1`, `C`, `B`). */
  id: string;
  kind: SectionKind;
  /** Numéro du couplet ou du refrain, s'il y en a un. */
  number?: number;
  /** Diapositives de la section ; chaque diapositive est une liste de lignes. */
  slides: string[][];
  /** Notes pour les musiciens, jamais projetées. */
  notes?: string[];
}

/** Moments de la célébration eucharistique, dans l'ordre du déroulement. */
export const LITURGICAL_MOMENTS = [
  "entree",
  "penitentiel",
  "gloria",
  "psaume",
  "acclamation",
  "priere-universelle",
  "offertoire",
  "sanctus",
  "anamnese",
  "agnus",
  "communion",
  "action-de-graces",
  "envoi",
  "marial",
  "louange",
] as const;

export type LiturgicalMoment = (typeof LITURGICAL_MOMENTS)[number];

export interface Credits {
  /** Auteur(s) du texte. */
  lyricists: string[];
  /** Compositeur(s) de la musique. */
  composers: string[];
  /** Éditeur, ex. « Éditions de l'Emmanuel ». */
  publisher?: string;
  /** Mention de copyright telle qu'elle doit être affichée. */
  copyright?: string;
  /** Cote SECLI, ex. « A 12-34 ». */
  secli?: string;
  /** Numéro CCLI pour les chants anglophones. */
  ccli?: string;
  /** Le texte est-il dans le domaine public ? */
  publicDomain?: boolean;
  /** Provenance du texte (recueil, édition), pour la vérification. */
  source?: string;
  /** Licence de diffusion du texte dans le catalogue partagé. */
  license?: CatalogLicense;
}

/** Licences acceptées dans le catalogue partagé de Jubila. */
export const CATALOG_LICENSES = ["domaine-public", "cc-by", "cc-by-sa", "autorisation-ecrite"] as const;
export type CatalogLicense = (typeof CATALOG_LICENSES)[number];

/**
 * Provenance d'un chant venu du catalogue en ligne. Absent pour un chant créé
 * ou modifié par la paroisse : la synchronisation n'y touche alors jamais.
 */
export interface SongOrigin {
  catalog: string;
  /** Empreinte du fichier source, pour savoir si le catalogue a changé. */
  hash: string;
}

export interface Song {
  id: string;
  title: string;
  /** Autres titres, incipit, titre en d'autres langues. */
  aka: string[];
  credits: Credits;
  key?: string;
  language?: string;
  themes: string[];
  moments: LiturgicalMoment[];
  sections: Section[];
  /** Ordre de présentation : identifiants de sections, répétitions permises. */
  order: string[];
  /** Incrémenté à chaque modification ; sert à la synchronisation. */
  revision: number;
  origin?: SongOrigin;
}

const KIND_LABELS_FR: Record<SectionKind, string> = {
  verse: "Couplet",
  chorus: "Refrain",
  bridge: "Pont",
  prechorus: "Pré-refrain",
  tag: "Final",
  intro: "Introduction",
  outro: "Conclusion",
  other: "",
};

/** Libellé lisible d'une section, ex. « Couplet 2 ». */
export function sectionLabel(section: Section): string {
  const base = KIND_LABELS_FR[section.kind];
  if (!base) return section.id;
  return section.number !== undefined ? `${base} ${section.number}` : base;
}

/** Ordre effectif : l'ordre déclaré s'il est valide, sinon l'ordre d'apparition. */
export function effectiveOrder(song: Song): string[] {
  const known = new Set(song.sections.map((s) => s.id));
  const declared = song.order.filter((id) => known.has(id));
  return declared.length > 0 ? declared : song.sections.map((s) => s.id);
}

/** Ligne de crédits à afficher en pied de diapositive. */
export function creditLine(credits: Credits): string {
  const parts: string[] = [];
  const text = credits.lyricists.join(", ");
  const music = credits.composers.join(", ");
  if (text && music && text === music) parts.push(`Paroles et musique : ${text}`);
  else {
    if (text) parts.push(`Paroles : ${text}`);
    if (music) parts.push(`Musique : ${music}`);
  }
  if (credits.copyright) parts.push(credits.copyright);
  else if (credits.publisher) parts.push(`© ${credits.publisher}`);
  if (credits.secli) parts.push(`SECLI ${credits.secli}`);
  if (credits.ccli) parts.push(`CCLI ${credits.ccli}`);
  return parts.join(" · ");
}
