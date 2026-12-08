/**
 * Télécommande par Internet pour la régie web : la régie ouvre une salle sur
 * le relais (`apps/relay`), reçoit un code PIN, publie son état et applique
 * les commandes des téléphones. L'app de bureau n'en a pas besoin : elle a son
 * serveur local sur le Wi-Fi.
 */

import type { Command, Snapshot } from "@jubila/core";
import { renderSVG } from "uqr";

export interface RelayPairing {
  url: string;
  pin: string;
  qrSvg: string;
  remotes: number;
}

type Listener = (p: RelayPairing | null, error?: string) => void;

const RESUME_KEY = "jubila.relay";

export const RELAY_WS: string =
  import.meta.env.VITE_JUBILA_RELAY_URL ?? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/host`;

/** Adresse de la télécommande pour un PIN, servie par le même site que la régie. */
export function remoteUrl(pin: string): string {
  const base = import.meta.env.VITE_JUBILA_REMOTE_URL ?? `${location.origin}/remote/`;
  return `${base}?pin=${pin}`;
}

export class RelayHost {
  private socket: WebSocket | null = null;
  private pairing: RelayPairing | null = null;
  private listeners = new Set<Listener>();
  private last: Snapshot | null = null;
  private retry = 0;
  private started = false;
  private error: string | undefined;

  constructor(private readonly apply: (command: Command) => void) {}

  /** Démarre (une seule fois) et prévient à chaque changement. */
  watch(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.pairing, this.error);
    if (!this.started) {
      this.started = true;
      this.connect();
    }
    return () => this.listeners.delete(listener);
  }

  publish(snapshot: Snapshot) {
    this.last = snapshot;
    this.sendRaw({ type: "state", snapshot });
  }

  private emit() {
    this.listeners.forEach((l) => l(this.pairing, this.error));
  }

  private sendRaw(message: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private connect() {
    const socket = new WebSocket(RELAY_WS);
    this.socket = socket;
    socket.onopen = () => {
      this.retry = 0;
      let resume: { pin: string; token: string } | undefined;
      try {
        resume = JSON.parse(sessionStorage.getItem(RESUME_KEY) ?? "null") ?? undefined;
      } catch {
        resume = undefined;
      }
      this.sendRaw({ type: "open", ...(resume && { resume }) });
    };
    socket.onmessage = (event) => {
      const msg = JSON.parse(String(event.data)) as
        | { type: "room"; pin: string; token: string }
        | { type: "command"; command: Command }
        | { type: "remotes"; count: number }
        | { type: "error"; message: string };
      if (msg.type === "room") {
        sessionStorage.setItem(RESUME_KEY, JSON.stringify({ pin: msg.pin, token: msg.token }));
        const url = remoteUrl(msg.pin);
        this.pairing = { url, pin: msg.pin, qrSvg: renderSVG(url, { border: 2 }), remotes: this.pairing?.remotes ?? 0 };
        this.error = undefined;
        if (this.last) this.sendRaw({ type: "state", snapshot: this.last });
        this.emit();
      } else if (msg.type === "remotes" && this.pairing) {
        this.pairing = { ...this.pairing, remotes: msg.count };
        this.emit();
      } else if (msg.type === "command") {
        this.apply(msg.command);
      } else if (msg.type === "error") {
        this.error = msg.message;
        this.emit();
      }
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      if (!this.pairing) this.error = "Relais injoignable : la télécommande par Internet n'est pas disponible ici.";
      this.emit();
      setTimeout(() => this.connect(), Math.min(15_000, 1000 * 2 ** this.retry++));
    };
  }
}
