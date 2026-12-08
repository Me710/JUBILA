import { describe, expect, it } from "vitest";
import { lrclibSearchUrl, songFromLrclib, songFromText, structureLyrics } from "../src/lookup.js";
import { buildSlides } from "../src/slides.js";

describe("paroles collées", () => {
  it("reconnaît le refrain répété et numérote les couplets", () => {
    const { sections, order } = structureLyrics(`Refrain chanté
deux fois

Premier couplet
suite

Refrain chanté
deux fois

Deuxième couplet`);
    expect(sections.map((s) => s.id)).toEqual(["C", "V1", "V2"]);
    expect(order).toEqual(["C", "V1", "C", "V2"]);
  });

  it("suit les étiquettes « Refrain » / « Couplet » et ignore les crochets", () => {
    const { sections, order } = structureLyrics(`[Intro]
Couplet 1 :
Ligne a
R.
Ligne refrain
Couplet 2
Ligne b`);
    expect(sections.find((s) => s.id === "C")?.slides[0]).toEqual(["Ligne refrain"]);
    expect(order).toEqual(["V1", "C", "V2"]);
  });

  it("donne un chant projetable, sans origine de catalogue", () => {
    const song = songFromText({ title: "Mon Chant", text: "Ligne a\nLigne b\n\nLigne c" });
    expect(song.id).toBe("mon-chant");
    expect(song.origin).toBeUndefined();
    expect(buildSlides(song).length).toBe(2);
  });
});

describe("LRCLIB", () => {
  it("construit l'URL de recherche", () => {
    expect(lrclibSearchUrl(" il est vivant ")).toBe("https://lrclib.net/api/search?q=il%20est%20vivant");
  });

  it("retombe sur les paroles minutées et garde la source", () => {
    const song = songFromLrclib({
      id: 42,
      trackName: "Titre",
      artistName: "Chorale",
      albumName: "Album",
      plainLyrics: null,
      syncedLyrics: "[00:01.20] Ligne un\n[00:03.00] Ligne deux\n[00:05.00]\n[00:06.10] Ligne trois",
    });
    expect(song.sections.map((s) => s.slides[0])).toEqual([["Ligne un", "Ligne deux"], ["Ligne trois"]]);
    expect(song.credits.source).toBe("LRCLIB n° 42 — Chorale (Album)");
    // L'interprète n'est pas forcément l'auteur : il reste dans la source.
    expect(song.credits.lyricists).toEqual([]);
  });
});
