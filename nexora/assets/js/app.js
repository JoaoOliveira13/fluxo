/* ==========================================================================
   Orquestração: estado dos filtros → agregação → renderização.
   ========================================================================== */
(() => {
  const { store, fmt, charts } = NX;
  const { D } = store;
  const $ = (s) => document.querySelector(s);
  const T = charts.T;
  const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const WEEKDAYS_LONG = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];
  // cor segue a entidade (canal i = série i), nunca o ranking — lida na hora, para seguir o tema

  const state = { view: "overview", period: "12m", channel: null, region: "", category: null };
  const VIEWS = {
    overview: { route: "#/", title: "Performance comercial", desc: "Receita, rentabilidade e comportamento de compra", note: "· comparado ao mesmo período do ano anterior" },
    monthly: { route: "#/mensal", title: "Vendas por mês", desc: "O que, quanto e onde se vendeu em cada mês", note: "· clique em um mês para ver o detalhe" },
    alerts: { route: "#/atencao", title: "Pontos de atenção", desc: "Quedas, metas perdidas e setores em alta ou em baixa", note: "· comparado ao mesmo período do ano anterior" },
    config: { route: "#/config", title: "Configurações", desc: "Perfil, aparência e metas", note: "" },
    search: { route: "#/pesquisa", title: "Pesquisa de dados", desc: "Encontre pedidos, produtos, clientes e itens específicos", note: "· respeita os filtros acima" },
  };

  // ---------------------------------------------------------------- controles
  const fill = (sel, items, allLabel) => {
    sel.innerHTML = `<option value="">${allLabel}</option>` + items.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
  };
  fill($("#fRegion"), store.regions.map((r) => [r, r]), "Todas");
  fill($("#fCategory"), D.dim.categorias.map((c, i) => [i, c]), "Todas");
  document.querySelectorAll(".filters .select").forEach(NX.ui.enhance);

  $("#periodControl").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-period]");
    if (b) { state.period = b.dataset.period; render(); }
  });
  // canal não tem seletor (guia: no máximo período, região e mais um filtro): filtra pelo clique na lista de canais
  $("#channelChip").addEventListener("click", () => { state.channel = null; render(); });
  $("#fRegion").addEventListener("change", (e) => { state.region = e.target.value; render(); });
  $("#fCategory").addEventListener("change", (e) => { state.category = e.target.value === "" ? null : +e.target.value; render(); });
  $("#resetBtn").addEventListener("click", () => {
    Object.assign(state, { channel: null, region: "", category: null });
    $("#fRegion").value = $("#fCategory").value = "";
    render();
  });
  $("#exportBtn").addEventListener("click", () => {
    const p = store.period(state.period);
    const blob = new Blob(["﻿" + store.toCSV(p.range, filters())], { type: "text/csv;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `fluxo_${state.period}.csv` });
    a.click(); URL.revokeObjectURL(a.href);
  });

  const filters = () => ({ channel: state.channel, region: state.region, category: state.category });
  const hasDimFilter = () => state.channel != null || !!state.region || state.category != null;
  /** Drill-down: clicar num canal/categoria aplica o filtro (clicar de novo remove). */
  function toggleFilter(key, value, selectId) {
    state[key] = state[key] === value ? null : value;
    if (selectId) $(selectId).value = state[key] ?? "";
    render();
  }

  // ---------------------------------------------------------------- definições (tooltip ⓘ)
  const DEFS = {
    revenue: "Receita líquida = soma dos itens de pedidos entregues, já com desconto (sem frete).",
    orders: "Pedidos distintos no período, em qualquer status.",
    ticket: "Ticket médio = receita líquida ÷ pedidos entregues.",
    margin: "Margem bruta = (receita − custo das mercadorias) ÷ receita.",
    loss: "Pedidos cancelados ou devolvidos ÷ total de pedidos. Quanto menor, melhor.",
    target: "Meta = definida pelo cliente em “Metas” (topo da página) ou, se não houver, sugerida pelo histórico: mesmo mês do ano anterior × (1 + crescimento médio dos últimos 6 meses).",
  };
  const info = (key) => `<span class="info" tabindex="0" role="note" data-def="${key}" aria-label="${DEFS[key]}">ⓘ</span>`;
  // [data-def] = definição fixa do indicador · [data-tip] = texto calculado (ex.: como a meta foi obtida)
  const TIP = "[data-def],[data-tip]";
  const showDef = (el) => {
    const r = el.getBoundingClientRect();
    charts.showTip(`<div class="tt-def">${el.dataset.def ? DEFS[el.dataset.def] : el.dataset.tip}</div>`, r.left, r.bottom);
  };
  document.addEventListener("mouseover", (e) => { const el = e.target.closest?.(TIP); if (el) showDef(el); });
  document.addEventListener("mouseout", (e) => { if (e.target.closest?.(TIP)) charts.hideTip(); });
  document.addEventListener("focusin", (e) => { if (e.target.matches?.(TIP)) showDef(e.target); });
  document.addEventListener("focusout", (e) => { if (e.target.matches?.(TIP)) charts.hideTip(); });

  // cards de KPI levam ao detalhe (drill-down) — o ⓘ dentro deles não navega
  document.querySelectorAll(".kpis .is-link").forEach((card) => {
    const go = () => { location.hash = card.dataset.go; };
    card.addEventListener("click", (e) => { if (!e.target.closest(TIP)) go(); });
    card.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === card) { e.preventDefault(); go(); } });
  });

  // ---------------------------------------------------------------- gráficos
  const revenueChart = charts.revenueChart($("#cRevenue"));
  const categoryChart = charts.hBarChart($("#cCategory"));
  const customersChart = charts.stackedChart($("#cCustomers"), [
    { label: "Recorrentes", colorIndex: 0 },
    { label: "Novos", colorIndex: 1 },
  ]);

  const legend = (el, items) => {
    el.innerHTML = items.map(([cls, color, label]) =>
      `<span class="legend-item"><i class="legend-key ${cls}" style="${color ? `background:${color}` : ""}"></i>${label}</span>`).join("");
  };

  // ---------------------------------------------------------------- render
  function render() {
    const p = store.period(state.period);
    const f = filters();

    // controles e cabeçalho (comuns às abas)
    document.querySelectorAll("#periodControl button").forEach((b) => b.setAttribute("aria-checked", b.dataset.period === state.period));
    const chip = $("#channelChip");
    chip.hidden = state.channel == null;
    if (state.channel != null) chip.innerHTML = `<span class="select-label">Canal</span>${D.dim.canais[state.channel]}<span aria-hidden="true" class="chip-x">✕</span>`;
    chip.setAttribute("aria-label", state.channel != null ? `Remover filtro de canal ${D.dim.canais[state.channel]}` : "");
    $("#fRegion").closest(".select").classList.toggle("is-set", !!state.region);
    $("#fCategory").closest(".select").classList.toggle("is-set", state.category != null);
    $("#resetBtn").hidden = !hasDimFilter();
    NX.ui.syncAll();
    const v = VIEWS[state.view];
    $("#viewTitle").textContent = v.title;
    $("#viewDesc").textContent = v.desc;
    $("#viewNote").textContent = v.note;
    $("#periodLabel").textContent = p.label;
    // filtros e período não se aplicam às configurações
    $(".filters").hidden = state.view === "config";
    $("#periodPart").hidden = state.view === "config";
    if (state.view === "config") return NX.views.config.render();

    if (state.view === "monthly") return NX.views.monthly.render({ p, f, consolidated: !hasDimFilter() });
    if (state.view === "search") return NX.views.search.render({ p, f });
    if (state.view === "alerts") return NX.views.alerts.render({ p, f, consolidated: !hasDimFilter() });
    renderOverview(p, f);
  }

  function renderOverview(p, f) {
    const cur = store.aggregate(p.range, f);
    const prev = p.prev ? store.aggregate(p.prev, f) : null;
    const months = cur.months;
    const ym = months.map((m) => store.monthToYM(m.mi));
    $("#heroChip").textContent = p.label;

    renderKpis(cur, prev, months, p);
    renderProjection(p);
    renderMiniAlerts(p, f);

    // gráfico: com metas, cobre a janela da meta (nos presets de ano, até dezembro) e mostra a projeção
    const e = lastEval?.revenue;
    const series = e && e.target != null
      ? e.months.map((m) => ({ mi: m.mi, real: m.real, target: m.value, projected: isOpenMonth(m) ? m.projected : null }))
      : months.map((m) => ({ mi: m.mi, real: m.revenue, target: null, projected: null }));
    // a linha de projeção começa no último mês fechado, para "continuar" a linha do realizado
    const firstOpen = series.findIndex((s) => s.projected != null);
    if (firstOpen > 0) series[firstOpen - 1].projected = series[firstOpen - 1].real;
    const sym = series.map((s) => store.monthToYM(s.mi));
    revenueChart.update({
      labels: sym.map(([y, m]) => fmt.monthLabel(y, m, series.length > 12 || sym[0][0] !== sym.at(-1)[0])),
      full: series.map((s, i) => `${fmt.monthLong(...sym[i])}${store.isPartial(s.mi) ? ` (parcial, até ${store.isoOf(store.today()).slice(8, 10)}/${store.isoOf(store.today()).slice(5, 7)})` : ""}`),
      revenue: series.map((s) => (s.real == null ? null : Math.round(s.real))),
      target: e && e.target != null ? series.map((s) => s.target) : null,
      projection: series.some((s) => s.projected != null) ? series.map((s) => s.projected) : null,
      partialIndex: series.findIndex((s) => store.isPartial(s.mi)),
    });
    legend($("#revLegend"), [["", T.series[0], "Receita"],
      ...(e && e.target != null ? [["line-muted", null, "Meta"]] : []),
      ...(series.some((s) => s.projected != null) ? [["line-proj", null, "Projeção"]] : [])]);

    renderChannels(cur, prev);
    renderCategories(cur, prev);
    renderRanking(cur, prev);

    customersChart.update({
      labels: ym.map(([y, m]) => fmt.monthLabel(y, m, months.length > 12)),
      full: ym.map(([y, m]) => fmt.monthLong(y, m)),
      values: [months.map((m) => m.retC.size), months.map((m) => m.newC.size)],
    });

    legend($("#custLegend"), [["dot", T.series[1], "Novos"], ["dot", T.series[0], "Recorrentes"]]);
    renderHeatmap(cur);
  }

  // ---------------------------------------------------------------- KPIs (com metas do cliente ou sugeridas)
  const KPI_VALUE = { revenue: (a) => a.revenue, orders: (a) => a.orders, ticket: (a) => a.ticket, margin: (a) => a.margin, loss: (a) => a.lossRate };
  const ORIGIN_TXT = { cliente: "Meta definida pelo cliente", sugerida: "Meta sugerida · base histórica", mista: "Meta mista · cliente + sugestão", nenhuma: "Sem meta" };
  const originTag = (ev) => `<span class="origin-tag o-${ev.origin}" tabindex="0" data-tip="${NX.ui.esc(ev.explain)}">${ORIGIN_TXT[ev.origin]}</span>`;
  const levelBadge = (lv, kpi = "revenue") => (lv ? `<span class="sev-badge lv-${lv}"><span aria-hidden="true">${NX.goals.LEVEL[lv].icon}</span>${NX.goals.levelText(kpi, lv)}</span>` : "");
  const goalsOn = () => !hasDimFilter();   // metas existem só na visão consolidada

  function renderKpis(cur, prev, months, p) {
    const G = NX.goals;
    const closedMonths = months.filter((m) => G.isClosed(m.mi));   // sparkline sem o mês parcial (não "afunda" no fim)
    const ev = goalsOn() ? Object.fromEntries(G.KEYS.map((k) => [k, G.evaluate(k, p, KPI_VALUE[k](cur))])) : null;
    lastEval = ev;

    // ---- receita (card principal)
    $("#kRevenue").textContent = fmt.money(cur.revenue);
    const dr = fmt.delta(cur.revenue, prev?.revenue, { upIsGood: G.dir("revenue") === "up" });
    $("#kRevenueDelta").innerHTML = `${dr.html}${dr.value != null ? `<span class="delta-ctx">vs. ${fmt.money(prev.revenue)} no ano anterior</span>` : ""}`;
    const block = $("#targetBlock");
    const e = ev?.revenue;
    if (!e || e.target == null) {
      block.innerHTML = `<div class="meter-note">As metas valem para a visão consolidada. Remova os filtros de canal, região ou categoria para ver o atingimento.</div>`;
    } else {
      block.innerHTML = `
        <div class="meter-row"><span>Atingimento da meta ${info("target")}</span><strong>${fmt.pct(e.ratio)}</strong></div>
        <div class="meter lv-${e.level}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(e.ratio * 100)}" aria-label="Atingimento da meta"><div class="meter-fill"></div></div>
        <div class="meter-row small"><span>${fmt.money(e.real)} de ${fmt.money(e.target)} · ${e.gap > 0 ? `faltam ${fmt.money(e.gap)}` : "✓ meta batida"}</span></div>
        <div class="goal-foot">${levelBadge(e.level)}${originTag(e)}</div>`;
      const fillEl = block.querySelector(".meter-fill");
      requestAnimationFrame(() => { fillEl.style.width = `${Math.min(e.ratio, 1) * 100}%`; });
    }

    // ---- demais KPIs
    const tiles = [
      ["#tOrders", "Pedidos", "orders", (v) => fmt.int(v), "rel"],
      ["#tTicket", "Ticket médio", "ticket", (v) => fmt.money(v, { compact: false }), "rel"],
      ["#tMargin", "Margem bruta", "margin", (v) => fmt.pct(v), "pp"],
      ["#tLoss", "Cancel./devol.", "loss", (v) => fmt.pct(v), "pp"],
    ];
    for (const [sel, label, key, show, kind] of tiles) {
      const el = $(sel);
      const v = KPI_VALUE[key](cur);
      const delta = fmt.delta(v, prev ? KPI_VALUE[key](prev) : null, { kind, upIsGood: G.dir(key) === "up" });
      const g = ev?.[key];
      let goal = "";
      if (g && g.target != null) {
        const extra = g.open && g.needPerDay ? ` · ritmo necessário: ${show(g.needPerDay)}/dia nos ${g.remainingDays} dias restantes (projeção ${show(g.projection)})` : "";
        goal = `<div class="tile-goal"><span class="dot dot-${g.level}" aria-hidden="true"></span>
          <span data-tip="${NX.ui.esc(`Meta ${show(g.target)} · ${G.levelText(key, g.level)}${extra}. ${g.explain}`)}" tabindex="0">Meta ${show(g.target)} · <strong>${fmt.pct(g.ratio, 0)}</strong></span></div>
          <div class="tile-origin">${originTag(g)}</div>`;
      }
      el.setAttribute("aria-label", `${label}: ${show(v)} — abrir detalhe`);
      el.innerHTML = `<div class="tile-label">${label} ${info(key)}</div><div class="tile-value">${show(v)}</div>${delta.html}${goal}
        <div class="tile-spark"></div>`;
      const sp = el.querySelector(".tile-spark");
      sp.innerHTML = charts.sparkline(closedMonths.map((m) => KPI_VALUE[key](store.kpis(m)) ?? 0), { width: sp.clientWidth });
      sp.title = "Evolução mensal (meses fechados)";
    }
  }
  let lastEval = null;

  // ---------------------------------------------------------------- meta vs realizado: projeção e ritmo
  function renderProjection(p) {
    const el = $("#projection"), e = lastEval?.revenue;
    $("#revOrigin").innerHTML = e && e.target != null ? originTag(e) : "";
    if (!e) { el.innerHTML = `<span class="muted">Metas e projeção existem só para a visão consolidada (sem filtros de canal, região ou categoria).</span>`; return; }
    if (e.target == null) { el.textContent = e.explain; return; }
    const what = /^\d{4}$/.test(p.key) ? p.key : "O período";
    if (!e.open) {
      el.innerHTML = `${levelBadge(e.level)} <strong>${what} fechou em ${fmt.money(e.real)}</strong> — ${fmt.pct(e.ratio, 0)} da meta de ${fmt.money(e.target)}.`;
      return;
    }
    const partial = e.months.find((m) => m.how);
    el.innerHTML = `${levelBadge(e.level)} <strong>No ritmo atual, ${what === "O período" ? "o período" : what} fecha em ${fmt.money(e.projection)}</strong> — ${fmt.pct(e.projRatio, 0)} da meta de ${fmt.money(e.target)}.
      ${e.needPerDay ? `<strong>Para bater a meta, precisa de ${fmt.money(e.needPerDay)} por dia</strong> nos ${e.remainingDays} dias restantes.` : e.gap <= 0 ? "Meta já batida. ✓" : ""}
      <span class="muted">· ${partial ? `${NX.goals.label(partial.mi)}: ${partial.how}` : ""}${e.months.some((m) => m.real == null) ? `; meses seguintes no ritmo dos últimos 3 meses (${e.pace >= 0 ? "+" : ""}${fmt.pct(e.pace, 0)} sobre o ano anterior)` : ""}</span>`;
  }
  const isOpenMonth = (m) => !NX.goals.isClosed(m.mi);

  // ---------------------------------------------------------------- alertas (mesmas regras da aba "Pontos de atenção")
  function renderMiniAlerts(p, f) {
    const { alerts } = NX.views.alerts.compute({ p, f, consolidated: !hasDimFilter() });
    const SEV = NX.views.alerts.SEV;
    const problems = alerts.filter((a) => a.sev !== "good");
    const top = problems.slice(0, 4), good = alerts.length - problems.length;
    $("#miniAlerts").innerHTML = top.map((a, k) => `
      <li class="sev-${a.sev}">
        <button type="button" class="mini-alert" data-k="${k}">
          <span class="sev-badge"><span aria-hidden="true">${SEV[a.sev].icon}</span>${SEV[a.sev].label}</span>
          <span class="mini-title">${NX.ui.esc(a.title)}</span>
        </button>
      </li>`).join("") || `<li class="empty">Nada fora do normal neste recorte. ✓</li>`;
    $("#miniAlerts").onclick = (e) => {
      const b = e.target.closest("[data-k]"); if (!b) return;
      const a = top[+b.dataset.k];
      if (a.mi != null) NX.openMonth(a.mi); else location.hash = "#/atencao";
    };
    const n = problems.length;
    $("#miniAlertsAll").textContent = `Ver todos: ${n} ${n === 1 ? "problema" : "problemas"} e ${good} ${good === 1 ? "destaque" : "destaques"} →`;
  }

  // ---------------------------------------------------------------- canais
  function renderChannels(cur, prev) {
    const total = cur.revenue || 1, prevTotal = prev?.revenue || 0;
    const rows = D.dim.canais.map((name, i) => ({
      i, name, v: cur.byChannel[i], share: cur.byChannel[i] / total,
      prevShare: prevTotal ? prev.byChannel[i] / prevTotal : null,
    }));
    const bar = $("#channelBar");
    bar.setAttribute("aria-label", rows.map((r) => `${r.name} ${fmt.pct(r.share, 0)}`).join(", "));
    bar.innerHTML = rows.filter((r) => r.v > 0).map((r) =>
      `<div class="segbar-part" data-i="${r.i}" style="flex:${r.share} 1 0;background:${T.series[r.i]};color:${r.i === 3 ? "#0b0b0b" : "#fff"}">${r.share >= 0.09 ? fmt.pct(r.share, 0) : ""}</div>`).join("");
    bar.querySelectorAll(".segbar-part").forEach((el) => {
      const r = rows[+el.dataset.i];
      el.addEventListener("mousemove", (e) => charts.showTip(
        `<div class="tt-title">${r.name}</div>${charts.tipRow(T.series[r.i], "Receita", fmt.money(r.v))}${charts.tipRow(null, "Participação", fmt.pct(r.share))}`,
        e.clientX, e.clientY));
      el.addEventListener("mouseleave", charts.hideTip);
    });
    $("#channelList").innerHTML = [...rows].sort((a, b) => b.v - a.v).map((r) => {
      const d = fmt.delta(r.share, r.prevShare, { kind: "pp", neutral: true });
      return `<li class="${state.channel === r.i ? "is-on" : ""}"><button type="button" class="row-btn" data-ch="${r.i}" aria-pressed="${state.channel === r.i}" title="${state.channel === r.i ? "Remover filtro" : `Filtrar por ${r.name}`}">
        <i class="rank-swatch" style="background:${T.series[r.i]}"></i><span class="rank-name">${r.name}</span>
        <span class="rank-val">${fmt.money(r.v)}</span><span class="rank-delta" title="Variação de participação vs. ano anterior">${r.prevShare == null ? "" : d.html}</span></button></li>`;
    }).join("");
    $("#channelList").onclick = (e) => { const b = e.target.closest("[data-ch]"); if (b) toggleFilter("channel", +b.dataset.ch); };
  }

  // ---------------------------------------------------------------- categorias & estados
  function renderCategories(cur, prev) {
    const rows = D.dim.categorias.map((name, i) => ({ name, i, v: cur.byCat[i], c: cur.byCatCost[i] }))
      .filter((r) => r.v > 0).sort((a, b) => b.v - a.v);
    categoryChart.update({
      labels: rows.map((r) => r.name), values: rows.map((r) => Math.round(r.v)),
      end: (k) => `${fmt.pct((rows[k].v - rows[k].c) / rows[k].v, 0)} mg`,
      click: (k) => toggleFilter("category", rows[k].i, "#fCategory"),
      tip: (k) => {
        const r = rows[k];
        let h = charts.tipRow(null, "Margem bruta", fmt.pct((r.v - r.c) / r.v)) + charts.tipRow(null, "Participação", fmt.pct(r.v / cur.revenue));
        if (prev?.byCat[r.i]) h += charts.tipRow(null, "vs. ano anterior", fmt.delta(r.v, prev.byCat[r.i]).html);
        return h;
      },
    });
  }

  // ---------------------------------------------------------------- ranking: top 5 e piores 5
  let rankDim = "prod";
  $("#rankDim").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-dim]"); if (!b) return;
    rankDim = b.dataset.dim;
    document.querySelectorAll("#rankDim button").forEach((x) => x.setAttribute("aria-checked", x === b));
    render();
  });
  function renderRanking(cur, prev) {
    const items = rankDim === "prod"
      ? [...new Set([...cur.byProduct.keys(), ...(prev ? prev.byProduct.keys() : [])])].map((pid) => {
          const [name, c, sku] = D.dim.produtos[pid];
          return { name, sub: `${sku} · ${D.dim.categorias[c]}`, q: sku, v: cur.byProduct.get(pid)?.rev ?? 0, p: prev ? prev.byProduct.get(pid)?.rev ?? 0 : null };
        })
      : D.dim.ufs.map((uf, i) => ({ name: uf, sub: D.dim.regioes[i], q: uf, v: cur.byUf[i], p: prev ? prev.byUf[i] : null }));
    const row = (r, k, showDrop) => `<li><button type="button" class="row-btn" data-q="${NX.ui.esc(r.q)}" title="Pesquisar ${NX.ui.esc(r.name)}">
        <span class="rank-n">${k + 1}</span><span class="rank-name"><span class="prod">${r.name}</span><span class="sku">${r.sub}</span></span>
        <span class="rank-val">${showDrop ? signedMoney(r.v - r.p) : fmt.money(r.v)}</span>
        <span class="rank-delta">${r.p ? fmt.delta(r.v, r.p).html : ""}</span></button></li>`;
    const top = items.filter((r) => r.v > 0).sort((a, b) => b.v - a.v).slice(0, 5);
    $("#rankTop").innerHTML = top.map((r, k) => row(r, k, false)).join("") || `<li class="empty">Sem vendas.</li>`;
    if (prev) {
      const worst = items.filter((r) => r.p > 0 && r.v < r.p).sort((a, b) => (a.v - a.p) - (b.v - b.p)).slice(0, 5);
      $("#rankWorst").innerHTML = worst.map((r, k) => row(r, k, true)).join("") || `<li class="empty">Nenhuma queda vs. o ano anterior. ✓</li>`;
    } else {
      $("#rankWorst").innerHTML = `<li class="empty">Sem ano anterior para comparar neste período.</li>`;
    }
    $("#rankSub").textContent = prev ? "vs. ano anterior · clique para pesquisar" : "Clique para pesquisar";
    $("#products").onclick = (e) => { const b = e.target.closest("[data-q]"); if (b) NX.views.search.open(b.dataset.q); };
  }
  const signedMoney = (v) => `${v < 0 ? "−" : "+"}${fmt.money(Math.abs(v))}`;

  // ---------------------------------------------------------------- heatmap
  // rampa sequencial de um só matiz (azul): perto da superfície = pouco, claro = muito
  // no escuro, "pouco" fica perto do fundo escuro; no claro, perto do branco (mesma família azul)
  const RAMPS = {
    dark: ["#111a29", "#132541", "#184f95", "#1c5cab", "#2a78d6", "#3987e5", "#6da7ec", "#9ec5f4"],
    light: ["#eef3fb", "#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#0d366b"],
  };
  let RAMP = RAMPS.dark;
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  function rampColor(t) {
    const x = Math.max(0, Math.min(1, t)) * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(x)), f = x - i;
    const a = hex(RAMP[i]), b = hex(RAMP[i + 1]);
    return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(",")})`;
  }
  function renderHeatmap(cur) {
    RAMP = RAMPS[document.documentElement.dataset.theme === "light" ? "light" : "dark"];
    let max = 0, total = 0;
    cur.heat.forEach((row) => row.forEach((v) => { max = Math.max(max, v); total += v; }));
    let html = "";
    cur.heat.forEach((row, d) => {
      html += `<div class="heat-row-label">${WEEKDAYS[d]}</div>`;
      row.forEach((v, h) => { html += `<div class="heat-cell" data-d="${d}" data-h="${h}" style="background:${rampColor(max ? v / max : 0)}"></div>`; });
    });
    html += `<div></div>` + Array.from({ length: 24 }, (_, h) => `<div class="heat-col-label">${h % 3 === 0 ? `${h}h` : ""}</div>`).join("");
    const el = $("#heatmap");
    el.innerHTML = html;
    el.onmousemove = (e) => {
      const c = e.target.closest(".heat-cell");
      if (!c) return charts.hideTip();
      const d = +c.dataset.d, h = +c.dataset.h, v = cur.heat[d][h];
      charts.showTip(`<div class="tt-title">${WEEKDAYS_LONG[d]} · ${h}h–${h + 1}h</div>${charts.tipRow(null, "Pedidos", fmt.int(v))}${charts.tipRow(null, "Do total", fmt.pct(v / total))}`, e.clientX, e.clientY);
    };
    el.onmouseleave = charts.hideTip;

    // participação por período do dia
    const parts = [["Madrugada", 0, 6], ["Manhã", 6, 12], ["Tarde", 12, 18], ["Noite", 18, 24]].map(([name, a, b]) => {
      let v = 0; cur.heat.forEach((row) => { for (let h = a; h < b; h++) v += row[h]; });
      return { name, a, b, share: total ? v / total : 0 };
    });
    const top = Math.max(...parts.map((p) => p.share)) || 1;
    $("#dayparts").innerHTML = parts.map((p) => `<div class="daypart">
      <div class="daypart-label">${p.name} <span class="daypart-hours">${p.a}–${p.b}h</span></div>
      <div class="daypart-value">${fmt.pct(p.share, 0)}</div>
      <div class="share-track"><div class="share-fill" style="width:${(p.share / top) * 100}%"></div></div></div>`).join("");
  }

  // ---------------------------------------------------------------- navegação (abas por hash)
  // "#/mensal" e "#/pesquisa" são abas; qualquer outro hash (#revenue…) é âncora da visão geral.
  function route() {
    const h = location.hash;
    const view = Object.keys(VIEWS).find((k) => k !== "overview" && h === VIEWS[k].route) || "overview";
    const changed = view !== state.view;
    state.view = view;
    document.querySelectorAll(".view").forEach((el) => { el.hidden = el.dataset.view !== view; });
    document.querySelectorAll("[data-view].nav-item, .mobile-tabs a").forEach((a) => {
      const on = a.dataset.view === view;
      a.classList.toggle("is-active", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    document.querySelector(".nav-sub").hidden = view !== "overview";
    document.title = `${VIEWS[view].title} · Fluxo`;
    if (changed || !render.done) {
      render.done = true;
      render();
      if (!h || h.startsWith("#/")) scrollTo({ top: 0 });
    }
    if (view === "overview" && h && !h.startsWith("#/")) document.getElementById(h.slice(1))?.scrollIntoView();
  }
  addEventListener("hashchange", route);

  const anchors = [...document.querySelectorAll(".nav-anchor")];
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      anchors.forEach((l) => l.classList.toggle("is-current", l.getAttribute("href") === `#${en.target.id}`));
    });
  }, { rootMargin: "-40% 0px -55% 0px" });
  anchors.forEach((l) => { const t = document.querySelector(l.getAttribute("href")); if (t) io.observe(t); });

  $("#dataInfo").textContent = `${fmt.int(store.N)} itens · seed ${D.meta.seed}`;
  const br = (iso) => iso.slice(0, 10).split("-").reverse().join("/");
  function renderUpdated() {
    const today = store.isoOf(store.today()), simulated = today !== D.meta.fim;
    $("#updated").innerHTML = `<span class="pulse" aria-hidden="true"></span>${simulated ? "Hoje (simulação)" : "Dados até"} <strong>${br(today)}</strong>
      <span class="muted">· ${simulated ? `base até ${br(D.meta.fim)} · ` : ""}atualizado em ${br(D.meta.gerado_em)} ${D.meta.gerado_em.slice(11, 16)}</span>`;
    $("#updated").title = `Fonte: base sintética gerada por data/generate_data.py${simulated ? ". A data de hoje é simulada e pode ser mudada em “Metas”." : ""}`;
  }
  renderUpdated();
  NX.goals.onChange(renderUpdated);
  // só a visão geral depende da largura (sparklines); re-renderizar as outras abas zeraria a paginação da pesquisa
  // a cada vez que a barra de endereço do celular aparece/some
  let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => state.view === "overview" && render(), 150); });
  NX.goals.onChange(render);
  // tema trocado em Configurações: gráficos relêem as cores do CSS e tudo é redesenhado
  NX.theme.onChange(() => { charts.retheme(); render(); });
  route();
})();
