import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OpenSongParseError, parseOpenSong, parseOpenSongLyrics, toOpenSong } from "../src/opensong.js";
import { buildSlides } from "../src/slides.js";

const fixture = readFileSync(new URL("./fixtures/multi-couplets.xml", import.meta.url), "utf8");

describe("parseOpenSong", () => {
  const song = parseOpenSong(fixture);

  it("lit les métadonnées", () => {
    expect(song.title).toBe("Il est né le divin Enfant");
    expect(song.id).toBe("il-est-ne-le-divin-enfant");
    expect(song.key).toBe("G");
    expect(song.themes).toEqual(["Noël", "Avent"]);
    expect(song.credits.copyright).toBe("Domaine public");
    expect(song.credits.lyricists).toEqual(["Traditionnel"]);
  });

  it("ignore les accords et conserve les commentaires comme notes", () => {
    const verse = song.sections.find((s) => s.id === "V1");
    expect(verse?.slides.flat().join(" ")).not.toMatch(/\bD\b/);
    const notes = song.sections.flatMap((s) => s.notes ?? []);
    expect(notes).toContain("Couplets en solo, chorale sur le refrain");
  });

  it("respecte || (diapositive) et | (ligne), et retire les soulignés", () => {
    const chorus = song.sections.find((s) => s.id === "C")!;
    expect(chorus.slides).toEqual([
      ["Il est né le divin Enfant,", "Jouez hautbois, résonnez musettes !"],
      ["Il est né le divin Enfant,", "Chantons tous son avènement !"],
    ]);
  });

  it("répartit les lignes numérotées en couplets V1, V2", () => {
    expect(song.sections.map((s) => s.id)).toEqual(["C", "V1", "V2"]);
    expect(song.sections.find((s) => s.id === "V2")?.number).toBe(2);
  });

  it("développe `V` de l'ordre de présentation en V1 V2", () => {
    expect(song.order).toEqual(["C", "V1", "V2", "C"]);
  });

  it("refuse un fichier qui n'est pas un chant", () => {
    expect(() => parseOpenSong("<set><slide_groups/></set>")).toThrow(OpenSongParseError);
    expect(() => parseOpenSong("<song><lyrics> a</lyrics></song>")).toThrow(/titre/);
  });
});

describe("parseOpenSongLyrics", () => {
  it("crée une section par défaut quand il n'y a pas d'en-tête", () => {
    expect(parseOpenSongLyrics(" Alléluia\n Alléluia")).toEqual([
      { id: "V", kind: "verse", slides: [["Alléluia", "Alléluia"]] },
    ]);
  });

  it("garde les en-têtes personnalisés", () => {
    const [section] = parseOpenSongLyrics("[Intro chorale]\n Ah");
    expect(section).toMatchObject({ id: "Intro chorale", kind: "other" });
  });
});

describe("toOpenSong", () => {
  it("fait l'aller-retour sans perte de paroles ni d'ordre", () => {
    const song = parseOpenSong(fixture);
    const again = parseOpenSong(toOpenSong(song));
    expect(again.sections).toEqual(song.sections);
    expect(again.order).toEqual(song.order);
    expect(buildSlides(again)).toEqual(buildSlides(song));
  });
});
