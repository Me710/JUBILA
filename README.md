# Jubila

**Projection moderne et libre des chants de célébration.** Une régie qui tient dans la poche d'un choriste : la messe se prépare en cinq minutes, et la personne qui chante fait défiler les paroles depuis son téléphone.

> Du latin *jubilare*, chanter sa joie. Successeur moderne d'[OpenSong](https://opensong.org/), compatible avec ses fichiers.

## Ce que fait la version actuelle (phase 0)

- **Catalogue libre intégré** : 17 chants et prières du domaine public (cantiques de Noël et d'Avent, ordinaire de la messe en latin, hymnes et antiennes mariales).
- Bibliothèque de chants avec **recherche tolérante** : accents, casse, fautes de frappe, bribes de paroles.
- **Import OpenSong** (fichiers chant XML) : sections, ordre de présentation, couplets numérotés, `||` et `|`, commentaires.
- **Plan de célébration** par moments liturgiques (entrée, Kyrie… envoi), avec aperçu en direct et diapositive suivante.
- **Fenêtre de projection** plein écran sur le second écran, crédits en pied de diapositive.
- **Moteur de présentation** en Rust, source unique de vérité, et protocole JSON partagé avec la télécommande.
- **Télécommande PWA** (interface prête ; le serveur local arrive en phase 1).

## Architecture

```
apps/desktop          Régie : React + TypeScript, empaquetée par Tauri 2
apps/desktop/src-tauri  Coque Tauri : fenêtres, commandes, diffusion de l'état
apps/remote           Télécommande téléphone (PWA)
crates/engine         Moteur de présentation (Rust) + protocole temps réel
packages/core         Modèle de chant, import/export OpenSong, diapositives, recherche
docs/                 Architecture, feuille de route, droits d'auteur
```

Détails : [docs/architecture.md](docs/architecture.md).

## Démarrer

Prérequis : Node 22+, pnpm 10+, Rust stable. Sous Linux, les dépendances système de Tauri (`libwebkit2gtk-4.1-dev`, `librsvg2-dev`).

```bash
pnpm install
pnpm test                 # tests TypeScript
cargo test --workspace    # tests Rust

pnpm dev                  # interface de régie dans le navigateur (http://localhost:1420)
pnpm --filter @jubila/desktop tauri dev   # application de bureau complète
```

Dans le navigateur, « Ouvrir la projection » ouvre un second onglet synchronisé : pratique pour travailler l'interface sans Tauri.

Raccourcis de la régie : flèches, espace ou cliqueur pour avancer · `B` écran noir · `/` rechercher · `Entrée` ajoute le premier résultat au plan.

## Droits d'auteur des chants

Le logiciel est libre ; **les chants ne le sont pas forcément**. Jubila ne livre aucune parole protégée : chaque paroisse importe ses propres chants, sous sa licence (SECLI, One License, CCLI…). Le catalogue intégré ne contient que des textes du domaine public, transcrits des versions traditionnelles et à relire sur une édition de référence. Voir [docs/droits-d-auteur.md](docs/droits-d-auteur.md).

## Licence

Code sous [GPL-3.0-or-later](LICENSE).
