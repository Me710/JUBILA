/**
 * Mode En ligne / Hors ligne choisi par l'utilisateur.
 * Hors ligne : seule la bibliothèque locale sert ; ni synchronisation du
 * catalogue, ni recherche ou import sur Internet. Utile à l'église quand le
 * réseau est capricieux : rien ne tente de se connecter en pleine messe.
 */

import { useSyncExternalStore } from "react";

const KEY = "jubila.offline";
const listeners = new Set<() => void>();

export function forcedOffline(): boolean {
  return localStorage.getItem(KEY) === "1";
}

export function setForcedOffline(value: boolean) {
  localStorage.setItem(KEY, value ? "1" : "0");
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener("online", l);
  window.addEventListener("offline", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("online", l);
    window.removeEventListener("offline", l);
  };
};

/** `online` : Internet utilisable (choix de l'utilisateur et réseau disponible). */
export function useOnlineMode() {
  const forced = useSyncExternalStore(subscribe, forcedOffline);
  const network = useSyncExternalStore(subscribe, () => navigator.onLine);
  return { online: !forced && network, forced, network, setForcedOffline };
}
