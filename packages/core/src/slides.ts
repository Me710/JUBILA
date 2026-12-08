/**
 * Transforme un chant en suite de diapositives prêtes à projeter,
 * en suivant l'ordre de présentation.
 */

import { creditLine, effectiveOrder, sectionLabel, type Song } from "./model.js";

export interface Slide {
  /** Index global dans le chant, à partir de 0. */
  index: number;
  sectionId: string;
  /** Libellé lisible de la section, ex. « Refrain ». */
  label: string;
  lines: string[];
  /** Crédits à afficher en pied de diapositive. */
  credits: string;
}

export interface SlideOptions {
  /** Nombre maximal de lignes par diapositive ; au-delà, la diapositive est coupée. */
  maxLines?: number;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function buildSlides(song: Song, options: SlideOptions = {}): Slide[] {
  const maxLines = Math.max(1, options.maxLines ?? 6);
  const byId = new Map(song.sections.map((s) => [s.id, s]));
  const credits = creditLine(song.credits);
  const slides: Slide[] = [];
  for (const id of effectiveOrder(song)) {
    const section = byId.get(id);
    if (!section) continue;
    const pages = section.slides.flatMap((slide) => chunk(slide, maxLines));
    // Un chant d'un seul tenant (Gloria, Salve Regina…) n'a pas de « couplet » : on numérote les parties.
    const base = song.sections.length === 1 ? "" : sectionLabel(section);
    pages.forEach((lines, i) => {
      const part = `${i + 1}/${pages.length}`;
      // « Couplet 1 (1/2) » quand une section tient sur plusieurs diapositives.
      const label = base ? (pages.length > 1 ? `${base} (${part})` : base) : pages.length > 1 ? part : "Texte";
      slides.push({ index: slides.length, sectionId: id, label, lines, credits });
    });
  }
  return slides;
}
