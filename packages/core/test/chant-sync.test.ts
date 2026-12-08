import { describe, expect, it } from "vitest";
import { ChantFormatError, parseChant, validateChant } from "../src/catalog/chant.js";
import { planSync, type PublishedCatalog } from "../src/catalog/sync.js";

const chant = (id: string, line = "Gloire à toi, Seigneur", extra = "") => `---
id: ${id}
title: Chant ${id}
lyricists: Anonyme ; Autre auteur
source: Test
license: domaine-public
moments: louange ; envoi
order: C V1 C
${extra}---
[C]
${line}
[V1]
Premier couplet
||
Suite du couplet
`;

const catalog = (...songs: [string, string, string][]): PublishedCatalog => ({
  format: 1,
  name: "jubila",
  version: "test",
  count: songs.length,
  songs: songs.map(([id, hash, text]) => ({ id, hash, text })),
});

describe("format .chant", () => {
  it("lit l'en-tête, les listes et les paroles", () => {
    const song = parseChant(chant("a"), { hash: "h1" });
    expect(song.credits.lyricists).toEqual(["Anonyme", "Autre auteur"]);
    expect(song.credits.publicDomain).toBe(true);
    expect(song.moments).toEqual(["louange", "envoi"]);
    expect(song.order).toEqual(["C", "V1", "C"]);
    expect(song.sections.find((s) => s.id === "V1")?.slides).toHaveLength(2);
    expect(song.origin).toEqual({ catalog: "jubila", hash: "h1" });
  });

  it("signale clairement chaque problème", () => {
    const bad = chant("Mauvais id", "x", "license2: x\n").replace("license: domaine-public", "license: tous-droits");
    expect(validateChant(bad)).toEqual(["En-tête : clé inconnue « license2 »."]);
    const problems = validateChant(chant("Mauvais id").replace("license: domaine-public", "license: tous-droits"), "autre");
    expect(problems.some((p) => p.includes("minuscules"))).toBe(true);
    expect(problems.some((p) => p.includes("nom du fichier"))).toBe(true);
    expect(problems.some((p) => p.includes("Licence"))).toBe(true);
    expect(validateChant(chant("a").replace("order: C V1 C", "order: C V2"))).toEqual([
      "L'ordre cite « V2 », qui n'existe pas dans les paroles.",
      "La section « V1 » n'apparaît pas dans l'ordre.",
    ]);
    expect(() => parseChant("sans en-tête")).toThrow(ChantFormatError);
  });

  it("exige un copyright hors domaine public", () => {
    const cc = chant("a").replace("license: domaine-public", "license: cc-by-sa");
    expect(validateChant(cc)).toEqual(["Un texte qui n'est pas dans le domaine public doit indiquer son « copyright »."]);
    const ok = parseChant(cc.replace("---\n[C]", "copyright: © 2026 Communauté X, CC BY-SA 4.0\n---\n[C]"));
    expect(ok.credits.publicDomain).toBeUndefined();
    expect(ok.credits.copyright).toContain("CC BY-SA");
  });
});

describe("synchronisation du catalogue", () => {
  const a1 = parseChant(chant("a"), { hash: "h1" });

  it("ajoute, met à jour et laisse intact ce qui n'a pas changé", () => {
    const plan = planSync([a1], catalog(["a", "h2", chant("a", "Nouveau refrain")], ["b", "hb", chant("b")]));
    expect(plan.added.map((s) => s.id)).toEqual(["b"]);
    expect(plan.updated).toHaveLength(1);
    expect(plan.updated[0]!.origin?.hash).toBe("h2");
    expect(plan.updated[0]!.revision).toBe(2);
    expect(planSync([a1], catalog(["a", "h1", chant("a")])).unchanged).toBe(1);
  });

  it("n'écrase jamais un chant modifié par la paroisse", () => {
    const edited = { ...a1, origin: undefined, revision: 5 };
    const plan = planSync([edited], catalog(["a", "h2", chant("a", "Nouveau refrain")]));
    expect(plan.updated).toEqual([]);
    expect(plan.keptLocal).toEqual(["a"]);
  });

  it("ne fait pas revenir un chant supprimé, et isole une entrée invalide", () => {
    const plan = planSync([], catalog(["a", "h1", chant("a")], ["b", "hb", "pas un chant"], ["c", "hc", chant("autre")]), ["a"]);
    expect(plan.added).toEqual([]);
    expect(plan.invalid).toEqual(["b", "c"]);
  });
});
