import { describe, expect, it } from "vitest";
import { PUBLIC_DOMAIN_CATALOG } from "../src/catalog/public-domain.js";
import { parsePlainLyrics, sectionsToLyrics, slugify } from "../src/opensong.js";

describe("texte éditable des paroles", () => {
  it("fait l'aller-retour sur tout le catalogue", () => {
    for (const song of PUBLIC_DOMAIN_CATALOG) {
      expect(parsePlainLyrics(sectionsToLyrics(song.sections))).toEqual(song.sections);
    }
  });

  it("garde un chiffre en début de ligne comme du texte", () => {
    const [chorus] = parsePlainLyrics("[C]\n3 fois saint est le Seigneur");
    expect(chorus).toMatchObject({ id: "C", slides: [["3 fois saint est le Seigneur"]] });
  });

  it("accepte des lignes sans espace initiale et des notes", () => {
    const [verse] = parsePlainLyrics("[V1]\n;doucement\nPremière ligne\n||\nSeconde");
    expect(verse).toEqual({ id: "V1", kind: "verse", number: 1, slides: [["Première ligne"], ["Seconde"]], notes: ["doucement"] });
  });
});

describe("slugify", () => {
  it("produit un identifiant stable et lisible", () => {
    expect(slugify("Ô Cœur de Jésus, qu'il est beau !")).toBe("o-coeur-de-jesus-qu-il-est-beau");
  });
});
