import { describe, expect, it } from "vitest";
import { decodeEntities, extractLyrics, pageTitle, songFromWebPage } from "../src/webpage.js";

// Pages factices, construites comme les sites de paroles courants (texte inventé).
const BR_PAGE = `<!doctype html><html><head><title>Paroles Chant de démonstration - Groupe Test - Site de paroles</title>
<meta property="og:title" content="Groupe Test - Chant de d&eacute;monstration (paroles)">
<script>var x = "<div>pas des paroles</div>";</script></head><body>
<header><nav><a href="/">Accueil</a> <a href="/a">Artistes</a></nav></header>
<div class="menu"><a href="/1">Un</a><br><a href="/2">Deux</a><br><a href="/3">Trois</a></div>
<h1>Chant de démonstration</h1>
<p>Ce site présente des milliers de paroles de chansons françaises et internationales, classées par artiste, par album et par année de sortie, avec des traductions.</p>
<div id="lyrics">
Première ligne du couplet<br>
Deuxième ligne du couplet<br>
<br>
Refrain qui revient toujours<br>
Refrain qui revient encore<br>
<br>
Autre couplet, ligne un<br>
Autre couplet, ligne deux<br>
<br>
Refrain qui revient toujours<br>
Refrain qui revient encore
</div>
<footer>© Site de paroles · <a href="/cgu">CGU</a></footer>
</body></html>`;

const P_PAGE = `<html><head><title>Hymne d&#39;exemple | Blogue paroissial</title></head><body>
<article><h1>Hymne d&#8217;exemple</h1>
<p>Strophe un, première ligne,<br/>strophe un, deuxième ligne.</p>
<p>Strophe deux, première ligne,<br/>strophe deux, deuxième ligne.</p>
<p>Strophe trois, première ligne,<br/>strophe trois, deuxième ligne.</p>
</article>
<aside><ul><li><a href="/x">Article récent</a></li><li><a href="/y">Autre article</a></li></ul></aside>
</body></html>`;

describe("extraction des paroles d'une page web", () => {
  it("trouve le bloc à <br>, ignore menus, scripts et prose", () => {
    const text = extractLyrics(BR_PAGE)!;
    expect(text.split("\n")[0]).toBe("Première ligne du couplet");
    expect(text).not.toContain("Accueil");
    expect(text).not.toContain("milliers");
    expect(text).not.toContain("CGU");
  });

  it("réunit des paragraphes consécutifs en couplets", () => {
    const song = songFromWebPage(P_PAGE, "https://www.exemple.org/hymne")!;
    expect(song.title).toBe("Hymne d’exemple");
    expect(song.sections.map((s) => s.id)).toEqual(["V1", "V2", "V3"]);
    expect(song.credits.source).toBe("exemple.org — https://www.exemple.org/hymne");
  });

  it("repère le refrain répété", () => {
    const song = songFromWebPage(BR_PAGE, "https://paroles.test/x")!;
    expect(song.order).toEqual(["V1", "C", "V2", "C"]);
  });

  it("nettoie le titre", () => {
    expect(pageTitle("<title>Paroles de Mon Chant - Lyrics</title>")).toBe("Mon Chant");
    expect(decodeEntities("L&#39;&eacute;t&eacute; &amp; &#x153;uvre")).toBe("L'été & œuvre");
  });

  it("renvoie null quand rien ne ressemble à un chant", () => {
    expect(extractLyrics("<p>Un simple paragraphe de texte suivi qui ne contient aucune parole de chant et qui parle longuement de tout autre chose que de musique, sans retour à la ligne.</p>")).toBeNull();
  });
});
