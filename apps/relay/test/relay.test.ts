import { describe, expect, it } from "vitest";
import WebSocket from "ws";
import { type Peer, Relay, sanitizeRemoteCommand } from "../src/relay.ts";
import { startRelay } from "../src/server.ts";

class Fake implements Peer {
  sent: Record<string, unknown>[] = [];
  closed = false;
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
  }
  last() {
    return this.sent.at(-1);
  }
}

const snapshot = { version: 3, items: [], cursor: null, black: false, theme: { id: "classique", scale: 1 }, current: null, next: null };

function openRoom(relay: Relay) {
  const host = new Fake();
  relay.hostMessage(host, JSON.stringify({ type: "open" }));
  const room = host.last() as { pin: string; token: string };
  return { host, ...room };
}

describe("relais", () => {
  it("relie la régie et le téléphone par le PIN", () => {
    const relay = new Relay();
    const { host, pin } = openRoom(relay);
    expect(pin).toMatch(/^\d{6}$/);
    relay.hostMessage(host, JSON.stringify({ type: "state", snapshot }));
    const phone = new Fake();
    relay.remoteMessage(phone, JSON.stringify({ type: "hello", pin }), "1.1.1.1");
    expect(phone.last()).toEqual({ type: "state", snapshot });
    expect(host.last()).toEqual({ type: "remotes", count: 1 });
    relay.remoteMessage(phone, JSON.stringify({ type: "next" }), "1.1.1.1");
    expect(host.last()).toEqual({ type: "command", command: { type: "next" } });
  });

  it("refuse les commandes de régie venues d'un téléphone", () => {
    const relay = new Relay();
    const { host, pin } = openRoom(relay);
    const phone = new Fake();
    relay.remoteMessage(phone, JSON.stringify({ type: "hello", pin }), "ip");
    const before = host.sent.length;
    relay.remoteMessage(phone, JSON.stringify({ type: "loadPlan", items: [] }), "ip");
    relay.remoteMessage(phone, JSON.stringify({ type: "goto", item: -1, slide: 0 }), "ip");
    expect(host.sent.length).toBe(before);
    expect(phone.last()).toEqual({ type: "error", message: "Commande non autorisée depuis un téléphone." });
    expect(sanitizeRemoteCommand({ type: "black", on: true, extra: 1 })).toEqual({ type: "black", on: true });
  });

  it("bloque les essais de PIN à répétition", () => {
    const relay = new Relay({ maxPinFailures: 3 });
    openRoom(relay);
    const phone = new Fake();
    for (let i = 0; i < 3; i++) relay.remoteMessage(new Fake(), JSON.stringify({ type: "hello", pin: "000000x" }), "9.9.9.9");
    relay.remoteMessage(phone, JSON.stringify({ type: "hello", pin: "000000x" }), "9.9.9.9");
    expect(phone.closed).toBe(true);
  });

  it("laisse la régie reprendre sa salle, puis la ferme après le délai", () => {
    let now = 0;
    const relay = new Relay({ roomTtlMs: 1000, now: () => now });
    const { host, pin, token } = openRoom(relay);
    const phone = new Fake();
    relay.remoteMessage(phone, JSON.stringify({ type: "hello", pin }), "ip");
    relay.hostClosed(host);
    relay.remoteMessage(phone, JSON.stringify({ type: "next" }), "ip");
    expect(phone.last()).toEqual({ type: "error", message: "La régie est déconnectée." });
    const again = new Fake();
    relay.hostMessage(again, JSON.stringify({ type: "open", resume: { pin, token } }));
    expect(again.sent[0]).toEqual({ type: "room", pin, token });
    relay.hostMessage(again, JSON.stringify({ type: "open", resume: { pin, token: "faux" } }));
    relay.hostClosed(again);
    const thief = new Fake();
    relay.hostMessage(thief, JSON.stringify({ type: "open", resume: { pin, token: "faux" } }));
    expect((thief.last() as { pin: string }).pin).not.toBe(pin);
    now = 5000;
    relay.sweep();
    expect(phone.closed).toBe(true);
  });
});

describe("serveur WebSocket", () => {
  it("fait passer une commande du téléphone à la régie", async () => {
    const { server, close } = startRelay(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const port = (server.address() as { port: number }).port;
    const recv = (ws: WebSocket) => new Promise<Record<string, unknown>>((r) => ws.once("message", (d) => r(JSON.parse(String(d)))));
    const opened = (ws: WebSocket) => new Promise((r) => ws.once("open", r));

    const host = new WebSocket(`ws://127.0.0.1:${port}/ws/host`);
    await opened(host);
    host.send(JSON.stringify({ type: "open" }));
    const { pin } = (await recv(host)) as { pin: string };
    host.send(JSON.stringify({ type: "state", snapshot }));

    const phone = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await opened(phone);
    const first = recv(phone);
    phone.send(JSON.stringify({ type: "hello", pin }));
    expect(await first).toEqual({ type: "state", snapshot });
    expect(await recv(host)).toEqual({ type: "remotes", count: 1 });
    const cmd = recv(host);
    phone.send(JSON.stringify({ type: "black", on: true }));
    expect(await cmd).toEqual({ type: "command", command: { type: "black", on: true } });
    host.close();
    phone.close();
    await close();
  });
});
