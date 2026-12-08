/**
 * Relais de la télécommande par Internet.
 *
 * La régie web (moteur dans le navigateur) ouvre une « salle » et reçoit un
 * code PIN. Les téléphones s'y joignent avec ce PIN, par le même protocole que
 * le serveur local de l'app de bureau (`hello`, puis `next`/`previous`/…).
 * Le relais ne garde rien : il transmet l'état de la régie aux téléphones et
 * les commandes des téléphones à la régie, en mémoire seulement.
 */

import { randomBytes, randomInt } from "node:crypto";
import type { Command, Snapshot } from "@jubila/core";

/** Une connexion WebSocket, vue par le relais. */
export interface Peer {
  send(text: string): void;
  close(code?: number, reason?: string): void;
}

/** Messages régie → relais. */
export type HostMessage = { type: "open"; resume?: { pin: string; token: string } } | { type: "state"; snapshot: Snapshot };

/** Messages relais → régie. */
export type RelayToHost =
  | { type: "room"; pin: string; token: string }
  | { type: "command"; command: Command }
  | { type: "remotes"; count: number }
  | { type: "error"; message: string };

export interface RelayOptions {
  maxRooms?: number;
  /** Délai pendant lequel une régie déconnectée peut reprendre sa salle. */
  roomTtlMs?: number;
  maxPinFailures?: number;
  pinFailureWindowMs?: number;
  maxMessagesPer10s?: number;
  now?: () => number;
}

interface Room {
  pin: string;
  token: string;
  host: Peer | null;
  remotes: Set<Peer>;
  snapshot: Snapshot | null;
  /** Moment où la régie est partie ; `null` tant qu'elle est là. */
  orphanedAt: number | null;
}

interface Rate {
  windowStart: number;
  count: number;
}

const REMOTE_COMMANDS = new Set(["next", "previous", "goto", "black"]);

