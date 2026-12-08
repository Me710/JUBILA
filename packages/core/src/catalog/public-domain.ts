/**
 * Catalogue libre : chants et prières dont le texte est dans le domaine public
 * (textes liturgiques latins, cantiques traditionnels, auteurs morts avant 1955).
 *
 * Les paroles sont écrites dans la syntaxe OpenSong (`[V1]`, `[C]`, `||`) et
 * converties par le même analyseur que l'import, ce qui garde une seule source
 * de vérité. Seul le texte est concerné : une harmonisation ou un enregistrement
 * récent peut rester protégé.
 *
 * Statut : transcription des versions traditionnelles, à relire sur une édition
 * de référence avant publication (voir `source`).
 */

import type { Credits, LiturgicalMoment, Song } from "../model.js";
import { parseOpenSongLyrics } from "../opensong.js";

interface Entry {
  id: string;
  title: string;
  aka?: string[];
  language: "fr" | "la";
  lyricists: string[];
  composers?: string[];
  source: string;
  themes: string[];
  moments: LiturgicalMoment[];
  key?: string;
  order: string;
  lyrics: string;
}

/** Préfixe d'une espace chaque ligne de paroles, comme l'exige la syntaxe OpenSong. */
function toOpenSyntax(text: string): string {
  return text
    .trim()
    .split("\n")
    .map((line) => line.trim())
    .map((line) => (line === "" || line.startsWith("[") || line === "||" ? line : ` ${line}`))
    .join("\n");
}

function build(entry: Entry): Song {
  const credits: Credits = {
    lyricists: entry.lyricists,
    composers: entry.composers ?? [],
    publicDomain: true,
    source: entry.source,
  };
  return {
    id: entry.id,
    title: entry.title,
    aka: entry.aka ?? [],
    credits,
    ...(entry.key && { key: entry.key }),
    language: entry.language,
    themes: entry.themes,
    moments: entry.moments,
    sections: parseOpenSongLyrics(toOpenSyntax(entry.lyrics)),
    order: entry.order.split(/\s+/),
    revision: 1,
  };
}

