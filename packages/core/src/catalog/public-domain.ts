/**
 * Catalogue libre intégré à l'application : chants et prières dont le texte
 * est dans le domaine public (ou sous licence libre), un fichier `.chant` par
 * chant dans `packages/core/catalog/`.
 *
 * Le même contenu est publié en ligne (`catalog.json`) ; l'application s'y
 * synchronise régulièrement (voir `sync.ts`). Seul le texte est concerné : une
 * harmonisation ou un enregistrement récent peut rester protégé.
 */

import type { Song } from "../model.js";
import { parseChant } from "./chant.js";
import { CATALOG_SOURCES, CATALOG_VERSION } from "./sources.generated.js";

export { CATALOG_VERSION };

export const PUBLIC_DOMAIN_CATALOG: Song[] = CATALOG_SOURCES.map((s) => parseChant(s.text, { hash: s.hash }));
