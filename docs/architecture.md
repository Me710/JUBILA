# Architecture

La régie tourne sur le réseau local de l'église ; le cloud reste optionnel.

```
┌──────────── Ordinateur de régie (Tauri) ────────────┐
│  Interface de régie (React)                          │
│          │ invoke("engine_command")                  │
│  Moteur de présentation (crates/engine) ──── émet ───┼──► Fenêtre de projection
│          │                                           │
│  Serveur local Axum (phase 1) ◄── WebSocket ─────────┼──► Téléphones (apps/remote)
│  Bibliothèque SQLite + FTS5 (phase 1)                │
└──────────────────────────────────────────────────────┘
                          │ phase 2
                          ▼
              Synchronisation et catalogue partagé
```

## Principes

1. **Une seule source de vérité.** Le moteur Rust détient le plan et la position. Les fenêtres et les téléphones envoient des commandes (`next`, `goto`, `black`…) et reçoivent l'état complet (`Snapshot`), versionné pour ignorer les messages périmés. Deux télécommandes ne peuvent pas se contredire.
2. **Hors ligne d'abord.** Rien n'exige internet pendant une célébration.
3. **Formats ouverts.** Import/export OpenSong ; OpenLyrics à venir.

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
| 1 · MVP régie | SQLite + FTS5, serveur local + QR code + PIN, éditeur de chant, thèmes | Une messe réelle projetée depuis un téléphone |
| 2 · Synchronisation | Comptes paroisse, sync hors ligne, catalogue partagé | Position écrite de SECLI et des Éditions de l'Emmanuel |
| 3 · Reconnaissance | whisper.cpp local, suggestion du chant et de la section | — |
| 4 · Audio et karaoké | Pistes sous licence, paroles synchronisées | Licences audio signées |
