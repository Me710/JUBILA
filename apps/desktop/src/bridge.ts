/**
 * Pont vers le moteur de présentation.
 *
 * Dans l'application Tauri, le moteur Rust (`crates/engine`) détient l'état ;
 * on lui envoie des commandes par `invoke` et on écoute l'événement `snapshot`.
 * Dans un simple navigateur (développement de l'interface), un moteur de repli
 * en TypeScript joue le même rôle et diffuse l'état par BroadcastChannel,
 * ce qui permet d'ouvrir la projection dans un autre onglet.
 */

import type { Command, Cursor, PlanItem, Snapshot, Theme } from "@jubila/core";
import { type RelayPairing, RelayHost } from "./relayHost";

type Listener = (snapshot: Snapshot) => void;

export const inTauri = "__TAURI_INTERNALS__" in window;

export interface Pairing {
  url: string;
  pin: string;
  qrSvg: string;
  /** Téléphones reliés (mode Internet seulement). */
  remotes?: number;
}

export interface Bridge {
  send(command: Command): Promise<void>;
  subscribe(listener: Listener): () => void;
  openProjection(): Promise<void>;
  /** Appairage des téléphones ; `null` hors de l'application de bureau ou pendant le démarrage. */
  pairing(): Promise<Pairing | null>;
  /** Télécommande par Internet (régie web) ; absent dans l'app de bureau. */
  watchRelay?(listener: (p: RelayPairing | null, error?: string) => void): () => void;
}

class FallbackEngine {
  private items: PlanItem[] = [];
  private cursor: Cursor | null = null;
  private black = false;
  private theme: Theme = { id: "classique", scale: 1 };
  private version = 0;

  apply(command: Command): void {
    const before = JSON.stringify([this.cursor, this.black, this.theme]);
    switch (command.type) {
      case "loadPlan":
        this.items = command.items;
        this.cursor = this.firstFrom(0);
        this.black = false;
        this.version++;
        return;
      case "next":
        this.cursor = this.forward();
        break;
      case "previous":
        this.cursor = this.backward();
        break;
      case "goto":
        if ((this.items[command.item]?.slides.length ?? 0) > command.slide) {
          this.cursor = { item: command.item, slide: command.slide };
        }
        break;
      case "black":
        this.black = command.on;
        break;
      case "setTheme":
        this.theme = { id: command.id, scale: Math.min(2, Math.max(0.5, command.scale)) };
        break;
      case "hello":
        return;
    }
    if (before !== JSON.stringify([this.cursor, this.black, this.theme])) this.version++;
  }

  private firstFrom(item: number): Cursor | null {
    for (let i = item; i < this.items.length; i++) if (this.items[i]!.slides.length) return { item: i, slide: 0 };
    return null;
  }

  private lastBefore(item: number): Cursor | null {
    for (let i = item - 1; i >= 0; i--) {
      const n = this.items[i]!.slides.length;
      if (n) return { item: i, slide: n - 1 };
    }
    return null;
  }

  private forward(): Cursor | null {
    const c = this.cursor;
    if (!c) return this.firstFrom(0);
    if (c.slide + 1 < this.items[c.item]!.slides.length) return { item: c.item, slide: c.slide + 1 };
    return this.firstFrom(c.item + 1) ?? c;
  }

  private backward(): Cursor | null {
    const c = this.cursor;
    if (!c) return null;
    if (c.slide > 0) return { item: c.item, slide: c.slide - 1 };
    return this.lastBefore(c.item) ?? c;
  }

  snapshot(): Snapshot {
    const at = (c: Cursor | null) => (c ? (this.items[c.item]?.slides[c.slide] ?? null) : null);
    const next = this.forward();
    const same = next && this.cursor && next.item === this.cursor.item && next.slide === this.cursor.slide;
    return {
      version: this.version,
      items: this.items.map((i) => ({ title: i.title, labels: i.slides.map((s) => s.label) })),
      cursor: this.cursor,
      black: this.black,
      theme: this.theme,
      current: at(this.cursor),
      next: same ? null : at(next),
    };
  }
}

function tauriBridge(): Bridge {
  return {
    async send(command) {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("engine_command", { command });
    },
    subscribe(listener) {
      let unlisten: (() => void) | undefined;
      let cancelled = false;
      void import("@tauri-apps/api/event").then(async ({ listen }) => {
        const off = await listen<Snapshot>("snapshot", (e) => listener(e.payload));
        if (cancelled) off();
        else unlisten = off;
        const { invoke } = await import("@tauri-apps/api/core");
        listener(await invoke<Snapshot>("engine_snapshot"));
      });
      return () => {
        cancelled = true;
        unlisten?.();
      };
    },
    async openProjection() {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_projection");
    },
    async pairing() {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<Pairing | null>("pairing_info");
    },
  };
}

function browserBridge(): Bridge {
  const channel = new BroadcastChannel("jubila");
  const engine = new FallbackEngine();
  const listeners = new Set<Listener>();
  let last: Snapshot | null = null;
  const publish = (snapshot: Snapshot) => {
    last = snapshot;
    listeners.forEach((l) => l(snapshot));
  };
  // Seule la régie possède un moteur ; la projection ne fait qu'écouter.
  const isOwner = !window.location.hash.startsWith("#/projection");
  channel.onmessage = (event: MessageEvent<{ kind: string; snapshot?: Snapshot; command?: Command }>) => {
    if (event.data.kind === "snapshot" && event.data.snapshot) publish(event.data.snapshot);
    if (event.data.kind === "hello" && isOwner && last) channel.postMessage({ kind: "snapshot", snapshot: last });
  };
  if (!isOwner) channel.postMessage({ kind: "hello" });
  const send = async (command: Command) => {
    engine.apply(command);
    const snapshot = engine.snapshot();
    channel.postMessage({ kind: "snapshot", snapshot });
    publish(snapshot);
    relay?.publish(snapshot);
  };
  // Les téléphones passent par le relais ; leurs commandes vont au même moteur.
  const relay = isOwner ? new RelayHost((command) => void send(command)) : null;
  return {
    send,
    subscribe(listener) {
      listeners.add(listener);
      if (last) listener(last);
      return () => listeners.delete(listener);
    },
    async openProjection() {
      window.open(`${window.location.pathname}#/projection`, "jubila-projection", "popup,width=1280,height=720");
    },
    async pairing() {
      return null;
    },
    ...(relay && { watchRelay: (listener: (p: RelayPairing | null, error?: string) => void) => {
        if (last) relay.publish(last);
        return relay.watch(listener);
      },
    }),
  };
}

export const bridge: Bridge = inTauri ? tauriBridge() : browserBridge();
