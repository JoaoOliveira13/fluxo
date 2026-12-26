/* ==========================================================================
   Aba "Vendas por mês": tabela mês a mês (com mix de categorias) e detalhe
   do mês escolhido — o que vendeu (categorias, produtos), quanto (receita,
   pedidos, ticket, margem, comparações) e onde (canal, região, UF).
   ========================================================================== */
window.NX = window.NX || {};
NX.views = NX.views || {};

NX.views.monthly = (() => {
  const { store, fmt, charts } = NX;
  const { D } = store;
  const T = charts.T;
  const $ = (s) => document.querySelector(s);
  const nCat = D.dim.categorias.length;
  // categoria i e canal i usam a série i (cor segue a entidade); lidas na hora, para seguir o tema
  const miOf = store.monthOf;
  const label = (mi) => fmt.monthLong(...store.monthToYM(mi));

  let selected = null;     // mês absoluto em foco
  let last = null;         // último contexto, para re-renderizar ao trocar de mês

  // ---------------------------------------------------------------- render
  function render(ctx) {
    last = ctx;
    $("#mLegend").innerHTML = D.dim.categorias.map((c, i) =>
      `<span class="legend-item"><i class="legend-key dot" style="background:${T.series[i]}"></i>${c}</span>`).join("");
    const { p, f, consolidated } = ctx;
    const all = store.aggregate(store.period("all").range, f);   // m0 = 0 → índice = mês absoluto
    const first = miOf(p.range[0]), lastMi = miOf(p.range[1]);
    const list = [];
    for (let mi = lastMi; mi >= first; mi--) list.push(mi);       // mais recente primeiro
    if (selected == null || selected < first || selected > lastMi) selected = lastMi;

    renderTable(all, list, consolidated);
    renderDetail(all, f, first, lastMi, consolidated);
  }

  const kpis = store.kpis;
  const G = NX.goals;

  /**
   * Bases de comparação de um mês. No mês em andamento, compara os MESMOS DIAS
   * (ex.: 1–18/11 vs. 1–18/10 e 1–18/11 do ano anterior) — senão um mês pela metade parece uma queda.
   */
  function bases(mi, M, f) {
    if (!store.isPartial(mi)) return { pm: M[mi - 1] || null, py: M[mi - 12] || null, partial: false };
    const r = store.monthRange(mi), n = r[1] - r[0];
    const prevStart = store.monthRange(mi - 1)?.[0];
    return {
      pm: prevStart != null ? store.aggregate([prevStart, prevStart + n], f) : null,
      py: mi >= 12 ? store.aggregate(store.shiftRange(r), f) : null,
      partial: true,
    };
  }
  const untilTxt = () => { const iso = store.isoOf(store.today()); return `até ${iso.slice(8, 10)}/${iso.slice(5, 7)}`; };
  /** Meta de receita de um mês: % atingido (ou projetado, no mês em andamento) com o semáforo. */
  function monthGoal(mi, real) {
    const range = store.monthRange(mi);
    const e = G.evaluate("revenue", { key: "mes", range }, real);
    if (e.target == null) return null;
    const r = e.open ? e.projRatio : e.ratio;
    return { e, r };
  }

  // ---------------------------------------------------------------- tabela mês a mês
  function renderTable(all, list, consolidated) {
    const M = all.months;
    const head = ["Mês", "Pedidos", "Receita", "vs. mês ant.", "vs. ano ant.", "Ticket médio", "Margem", ...(consolidated ? ["Meta"] : []), "Mix de categorias"];
    const numCols = new Set([1, 2, 3, 4, 5, 6, 7]);
    $("#monthTable thead").innerHTML = `<tr>${head.map((h, i) =>
      `<th class="${h === "Mix de categorias" ? "mix-col" : numCols.has(i) ? "num" : ""}">${h}</th>`).join("")}</tr>`;

    $("#monthTable tbody").innerHTML = list.map((mi) => {
      const m = M[mi], k = kpis(m), b = bases(mi, M, last.f);
      const mm = fmt.delta(m.revenue, b.pm?.revenue), yy = fmt.delta(m.revenue, b.py?.revenue);
      const mix = D.dim.categorias.map((_, c) => all.catMonth[mi * nCat + c]);
      const g = consolidated ? monthGoal(mi, m.revenue) : null;
      const meta = consolidated ? `<td class="num">${g ? `<span class="goal-cell" data-tip="${NX.ui.esc(`${g.e.open ? "Projeção de fechamento" : "Realizado"} ÷ meta de ${fmt.money(g.e.target)}. ${g.e.explain}`)}" tabindex="0"><i class="dot dot-${g.e.level}" aria-hidden="true"></i>${fmt.pct(g.r, 0)}${g.e.open ? "*" : ""}</span>` : "—"}</td>` : "";
      return `<tr data-mi="${mi}" tabindex="0" class="${mi === selected ? "is-selected" : ""}"${mi === selected ? ` aria-current="true"` : ""}>
        <td class="mname">${label(mi)}${b.partial ? ` <span class="muted partial-tag">(${untilTxt()})</span>` : ""}</td>
        <td class="num">${fmt.int(m.orders)}</td>
        <td class="num"><strong>${fmt.money(m.revenue)}</strong></td>
        <td class="num">${mm.value == null ? "—" : mm.html}</td>
        <td class="num">${yy.value == null ? "—" : yy.html}</td>
        <td class="num">${fmt.money(k.ticket, { compact: false })}</td>
        <td class="num">${fmt.pct(k.margin)}</td>
        ${meta}
        <td>${mixBar(mix, m.revenue, mi)}</td>
      </tr>`;
    }).join("") || `<tr><td colspan="${head.length}" class="empty">Sem vendas no recorte.</td></tr>`;

    // total do período
    const tot = list.reduce((a, mi) => {
      const m = M[mi];
      a.orders += m.orders; a.revenue += m.revenue; a.cost += m.cost; a.delivered += m.delivered; a.lost += m.lost;
      if (consolidated) a.target += G.resolve("revenue", mi).value ?? 0;
      return a;
    }, { orders: 0, revenue: 0, cost: 0, delivered: 0, lost: 0, target: 0 });
    const tk = kpis(tot);
    $("#monthTable tfoot").innerHTML = `<tr>
      <td>Total · ${list.length} meses</td><td class="num">${fmt.int(tot.orders)}</td><td class="num">${fmt.money(tot.revenue)}</td>
      <td></td><td></td>
      <td class="num">${fmt.money(tk.ticket, { compact: false })}</td>
      <td class="num">${fmt.pct(tk.margin)}</td>
      ${consolidated ? `<td class="num">${tot.target ? fmt.pct(tot.revenue / tot.target, 0) : "—"}</td>` : ""}<td></td></tr>`;

    const tbody = $("#monthTable tbody");
    const pick = (tr) => { if (tr?.dataset.mi) { selected = +tr.dataset.mi; render(last); $("#mDetailHead").scrollIntoView({ behavior: "smooth", block: "start" }); } };
    // a linha clicada é recriada pelo render: devolve o foco a ela para quem navega por teclado
    const refocus = () => $(`#monthTable tbody tr[data-mi="${selected}"]`)?.focus({ preventScroll: true });
    tbody.onclick = (e) => pick(e.target.closest("tr"));
    tbody.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(e.target.closest("tr")); refocus(); } };
    tbody.onmousemove = (e) => {
      const seg = e.target.closest(".mix i");
      if (!seg) return charts.hideTip();
      const mi = +seg.parentElement.dataset.mi, c = +seg.dataset.c;
      const v = all.catMonth[mi * nCat + c], total = M[mi].revenue;
      charts.showTip(`<div class="tt-title">${label(mi)} · ${D.dim.categorias[c]}</div>${charts.tipRow(T.series[c], "Receita", fmt.money(v))}${charts.tipRow(null, "Do mês", fmt.pct(v / total))}`, e.clientX, e.clientY);
    };
    tbody.onmouseleave = charts.hideTip;
  }

  function mixBar(values, total, mi) {
    if (!total) return "";
    return `<div class="mix" data-mi="${mi}" role="img" aria-label="${values.map((v, c) => `${D.dim.categorias[c]} ${fmt.pct(v / total, 0)}`).join(", ")}">${
      values.map((v, c) => (v > 0 ? `<i data-c="${c}" style="flex:${v / total} 1 0;background:${T.series[c]}"></i>` : "")).join("")}</div>`;
  }

  // ---------------------------------------------------------------- detalhe do mês
  function renderDetail(all, f, first, lastMi, consolidated) {
    const mi = selected;
    const range = store.monthRange(mi);
    const cur = store.aggregate(range, f);
    const M = all.months;
    const k = kpis(cur);
    const b = bases(mi, M, f);
    const pm = kpis(b.pm), py = kpis(b.py);
    const g = consolidated ? monthGoal(mi, k.revenue) : null;

    $("#mDetailHead").innerHTML = `
      <div>
        <h2>Detalhe de ${label(mi)}${b.partial ? ` <span class="muted partial-tag">(em andamento, ${untilTxt()})</span>` : ""}</h2>
        <p>${range[1] - range[0] + 1} dias · ${fmt.int(cur.customers)} clientes compraram · ${fmt.int(cur.newCustomers)} pela primeira vez</p>
      </div>
      <div class="stepper">
        <button class="btn-ghost" type="button" data-step="-1" ${mi <= first ? "disabled" : ""}>← ${mi > 0 ? label(mi - 1) : ""}</button>
        <button class="btn-ghost" type="button" data-step="1" ${mi >= lastMi ? "disabled" : ""}>${label(mi + 1)} →</button>
      </div>`;
    $("#mDetailHead").onclick = (e) => {
      const b = e.target.closest("[data-step]");
      if (b && !b.disabled) { selected += +b.dataset.step; render(last); }
    };

    // KPIs do mês com duas comparações
    const cmp = (cv, pv, opts) => (pv == null ? `<span class="delta flat">—</span>` : fmt.delta(cv, pv, opts).html);
    const tile = (title, value, key, opts = {}, extra = "") => `
      <article class="card tile span-3">
        <div class="tile-label">${title}</div>
        <div class="tile-value">${value}</div>
        <div class="delta-line">${cmp(k[key], pm?.[key], opts)}<span>vs. ${mi > 0 ? label(mi - 1) : "—"}${b.partial ? " (mesmos dias)" : ""}</span></div>
        <div class="delta-line">${cmp(k[key], py?.[key], opts)}<span>vs. ${mi >= 12 ? label(mi - 12) : "ano anterior"}${b.partial ? " (mesmos dias)" : ""}</span></div>
        ${extra}
      </article>`;
    const metaLine = g
      ? `<div class="delta-line"><i class="dot dot-${g.e.level}" aria-hidden="true"></i><strong>${fmt.pct(g.e.ratio, 0)}</strong><span>da meta de ${fmt.money(g.e.target)}</span></div>
         ${g.e.open ? `<div class="delta-line"><span>Projeção ${fmt.money(g.e.projection)} (${fmt.pct(g.e.projRatio, 0)})${g.e.needPerDay ? ` · precisa de ${fmt.money(g.e.needPerDay)}/dia nos ${g.e.remainingDays} dias restantes` : ""}</span></div>` : ""}
         <div class="delta-line"><span class="origin-tag o-${g.e.origin}" tabindex="0" data-tip="${NX.ui.esc(g.e.explain)}">${g.e.origin === "cliente" ? "Meta definida pelo cliente" : "Meta sugerida · base histórica"}</span></div>` : "";
    $("#mTiles").innerHTML =
      tile("Receita líquida", fmt.money(k.revenue), "revenue", {}, metaLine) +
      tile("Pedidos", fmt.int(k.orders), "orders") +
      tile("Ticket médio", fmt.money(k.ticket, { compact: false }), "ticket") +
      tile("Margem bruta", fmt.pct(k.margin), "margin", { kind: "pp" });

    renderCategories(cur, all, mi);
    renderChannels(cur);
    renderWhere(cur);
    renderProducts(cur);
  }

  function renderCategories(cur, all, mi) {
    const rows = D.dim.categorias.map((name, c) => ({
      name, c, v: cur.byCat[c], cost: cur.byCatCost[c], q: cur.byCatQty[c],
      py: mi >= 12 ? all.catMonth[(mi - 12) * nCat + c] : null,
    })).filter((r) => r.v > 0).sort((a, b) => b.v - a.v);
    $("#mCatTable").innerHTML = `<thead><tr><th>Categoria</th><th class="num">Unid.</th><th class="num">Receita</th><th class="num">Margem</th><th class="num">Part.</th><th class="num">vs. ano ant.</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td><span class="legend-item"><i class="legend-key dot" style="background:${T.series[r.c]}"></i>${r.name}</span></td>
        <td class="num">${fmt.int(r.q)}</td>
        <td class="num"><strong>${fmt.money(r.v)}</strong></td>
        <td class="num">${fmt.pct((r.v - r.cost) / r.v, 0)}</td>
        <td class="num">${fmt.pct(r.v / cur.revenue, 0)}</td>
        <td class="num">${r.py ? fmt.delta(r.v, r.py).html : "—"}</td></tr>`).join("") ||
        `<tr><td colspan="6" class="empty">Sem vendas neste mês.</td></tr>`}</tbody>`;
  }

  function renderChannels(cur) {
    const total = cur.revenue || 1;
    $("#mChannelList").innerHTML = D.dim.canais.map((name, i) => ({ name, i, v: cur.byChannel[i] }))
      .filter((r) => r.v > 0).sort((a, b) => b.v - a.v)
      .map((r) => `<li><i class="rank-swatch" style="background:${T.series[r.i]}"></i><span class="rank-name">${r.name}</span>
        <span class="rank-val">${fmt.money(r.v)}</span><span class="rank-delta muted">${fmt.pct(r.v / total, 0)}</span></li>`).join("") ||
      `<li class="empty">Sem vendas.</li>`;
  }

  function renderWhere(cur) {
    const total = cur.revenue || 1;
    const regions = store.regions.map((r) => ({
      r, v: D.dim.ufs.reduce((a, _, i) => a + (D.dim.regioes[i] === r ? cur.byUf[i] : 0), 0),
    })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    const max = regions[0]?.v || 1;
    $("#mRegionList").innerHTML = regions.map((x) => `<li style="grid-template-columns:1fr 90px auto auto">
        <span class="rank-name">${x.r}</span>
        <div class="share-track"><div class="share-fill" style="width:${(x.v / max) * 100}%"></div></div>
        <span class="rank-val">${fmt.money(x.v)}</span><span class="rank-delta muted">${fmt.pct(x.v / total, 0)}</span></li>`).join("") ||
      `<li class="empty">Sem vendas.</li>`;
    const ufs = D.dim.ufs.map((uf, i) => ({ uf, v: cur.byUf[i] })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 8);
    $("#mUfChips").innerHTML = ufs.length
      ? `<span class="muted" style="font-size:12px;width:100%">Principais estados</span>` +
        ufs.map((x) => `<span class="uf-chip" title="${fmt.pct(x.v / total)} da receita do mês"><strong>${x.uf}</strong>${fmt.money(x.v)}</span>`).join("")
      : "";
  }

  function renderProducts(cur) {
    const top = [...cur.byProduct.entries()].sort((a, b) => b[1].rev - a[1].rev).slice(0, 10);
    $("#mProdTable").innerHTML = `<thead><tr><th>#</th><th>Produto</th><th>Categoria</th><th class="num">Unid.</th><th class="num">Margem</th><th class="num">Receita</th><th class="num">Part.</th></tr></thead>
      <tbody>${top.map(([pid, p], i) => {
        const [name, c, sku] = D.dim.produtos[pid];
        return `<tr><td class="rank">${String(i + 1).padStart(2, "0")}</td>
          <td><span class="prod">${name}</span><span class="sku">${sku}</span></td>
          <td class="cat">${D.dim.categorias[c]}</td><td class="num">${fmt.int(p.qty)}</td>
          <td class="num">${fmt.pct((p.rev - p.cost) / p.rev, 0)}</td>
          <td class="num"><strong>${fmt.money(p.rev)}</strong></td><td class="num">${fmt.pct(p.rev / cur.revenue)}</td></tr>`;
      }).join("") || `<tr><td colspan="7" class="empty">Sem vendas neste mês.</td></tr>`}</tbody>`;
  }

  /** Abre o detalhe de um mês (usado por outras abas antes de navegar para cá). */
  const select = (mi) => { selected = mi; };

  return { render, select };
})();
