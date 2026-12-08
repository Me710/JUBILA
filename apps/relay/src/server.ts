/**
 * Serveur du relais : HTTP minimal + WebSocket.
 *   /ws        téléphones (même protocole que le serveur local de la régie)
 *   /ws/host   régie web
 *   /health    sonde
 *   /api/page  import de paroles par lien
 *   /api/plays envoi des projections (statistiques partagées, si DATABASE_URL)
 *   /api/stats palmarès partagé
 * Derrière Caddy sur Railway ; utilisable seul pour les essais.
 */

import { createServer, type IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { FetchError, fetchPage } from "./fetchPage.ts";
import { type Peer, Relay } from "./relay.ts";
import { type Db, ingest, migrate, parseBatch, sharedStats, StatsError } from "./stats.ts";

const PORT = Number(process.env.RELAY_PORT ?? process.env.PORT ?? 8787);
const HOST = process.env.RELAY_HOST ?? "127.0.0.1";

/** Base des statistiques partagées : absente tant que DATABASE_URL n'est pas posée. */
async function openDb(): Promise<Db | null> {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  pool.on("error", (e) => console.error("Postgres :", e.message));
  return pool;
}

const MAX_BODY = 256 * 1024;

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new StatsError("Envoi trop volumineux.", 413));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new StatsError("JSON invalide."));
      }
    });
    req.on("error", reject);
  });
}

const num = (v: string | null) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);

export function startRelay(port = PORT, host = HOST, dbReady: Promise<Db | null> = openDb()) {
  const relay = new Relay();
  const db = dbReady.then(async (d) => {
    if (d) await migrate(d);
    return d;
  }).catch((e: unknown) => {
    console.error("Statistiques partagées indisponibles :", e instanceof Error ? e.message : e);
    return null;
  });
  // Derrière Railway puis Caddy : X-Real-IP (posé par le proxy d'entrée) vaut mieux
  // que le premier X-Forwarded-For, que le client peut inventer.
  const clientIp = (req: IncomingMessage) =>
    String(req.headers["x-real-ip"] ?? "").trim() ||
    String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim() ||
    req.socket.remoteAddress ||
    "?";
  // Limites par adresse et par minute : larges pour une régie, dissuasives pour un robot.
  const hits = new Map<string, number[]>();
  const allow = (bucket: string, ip: string, perMinute: number) => {
    const key = `${bucket}|${ip}`;
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= perMinute) return false;
    hits.set(key, [...recent, now]);
    return true;
  };
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.every((t) => now - t >= 60_000)) hits.delete(k);
  }, 60_000);

  // Les régies installées (Tauri) appellent l'API depuis une autre origine.
  const CORS = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400",
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://relay");
    const path = url.pathname;
    if (path === "/health") return void res.writeHead(200, { "content-type": "text/plain" }).end("ok");
    const shared = path === "/api/plays" || path === "/api/stats";
    const json = (status: number, body: unknown) =>
      res
        .writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(shared && CORS) })
        .end(JSON.stringify(body));
    const fail = (e: unknown) => {
      if (!(e instanceof StatsError)) console.error(e);
      json(e instanceof StatsError || e instanceof FetchError ? e.status : 500, {
        error: e instanceof StatsError || e instanceof FetchError ? e.message : "Erreur inattendue.",
      });
    };
    const ip = clientIp(req);

    if (shared && req.method === "OPTIONS") return void res.writeHead(204, CORS).end();

    if (path === "/api/page" && req.method === "GET") {
      if (!allow("page", ip, 30)) return void json(429, { error: "Trop de pages d'affilée, patientez une minute." });
      return void fetchPage(url.searchParams.get("url") ?? "").then((page) => json(200, page), fail);
    }

    if (path === "/api/plays" && req.method === "POST") {
      if (!allow("plays", ip, 20)) return void json(429, { error: "Trop d'envois, patientez une minute." });
      return void Promise.all([db, readJson(req)])
        .then(async ([d, body]) => {
          if (!d) throw new StatsError("Statistiques partagées non configurées sur ce serveur.", 503);
          const batch = parseBatch(body);
          json(200, { received: batch.plays.length, added: await ingest(d, batch) });
        })
        .catch(fail);
    }

    if (path === "/api/stats" && req.method === "GET") {
      if (!allow("stats", ip, 60)) return void json(429, { error: "Trop de demandes, patientez une minute." });
      return void db
        .then(async (d) => {
          if (!d) throw new StatsError("Statistiques partagées non configurées sur ce serveur.", 503);
          const q = url.searchParams;
          json(200, await sharedStats(d, { from: num(q.get("from")), to: num(q.get("to")), parish: q.get("parish") ?? undefined, limit: num(q.get("limit")) }));
        })
        .catch(fail);
    }

    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });


  server.on("upgrade", (req, socket, head) => {
    const path = new URL(req.url ?? "/", "http://relay").pathname;
    if (path !== "/ws" && path !== "/ws/host") return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => attach(ws, path === "/ws/host", clientIp(req)));
  });

  const peerOf = (ws: WebSocket): Peer => ({
    send: (text) => ws.readyState === ws.OPEN && ws.send(text),
    close: (code, reason) => ws.close(code, reason),
  });

  function attach(ws: WebSocket, isHost: boolean, ip: string) {
    const peer = peerOf(ws);
    let alive = true;
    ws.on("pong", () => (alive = true));
    // Ping régulier : les proxys coupent les connexions muettes.
    const ping = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 25_000);
    ws.on("message", (data) => {
      const text = data.toString();
      if (isHost) relay.hostMessage(peer, text);
      else relay.remoteMessage(peer, text, ip);
    });
    ws.on("close", () => {
      clearInterval(ping);
      if (isHost) relay.hostClosed(peer);
      else relay.remoteClosed(peer);
    });
    ws.on("error", () => ws.terminate());
  }

  const sweep = setInterval(() => relay.sweep(), 60_000);
  server.listen(port, host);
  return {
    server,
    relay,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(sweep);
        clearInterval(cleanup);
        wss.clients.forEach((c) => c.terminate());
        server.close(() => resolve());
      }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startRelay();
  console.log(`Relais Jubila sur ${HOST}:${PORT}`);
}
