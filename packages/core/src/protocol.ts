/**
 * Protocole temps réel entre la régie, l'écran de projection et les télécommandes.
 * Messages JSON sur WebSocket ; miroir exact de `crates/engine/src/protocol.rs`.
 * Le moteur de la régie est l'unique source de vérité : les clients envoient des
 * commandes et reçoivent l'état complet en retour.
 */

export interface SlideData {
  label: string;
  lines: string[];
  credits: string;
}

export interface PlanItem {
  title: string;
  slides: SlideData[];
}

export interface Cursor {
  item: number;
  slide: number;
}

export type Command =
  | { type: "hello"; pin: string; name?: string }
  | { type: "next" }
  | { type: "previous" }
  | { type: "goto"; item: number; slide: number }
  | { type: "black"; on: boolean }
  | { type: "loadPlan"; items: PlanItem[] }
  | { type: "setTheme"; id: ThemeId; scale: number };

/** Thèmes de projection disponibles. */
export const THEMES = [
  { id: "classique", label: "Classique (noir)" },
  { id: "vitrail", label: "Vitrail" },
  { id: "aube", label: "Aube (clair)" },
  { id: "contraste", label: "Contraste élevé" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export interface Theme {
  id: ThemeId;
  /** Échelle du texte, de 0.5 à 2 (1 = normal). */
  scale: number;
}

export interface ItemSummary {
  title: string;
  labels: string[];
}

export interface Snapshot {
  /** Incrémenté à chaque changement d'état, pour ignorer les messages périmés. */
  version: number;
  items: ItemSummary[];
  cursor: Cursor | null;
  black: boolean;
  theme: Theme;
  current: SlideData | null;
  next: SlideData | null;
}

export type ServerEvent =
  | { type: "state"; snapshot: Snapshot }
  | { type: "error"; message: string };
