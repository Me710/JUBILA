#!/usr/bin/env node
/**
 * Assemble le catalogue libre à partir des fichiers `catalog/*.chant`.
 *
 *   node scripts/build-catalog.mjs              régénère src/catalog/sources.generated.ts
 *   node scripts/build-catalog.mjs --check      échoue si ce fichier n'est pas à jour (CI)
 *   node scripts/build-catalog.mjs --json FILE  écrit aussi le catalogue publié en ligne
 *
 * Le contenu est validé par les tests (`test/catalog.test.ts`) ; ce script ne
 * fait que lire, empreindre et assembler, sans dépendance.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const catalogDir = join(root, "catalog");
const generated = join(root, "src/catalog/sources.generated.ts");
const sha = (text) => createHash("sha256").update(text).digest("hex");

export function buildCatalog() {
  const songs = readdirSync(catalogDir)
    .filter((f) => f.endsWith(".chant"))
    .sort()
    .map((file) => {
      const text = readFileSync(join(catalogDir, file), "utf8").replace(/\r\n?/g, "\n");
      return { id: file.slice(0, -".chant".length), hash: sha(text).slice(0, 16), text };
    });
  const version = sha(songs.map((s) => `${s.id}:${s.hash}`).join("\n")).slice(0, 12);
  return { format: 1, name: "jubila", version, count: songs.length, songs };
}

function moduleSource(catalog) {
  const entries = catalog.songs
    .map((s) => `  { id: ${JSON.stringify(s.id)}, hash: ${JSON.stringify(s.hash)}, text: ${JSON.stringify(s.text)} },`)
    .join("\n");
  return `// Fichier généré par scripts/build-catalog.mjs à partir de catalog/*.chant : ne pas modifier.
// Pour ajouter ou corriger un chant, voir CONTRIBUER.md.

export const CATALOG_VERSION = ${JSON.stringify(catalog.version)};

export const CATALOG_SOURCES: readonly { id: string; hash: string; text: string }[] = [
${entries}
];
`;
}

const args = process.argv.slice(2);
const catalog = buildCatalog();
const source = moduleSource(catalog);

if (args.includes("--check")) {
  let current = "";
  try {
    // Windows (core.autocrlf) extrait le fichier en CRLF : on compare en LF.
    current = readFileSync(generated, "utf8").replace(/\r\n?/g, "\n");
  } catch {}
  if (current !== source) {
    console.error("sources.generated.ts n'est pas à jour : lancez « pnpm --filter @jubila/core catalog ».");
    process.exit(1);
  }
  console.log(`Catalogue à jour : ${catalog.count} chants, version ${catalog.version}.`);
} else {
  writeFileSync(generated, source);
  console.log(`Catalogue : ${catalog.count} chants, version ${catalog.version}.`);
}

const jsonAt = args.indexOf("--json");
if (jsonAt >= 0) {
  const out = resolve(process.cwd(), args[jsonAt + 1] ?? "catalog.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(catalog));
  console.log(`Catalogue publié : ${out}`);
}
