#!/usr/bin/env node
/**
 * Captures de démonstration pour jubila.org (page d'accueil et guide).
 *
 * Construit la régie et la télécommande, les sert en local avec un vrai relais
 * (statistiques sur un Postgres embarqué, PGlite), joue chaque fonction dans
 * Chromium et écrit :
 *   site/img/demo/<démo>-<n>.webp   les images (WebP encodé par Chromium)
 *   site/demos.json                 titres, légendes et ordre des images
 *
 * À relancer après chaque évolution visible :  pnpm captures
 * Playwright doit être installé (npx playwright install chromium), ou
 * PLAYWRIGHT=/chemin/vers/playwright pour en utiliser un existant.
 *
 * Tous les chants montrés sont du domaine public (catalogue libre de Jubila).
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT ?? "playwright");
const OUT = path.join(root, "site/img/demo");
const WWW = path.join(root, "node_modules/.cache/jubila-captures");
const PORT = 4321;
const RELAY = 8799;

// ——— 1. Construire ———
fs.rmSync(WWW, { recursive: true, force: true });
// Le code QR affiche l'adresse publique, pas celle du serveur de capture.
const env = { ...process.env, VITE_JUBILA_REMOTE_URL: "https://app.jubila.org/remote/" };
execSync(`pnpm --filter @jubila/desktop exec vite build --outDir ${WWW} --emptyOutDir`, { cwd: root, stdio: "inherit", env });
execSync(`pnpm --filter @jubila/remote exec vite build --outDir ${WWW}/remote --emptyOutDir`, { cwd: root, stdio: "inherit" });
fs.cpSync(path.join(root, "apps/desktop/public/catalog"), path.join(WWW, "catalog"), { recursive: true });

// ——— 2. Relais + Postgres embarqué, avec quelques paroisses fictives ———
const relayDir = path.join(root, "apps/relay");
const { PGlite } = await import(require.resolve("@electric-sql/pglite", { paths: [relayDir] }));
const { startRelay } = await import(path.join(relayDir, "src/server.ts"));
const { ingest, migrate } = await import(path.join(relayDir, "src/stats.ts"));
const db = new PGlite();
await migrate(db);
const DAY = 86_400_000;
const now = Date.now();
const famous = ["Adeste fideles", "Il est né le divin Enfant", "Les anges dans nos campagnes", "Salve Regina", "Veni Creator Spiritus", "Ave Maria", "Pange lingua", "Magnificat"];
const parishes = [["Notre-Dame-de-Québec", 60], ["Saint-Pierre de Montréal", 44], ["Sainte-Anne", 31], ["Saint-Jean-Baptiste", 0]];
for (const [i, [parish, n]] of parishes.entries()) {
  const plays = Array.from({ length: n }, (_, k) => {
    const s = famous[Math.floor(Math.abs(Math.sin(k * 7 + i)) * famous.length * (k % 3 ? 0.6 : 1)) % famous.length];
    return { songId: s, title: s, at: now - (k * 5 + i) * DAY };
  });
  await ingest(db, { deviceId: `00000000-0000-4000-8000-00000000000${i}`, parish, plays });
}
const relay = startRelay(RELAY, "127.0.0.1", Promise.resolve(db));

// ——— 3. Serveur statique (+ /api et /ws vers le relais) ———
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.startsWith("/api/")) {
    const up = http.request({ host: "127.0.0.1", port: RELAY, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    return void req.pipe(up);
  }
  let f = path.join(WWW, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(WWW, p.startsWith("/remote") ? "remote/index.html" : "index.html");
  res.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
server.on("upgrade", (req, sock, head) => {
  const up = net.connect(RELAY, "127.0.0.1", () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n`);
    up.write(head);
    sock.pipe(up).pipe(sock);
  });
  up.on("error", () => sock.destroy());
});
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${PORT}`;

// ——— 4. Outils ———
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) fs.rmSync(path.join(OUT, f));
const browser = await chromium.launch();
const encoder = await browser.newPage();
const demos = [];
let current;

function demo(id, title, summary) {
  current = { id, title, summary, frames: [] };
  demos.push(current);
}

/** Capture la page, la réduit et l'encode en WebP dans Chromium (aucune dépendance native). */
async function frame(page, caption, { kind = "desktop", width = kind === "phone" ? 390 : 1440 } = {}) {
  await page.mouse.move(2, 2).catch(() => {});
  await page.waitForTimeout(350);
  const png = await page.screenshot();
  const n = current.frames.length + 1;
  const file = `${current.id}-${n}.webp`;
  const target = kind === "phone" ? 520 : 1600;
  const data = await encoder.evaluate(
    async ({ b64, target }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const scale = target / img.naturalWidth;
      const c = document.createElement("canvas");
      c.width = target;
      c.height = Math.round(img.naturalHeight * scale);
      const g = c.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, c.width, c.height);
      return { url: c.toDataURL("image/webp", 0.84), w: c.width, h: c.height };
    },
    { b64: png.toString("base64"), target },
  );
  fs.writeFileSync(path.join(OUT, file), Buffer.from(data.url.split(",")[1], "base64"));
  current.frames.push({ src: `/img/demo/${file}`, caption, kind, width: data.w, height: data.h });
  void width;
}