function parse(text: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(text) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Seules les commandes de navigation passent ; tout le reste est refusé. */
export function sanitizeRemoteCommand(raw: Record<string, unknown>): Command | null {
  if (typeof raw.type !== "string" || !REMOTE_COMMANDS.has(raw.type)) return null;
  switch (raw.type) {
    case "next":
      return { type: "next" };
    case "previous":
      return { type: "previous" };
    case "black":
      return typeof raw.on === "boolean" ? { type: "black", on: raw.on } : null;
    case "goto": {
      const ok = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 10_000;
      return ok(raw.item) && ok(raw.slide) ? { type: "goto", item: raw.item, slide: raw.slide } : null;
    }
    default:
      return null;
  }
}

export class Relay {
  private rooms = new Map<string, Room>();
  private hostRoom = new Map<Peer, Room>();
  private remoteRoom = new Map<Peer, Room>();
  private failures = new Map<string, number[]>();
  private rates = new Map<Peer, Rate>();
  private readonly o: Required<RelayOptions>;

  constructor(options: RelayOptions = {}) {
    this.o = {
      maxRooms: 1000,
      roomTtlMs: 30 * 60_000,
      maxPinFailures: 20,
      pinFailureWindowMs: 10 * 60_000,
      maxMessagesPer10s: 40,
      now: Date.now,
      ...options,
    };
  }

  get roomCount() {
    return this.rooms.size;
  }

  // ——— Régie ———

  hostMessage(peer: Peer, text: string): void {
    if (!this.allow(peer)) return;
    const msg = parse(text);
    if (!msg) return;
    if (msg.type === "open") return this.open(peer, msg.resume as { pin?: unknown; token?: unknown } | undefined);
    const room = this.hostRoom.get(peer);
    if (msg.type === "state" && room && typeof msg.snapshot === "object" && msg.snapshot !== null) {
      room.snapshot = msg.snapshot as Snapshot;
      const out = JSON.stringify({ type: "state", snapshot: room.snapshot });
      room.remotes.forEach((r) => r.send(out));
    }
  }

  private open(peer: Peer, resume?: { pin?: unknown; token?: unknown }): void {
    this.sweep();
    const previous = this.hostRoom.get(peer);
    if (previous) return send(peer, { type: "room", pin: previous.pin, token: previous.token });
    const existing = typeof resume?.pin === "string" ? this.rooms.get(resume.pin) : undefined;
    if (existing && existing.token === resume?.token) {
      existing.host?.close(4000, "Reprise par une autre fenêtre");
      if (existing.host) this.hostRoom.delete(existing.host);
      existing.host = peer;
      existing.orphanedAt = null;
      this.hostRoom.set(peer, existing);
      send(peer, { type: "room", pin: existing.pin, token: existing.token });
      send(peer, { type: "remotes", count: existing.remotes.size });
      return;
    }
    if (this.rooms.size >= this.o.maxRooms) {
      send(peer, { type: "error", message: "Relais saturé, réessayez dans quelques minutes." });
      return peer.close(1013, "saturé");
    }
    let pin: string;
    do pin = String(randomInt(0, 1_000_000)).padStart(6, "0");
    while (this.rooms.has(pin));
    const room: Room = { pin, token: randomBytes(24).toString("hex"), host: peer, remotes: new Set(), snapshot: null, orphanedAt: null };
    this.rooms.set(pin, room);
    this.hostRoom.set(peer, room);
    send(peer, { type: "room", pin, token: room.token });
  }

  hostClosed(peer: Peer): void {
    const room = this.hostRoom.get(peer);
    this.hostRoom.delete(peer);
    this.rates.delete(peer);
    if (room && room.host === peer) {
      room.host = null;
      room.orphanedAt = this.o.now();
    }
  }

  // ——— Téléphones ———

  remoteMessage(peer: Peer, text: string, ip: string): void {
    if (!this.allow(peer)) return send(peer, { type: "error", message: "Trop de commandes, ralentissez." });
    const msg = parse(text);
    if (!msg) return;
    if (msg.type === "hello") return this.join(peer, typeof msg.pin === "string" ? msg.pin : "", ip);
    const room = this.remoteRoom.get(peer);
    if (!room) return send(peer, { type: "error", message: "Saisissez d'abord le code PIN." });
    const command = sanitizeRemoteCommand(msg);
    if (!command) return send(peer, { type: "error", message: "Commande non autorisée depuis un téléphone." });
    if (!room.host) return send(peer, { type: "error", message: "La régie est déconnectée." });
    send(room.host, { type: "command", command });
  }

  private join(peer: Peer, pin: string, ip: string): void {
    const now = this.o.now();
    const recent = (this.failures.get(ip) ?? []).filter((t) => now - t < this.o.pinFailureWindowMs);
    if (recent.length >= this.o.maxPinFailures) {
      send(peer, { type: "error", message: "Trop d'essais de PIN, patientez quelques minutes." });
      return peer.close(1008, "trop d'essais");
    }
    const room = this.rooms.get(pin.trim());
    if (!room) {
      this.failures.set(ip, [...recent, now]);
      return send(peer, { type: "error", message: "Code PIN incorrect, ou régie fermée." });
    }
    this.remoteRoom.get(peer)?.remotes.delete(peer);
    room.remotes.add(peer);
    this.remoteRoom.set(peer, room);
    if (room.snapshot) send(peer, { type: "state", snapshot: room.snapshot });
    if (room.host) send(room.host, { type: "remotes", count: room.remotes.size });
  }

  remoteClosed(peer: Peer): void {
    const room = this.remoteRoom.get(peer);
    this.remoteRoom.delete(peer);
    this.rates.delete(peer);
    if (!room) return;
    room.remotes.delete(peer);
    if (room.host) send(room.host, { type: "remotes", count: room.remotes.size });
  }

  // ——— Entretien ———

  /** Ferme les salles dont la régie est partie depuis trop longtemps. */
  sweep(): void {
    const now = this.o.now();
    for (const room of this.rooms.values()) {
      if (room.orphanedAt !== null && now - room.orphanedAt > this.o.roomTtlMs) {
        room.remotes.forEach((r) => {
          send(r, { type: "error", message: "Code PIN expiré : la régie est fermée." });
          r.close(1000, "salle fermée");
          this.remoteRoom.delete(r);
        });
        this.rooms.delete(room.pin);
      }
    }
    for (const [ip, times] of this.failures) {
      if (times.every((t) => now - t >= this.o.pinFailureWindowMs)) this.failures.delete(ip);
    }
  }

  private allow(peer: Peer): boolean {
    const now = this.o.now();
    const rate = this.rates.get(peer);
    if (!rate || now - rate.windowStart >= 10_000) {
      this.rates.set(peer, { windowStart: now, count: 1 });
      return true;
    }
    rate.count++;
    return rate.count <= this.o.maxMessagesPer10s;
  }
}

function send(peer: Peer, message: RelayToHost | { type: "state"; snapshot: Snapshot } | { type: "error"; message: string }) {
  peer.send(JSON.stringify(message));
}
