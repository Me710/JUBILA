import { describe, expect, it } from "vitest";
import { creditLine } from "../src/model.js";
import { SAMPLE_SONGS } from "../src/samples.js";
import { normalize, searchSongs, similarity } from "../src/search.js";
import { buildSlides } from "../src/slides.js";

const ilEstNe = SAMPLE_SONGS[0]!;

describe("buildSlides", () => {
  it("suit l'ordre de présentation, refrain répété", () => {
    const labels = buildSlides(ilEstNe).map((s) => s.label);
    expect(labels).toEqual(["Refrain", "Couplet 1", "Refrain", "Couplet 2", "Refrain"]);
  });

  it("coupe les diapositives trop longues", () => {
    const slides = buildSlides(ilEstNe, { maxLines: 2 });
    expect(slides).toHaveLength(10);
    expect(slides.every((s) => s.lines.length <= 2)).toBe(true);
    expect(slides.map((s) => s.index)).toEqual([...Array(10).keys()]);
  });

  it("ajoute les crédits sur chaque diapositive", () => {
    expect(buildSlides(ilEstNe)[0]!.credits).toBe("Paroles et musique : Traditionnel");
  });
});

describe("creditLine", () => {
  it("compose auteur, compositeur, éditeur et cote", () => {
    expect(
      creditLine({ lyricists: ["A"], composers: ["B"], publisher: "Éditeur", secli: "X 1-2" }),
    ).toBe("Paroles : A · Musique : B · © Éditeur · SECLI X 1-2");
  });
});

describe("recherche", () => {
  it("normalise accents, casse, apostrophes et ligatures", () => {
    expect(normalize("Ô Cœur de Jésus, qu’il est BEAU !")).toBe("o coeur de jesus qu il est beau");
  });

  it("trouve un chant par une bribe de paroles sans accents", () => {
    const [hit] = searchSongs(SAMPLE_SONGS, "resonnez musettes");
    expect(hit?.song.id).toBe("il-est-ne-le-divin-enfant");
    expect(hit?.matchedLine).toBe("Jouez hautbois, résonnez musettes !");
  });

  it("tolère une faute de frappe", () => {
    expect(similarity("adeste fidelis", "Adeste fideles")).toBeGreaterThan(0.6);
    expect(searchSongs(SAMPLE_SONGS, "adeste fidelis")[0]?.song.id).toBe("adeste-fideles");
  });

  it("cherche aussi dans les autres titres", () => {
    expect(searchSongs(SAMPLE_SONGS, "venite adoremus")[0]?.song.id).toBe("adeste-fideles");
  });

  it("ne renvoie rien pour une requête vide ou hors sujet", () => {
    expect(searchSongs(SAMPLE_SONGS, "  ")).toEqual([]);
    expect(searchSongs(SAMPLE_SONGS, "xylophone quantique")).toEqual([]);
  });
});

describe("libellés des diapositives", () => {
  it("numérote les parties d'une section longue", () => {
    const labels = buildSlides(SAMPLE_SONGS[1]!).map((s) => s.label);
    expect(labels).toEqual(["Couplet 1 (1/2)", "Couplet 1 (2/2)", "Refrain"]);
  });
});