const ENTRIES: Entry[] = [
  // ——— Cantiques français traditionnels ———
  {
    id: "il-est-ne-le-divin-enfant",
    title: "Il est né le divin Enfant",
    language: "fr",
    lyricists: ["Traditionnel"],
    composers: ["Air populaire"],
    source: "Noël traditionnel, publié en 1862 (R. Grosjean, Airs des Noëls lorrains)",
    themes: ["Noël"],
    moments: ["entree", "envoi"],
    key: "G",
    order: "C V1 C V2 C V3 C",
    lyrics: `
[C]
Il est né le divin Enfant,
Jouez hautbois, résonnez musettes !
Il est né le divin Enfant,
Chantons tous son avènement !
[V1]
Depuis plus de quatre mille ans,
Nous le promettaient les prophètes ;
Depuis plus de quatre mille ans,
Nous attendions cet heureux temps.
[V2]
Ah ! qu'il est beau, qu'il est charmant !
Ah ! que ses grâces sont parfaites !
Ah ! qu'il est beau, qu'il est charmant !
Qu'il est doux ce divin Enfant !
[V3]
Une étable est son logement,
Un peu de paille est sa couchette ;
Une étable est son logement,
Pour un Dieu quel abaissement !`,
  },
  {
    id: "les-anges-dans-nos-campagnes",
    title: "Les anges dans nos campagnes",
    aka: ["Gloria in excelsis Deo"],
    language: "fr",
    lyricists: ["Traditionnel"],
    composers: ["Air populaire"],
    source: "Cantique traditionnel du XVIIIe siècle ; recueils de 1846, 1862 et 1868 (Wikisource)",
    themes: ["Noël"],
    moments: ["entree", "gloria", "envoi"],
    key: "F",
    order: "V1 C V2 C V3 C V4 C",
    lyrics: `
[V1]
Les anges dans nos campagnes
Ont entonné l'hymne des cieux,
Et l'écho de nos montagnes
Redit ce chant mélodieux.
[C]
Gloria in excelsis Deo !
Gloria in excelsis Deo !
[V2]
Bergers, pour qui cette fête ?
Quel est l'objet de tous ces chants ?
Quel vainqueur, quelle conquête
Mérite ces cris triomphants ?
[V3]
Ils annoncent la naissance
Du libérateur d'Israël,
Et pleins de reconnaissance
Chantent en ce jour solennel.
[V4]
Cherchons tous l'heureux village
Qui l'a vu naître sous ses toits ;
Offrons-lui le tendre hommage
Et de nos cœurs et de nos voix.`,
  },
  {
    id: "minuit-chretiens",
    title: "Minuit, chrétiens",
    aka: ["Cantique de Noël"],
    language: "fr",
    lyricists: ["Placide Cappeau (1808-1877)"],
    composers: ["Adolphe Adam (1803-1856)"],
    source: "Placide Cappeau, 1843 ; musique d'Adolphe Adam, 1847",
    themes: ["Noël"],
    moments: ["entree", "action-de-graces"],
    key: "C",
    order: "V1 V2 V3",
    lyrics: `
[V1]
Minuit, chrétiens, c'est l'heure solennelle
Où l'Homme-Dieu descendit jusqu'à nous
Pour effacer la tache originelle
Et de son Père arrêter le courroux.
||
Le monde entier tressaille d'espérance
En cette nuit qui lui donne un Sauveur.
Peuple, à genoux, attends ta délivrance !
Noël ! Noël ! Voici le Rédempteur !
[V2]
De notre foi que la lumière ardente
Nous guide tous au berceau de l'Enfant,
Comme autrefois une étoile brillante
Y conduisit les chefs de l'Orient.
||
Le Roi des rois naît dans une humble crèche ;
Puissants du jour, fiers de votre grandeur,
À votre orgueil c'est de là qu'un Dieu prêche :
Courbez vos fronts devant le Rédempteur !
[V3]
Le Rédempteur a brisé toute entrave,
La terre est libre et le ciel est ouvert.
Il voit un frère où n'était qu'un esclave,
L'amour unit ceux qu'enchaînait le fer.
||
Qui lui dira notre reconnaissance ?
C'est pour nous tous qu'il naît, qu'il souffre et meurt.
Peuple, debout ! Chante ta délivrance !
Noël ! Noël ! Chantons le Rédempteur !`,
  },
  {
    id: "venez-divin-messie",
    title: "Venez, divin Messie",
    language: "fr",
    lyricists: ["Simon-Joseph Pellegrin (1663-1745)"],
    composers: ["Air de noël ancien"],
    source: "Abbé Pellegrin, Noëls nouveaux, début du XVIIIe siècle",
    themes: ["Avent"],
    moments: ["entree", "envoi"],
    order: "C V1 C V2 C",
    lyrics: `
[C]
Venez, divin Messie,
Sauver nos jours infortunés ;
Venez, source de vie,
Venez, venez, venez !
[V1]
Ah ! descendez, hâtez vos pas,
Sauvez les hommes du trépas,
Secourez-nous, ne tardez pas.
||
Dans une peine extrême
Gémissent nos cœurs affligés.
Venez, Bonté suprême,
Venez, venez, venez !
[V2]
Ah ! désarmez votre courroux,
Nous soupirons à vos genoux,
Seigneur, nous n'espérons qu'en vous.
||
Pour nous livrer la guerre,
Tous les enfers sont déchaînés ;
Descendez sur la terre,
Venez, venez, venez !`,
  },
  {
    id: "adeste-fideles",
    title: "Adeste fideles",
    aka: ["Venite adoremus"],
    language: "la",
    lyricists: ["Attribué à John Francis Wade (1711-1786)"],
    composers: ["John Francis Wade"],
    source: "Hymne latine du XVIIIe siècle",
    themes: ["Noël"],
    moments: ["entree"],
    key: "G",
    order: "V1 C",
    lyrics: `
[V1]
Adeste fideles, laeti triumphantes,
Venite, venite in Bethlehem.
||
Natum videte Regem angelorum.
[C]
Venite adoremus, venite adoremus,
Venite adoremus Dominum.`,
  },

  // ——— Ordinaire de la messe en latin ———
  {
    id: "kyrie-latin",
    title: "Kyrie eleison",
    language: "la",
    lyricists: ["Liturgie"],
    source: "Ordinaire de la messe (Missale Romanum)",
    themes: ["Ordinaire"],
    moments: ["penitentiel"],
    order: "V1 V2 V3",
    lyrics: `
[V1]
Kyrie, eleison.
Kyrie, eleison.
[V2]
Christe, eleison.
Christe, eleison.
[V3]
Kyrie, eleison.
Kyrie, eleison.`,
  },
  {
    id: "gloria-latin",
    title: "Gloria in excelsis Deo",
    language: "la",
    lyricists: ["Liturgie"],
    source: "Ordinaire de la messe (Missale Romanum)",
    themes: ["Ordinaire"],
    moments: ["gloria"],
    order: "V1",
    lyrics: `
[V1]
Gloria in excelsis Deo
et in terra pax hominibus bonae voluntatis.
Laudamus te, benedicimus te,
adoramus te, glorificamus te,
||
gratias agimus tibi propter magnam gloriam tuam,
Domine Deus, Rex caelestis,
Deus Pater omnipotens.
||
Domine Fili unigenite, Iesu Christe,
Domine Deus, Agnus Dei, Filius Patris,
qui tollis peccata mundi, miserere nobis ;
||
qui tollis peccata mundi, suscipe deprecationem nostram.
Qui sedes ad dexteram Patris, miserere nobis.
||
Quoniam tu solus Sanctus, tu solus Dominus,
tu solus Altissimus, Iesu Christe,
cum Sancto Spiritu : in gloria Dei Patris. Amen.`,
  },
  {
    id: "sanctus-latin",
    title: "Sanctus",
    language: "la",
    lyricists: ["Liturgie"],
    source: "Ordinaire de la messe (Missale Romanum)",
    themes: ["Ordinaire"],
    moments: ["sanctus"],
    order: "V1 V2",
    lyrics: `
[V1]
Sanctus, Sanctus, Sanctus
Dominus Deus Sabaoth.
Pleni sunt caeli et terra gloria tua.
Hosanna in excelsis.
[V2]
Benedictus qui venit in nomine Domini.
Hosanna in excelsis.`,
  },
  {
    id: "pater-noster",
    title: "Pater noster",
    language: "la",
    lyricists: ["Liturgie"],
    source: "Oraison dominicale (Missale Romanum)",
    themes: ["Ordinaire", "Prière"],
    moments: ["communion"],
    order: "V1",
    lyrics: `
[V1]
Pater noster, qui es in caelis,
sanctificetur nomen tuum.
Adveniat regnum tuum.
Fiat voluntas tua, sicut in caelo et in terra.
||
Panem nostrum quotidianum da nobis hodie,
et dimitte nobis debita nostra,
sicut et nos dimittimus debitoribus nostris.
Et ne nos inducas in tentationem,
sed libera nos a malo.`,
  },
  {
    id: "agnus-dei-latin",
    title: "Agnus Dei",
    language: "la",
    lyricists: ["Liturgie"],
    source: "Ordinaire de la messe (Missale Romanum)",
    themes: ["Ordinaire"],
    moments: ["agnus"],
    order: "V1 V1 V2",
    lyrics: `
[V1]
Agnus Dei, qui tollis peccata mundi :
miserere nobis.
[V2]
Agnus Dei, qui tollis peccata mundi :
dona nobis pacem.`,
  },

  // ——— Hymnes et antiennes ———
  {
    id: "veni-creator-spiritus",
    title: "Veni Creator Spiritus",
    language: "la",
    lyricists: ["Attribué à Raban Maur (IXe siècle)"],
    source: "Hymne grégorienne, Liber usualis",
    themes: ["Esprit Saint", "Pentecôte", "Confirmation"],
    moments: ["entree", "louange"],
    order: "V1 V2 V3 V4 V5 V6 V7",
    lyrics: `
[V1]
Veni, Creator Spiritus,
mentes tuorum visita,
imple superna gratia,
quae tu creasti pectora.
[V2]
Qui diceris Paraclitus,
altissimi donum Dei,
fons vivus, ignis, caritas,
et spiritalis unctio.
[V3]
Tu septiformis munere,
digitus paternae dexterae,
tu rite promissum Patris,
sermone ditans guttura.
[V4]
Accende lumen sensibus,
infunde amorem cordibus,
infirma nostri corporis
virtute firmans perpeti.
[V5]
Hostem repellas longius,
pacemque dones protinus ;
ductore sic te praevio
vitemus omne noxium.
[V6]
Per te sciamus da Patrem,
noscamus atque Filium,
teque utriusque Spiritum
credamus omni tempore.
[V7]
Deo Patri sit gloria,
et Filio, qui a mortuis
surrexit, ac Paraclito,
in saeculorum saecula. Amen.`,
  },
  {
    id: "tantum-ergo",
    title: "Tantum ergo",
    language: "la",
    lyricists: ["Thomas d'Aquin (1225-1274)"],
    source: "Deux dernières strophes du Pange lingua",
    themes: ["Eucharistie", "Adoration"],
    moments: ["communion", "action-de-graces"],
    order: "V1 V2",
    lyrics: `
[V1]
Tantum ergo Sacramentum
veneremur cernui :
et antiquum documentum
novo cedat ritui :
praestet fides supplementum
sensuum defectui.
[V2]
Genitori, Genitoque
laus et iubilatio,
salus, honor, virtus quoque
sit et benedictio :
procedenti ab utroque
compar sit laudatio. Amen.`,
  },
  {
    id: "ave-verum-corpus",
    title: "Ave verum corpus",
    language: "la",
    lyricists: ["Hymne eucharistique du XIVe siècle"],
    source: "Hymne eucharistique médiévale",
    themes: ["Eucharistie"],
    moments: ["communion"],
    order: "V1",
    lyrics: `
[V1]
Ave verum corpus, natum de Maria Virgine,
vere passum, immolatum in cruce pro homine,
cuius latus perforatum fluxit aqua et sanguine,
||
esto nobis praegustatum in mortis examine.
O Iesu dulcis, O Iesu pie,
O Iesu, fili Mariae.`,
  },
  {
    id: "ubi-caritas",
    title: "Ubi caritas",
    language: "la",
    lyricists: ["Hymne du IXe siècle"],
    source: "Hymne du Jeudi saint (Missale Romanum)",
    themes: ["Charité", "Jeudi saint"],
    moments: ["offertoire", "communion"],
    order: "C V1 C",
    lyrics: `
[C]
Ubi caritas et amor, Deus ibi est.
[V1]
Congregavit nos in unum Christi amor.
Exsultemus, et in ipso iucundemur.
Timeamus, et amemus Deum vivum.
Et ex corde diligamus nos sincero.`,
  },
  {
    id: "salve-regina",
    title: "Salve Regina",
    language: "la",
    lyricists: ["Antienne mariale (XIe siècle)"],
    source: "Antienne grégorienne, Liber usualis",
    themes: ["Marie"],
    moments: ["marial", "envoi"],
    order: "V1",
    lyrics: `
[V1]
Salve, Regina, mater misericordiae,
vita, dulcedo et spes nostra, salve.
Ad te clamamus, exsules filii Hevae.
||
Ad te suspiramus, gementes et flentes
in hac lacrimarum valle.
||
Eia ergo, advocata nostra,
illos tuos misericordes oculos ad nos converte.
||
Et Iesum, benedictum fructum ventris tui,
nobis post hoc exsilium ostende.
O clemens, O pia, O dulcis Virgo Maria.`,
  },
  {
    id: "regina-caeli",
    title: "Regina caeli",
    language: "la",
    lyricists: ["Antienne mariale (XIIe siècle)"],
    source: "Antienne grégorienne du temps pascal, Liber usualis",
    themes: ["Marie", "Pâques"],
    moments: ["marial", "envoi"],
    order: "V1",
    lyrics: `
[V1]
Regina caeli, laetare, alleluia.
Quia quem meruisti portare, alleluia,
resurrexit, sicut dixit, alleluia.
Ora pro nobis Deum, alleluia.`,
  },
  {
    id: "ave-maris-stella",
    title: "Ave maris stella",
    language: "la",
    lyricists: ["Hymne mariale (IXe siècle)"],
    source: "Hymne grégorienne, Liber usualis",
    themes: ["Marie"],
    moments: ["marial"],
    order: "V1 V2 V3 V4 V5 V6 V7",
    lyrics: `
[V1]
Ave maris stella,
Dei mater alma,
atque semper virgo,
felix caeli porta.
[V2]
Sumens illud Ave
Gabrielis ore,
funda nos in pace,
mutans Evae nomen.
[V3]
Solve vincla reis,
profer lumen caecis,
mala nostra pelle,
bona cuncta posce.
[V4]
Monstra te esse matrem,
sumat per te preces
qui pro nobis natus
tulit esse tuus.
[V5]
Virgo singularis,
inter omnes mitis,
nos culpis solutos
mites fac et castos.
[V6]
Vitam praesta puram,
iter para tutum,
ut videntes Iesum
semper collaetemur.
[V7]
Sit laus Deo Patri,
summo Christo decus,
Spiritui Sancto
tribus honor unus. Amen.`,
  },
];

export const PUBLIC_DOMAIN_CATALOG: Song[] = ENTRIES.map(build);
