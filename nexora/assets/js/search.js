/* ==========================================================================
   Aba "Pesquisa": busca textual sobre os itens vendidos (respeita período e
   filtros globais), com resumo do resultado, ordenação, paginação, atalhos
   (clicar no pedido/cliente filtra por ele) e exportação do resultado.
   ========================================================================== */
window.NX = window.NX || {};
NX.views = NX.views || {};

NX.views.search = (() => {
  const { store, fmt, ui } = NX;
  const { D } = store;
  const C = store.cols;
  const $ = (s) => document.querySelector(s);
  const PAGE = 25;
  const st = { q: "", status: null, sort: "date", dir: -1, page: 0, hits: [] };
  let ctx = null;

  // ---- controles
  $("#fStatus").innerHTML = `<option value="">Todos</option>` + D.dim.status.map((s, i) => `<option value="${i}">${s}</option>`).join("");
  ui.enhance($("#fStatus").closest(".select"));
  $("#fStatus").addEventListener("change", (e) => {
    st.status = e.target.value === "" ? null : +e.target.value;
    $("#fStatus").closest(".select").classList.toggle("is-set", st.status != null);
    run(true);
  });

  const input = $("#q");
  let timer;
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { st.q = input.value; run(true); }, 180); });
  input.addEventListener("keydown", (e) => { if (e.key === "Escape" && input.value) { input.value = ""; st.q = ""; run(true); } });
  const setQuery = (q) => { input.value = q; st.q = q; run(true); input.focus(); };

  const lastOrder = C.order[store.N - 1];
  const examples = [
    ["Pulse SP", "produto + estado"],
    ["Notebooks 2026-11", "categoria + mês"],
    ["cancelado app", "status + canal"],
    ["Nordeste Wearables", "região + categoria"],
    [`#${lastOrder}`, "um pedido"],
    [`cliente:${C.cust[store.N - 1]}`, "um cliente"],
  ];
  $("#searchHints").insertAdjacentHTML("beforeend", examples.map(([q, hint]) =>
    `<button type="button" class="chip-btn" data-q="${ui.esc(q)}" title="${hint}"><code>${ui.esc(q)}</code></button>`).join(""));
  $("#searchHints").addEventListener("click", (e) => { const b = e.target.closest("[data-q]"); if (b) setQuery(b.dataset.q); });

  // ---- tabela
  const COLS = [
    { key: "date", label: "Data", sort: true },
    { key: "order", label: "Pedido", sort: true },
    { key: "cust", label: "Cliente" },
    { key: "prod", label: "Produto" },
    { key: "cat", label: "Categoria" },
    { key: "ch", label: "Canal" },
    { key: "uf", label: "UF" },
    { key: "st", label: "Status" },
    { key: "qty", label: "Qtd.", sort: true, num: true },
    { key: "rev", label: "Receita", sort: true, num: true },
  ];
  const SORT_KEY = {
    date: (i) => C.day[i] * 24 + C.hour[i],
    order: (i) => C.order[i],
    qty: (i) => C.qty[i],
    rev: (i) => C.revenue[i],
  };

  $("#searchTable").addEventListener("click", (e) => {
    const s = e.target.closest("[data-sort]");
    if (s) {
      const k = s.dataset.sort;
      st.dir = st.sort === k ? -st.dir : -1;
      st.sort = k;
      return run(true);
    }
    const o = e.target.closest("[data-order]"); if (o) return setQuery(`#${o.dataset.order}`);
    const c = e.target.closest("[data-cust]"); if (c) return setQuery(`cliente:${c.dataset.cust}`);
  });
  $("#pager").addEventListener("click", (e) => {
    const b = e.target.closest("[data-page]");
    if (b && !b.disabled) { st.page += +b.dataset.page; paint(); $("#searchTable").scrollIntoView({ block: "nearest" }); }
  });
  $("#searchExport").addEventListener("click", exportCSV);

  // ---- execução
  function render(c) { ctx = c; run(true); }

  function run(resetPage) {
    if (!ctx) return;
    const t0 = performance.now();
    const hits = store.search(ctx.p.range, ctx.f, st.q, st.status);
    const key = SORT_KEY[st.sort];
    hits.sort((a, b) => (key(a) - key(b)) * st.dir || (C.order[a] - C.order[b]) * st.dir);
    st.hits = hits;
    st.ms = performance.now() - t0;
    if (resetPage) st.page = 0;
    paint();
  }

  function paint() {
    const hits = st.hits;
    // resumo do resultado
    const orders = new Set(), custs = new Set();
    let rev = 0, units = 0;
    for (const i of hits) {
      orders.add(C.order[i]); custs.add(C.cust[i]); units += C.qty[i];
      if (C.status[i] === 0) rev += C.revenue[i];
    }
    const stat = (l, v) => `<div class="stat"><div class="stat-label">${l}</div><div class="stat-value">${v}</div></div>`;
    $("#searchStats").innerHTML = stat("Itens encontrados", fmt.int(hits.length)) + stat("Pedidos", fmt.int(orders.size)) +
      stat("Receita (entregues)", fmt.money(rev)) + stat("Clientes", fmt.int(custs.size));

    const sortLabel = COLS.find((c) => c.key === st.sort).label.toLowerCase();
    $("#searchSub").textContent = `${st.q.trim() ? `“${st.q.trim()}” · ` : ""}${fmt.int(hits.length)} itens em ${Math.max(1, Math.round(st.ms))} ms · ordenado por ${sortLabel} (${st.dir < 0 ? "maior primeiro" : "menor primeiro"})`;

    // cabeçalho ordenável
    const thead = `<thead><tr>${COLS.map((c) => {
      const on = st.sort === c.key;
      const aria = c.sort ? ` aria-sort="${on ? (st.dir < 0 ? "descending" : "ascending") : "none"}"` : "";
      const inner = c.sort ? `<button type="button" data-sort="${c.key}">${c.label}<span class="sort-ind" aria-hidden="true">${on ? (st.dir < 0 ? "▼" : "▲") : "↕"}</span></button>` : c.label;
      return `<th class="${c.num ? "num" : ""}"${aria}>${inner}</th>`;
    }).join("")}</tr></thead>`;

    const from = st.page * PAGE, page = hits.slice(from, from + PAGE);
    const rows = page.map((i) => {
      const [name, catIdx, sku] = D.dim.produtos[C.product[i]];
      const iso = store.isoOf(C.day[i]);
      return `<tr>
        <td class="date">${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${String(C.hour[i]).padStart(2, "0")}h</td>
        <td><button type="button" class="link-btn" data-order="${C.order[i]}" title="Ver todos os itens deste pedido">#${C.order[i]}</button></td>
        <td><button type="button" class="link-btn" data-cust="${C.cust[i]}" title="Ver compras deste cliente">${C.cust[i]}</button>${C.isNew[i] ? ` <span class="muted" style="font-size:11px">novo</span>` : ""}</td>
        <td><span class="prod">${name}</span><span class="sku">${sku}</span></td>
        <td class="cat">${D.dim.categorias[catIdx]}</td>
        <td>${D.dim.canais[C.channel[i]]}</td>
        <td title="${D.dim.regioes[C.uf[i]]}">${D.dim.ufs[C.uf[i]]}</td>
        <td><span class="status s${C.status[i]}">${D.dim.status[C.status[i]]}</span></td>
        <td class="num">${fmt.int(C.qty[i])}</td>
        <td class="num"><strong>${fmt.money(C.revenue[i], { compact: false })}</strong></td>
      </tr>`;
    }).join("");
    const empty = `<tr><td colspan="${COLS.length}" class="empty">Nenhum item encontrado${st.q.trim() ? ` para “${ui.esc(st.q.trim())}”` : ""}. Tente menos termos, outro status ou um período maior.</td></tr>`;
    $("#searchTable").innerHTML = `${thead}<tbody>${rows || empty}</tbody>`;

    // paginação
    const pages = Math.max(1, Math.ceil(hits.length / PAGE));
    $("#pager").innerHTML = hits.length ? `
      <span>Mostrando ${fmt.int(from + 1)}–${fmt.int(from + page.length)} de ${fmt.int(hits.length)} itens · página ${st.page + 1} de ${fmt.int(pages)}</span>
      <span class="pager-btns">
        <button type="button" data-page="-1" ${st.page === 0 ? "disabled" : ""}>← Anterior</button>
        <button type="button" data-page="1" ${st.page >= pages - 1 ? "disabled" : ""}>Próxima →</button>
      </span>` : "";
    $("#searchExport").disabled = !hits.length;
  }

  function exportCSV() {
    const cell = (v) => (/[;"\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v);
    const lines = ["data;hora;pedido;cliente;cliente_novo;produto;sku;categoria;canal;uf;regiao;status;quantidade;receita;custo"];
    for (const i of st.hits) {
      const [name, catIdx, sku] = D.dim.produtos[C.product[i]];
      lines.push([store.isoOf(C.day[i]), C.hour[i], C.order[i], C.cust[i], C.isNew[i], name, sku, D.dim.categorias[catIdx],
        D.dim.canais[C.channel[i]], D.dim.ufs[C.uf[i]], D.dim.regioes[C.uf[i]], D.dim.status[C.status[i]],
        C.qty[i], C.revenue[i], C.cost[i]].map(cell).join(";"));
    }
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "fluxo_pesquisa.csv" });
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /** Abre a aba já pesquisando um termo (drill-down vindo de outra aba). */
  function open(q) { input.value = q; st.q = q; location.hash = "#/pesquisa"; }

  return { render, open };
})();
