/**
 * Connexion WebSocket à la régie.
 * L'adresse et le code PIN arrivent par le QR code affiché dans la régie :
 *   http://<ip-de-la-regie>:<port>/remote/?pin=123456
 * Le serveur local (Axum) est livré en phase 1 ; ce module est déjà prêt.
 */

import type { Command, ServerEvent, Snapshot } from "@jubila/core";

export type Status = "connecting" | "online" | "offline" | "needPin" | "badPin";

export interface Connection {
  send(command: Command): void;
  close(): void;
}

const PIN_KEY = "jubila.pin";

/** PIN fourni par le QR code (`?pin=`), sinon celui saisi précédemment. */
export function initialPin(): string {
  const fromUrl = new URLSearchParams(window.location.search).get("pin");
  if (fromUrl) sessionStorage.setItem(PIN_KEY, fromUrl);
  return fromUrl ?? sessionStorage.getItem(PIN_KEY) ?? "";
}

export function rememberPin(pin: string) {
  sessionStorage.setItem(PIN_KEY, pin);
}

export function connect(pin: string, onSnapshot: (s: Snapshot) => void, onStatus: (s: Status) => void): Connection {
  if (!pin) {
    onStatus("needPin");
    return { send() {}, close() {} };
  }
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
      // Mauvais PIN : inutile de réessayer, on redemande le code.
      if (message.type === "error" && message.message.includes("PIN")) {
        closed = true;
        onStatus("badPin");
      }
    };
    socket.onclose = () => {
      if (closed) return;
      onStatus("offline");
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
