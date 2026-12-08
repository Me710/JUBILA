# Jubila

**Projection moderne et libre des chants de célébration.** Une régie qui tient dans la poche d'un choriste : la messe se prépare en cinq minutes, et la personne qui chante fait défiler les paroles depuis son téléphone.

> Du latin *jubilare*, chanter sa joie. Successeur moderne d'[OpenSong](https://opensong.org/), compatible avec ses fichiers.

**Site : [jubila.org](https://jubila.org)** · **régie en ligne : [app.jubila.org](https://app.jubila.org)** (télécommande à [app.jubila.org/remote/](https://app.jubila.org/remote/)).

## Fonctionnalités

- **Bibliothèque persistante** (SQLite) avec **recherche plein texte FTS5** tolérante : accents, casse, fautes de frappe, bribes de paroles.
- **Catalogue libre** : 47 chants et prières du domaine public, mis à jour en ligne toutes les 6 h ; contributions bienvenues ([CONTRIBUER.md](CONTRIBUER.md)).
- **Trouver un chant** absent de la bibliothèque : recherche dans [LRCLIB](https://lrclib.net) ou paroles collées depuis n'importe quel site, découpées automatiquement en couplets et refrain. Ces chants restent dans la bibliothèque locale, avec leur source.
- **Importer depuis un lien** : collez l'adresse d'une page de paroles ; Jubila en extrait le texte, détecte couplets et refrain et ouvre l'éditeur en quelques secondes.
- **Mode en ligne / hors ligne** : hors ligne, Jubila n'utilise que la bibliothèque locale (aucune requête réseau).
- **Événements** : un plan par messe ou célébration, avec historique, réutilisation et date.
- **Statistiques** : nombre de projections par chant, palmarès par période et par paroisse, export CSV. Sur accord de la paroisse, les projections (paroisse, titre, date) sont partagées et un palmarès **toutes paroisses** est consultable.
- **Import OpenSong** (fichiers chant XML) : sections, ordre de présentation, couplets numérotés, `||` et `|`, commentaires.
- **Éditeur de chant** : crédits (auteurs, éditeur, cote SECLI), moments liturgiques, paroles en texte libre et aperçu en direct.
- **Plan de célébration** par moments liturgiques, avec aperçu en direct et diapositive suivante.
- **Projection** plein écran sur le second écran, crédits en pied de diapositive, **4 thèmes** (Classique, Vitrail, Aube, Contraste élevé) et taille du texte réglable.
- **Télécommande sur téléphone** : la régie embarque un serveur local ; le choriste scanne un **QR code** (ou saisit un **code PIN**) et fait défiler les paroles. Plusieurs téléphones restent synchronisés. Depuis la **régie web**, la télécommande passe par Internet grâce à un relais (`apps/relay`).
- **Installateurs** Windows, macOS et Linux construits par GitHub Actions (workflow « Installateurs »).

## Architecture

```
apps/desktop          Régie : React + TypeScript, empaquetée par Tauri 2
apps/desktop/src-tauri  Coque Tauri : fenêtres, commandes, diffusion de l'état
apps/remote           Télécommande téléphone (PWA)
apps/relay            Relais WebSocket de la télécommande par Internet (Node)
crates/engine         Moteur de présentation (Rust) + protocole temps réel
crates/library        Bibliothèque SQLite + recherche FTS5
crates/server         Serveur local Axum : WebSocket, PIN, QR code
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

Tester la télécommande sans l'application de bureau :

```bash
pnpm --filter @jubila/remote build
cargo run -p jubila-server     # affiche l'adresse et le code PIN à ouvrir sur un téléphone
```

Raccourcis de la régie : flèches, espace ou cliqueur pour avancer · `B` écran noir · `/` rechercher · `Entrée` ajoute le premier résultat au plan.

## Droits d'auteur des chants

Le logiciel est libre ; **les chants ne le sont pas forcément**. Jubila ne livre aucune parole protégée : chaque paroisse importe ses propres chants, sous sa licence (SECLI, One License, CCLI…). Le catalogue intégré ne contient que des textes du domaine public, transcrits des versions traditionnelles et à relire sur une édition de référence. Voir [docs/droits-d-auteur.md](docs/droits-d-auteur.md).

## Licence

Code sous [GPL-3.0-or-later](LICENSE).
