/* ==========================================================================
   Landing page: números reais (resumo.js), rotas da ilustração, animações
   ao rolar (IntersectionObserver), contadores, brilho que segue o mouse.
   Com "reduzir movimento" no sistema, tudo aparece pronto, sem animação.
   ========================================================================== */
(() => {
  const R = window.FLUXO_RESUMO || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const nf = new Intl.NumberFormat("pt-BR");
  const nf1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const money = (v) => (v >= 1e6 ? `R$ ${nf1.format(v / 1e6)} mi` : `R$ ${nf.format(Math.round(v))}`);
  const SVGNS = "http://www.w3.org/2000/svg";

  // ---------------------------------------------------------------- números reais da base
  $$("[data-int]").forEach((el) => { if (R[el.dataset.int] != null) el.textContent = nf.format(R[el.dataset.int]); });
  $$("[data-money]").forEach((el) => { if (R[el.dataset.money] != null) el.textContent = money(R[el.dataset.money]); });
  if (R.crescimento12m != null) $("#growthTag").textContent = `${R.crescimento12m >= 0 ? "↑ +" : "↓ "}${nf1.format(R.crescimento12m * 100)}% vs. ano anterior`;
  if (R.datasetMB) $("#mb").textContent = nf1.format(R.datasetMB);
  if (R.inicio) $("#period").textContent = `base: ${R.inicio.split("-").reverse().join("/")} → ${R.fim.split("-").reverse().join("/")}`;

  // receita por região (barras crescem quando aparecem)
  const regions = Object.entries(R.receitaPorRegiao || {});
  const maxReg = Math.max(1, ...regions.map(([, v]) => v));
  $("#regions").innerHTML = regions.map(([name, v], i) => `
    <li style="--d:${200 + i * 110}ms">
      <span class="rg-name">${name}</span>
      <span class="rg-track"><i style="--w:${(v / maxReg) * 100}%"></i></span>
      <span class="rg-val">${money(v)}</span>
    </li>`).join("");

  // ---------------------------------------------------------------- rotas da ilustração
  // posições aproximadas das capitais (longitude/latitude projetadas no quadro 560×500)
  const HUB = [365, 352];
  const CITIES = [
    ["AM", "Manaus", 211, 121], ["PA", "Belém", 343, 103], ["CE", "Fortaleza", 458, 128], ["PE", "Recife", 500, 177],
    ["BA", "Salvador", 458, 233], ["DF", "Brasília", 350, 265], ["MT", "Cuiabá", 256, 262], ["MG", "Belo Horizonte", 396, 311],
    ["RJ", "Rio de Janeiro", 412, 345], ["PR", "Curitiba", 334, 378], ["RS", "Porto Alegre", 306, 428],
  ];
  const routesG = $("#routes"), citiesG = $("#cities");
  CITIES.forEach(([uf, name, x, y], i) => {
    const [hx, hy] = HUB, mx = (hx + x) / 2, my = (hy + y) / 2;
    const dx = x - hx, dy = y - hy, len = Math.hypot(dx, dy);
    const k = Math.min(0.35, 40 / len + 0.12);              // rotas curtas curvam proporcionalmente mais
    const cx = mx - dy * k, cy = my + dx * k;                // ponto de controle perpendicular → curva
    const path = document.createElementNS(SVGNS, "path");
    path.setAttribute("d", `M${hx} ${hy} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x} ${y}`);
    path.setAttribute("id", `r${i}`);
    path.setAttribute("class", "ld-route");
    path.style.setProperty("--d", `${i * 140}ms`);
    routesG.appendChild(path);
    // pacote viajando pela rota
    const pkt = document.createElementNS(SVGNS, "circle");
    pkt.setAttribute("r", "3.2");
    pkt.setAttribute("class", "ld-packet");
    const mo = document.createElementNS(SVGNS, "animateMotion");
    mo.setAttribute("dur", `${2.6 + (len / 140)}s`);
    mo.setAttribute("begin", `${(i * 0.37).toFixed(2)}s`);
    mo.setAttribute("repeatCount", "indefinite");
    mo.setAttribute("keyPoints", "0;1");
    mo.setAttribute("keyTimes", "0;1");
    mo.setAttribute("calcMode", "spline");
    mo.setAttribute("keySplines", ".45 0 .3 1");
    const mp = document.createElementNS(SVGNS, "mpath");
    mp.setAttribute("href", `#r${i}`);
    mo.appendChild(mp); pkt.appendChild(mo); routesG.appendChild(pkt);
    // cidade
    const g = document.createElementNS(SVGNS, "g");
    g.setAttribute("class", "ld-city");
    g.setAttribute("transform", `translate(${x} ${y})`);
    g.style.setProperty("--d", `${300 + i * 140}ms`);
    g.innerHTML = `<circle class="ld-city-ring" r="7"/><circle class="ld-city-dot" r="3.5"/><text x="9" y="4">${uf}</text><title>${name}</title>`;
    citiesG.appendChild(g);
  });
  if (reduce) $(".ld-map").pauseAnimations?.();

  // ---------------------------------------------------------------- revelar ao rolar
  const counters = new Set();
  function countUp(el) {
    if (counters.has(el)) return;
    counters.add(el);
    const to = el.dataset.to != null ? +el.dataset.to : R[el.dataset.count];
    if (to == null) return;
    if (reduce) { el.textContent = nf.format(to); return; }
    const t0 = performance.now(), dur = 1500;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);   // desacelera no fim
      el.textContent = nf.format(Math.round(to * e));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const show = (el) => {
    el.classList.add("is-visible");
    $$("[data-count]", el).forEach(countUp);
    if (el.matches("[data-count]")) countUp(el);
  };
  if (reduce || !("IntersectionObserver" in window)) {
    $$("[data-reveal]").forEach(show);
  } else {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (en.isIntersecting) { show(en.target); io.unobserve(en.target); }
    }), { threshold: 0.18, rootMargin: "0px 0px -6% 0px" });
    $$("[data-reveal]").forEach((el) => io.observe(el));
  }

  // ---------------------------------------------------------------- brilho que segue o mouse nos cards
  document.addEventListener("pointermove", (e) => {
    const card = e.target.closest?.(".ld-card");
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${e.clientX - r.left}px`);
    card.style.setProperty("--my", `${e.clientY - r.top}px`);
  });

  // ---------------------------------------------------------------- barra de navegação e parallax leve
  const nav = $("#nav"), visual = $("#heroVisual");
  let ticking = false;
  addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      nav.classList.toggle("is-scrolled", scrollY > 12);
      if (!reduce && scrollY < innerHeight * 1.2) visual.style.setProperty("--py", `${scrollY * -0.08}px`);
      ticking = false;
    });
  }, { passive: true });

  // ---------------------------------------------------------------- claro/escuro (mesma preferência do painel)
  const themeBtn = $("#themeBtn");
  const paintBtn = () => {
    const dark = NX.theme.resolvedMode() === "dark";
    themeBtn.textContent = dark ? "☀" : "◐";
    themeBtn.setAttribute("aria-label", dark ? "Mudar para o modo claro" : "Mudar para o modo escuro");
  };
  themeBtn.addEventListener("click", () => { NX.theme.set({ mode: NX.theme.resolvedMode() === "dark" ? "light" : "dark" }); paintBtn(); });
  paintBtn();
})();
