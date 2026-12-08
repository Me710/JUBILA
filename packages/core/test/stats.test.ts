import { describe, expect, it } from "vitest";
import { type PlayRecord, shouldRecord, statsCsv, summarize } from "../src/stats.js";

const day = 86_400_000;
const p = (songId: string, at: number, extra: Partial<PlayRecord> = {}): PlayRecord => ({ songId, title: songId.toUpperCase(), at, ...extra });

describe("statistiques de projection", () => {
  const plays = [
    p("a", 1 * day, { eventId: "e1", parish: "Saint-Jean" }),
    p("b", 1 * day + 1000, { eventId: "e1", parish: "Saint-Jean" }),
    p("a", 8 * day, { eventId: "e2", parish: "Saint-Jean" }),
    p("a", 9 * day, { eventId: "e3", parish: "Notre-Dame" }),
    p("c", 40 * day, { eventId: "e4", parish: "Saint-Jean" }),
  ];

  it("classe les chants les plus chantés", () => {
    const s = summarize(plays);
    expect(s.top.map((t) => [t.songId, t.count])).toEqual([["a", 3], ["c", 1], ["b", 1]]);
    expect(s).toMatchObject({ plays: 5, songs: 3, events: 4 });
  });

  it("filtre par période et par paroisse", () => {
    expect(summarize(plays, { from: 0, to: 30 * day, parish: "Saint-Jean" }).top.map((t) => [t.songId, t.count])).toEqual([["a", 2], ["b", 1]]);
  });

  it("ne compte pas deux fois une reprise immédiate", () => {
    expect(shouldRecord([p("a", 0)], p("a", 60_000))).toBe(false);
    expect(shouldRecord([p("a", 0)], p("a", 20 * 60_000))).toBe(true);
    expect(shouldRecord([p("a", 0), p("b", 1000)], p("a", 2000))).toBe(false);
  });

  it("exporte en CSV", () => {
    expect(statsCsv(summarize([p("x", 0, { title: 'Chant "dit"; long' })]).top)).toBe('Rang;Chant;Projections;Dernière fois\n1;"Chant ""dit""; long";1;1970-01-01');
  });
});