const desk = await browser.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 2 });
// Démo publique : l'import par lien renvoie une page d'exemple, sans aller sur Internet.
await desk.route("**/api/page?**", (r) =>
  r.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      finalUrl: "https://paroles.exemple.org/minuit-chretiens.html",
      html: `<html><head><title>Minuit, chrétiens - Paroles</title></head><body><nav>Accueil · Noël</nav><h1>Minuit, chrétiens</h1><div class="lyrics">
Minuit, chrétiens, c'est l'heure solennelle<br>Où l'Homme-Dieu descendit jusqu'à nous<br>Pour effacer la tache originelle<br>Et de son Père arrêter le courroux.<br><br>
Le monde entier tressaille d'espérance<br>En cette nuit qui lui donne un Sauveur.<br><br>
Peuple, à genoux, attends ta délivrance.<br>Noël ! Noël ! Voici le Rédempteur !<br>Noël ! Noël ! Voici le Rédempteur !
</div><footer>Placide Cappeau (1847), domaine public</footer></body></html>`,
    }),
  }),
);
const page = await desk.newPage();
page.on("pageerror", (e) => console.error("erreur de page :", e.message));
await page.goto(BASE);
await page.evaluate(() => localStorage.setItem("jubila.parish", "Saint-Jean-Baptiste"));
await page.reload();
await page.waitForTimeout(900);

// ——— Démo : préparer la messe ———
demo("preparer", "Préparer la messe", "Cherchez un chant, ajoutez-le au plan, choisissez le moment liturgique.");
await page.fill(".search", "venite");
await page.waitForTimeout(400);
await frame(page, "Tapez un titre ou une bribe de paroles, même approximative : « venite » retrouve Adeste fideles.");
const add = async (q, moment) => {
  await page.fill(".search", q);
  await page.waitForTimeout(300);
  await page.press(".search", "Enter");
  await page.waitForTimeout(150);
  await page.locator('select[aria-label="Moment de la célébration"]').last().selectOption(moment);
};
await add("adeste", "entree");
await add("kyrie", "penitentiel").catch(() => {});
await add("ave verum", "communion");
await add("salve regina", "marial");
await page.fill(".search", "");
await frame(page, "Entrée ajoute le chant au plan. Chaque chant prend sa place dans le déroulement de la messe.");
const next = page.getByRole("button", { name: /^Suivant/ }).first();
await next.click();
await page.waitForTimeout(150);
await next.click();
await frame(page, "Pendant la célébration, « Suivant » ou la barre d'espace fait avancer les paroles. La diapositive suivante est toujours visible.");

// ——— Démo : la projection ———
demo("projection", "La projection", "Un second écran en plein écran, quatre thèmes, les crédits au pied de chaque diapositive.");
const proj = await desk.newPage();
await proj.setViewportSize({ width: 1280, height: 720 });
await proj.goto(`${BASE}/#/projection`);
await page.bringToFront();
await next.click();
await proj.waitForTimeout(600);
await frame(proj, "Thème Classique : texte blanc sur fond noir, lisible même dans une église lumineuse.");
for (const [id, caption] of [
  ["vitrail", "Thème Vitrail : un bleu profond et lumineux, solennel pour les grandes fêtes."],
  ["aube", "Thème Aube : clair et doux, idéal pour les célébrations de jour."],
]) {
  await page.selectOption('select[aria-label="Thème de projection"]', id);
  await proj.waitForTimeout(500);
  await frame(proj, caption);
}
await page.selectOption('select[aria-label="Thème de projection"]', "classique").catch(() => {});
await proj.close();

// ——— Démo : relier un téléphone ———
demo("telephone", "Le chœur à la télécommande", "Un code QR, un code à six chiffres, et le téléphone fait défiler les paroles.");
await page.getByRole("button", { name: "Relier un téléphone" }).click();
await page.waitForSelector(".pin.big", { timeout: 10000 });
const pin = (await page.textContent(".pin.big")).trim();
await frame(page, "« Relier un téléphone » affiche un code QR puis un code d'accès à six chiffres.");
const phoneCtx = await browser.newContext({ ...devices["iPhone 13"] });
const phone = await phoneCtx.newPage();
await phone.goto(`${BASE}/remote/`);
await phone.waitForTimeout(600);
await phone.fill('input[aria-label="Code PIN"]', pin);
await frame(phone, "Le choriste scanne le code QR, puis entre le code d'accès.", { kind: "phone" });
await phone.getByRole("button", { name: "Se connecter" }).click();
await phone.waitForTimeout(1200);
await frame(phone, "Il voit la diapositive affichée, la suivante, et un grand bouton « Suivant ».", { kind: "phone" });
await phone.getByRole("button", { name: "Plan de la célébration" }).click();
await phone.waitForTimeout(400);
await frame(phone, "Le plan complet est à portée de pouce pour sauter directement à un chant.", { kind: "phone" });
await phoneCtx.close();
await page.keyboard.press("Escape");
await page.getByRole("dialog").getByRole("button", { name: /Fermer|✕/ }).first().click().catch(() => {});
await page.waitForTimeout(300);

