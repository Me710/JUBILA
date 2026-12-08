import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { startRelay } from "../src/server.ts";
import { type Db, ingest, keyOf, migrate, parseBatch, sharedStats, StatsError } from "../src/stats.ts";

const DEVICE_A = "11111111-1111-4111-8111-111111111111";
const DEVICE_B = "22222222-2222-4222-8222-222222222222";
const NOW = Date.UTC(2026, 11, 8);
const DAY = 86_400_000;

async function freshDb(): Promise<Db> {
  const db = new PGlite();
  await migrate(db);
  return db;
}

describe("parseBatch", () => {
  it("valide l'appareil et la paroisse, écarte les lignes douteuses", () => {
    const b = parseBatch(
      {
        deviceId: DEVICE_A,
        parish: "  Saint-Jean  ",
        plays: [
          { songId: "a", title: "Chant A", at: NOW - DAY },
          { songId: "b", title: "", at: NOW },
          { songId: "c", title: "Trop vieux", at: NOW - 500 * DAY },
          { songId: "d", title: "Futur", at: NOW + DAY },
          null,
        ],
      },
      NOW,
    );
    expect(b.parish).toBe("Saint-Jean");
    expect(b.plays.map((p) => p.songId)).toEqual(["a"]);
    expect(() => parseBatch({ deviceId: "x", parish: "P", plays: [] })).toThrow(StatsError);
    expect(() => parseBatch({ deviceId: DEVICE_A, parish: " - ", plays: [] })).toThrow(/paroisse/);
  });

  it("regroupe les variantes d'écriture", () => {
    expect(keyOf("Saint-Jean-Baptiste")).toBe(keyOf("saint jean baptiste"));
    expect(keyOf("Ô Marie")).toBe("o marie");
  });
});

describe("statistiques partagées (Postgres)", () => {
  it("ignore les renvois et fait le palmarès toutes paroisses", async () => {
    const db = await freshDb();
    const a = { deviceId: DEVICE_A, parish: "Saint-Jean", plays: [
      { songId: "x1", title: "Lumière de la joie", at: NOW - 3 * DAY },
      { songId: "x2", title: "Je vous salue Marie", at: NOW - 2 * DAY },
      { songId: "x1", title: "Lumière de la joie", at: NOW - DAY },
    ] };
    expect(await ingest(db, a)).toBe(3);
    expect(await ingest(db, a)).toBe(0);
    // Autre appareil, autre paroisse, autre identifiant pour le même chant.
    expect(await ingest(db, { deviceId: DEVICE_B, parish: "saint pierre", plays: [{ songId: "y9", title: "Lumière de la Joie", at: NOW - DAY }] })).toBe(1);

    const all = await sharedStats(db);
    expect(all.plays).toBe(4);
    expect(all.songs).toBe(2);
    expect(all.parishes).toEqual(["Saint-Jean", "saint pierre"]);
    expect(all.top[0]).toMatchObject({ count: 3, parishes: 2 });

    const one = await sharedStats(db, { parish: "SAINT JEAN", from: NOW - 2.5 * DAY });
    expect(one.plays).toBe(2);
    expect(one.top.map((t) => t.count)).toEqual([1, 1]);
  });

  it("expose /api/plays et /api/stats", async () => {
    const db = await freshDb();
    const { server, close } = startRelay(0, "127.0.0.1", Promise.resolve(db));
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      const post = await fetch(`${base}/api/plays`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId: DEVICE_A, parish: "Saint-Jean", plays: [{ songId: "s", title: "Chant", at: Date.now() - 1000 }] }),
      });
      expect(post.headers.get("access-control-allow-origin")).toBe("*");
      expect(await post.json()).toEqual({ received: 1, added: 1 });
      const stats = await (await fetch(`${base}/api/stats?parish=saint-jean`)).json();
      expect(stats.top[0]).toMatchObject({ title: "Chant", count: 1 });
      const bad = await fetch(`${base}/api/plays`, { method: "POST", body: "{" });
      expect(bad.status).toBe(400);
    } finally {
      await close();
    }
  });

  it("répond 503 sans base", async () => {
    const { server, close } = startRelay(0, "127.0.0.1", Promise.resolve(null));
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      expect((await fetch(`${base}/api/stats`)).status).toBe(503);
    } finally {
      await close();
    }
  });
});
