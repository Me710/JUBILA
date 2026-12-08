/**
 * Événements (messes, veillées, mariages…) : chacun garde sa playlist, ce qui
 * donne l'historique des célébrations et permet de réutiliser un plan.
 * Stockage local à l'appareil, comme le plan en cours.
 */

import type { LiturgicalMoment, PlayRecord } from "@jubila/core";
import { shouldRecord } from "@jubila/core";

export interface PlanEntry {
  key: string;
  songId: string;
  moment: LiturgicalMoment | "";
}

export interface ParishEvent {
  id: string;
  name: string;
  /** Date de la célébration, AAAA-MM-JJ. */
  date: string;
  plan: PlanEntry[];
  updatedAt: number;
}

const EVENTS = "jubila.events";
const PLAYS = "jubila.plays";
const PARISH = "jubila.parish";
const MAX_PLAYS = 50_000;

const read = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

export const today = () => new Date().toLocaleDateString("sv-SE");

export function loadEvents(): ParishEvent[] {
  return read<ParishEvent[]>(EVENTS, []).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
}

export function saveEvents(events: ParishEvent[]) {
  localStorage.setItem(EVENTS, JSON.stringify(events));
}

export function newEvent(name: string, date: string, plan: PlanEntry[] = []): ParishEvent {
  return {
    id: crypto.randomUUID(),
    name: name.trim() || "Célébration",
    date,
    plan: plan.map((e) => ({ ...e, key: crypto.randomUUID() })),
    updatedAt: Date.now(),
  };
}

export function formatDate(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString("fr-CA", { weekday: "short", day: "numeric", month: "long", year: "numeric" });
}

// ——— Statistiques ———

export function loadPlays(): PlayRecord[] {
  return read<PlayRecord[]>(PLAYS, []);
}

export function parishName(): string {
  return localStorage.getItem(PARISH) ?? "";
}

export function setParishName(name: string) {
  localStorage.setItem(PARISH, name.trim());
}

/** Note qu'un chant vient d'être projeté (sauf reprise immédiate). */
export function recordPlay(play: Omit<PlayRecord, "at" | "parish">): boolean {
  const plays = loadPlays();
  const parish = parishName();
  const next: PlayRecord = { ...play, at: Date.now(), ...(parish && { parish }) };
  if (!shouldRecord(plays, next)) return false;
  plays.push(next);
  localStorage.setItem(PLAYS, JSON.stringify(plays.slice(-MAX_PLAYS)));
  return true;
}
