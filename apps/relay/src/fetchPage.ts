/**
 * Récupération d'une page web pour la régie web (import de paroles par lien).
 * Le navigateur ne peut pas lire une page d'un autre site (CORS) ; ce service
 * le fait à sa place, avec les garde-fous d'un proxy public :
 * http(s) seulement, aucune adresse privée ou locale (y compris après
 * redirection), taille, délai et débit bornés, HTML seulement.
 */

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const PAGE_LIMIT = 3 * 1024 * 1024;
const MAX_REDIRECTS = 5;

// Pas de propriété de paramètre (`readonly status = 400`) : Node exécute ce
// fichier en retirant seulement les types, et refuse cette syntaxe.
export class FetchError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Adresse IP non routable sur Internet (réseau local, boucle, lien local…). */
export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number) as [number, number];
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") ||
    v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb") || v6.startsWith("ff");
}

type Resolver = (host: string) => Promise<string[]>;
const defaultResolver: Resolver = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

export async function checkUrl(raw: string, resolve: Resolver = defaultResolver): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchError("Adresse invalide.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new FetchError("Seules les adresses http(s) sont acceptées.");
  if (url.username || url.password) throw new FetchError("Adresse refusée.");
  if (url.port && !["80", "443"].includes(url.port)) throw new FetchError("Port refusé.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : await resolve(host).catch(() => {
    throw new FetchError("Site introuvable.", 502);
  });
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new FetchError("Adresse refusée.");
  return url;
}

export async function fetchPage(raw: string, resolve?: Resolver): Promise<{ finalUrl: string; html: string }> {
  let url = await checkUrl(raw, resolve);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
      headers: { "user-agent": "Jubila/0.1 (import de paroles)", accept: "text/html,application/xhtml+xml" },
    }).catch(() => {
      throw new FetchError("Page injoignable.", 502);
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = await checkUrl(new URL(res.headers.get("location")!, url).toString(), resolve);
      continue;
    }
    if (!res.ok) throw new FetchError(`Le site a répondu ${res.status}.`, 502);
    const type = res.headers.get("content-type") ?? "";
    if (type && !/text\/html|application\/xhtml|text\/plain/.test(type)) throw new FetchError("Ce lien n'est pas une page web.", 415);
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > PAGE_LIMIT) {
        await reader.cancel();
        throw new FetchError("Page trop volumineuse.", 413);
      }
      chunks.push(value);
    }
    const charset = /charset=([\w-]+)/i.exec(type)?.[1] ?? "utf-8";
    let html: string;
    try {
      html = new TextDecoder(charset).decode(Buffer.concat(chunks));
    } catch {
      html = new TextDecoder("utf-8").decode(Buffer.concat(chunks));
    }
    return { finalUrl: url.toString(), html };
  }
  throw new FetchError("Trop de redirections.", 502);
}
