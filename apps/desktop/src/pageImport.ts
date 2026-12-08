/** Télécharger une page web choisie par l'utilisateur et en extraire un chant. */

import { songFromWebPage, type Song } from "@jubila/core";
import { inTauri } from "./bridge";

const API = import.meta.env.VITE_JUBILA_API_URL ?? `${import.meta.env.BASE_URL}api`;

export function looksLikeUrl(text: string): boolean {
  return /^(https?:\/\/|www\.)\S+\.\S+/i.test(text.trim());
}

export function normalizeUrl(text: string): string {
  const t = text.trim();
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

async function fetchHtml(url: string): Promise<{ finalUrl: string; html: string }> {
  if (inTauri) {
    const { invoke } = await import("@tauri-apps/api/core");
    try {
      return await invoke<{ finalUrl: string; html: string }>("fetch_page", { url });
    } catch (e) {
      throw new Error(String(e));
    }
  }
  let res: Response;
  try {
    res = await fetch(`${API}/page?url=${encodeURIComponent(url)}`);
  } catch {
    throw new Error("Pas de connexion au service d'import.");
  }
  const body = (await res.json().catch(() => ({}))) as { finalUrl?: string; html?: string; error?: string };
  if (!res.ok || body.html === undefined) throw new Error(body.error ?? "Import indisponible ici.");
  return { finalUrl: body.finalUrl ?? url, html: body.html };
}

export async function importFromUrl(raw: string): Promise<Song> {
  const url = normalizeUrl(raw);
  const page = await fetchHtml(url);
  const song = songFromWebPage(page.html, page.finalUrl);
  if (!song) throw new Error("Je ne trouve pas de paroles sur cette page. Copiez-les et utilisez « Coller des paroles ».");
  return song;
}
