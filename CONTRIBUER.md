# Contribuer au catalogue de Jubila

Le catalogue est partagé par toutes les paroisses : chaque chant ajouté ici
arrive dans les régies au plus tard six heures après sa publication.

## Ce qui est accepté

| Licence (`license:`) | Cas | Champ `copyright:` |
|---|---|---|
| `domaine-public` | Texte liturgique ancien, auteur mort depuis plus de 70 ans, traduction elle-même libre | facultatif |
| `cc-by`, `cc-by-sa` | Texte publié sous licence Creative Commons par son auteur | **obligatoire** |
| `autorisation-ecrite` | L'ayant droit a autorisé par écrit la diffusion dans Jubila (lien vers la preuve dans la PR) | **obligatoire** |

Ce qui est **refusé** : tout chant protégé sans autorisation écrite (Éditions
de l'Emmanuel, Bayard, ADF-Musique, chants SECLI récents, etc.). Ces chants
s'importent localement par chaque paroisse sous sa propre licence SECLI ;
ils ne passent jamais par le catalogue partagé.

Seul le **texte** est concerné : une harmonisation ou un enregistrement
récent d'un air ancien peut rester protégé.

## Ajouter un chant

1. Créez `packages/core/catalog/<identifiant>.chant` (minuscules, tirets).
2. Remplissez l'en-tête puis les paroles :

```text
---
id: o-salutaris-hostia
title: O salutaris hostia
language: la
lyricists: Saint Thomas d'Aquin (1264)
source: Strophes finales de l'hymne Verbum supernum prodiens
license: domaine-public
themes: Eucharistie ; Adoration
moments: communion ; action-de-graces
order: V1 V2
---
[V1]
O salutaris hostia,
quae caeli pandis ostium:
[V2]
Uni trinoque Domino
```

- Listes séparées par `;`. Moments possibles : `entree`, `penitentiel`,
  `gloria`, `psaume`, `acclamation`, `priere-universelle`, `offertoire`,
  `sanctus`, `anamnese`, `agnus`, `communion`, `action-de-graces`, `envoi`,
  `marial`, `louange`.
- Sections : `[V1]`, `[V2]` couplets, `[C]` ou `[R]` refrain, `[B]` pont.
  `||` force une nouvelle diapositive ; au-delà de six lignes, Jubila coupe seul.
- `source:` indique d'où vient le texte (recueil, édition), pour la relecture.
- Pour corriger un chant existant, augmentez `revision:` de 1.

3. Lancez `pnpm --filter @jubila/core catalog` puis `pnpm test`. La CI
   refuse un fichier invalide, une licence absente ou un module non régénéré.

Vous ne codez pas ? Ouvrez un ticket « Proposer un chant » : un mainteneur
s'occupera du fichier.

## Relecture

Chaque PR de chant est relue par un mainteneur, qui vérifie le statut
juridique et le texte sur une édition de référence avant de fusionner.
