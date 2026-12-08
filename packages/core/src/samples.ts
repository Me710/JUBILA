/**
 * Chants du domaine public pour la démonstration et les tests.
 * Aucun chant protégé (Emmanuel ou autre) n'est livré avec l'application :
 * chaque paroisse importe ses propres chants sous sa licence.
 */

import type { Song } from "./model.js";

export const SAMPLE_SONGS: Song[] = [
  {
    id: "il-est-ne-le-divin-enfant",
    title: "Il est né le divin Enfant",
    aka: [],
    credits: { lyricists: ["Traditionnel"], composers: ["Traditionnel"], publicDomain: true },
    key: "G",
    language: "fr",
    themes: ["Noël"],
    moments: ["entree", "envoi"],
    sections: [
      {
        id: "C",
        kind: "chorus",
        slides: [
          [
            "Il est né le divin Enfant,",
            "Jouez hautbois, résonnez musettes !",
            "Il est né le divin Enfant,",
            "Chantons tous son avènement !",
          ],
        ],
      },
      {
        id: "V1",
        kind: "verse",
        number: 1,
        slides: [
          [
            "Depuis plus de quatre mille ans,",
            "Nous le promettaient les prophètes ;",
            "Depuis plus de quatre mille ans,",
            "Nous attendions cet heureux temps.",
          ],
        ],
      },
      {
        id: "V2",
        kind: "verse",
        number: 2,
        slides: [
          [
            "Ah ! qu'il est beau, qu'il est charmant !",
            "Ah ! que ses grâces sont parfaites !",
            "Ah ! qu'il est beau, qu'il est charmant !",
            "Qu'il est doux ce divin Enfant !",
          ],
        ],
      },
    ],
    order: ["C", "V1", "C", "V2", "C"],
    revision: 1,
  },
  {
    id: "adeste-fideles",
    title: "Adeste fideles",
    aka: ["Venite adoremus"],
    credits: { lyricists: ["Traditionnel"], composers: ["John Francis Wade"], publicDomain: true },
    key: "G",
    language: "la",
    themes: ["Noël"],
    moments: ["entree"],
    sections: [
      {
        id: "V1",
        kind: "verse",
        number: 1,
        slides: [
          ["Adeste fideles, laeti triumphantes,", "Venite, venite in Bethlehem."],
          ["Natum videte Regem angelorum."],
        ],
      },
      {
        id: "C",
        kind: "chorus",
        slides: [["Venite adoremus, venite adoremus,", "Venite adoremus Dominum."]],
      },
    ],
    order: ["V1", "C"],
    revision: 1,
  },
];
