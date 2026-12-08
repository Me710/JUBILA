/**
 * Serveur du relais : HTTP minimal + WebSocket.
 *   /ws        téléphones (même protocole que le serveur local de la régie)
 *   /ws/host   régie web
 *   /health    sonde
 * Derrière Caddy sur Railway ; utilisable seul pour les essais.
 */

import { createServer, type IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { FetchError, fetchPage } from "./fetchPage.ts";
import { type Peer, Relay } from "./relay.ts";

const PORT = Number(process.env.RELAY_PORT ?? process.env.PORT ?? 8787);
const HOST = process.env.RELAY_HOST ?? "127.0.0.1";

export function startRelay(port = PORT, host = HOST) {
  const relay = new Relay();
  // Derrière Railway puis Caddy : X-Real-IP (posé par le proxy d'entrée) vaut mieux
  // que le premier X-Forwarded-For, que le client peut inventer.
  const clientIp = (req: IncomingMessage) =>
    String(req.headers["x-real-ip"] ?? "").trim() ||
    String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim() ||
    req.socket.remoteAddress ||
    "?";
  // Import de paroles par lien : 30 pages par minute et par adresse, c'est large pour une régie.
  const pageHits = new Map<string, number[]>();
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://relay");
    if (url.pathname === "/health") return void res.writeHead(200, { "content-type": "text/plain" }).end("ok");
    if (url.pathname !== "/api/page" || req.method !== "GET") return void res.writeHead(404).end();
    const ip = clientIp(req);
    const now = Date.now();
    const hits = (pageHits.get(ip) ?? []).filter((t) => now - t < 60_000);
    const json = (status: number, body: unknown) =>
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }).end(JSON.stringify(body));
    if (hits.length >= 30) return void json(429, { error: "Trop de pages d'affilée, patientez une minute." });
    pageHits.set(ip, [...hits, now]);
    fetchPage(url.searchParams.get("url") ?? "")
      .then((page) => json(200, page))
      .catch((e: unknown) => json(e instanceof FetchError ? e.status : 500, { error: e instanceof FetchError ? e.message : "Erreur inattendue." }));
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
        wss.clients.forEach((c) => c.terminate());
        server.close(() => resolve());
      }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startRelay();
  console.log(`Relais Jubila sur ${HOST}:${PORT}`);
}
