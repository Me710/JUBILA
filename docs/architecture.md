# Architecture

La régie tourne sur le réseau local de l'église ; le cloud reste optionnel.

```
┌──────────── Ordinateur de régie (Tauri) ────────────┐
│  Interface de régie (React)                          │
│          │ invoke("engine_command")                  │
│  Moteur de présentation (crates/engine) ──── émet ───┼──► Fenêtre de projection
│          │                                           │
│  Serveur local Axum (crates/server) ◄── WebSocket ───┼──► Téléphones (apps/remote)
│  Bibliothèque SQLite + FTS5 (crates/library)         │
└──────────────────────────────────────────────────────┘
                          │ phase 2
                          ▼
              Synchronisation et catalogue partagé
```

## Principes

1. **Une seule source de vérité.** Le moteur Rust détient le plan et la position. Les fenêtres et les téléphones envoient des commandes (`next`, `goto`, `black`…) et reçoivent l'état complet (`Snapshot`), versionné pour ignorer les messages périmés. Deux télécommandes ne peuvent pas se contredire.
2. **Hors ligne d'abord.** Rien n'exige internet pendant une célébration.
3. **Formats ouverts.** Import/export OpenSong ; OpenLyrics à venir.
4. **Les téléphones ne pilotent que le défilement.** Après un `hello` portant le PIN, une télécommande peut envoyer `next`, `previous`, `goto` et `black` ; le plan et le thème restent réservés à la régie.

## Appairage d'un téléphone

1. Au lancement, la régie tire un code PIN à 6 chiffres et démarre le serveur local sur le port 7878 (ou un port libre).
2. « Relier un téléphone » affiche un QR code de `http://<ip-locale>:<port>/remote/?pin=<PIN>`.
3. Le téléphone ouvre la PWA, se connecte à `/ws`, envoie `hello` avec le PIN, puis reçoit l'état complet à chaque changement.
4. Sans PIN valide, la connexion est refusée ; la PWA redemande le code.

## Recherche

La table FTS5 utilise le tokeniseur `trigram` sur des textes normalisés (minuscules, sans accents). La requête est découpée en trigrammes reliés par `OR` ; on garde les chants qui en couvrent au moins la moitié, titre favorisé, puis on départage par BM25.

## Protocole

Défini deux fois, à l'identique, et vérifié par un test de chaque côté :

- TypeScript : `packages/core/src/protocol.ts`
- Rust : `crates/engine/src/protocol.rs`

```jsonc
// commande
{ "type": "goto", "item": 2, "slide": 0 }
// événement
{ "type": "state", "snapshot": { "version": 12, "cursor": { "item": 2, "slide": 0 }, "black": false, "current": { … }, "next": { … }, "items": [ … ] } }
```

## Feuille de route

| Phase | Contenu | Passage |
| --- | --- | --- |
| 0 · Fondations | Dépôt, CI, modèle, import OpenSong, squelette régie et télécommande | Base OpenSong de la paroisse importée sans perte |
| 1 · MVP régie ✅ | SQLite + FTS5, serveur local + QR code + PIN, éditeur de chant, thèmes | Une messe réelle projetée depuis un téléphone |
| 2 · Synchronisation | Comptes paroisse, sync hors ligne, catalogue partagé | Position écrite de SECLI et des Éditions de l'Emmanuel |
| 3 · Reconnaissance | whisper.cpp local, suggestion du chant et de la section | — |
| 1.5 · Préparer et dépanner ✅ | Import depuis un lien, mode en ligne / hors ligne, événements et historique des plans, statistiques locales de projection | Un dépannage en direct en moins de 30 s |
| 4 · Audio et karaoké | Pistes sous licence, paroles synchronisées | Licences audio signées |
| 5 · Statistiques partagées 🚧 | Envoi volontaire des projections (paroisse, titre, date) au relais, base Postgres, palmarès toutes paroisses ; à venir : comptes paroisse pour authentifier les envois | Accord des paroisses, base hébergée |
| 6 · Écoute (long terme) | Application ouverte d'écoute de musique chrétienne catholique, alimentée par le catalogue et les pistes sous licence | Licences de diffusion des éditeurs |