// ——— Démo : dépanner avec un lien ———
demo("lien", "Dépanner en direct", "Un chant imprévu ? Collez le lien d'une page de paroles.");
await page.getByRole("button", { name: "Trouver un chant" }).click();
await page.waitForTimeout(250);
await page.getByRole("tab", { name: "Depuis un lien" }).click();
await page.fill('input[type="url"]', "https://paroles.exemple.org/minuit-chretiens.html");
await frame(page, "« Trouver un chant », puis « Depuis un lien » : collez l'adresse de la page.");
await page.getByRole("button", { name: "Importer" }).click();
await page.waitForTimeout(700);
await frame(page, "Jubila extrait les paroles, repère couplets et refrain, et cite la source. Vérifiez, puis enregistrez.");
await page.getByRole("button", { name: "Annuler" }).click().catch(() => {});
await page.waitForTimeout(300);

// ——— Démo : événements ———
demo("evenements", "Une messe, un événement", "Chaque célébration garde son plan ; l'historique se réutilise d'un clic.");
await page.getByRole("button", { name: "Événements" }).click();
await page.waitForTimeout(250);
const dlg = page.getByRole("dialog");
await dlg.locator("input").first().fill("Messe de minuit");
await frame(page, "Donnez un nom et une date à la célébration : le plan en cours y est enregistré.");
await dlg.getByRole("button", { name: /Créer/ }).click();
await page.waitForTimeout(400);
await frame(page, "Le plan porte le nom de l'événement et s'enregistre à chaque modification.");
await page.getByRole("button", { name: "Événements" }).click();
await page.waitForTimeout(300);
await frame(page, "« À venir » et « Historique » : ouvrez, réutilisez ou supprimez une célébration.");
await page.keyboard.press("Escape");
await page.getByRole("dialog").getByRole("button", { name: /Fermer|×/ }).first().click().catch(() => {});
await page.waitForTimeout(200);

// ——— Démo : statistiques ———
demo("statistiques", "Les chants les plus chantés", "Un palmarès par période et par paroisse, à partager si vous le souhaitez.");
const catalog = JSON.parse(fs.readFileSync(path.join(WWW, "catalog/catalog.json"), "utf8"));
const idOf = (title) => (catalog.songs ?? catalog).find((s) => s.title === title)?.id ?? title;
const seeded = ["Adeste fideles", "Salve Regina", "Ave verum corpus", "Veni Creator Spiritus", "Magnificat", "Pange lingua"].flatMap((t, i) =>
  Array.from({ length: 14 - i * 2 }, (_, n) => ({ songId: idOf(t), title: t, at: now - (n * 6 + i + 1) * DAY, eventId: `e${n % 9}`, parish: "Saint-Jean-Baptiste" })),
);
// Écran noir d'abord : le rechargement ne doit pas compter une projection de plus.
await page.getByRole("button", { name: "Écran noir" }).click().catch(() => {});
await page.evaluate((plays) => localStorage.setItem("jubila.plays", JSON.stringify(plays)), seeded);
await page.reload();
await page.waitForTimeout(800);
await page.getByRole("button", { name: "Statistiques" }).click();
await page.waitForTimeout(300);
await frame(page, "Chaque chant projeté est compté une fois par passage. Exportez le palmarès en tableur.");
const sdlg = page.getByRole("dialog", { name: "Statistiques" });
await sdlg.getByRole("checkbox").check();
await page.waitForTimeout(600);
await sdlg.getByRole("button", { name: "Toutes les paroisses" }).click();
await page.waitForTimeout(800);
await frame(page, "Avec l'accord de la paroisse, découvrez les chants qui font vivre les autres communautés.");
await page.keyboard.press("Escape");
await page.waitForTimeout(200);

// ——— Démo : hors ligne ———
demo("hors-ligne", "Hors ligne en un geste", "La messe ne dépend jamais du Wi-Fi de l'église.");
await page.reload();
await page.waitForTimeout(700);
await page.locator(".mode-toggle").click();
await page.waitForTimeout(250);
await page.getByRole("button", { name: "Trouver un chant" }).click();
await page.waitForTimeout(300);
await frame(page, "Hors ligne, Jubila n'utilise que la bibliothèque de l'ordinateur ; le collage de paroles reste possible.");

// ——— 5. Fin ———
fs.writeFileSync(path.join(root, "site/demos.json"), `${JSON.stringify({ generated: new Date().toISOString().slice(0, 10), demos }, null, 2)}\n`);
console.log(`${demos.reduce((n, d) => n + d.frames.length, 0)} captures dans site/img/demo/`);
await browser.close();
server.close();
await relay.close();
process.exit(0);
