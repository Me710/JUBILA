/**
 * Connexion WebSocket à la régie.
 * L'adresse et le code PIN arrivent par le QR code affiché dans la régie :
 *   http://<ip-de-la-regie>:<port>/remote/?pin=123456
 * Le serveur local (Axum) est livré en phase 1 ; ce module est déjà prêt.
 */

import type { Command, ServerEvent, Snapshot } from "@cantique/core";

export type Status = "connecting" | "online" | "offline";

export interface Connection {
  send(command: Command): void;
  close(): void;
}

export function connect(onSnapshot: (s: Snapshot) => void, onStatus: (s: Status) => void): Connection {
  const params = new URLSearchParams(window.location.search);
  const pin = params.get("pin") ?? "";
  const url = `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/ws`;
  let socket: WebSocket | null = null;
  let retry = 0;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const open = () => {
    onStatus("connecting");
    socket = new WebSocket(url);
    socket.onopen = () => {
      retry = 0;
      onStatus("online");
      socket?.send(JSON.stringify({ type: "hello", pin, name: navigator.userAgent.slice(0, 40) } satisfies Command));
    };
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as ServerEvent;
      if (message.type === "state") onSnapshot(message.snapshot);
    };
    socket.onclose = () => {
      onStatus("offline");
      if (closed) return;
      // Reconnexion progressive : le Wi-Fi d'église est capricieux.
      timer = setTimeout(open, Math.min(5000, 500 * 2 ** retry++));
    };
  };
  open();

  return {
    send(command) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(command));
      navigator.vibrate?.(15);
    },
    close() {
      closed = true;
      clearTimeout(timer);
      socket?.close();
    },
  };
}
