/* ==========================================================================
   Componentes de interface.
   enhance(): troca o popup nativo do <select> (que segue o tema do sistema
   operacional e destoa do painel) por um listbox no padrão visual do site.
   O <select> original continua no DOM como fonte da verdade: o valor e o
   evento "change" são os dele, então quem já ouvia o <select> não muda nada.
   Teclado: ↑ ↓ Home End Enter Espaço Esc Tab e busca pela letra inicial.
   ========================================================================== */
window.NX = window.NX || {};

NX.ui = (() => {
  const instances = [];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function enhance(wrap) {
    const sel = wrap.querySelector("select");
    const label = wrap.querySelector(".select-label");
    const labelText = label.textContent.trim();
    const id = sel.id;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "select-trigger";
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", `${id}-menu`);

    const menu = document.createElement("ul");
    menu.className = "select-menu";
    menu.id = `${id}-menu`;
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", labelText);
    menu.tabIndex = -1;
    menu.hidden = true;

    sel.hidden = true;
    sel.tabIndex = -1;
    wrap.append(btn, menu);

    let active = 0;
    const count = () => sel.options.length;

    function sync() {
      const o = sel.options[sel.selectedIndex];
      btn.innerHTML = `<span class="select-value">${esc(o ? o.text : "")}</span>`;
      btn.setAttribute("aria-label", `${labelText}: ${o ? o.text : ""}`);
    }
    function build() {
      menu.innerHTML = [...sel.options].map((o, i) =>
        `<li role="option" id="${id}-o${i}" data-i="${i}" aria-selected="${i === sel.selectedIndex}">${esc(o.text)}</li>`).join("");
    }
    function highlight(i) {
      const n = count();
      active = ((i % n) + n) % n;
      [...menu.children].forEach((li, k) => li.classList.toggle("is-active", k === active));
      menu.setAttribute("aria-activedescendant", `${id}-o${active}`);
      menu.children[active]?.scrollIntoView({ block: "nearest" });
    }
    function open() {
      instances.forEach((x) => x !== api && x.close(false));
      build();
      menu.hidden = false;
      wrap.classList.add("is-open");
      btn.setAttribute("aria-expanded", "true");
      highlight(Math.max(0, sel.selectedIndex));
      menu.focus({ preventScroll: true });
    }
    function close(returnFocus = true) {
      if (menu.hidden) return;
      menu.hidden = true;
      wrap.classList.remove("is-open");
      btn.setAttribute("aria-expanded", "false");
      if (returnFocus) btn.focus({ preventScroll: true });
    }
    function choose(i) {
      if (sel.selectedIndex !== i) {
        sel.selectedIndex = i;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      }
      sync();
      close();
    }

    btn.addEventListener("click", () => (menu.hidden ? open() : close()));
    btn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(); }
    });
    label.addEventListener("click", () => btn.click());
    menu.addEventListener("click", (e) => { const li = e.target.closest("li"); if (li) choose(+li.dataset.i); });
    menu.addEventListener("mousemove", (e) => { const li = e.target.closest("li"); if (li && +li.dataset.i !== active) highlight(+li.dataset.i); });
    menu.addEventListener("keydown", (e) => {
      const keys = {
        ArrowDown: () => highlight(active + 1), ArrowUp: () => highlight(active - 1),
        Home: () => highlight(0), End: () => highlight(count() - 1),
        Enter: () => choose(active), " ": () => choose(active), Escape: () => close(),
      };
      if (keys[e.key]) { e.preventDefault(); keys[e.key](); return; }
      if (e.key === "Tab") { close(false); return; }
      if (e.key.length === 1) { // busca pela letra inicial
        const k = e.key.toLowerCase();
        const opts = [...sel.options];
        const next = opts.findIndex((o, i) => i > active && o.text.toLowerCase().startsWith(k));
        const first = opts.findIndex((o) => o.text.toLowerCase().startsWith(k));
        if (next >= 0 || first >= 0) highlight(next >= 0 ? next : first);
      }
    });
    menu.addEventListener("focusout", (e) => { if (!wrap.contains(e.relatedTarget)) close(false); });

    const api = { sync, close, wrap };
    instances.push(api);
    sync();
    return api;
  }

  document.addEventListener("pointerdown", (e) => {
    instances.forEach((x) => { if (!x.wrap.contains(e.target)) x.close(false); });
  });

  /** Atualiza o texto dos gatilhos depois de mudanças feitas por código (ex.: "Limpar filtros"). */
  const syncAll = () => instances.forEach((x) => x.sync());

  /**
   * As três faixas da meta, em frases — usado no painel de metas e no primeiro acesso.
   * tol = quanto abaixo da meta ainda é aceitável (0,10 = 10%). down = "quanto menor, melhor".
   */
  function zones(tol, down = false) {
    const p = (v) => `${Math.round(v * 1000) / 10}`.replace(".", ",");
    const above = 1 / (1 - tol) - 1;   // "menor é melhor": 10% de tolerância ≈ até 11% acima do limite
    const z = down
      ? [["critical", "▼", "Muito acima do limite", `mais de ${p(above)}% acima`],
         ["warning", "!", "Pouco acima do limite", `até ${p(above)}% acima`],
         ["good", "●", "Dentro do limite", "no limite ou abaixo"]]
      : [["critical", "▼", "Longe da meta", `abaixo de ${p(1 - tol)}%`],
         ["warning", "!", "Perto da meta", `de ${p(1 - tol)}% a 100%`],
         ["good", "●", "Dentro da meta", "100% da meta ou mais"]];
    return `<div class="zones" role="list">${z.map(([lv, ico, name, range]) =>
      `<div class="zone z-${lv}" role="listitem"><b><span aria-hidden="true">${ico}</span> ${name}</b><small>${range}${down || lv === "good" ? "" : " da meta"}</small></div>`).join("")}</div>`;
  }

  return { enhance, syncAll, esc, zones };
})();
