import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateChant } from "../src/catalog/chant.js";
import { PUBLIC_DOMAIN_CATALOG } from "../src/catalog/public-domain.js";
import { searchSongs } from "../src/search.js";
import { buildSlides } from "../src/slides.js";

describe("catalogue du domaine public", () => {
  it("a des identifiants uniques", () => {
    const ids = PUBLIC_DOMAIN_CATALOG.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(PUBLIC_DOMAIN_CATALOG.map((s) => [s.title, s] as const))("%s est complet et cohérent", (_, song) => {
    expect(song.credits.license).toBeTruthy();
    if (song.credits.license !== "domaine-public") expect(song.credits.copyright).toBeTruthy();
    expect(song.origin?.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(song.credits.source).toBeTruthy();
    expect(song.credits.lyricists.length).toBeGreaterThan(0);
    expect(song.moments.length).toBeGreaterThan(0);
    const ids = new Set(song.sections.map((s) => s.id));
    // Chaque élément de l'ordre désigne une section existante, et chaque section est utilisée.
    expect(song.order.every((id) => ids.has(id))).toBe(true);
    expect([...ids].every((id) => song.order.includes(id))).toBe(true);
    const slides = buildSlides(song);
    expect(slides.length).toBeGreaterThan(0);
    expect(slides.every((s) => s.lines.length > 0 && s.lines.length <= 6)).toBe(true);
  });

  it("se trouve par une bribe de paroles", () => {
    expect(searchSongs(PUBLIC_DOMAIN_CATALOG, "echo de nos montagnes")[0]?.song.id).toBe("les-anges-dans-nos-campagnes");
    expect(searchSongs(PUBLIC_DOMAIN_CATALOG, "peuple a genoux")[0]?.song.id).toBe("minuit-chretiens");
    expect(searchSongs(PUBLIC_DOMAIN_CATALOG, "mentes tuorum")[0]?.song.id).toBe("veni-creator-spiritus");
  });
});

describe("libellés d'un chant d'un seul tenant", () => {
  it("numérote les parties au lieu de parler de couplet", () => {
    const gloria = PUBLIC_DOMAIN_CATALOG.find((s) => s.id === "gloria-latin")!;
    expect(buildSlides(gloria).map((s) => s.label)).toEqual(["1/5", "2/5", "3/5", "4/5", "5/5"]);
  });
});

const CATALOG_DIR = join(import.meta.dirname, "../catalog");
const files = readdirSync(CATALOG_DIR).filter((f) => f.endsWith(".chant"));

describe("fichiers .chant du catalogue", () => {
  it.each(files)("%s est valide", (file) => {
    expect(validateChant(readFileSync(join(CATALOG_DIR, file), "utf8"), file.replace(/\.chant$/, ""))).toEqual([]);
  });

  it("le module généré est à jour", () => {
    expect(() =>
      execFileSync(process.execPath, [join(import.meta.dirname, "../scripts/build-catalog.mjs"), "--check"], { stdio: "pipe" }),
    ).not.toThrow();
    expect(PUBLIC_DOMAIN_CATALOG.length).toBe(files.length);
  });
});
