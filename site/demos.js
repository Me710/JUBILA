/**
 * Démos vivantes de jubila.org : lit /demos.json (produit par `pnpm captures`)
 * et anime les captures, sur la page d'accueil (lecteur à onglets) comme dans
 * le guide (étapes illustrées). Aucune dépendance.
 */
(async () => {
  const res = await fetch("/demos.json", { cache: "no-cache" }).catch(() => null);
  if (!res?.ok) return;
  const { demos, generated } = await res.json();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) k === "class" ? (n.className = v) : n.setAttribute(k, v);
    n.append(...kids);
    return n;
  };
  const img = (f, eager) =>
    el("img", { src: f.src, width: f.width, height: f.height, alt: f.caption, loading: eager ? "eager" : "lazy", decoding: "async" });

  // ——— Page d'accueil : lecteur ———
  const player = document.querySelector("[data-demo-player]");
  if (player) {
    const tabs = el("div", { class: "demo-tabs", role: "tablist", "aria-label": "Fonctions de Jubila" });
    const screen = el("div", { class: "demo-screen" });
    const caption = el("p", { class: "demo-caption", "aria-live": "polite" });
    const dots = el("div", { class: "demo-dots" });
    const bar = el("div", { class: "demo-bar" }, el("span"));
    const viewer = el("div", { class: "demo-viewer" }, screen, el("div", { class: "demo-foot" }, dots, caption), bar);
    player.append(tabs, viewer);

    let d = 0, f = 0, timer = 0, paused = false;
    const STEP = 4200;

    const buttons = demos.map((demo, i) => {
      const b = el("button", { class: "demo-tab", role: "tab", type: "button" }, el("strong", {}, demo.title), el("span", {}, demo.summary));
      b.addEventListener("click", () => show(i, 0, true));
      tabs.append(b);
      return b;
    });

    function render() {
      const demo = demos[d];
      const fr = demo.frames[f];
      buttons.forEach((b, i) => { b.classList.toggle("on", i === d); b.setAttribute("aria-selected", String(i === d)); });
      viewer.dataset.kind = fr.kind;
      const next = el("figure", { class: "demo-frame" }, img(fr, true));
      screen.append(next);
      requestAnimationFrame(() => next.classList.add("in"));
      [...screen.children].slice(0, -1).forEach((old) => { old.classList.remove("in"); setTimeout(() => old.remove(), 700); });
      caption.textContent = fr.caption;
      dots.replaceChildren(...demo.frames.map((_, i) => {
        const dot = el("button", { type: "button", class: i === f ? "on" : "", "aria-label": `Étape ${i + 1}` });
        dot.addEventListener("click", () => show(d, i, true));
        return dot;
      }));
      // Précharge l'image suivante.
      const nf = demo.frames[f + 1] ?? demos[(d + 1) % demos.length].frames[0];
      new Image().src = nf.src;
      const span = bar.firstElementChild;
      span.style.transition = "none";
      span.style.width = "0";
      if (!reduced && !paused) requestAnimationFrame(() => { span.style.transition = `width ${STEP}ms linear`; span.style.width = "100%"; });
    }

    function show(i, j, user) {
      d = i; f = j;
      render();
      clearTimeout(timer);
      if (user) paused = false;
      schedule();
    }
    function schedule() {
      if (reduced || paused) return;
      timer = setTimeout(() => {
        const demo = demos[d];
        if (f + 1 < demo.frames.length) show(d, f + 1);
        else show((d + 1) % demos.length, 0);
      }, STEP);
    }
    viewer.addEventListener("mouseenter", () => { paused = true; clearTimeout(timer); bar.firstElementChild.style.width = "0"; bar.firstElementChild.style.transition = "none"; });
    viewer.addEventListener("mouseleave", () => { paused = false; schedule(); render(); });
    screen.addEventListener("click", () => show(d, (f + 1) % demos[d].frames.length, true));
    show(0, 0);
  }

  // ——— Guide : étapes illustrées ———
  const guide = document.querySelector("[data-guide]");
  if (guide) {
    const toc = document.querySelector("[data-guide-toc]");
    for (const demo of demos) {
      toc?.append(el("a", { href: `#${demo.id}` }, demo.title));
      const steps = el("ol", { class: "guide-steps" }, ...demo.frames.map((fr, i) =>
        el("li", { class: `guide-step ${fr.kind}` },
          el("div", { class: "guide-text" }, el("span", { class: "n" }, String(i + 1)), el("p", {}, fr.caption)),
          el("figure", {}, img(fr, false)))));
      guide.append(el("section", { id: demo.id, class: "guide-section" }, el("h2", {}, demo.title), el("p", { class: "guide-lede" }, demo.summary), steps));
    }
    const stamp = document.querySelector("[data-generated]");
    if (stamp && generated) stamp.textContent = new Date(`${generated}T12:00:00`).toLocaleDateString("fr-CA", { day: "numeric", month: "long", year: "numeric" });
    if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
  }
})();
