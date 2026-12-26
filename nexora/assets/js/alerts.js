/* ==========================================================================
   Aba "Pontos de atenção": regras automáticas que comparam meses e setores
   e apontam o que piorou (queda, meta perdida, perdas altas, desaceleração)
   e o que se destacou (setores em alta, ganho de participação).
   Base de comparação: mesmo mês / mesmo período do ano anterior, para que a
   sazonalidade (ex.: janeiro sempre abaixo de dezembro) não gere falso alarme.
   ========================================================================== */
window.NX = window.NX || {};
NX.views = NX.views || {};

NX.views.alerts = (() => {
  const { store, fmt, ui } = NX;
  const { D } = store;
  const $ = (s) => document.querySelector(s);

  // limites das regras — ajuste aqui
  // (os limites de meta vêm do semáforo de cada KPI, definido em "Metas")
  const TH = {
    weakGap: 0.15,       // crescimento do mês 15 p.p. abaixo da média do período → atenção
    lossGap: 0.02,       // perdas do mês 2 p.p. acima da média → atenção
    ticketDrop: -0.08,   // ticket do mês 8% menor que um ano antes → atenção
    hot: 0.25,           // setor crescendo 25%+ → destaque
    slowGap: 0.15,       // últimos 3 meses 15 p.p. abaixo do período → desacelerando
    marginDrop: -0.015,  // margem caiu 1,5 p.p. → atenção
    shareMove: 0.03,     // participação mudou 3 p.p. → atenção / destaque
  };
  const SEV = {
    critical: { label: "Alerta", icon: "▼", order: 0 },
    warning: { label: "Atenção", icon: "!", order: 1 },
    good: { label: "Destaque", icon: "▲", order: 2 },
  };
  const label = (mi) => fmt.monthLong(...store.monthToYM(mi));
  const signed = (v) => `${v >= 0 ? "+" : "−"}${fmt.pct(Math.abs(v))}`;
  const pp = (v) => (Math.abs(v) < 0.0005 ? "0,0 p.p." : `${v > 0 ? "+" : "−"}${fmt.pct(Math.abs(v)).replace("%", "")} p.p.`);
  const growth = (cur, prev) => (prev > 0 ? cur / prev - 1 : null);

  let dim = "cat";
  let last = null;

  // ---- dimensões comparáveis (categoria, canal, região) a partir de um agregado
  function sectors(a) {
    const reg = store.regions.map((r) => D.dim.ufs.reduce((s, _, i) => s + (D.dim.regioes[i] === r ? a.byUf[i] : 0), 0));
    return {
      cat: D.dim.categorias.map((name, i) => ({ name, v: a.byCat[i], cost: a.byCatCost[i] })),
      ch: D.dim.canais.map((name, i) => ({ name, v: a.byChannel[i] })),
      reg: store.regions.map((name, i) => ({ name, v: reg[i] })),
    };
  }

  // ---------------------------------------------------------------- render
  function render(ctx) {
    last = ctx;
    const r = compute(ctx);
    renderSummary(r.alerts, ctx.p, r.prev, r.l3from, r.lastMi);
    renderList(r.alerts);
    renderMonths(r.M, r.months, ctx.consolidated, ctx.f);
    renderSectors(r.S, r.cur, r.prev, r.l3from, r.lastMi);
  }

  /** Só as regras, sem tocar no DOM — a visão geral usa o mesmo cálculo para o bloco de alertas. */
  function compute({ p, f, consolidated }) {
    const M = store.aggregate(store.period("all").range, f).months;    // índice = mês absoluto
    const first = store.monthOf(p.range[0]), lastMi = store.monthOf(p.range[1]);
    const months = []; for (let mi = first; mi <= lastMi; mi++) months.push(mi);

    const cur = store.aggregate(p.range, f);
    const prev = p.prev ? store.aggregate(p.prev, f) : null;
    // "momento": últimos 3 meses do período vs. os mesmos dias um ano antes (justo mesmo com o mês em andamento)
    const l3from = Math.max(first, lastMi - 2);
    const l3range = [store.monthRange(l3from)[0], p.range[1]];
    const l3 = store.aggregate(l3range, f);
    const l3py = l3from >= 12 ? store.aggregate(store.shiftRange(l3range), f) : null;

    const S = { cur: sectors(cur), prev: prev && sectors(prev), l3: sectors(l3), l3py: l3py && sectors(l3py) };
    // regras de mês valem só para meses fechados: um mês pela metade pareceria uma queda
    const closed = months.filter((mi) => NX.goals.isClosed(mi));
    const open = months.filter((mi) => !NX.goals.isClosed(mi));
    const alerts = [...groupByMonth([...monthAlerts(M, closed, cur, consolidated), ...riskAlerts(open, consolidated)]), ...sectorAlerts(S, cur, prev)];
    alerts.sort((a, b) => SEV[a.sev].order - SEV[b.sev].order || b.weight - a.weight);
    return { alerts, M, months, S, cur, prev, l3from, lastMi };
  }

  // ---------------------------------------------------------------- regras: meses
  function monthAlerts(M, months, cur, consolidated) {
    const out = [];
    const yoys = months.map((mi) => ({ mi, g: growth(M[mi].revenue, M[mi - 12]?.revenue) })).filter((x) => x.g != null);
    const avg = yoys.length ? yoys.reduce((s, x) => s + x.g, 0) / yoys.length : null;
    const loss = cur.lossRate;

    for (const { mi, g } of yoys) {
      const m = M[mi];
      if (g < 0) {
        out.push({ sev: "critical", mi, weight: -g, title: `${label(mi)} vendeu menos que um ano antes`,
          text: `Receita de <strong>${fmt.money(m.revenue)}</strong>, <strong>${signed(g)}</strong> vs. ${label(mi - 12)} (${fmt.money(M[mi - 12].revenue)}).` });
      } else if (avg != null && g < avg - TH.weakGap) {
        out.push({ sev: "warning", mi, weight: avg - g, title: `Crescimento fraco em ${label(mi)}`,
          text: `Cresceu <strong>${signed(g)}</strong> sobre o ano anterior, bem abaixo da média do período (${signed(avg)}).` });
      }
      const k = store.kpis(m), k0 = store.kpis(M[mi - 12]);
      const tg = growth(k.ticket, k0.ticket);
      if (tg != null && tg < TH.ticketDrop) {
        out.push({ sev: "warning", mi, weight: -tg, title: `Ticket médio menor em ${label(mi)}`,
          text: `${fmt.money(k.ticket, { compact: false })} por pedido, <strong>${signed(tg)}</strong> vs. ${label(mi - 12)}. Mais descontos ou mix de produtos mais baratos?` });
      }
    }
    for (const mi of months) {
      const m = M[mi], k = store.kpis(m);
      const goal = consolidated ? NX.goals.resolve("revenue", mi) : null;
      if (goal?.value) {
        const r = NX.goals.attainment("revenue", m.revenue, goal.value), lv = NX.goals.level("revenue", r);
        if (lv !== "good") out.push({ sev: lv, mi, weight: 1 - r, title: `${label(mi)} ficou abaixo da meta`,
          text: `Atingiu <strong>${fmt.pct(r, 0)}</strong> da meta ${goal.origin === "cliente" ? "do cliente" : "sugerida"}: faltaram ${fmt.money(goal.value - m.revenue)}.` });
      }
      if (loss != null && k.lossRate != null && k.lossRate > loss + TH.lossGap) {
        out.push({ sev: "warning", mi, weight: k.lossRate - loss, title: `Muitos cancelamentos e devoluções em ${label(mi)}`,
          text: `<strong>${fmt.pct(k.lossRate)}</strong> dos pedidos perdidos, contra ${fmt.pct(loss)} na média do período.` });
      }
    }
    // queda contra o mês anterior pior que a do ano passado na mesma passagem (descontando a sazonalidade)
    for (const mi of months) {
      const mom = growth(M[mi].revenue, M[mi - 1]?.revenue), momPY = growth(M[mi - 12]?.revenue, M[mi - 13]?.revenue);
      if (mom == null || momPY == null || mom >= 0 || mom - momPY > -TH.weakGap) continue;
      const gap = mom - momPY;
      out.push({ sev: gap < -0.25 ? "critical" : "warning", mi, weight: -gap, title: `Queda acima do normal em ${label(mi)}`,
        text: `Caiu <strong>${signed(mom)}</strong> vs. ${label(mi - 1)}; um ano antes, a mesma passagem foi ${signed(momPY)}.` });
    }
    const best = yoys.reduce((b, x) => (!b || x.g > b.g ? x : b), null);
    if (best && best.g > 0) {
      out.push({ sev: "good", mi: best.mi, weight: best.g, title: `${label(best.mi)} foi o mês de maior crescimento`,
        text: `<strong>${signed(best.g)}</strong> sobre ${label(best.mi - 12)}, com ${fmt.money(M[best.mi].revenue)} de receita.` });
    }
    return out;
  }

  /** Mês em andamento: KPIs cuja projeção de fechamento está no amarelo ou no vermelho do semáforo. */
  function riskAlerts(open, consolidated) {
    const G = NX.goals, out = [];
    if (!consolidated) return out;
    for (const mi of open) {
      const range = store.monthRange(mi);
      if (!range) continue;                                  // mês futuro: ainda sem vendas
      const a = store.aggregate(range);
      const val = { revenue: a.revenue, orders: a.orders, ticket: a.ticket, margin: a.margin, loss: a.lossRate };
      for (const k of G.KEYS) {
        const e = G.evaluate(k, { key: "mes", range }, val[k]);
        if (e.target == null || e.level === "good") continue;
        const v = (x) => G.fmtValue(k, x);
        const r = G.KPIS[k].additive ? e.projRatio : e.ratio;
        out.push({ sev: e.level, mi, weight: 1 - r,
          title: `${label(mi)} em risco: ${G.KPIS[k].short.toLowerCase()}`,
          text: G.KPIS[k].additive
            ? `Projeção de fechamento <strong>${v(e.projection)}</strong>, ${fmt.pct(r, 0)} da meta de ${v(e.target)}.${e.needPerDay ? ` Precisa de <strong>${v(e.needPerDay)} por dia</strong> nos ${e.remainingDays} dias restantes.` : ""}`
            : `Até hoje em <strong>${v(e.real)}</strong>, contra a meta de ${v(e.target)} (${G.dir(k) === "down" ? "quanto menor, melhor" : "quanto maior, melhor"}).` });
      }
    }
    return out;
  }

  /** Um cartão por mês: junta os problemas do mesmo mês (o pior define a gravidade e o título). */
  function groupByMonth(list) {
    const groups = new Map(), out = [];
    for (const a of list) {
      if (a.sev === "good") { out.push(a); continue; }
      const g = groups.get(a.mi);
      if (!g) { groups.set(a.mi, { ...a, parts: [a] }); continue; }
      g.parts.push(a);
      g.weight += a.weight;
      if (SEV[a.sev].order < SEV[g.sev].order) { g.sev = a.sev; g.title = a.title; }
    }
    // o texto que explica o título (o mais grave) vem primeiro
    for (const g of groups.values()) {
      const texts = g.parts.sort((x, y) => SEV[x.sev].order - SEV[y.sev].order).map((x) => x.text);
      out.push({ ...g, text: texts.join(`<span class="alert-sep"></span>`) });
    }
    return out;
  }

  // ---------------------------------------------------------------- regras: setores
  const DIM_NAMES = { cat: "categoria", ch: "canal", reg: "região" };
  function sectorAlerts(S, cur, prev) {
    const out = [];
    if (!S.prev) return out;
    for (const key of ["cat", "ch", "reg"]) {
      const word = DIM_NAMES[key];
      S.cur[key].forEach((s, i) => {
        const p0 = S.prev[key][i];
        if (!s.v || !p0.v) return;
        const g = growth(s.v, p0.v);
        const g3 = S.l3py ? growth(S.l3[key][i].v, S.l3py[key][i].v) : null;
        if (g < 0) {
          out.push({ sev: "critical", weight: -g, title: `${s.name} em queda`,
            text: `${cap(word)} com receita <strong>${signed(g)}</strong> vs. o mesmo período do ano anterior (${fmt.money(s.v)} contra ${fmt.money(p0.v)}).` });
        } else if (g3 != null && g3 < g - TH.slowGap) {
          out.push({ sev: "warning", weight: g - g3, title: `${s.name} perdendo ritmo`,
            text: `Cresce ${signed(g)} no período, mas só <strong>${signed(g3)}</strong> nos últimos 3 meses.` });
        } else if (g >= TH.hot) {
          out.push({ sev: "good", weight: g, title: `${s.name} em alta`,
            text: `${cap(word)} cresceu <strong>${signed(g)}</strong> sobre o ano anterior, chegando a ${fmt.money(s.v)}.` });
        }
        const ds = s.v / cur.revenue - p0.v / prev.revenue;
        if (key === "ch" && Math.abs(ds) >= TH.shareMove) {
          out.push({ sev: ds < 0 ? "warning" : "good", weight: Math.abs(ds), title: `${s.name} ${ds < 0 ? "perdendo" : "ganhando"} espaço`,
            text: `Participação na receita ${ds < 0 ? "caiu" : "subiu"} <strong>${pp(ds)}</strong>, para ${fmt.pct(s.v / cur.revenue)}.` });
        }
        if (key === "cat") {
          const dm = (s.v - s.cost) / s.v - (p0.v - p0.cost) / p0.v;
          if (dm <= TH.marginDrop) out.push({ sev: "warning", weight: -dm, title: `Margem de ${s.name} encolheu`,
            text: `Margem bruta de <strong>${fmt.pct((s.v - s.cost) / s.v)}</strong>, ${pp(dm)} vs. o ano anterior.` });
        }
      });
    }
    return out;
  }
  const cap = (s) => s[0].toUpperCase() + s.slice(1);

  // ---------------------------------------------------------------- resumo + lista
  function renderSummary(alerts, p, prev, l3from, lastMi) {
    const n = (sev) => alerts.filter((a) => a.sev === sev).length;
    const pill = (sev, txt) => `<div class="sev-pill sev-${sev}"><span class="sev-ico" aria-hidden="true">${SEV[sev].icon}</span><strong>${n(sev)}</strong> ${txt}</div>`;
    $("#aSummary").innerHTML = `
      ${pill("critical", n("critical") === 1 ? "alerta" : "alertas")}
      ${pill("warning", "pontos de atenção")}
      ${pill("good", n("good") === 1 ? "destaque" : "destaques")}
      <p class="sev-basis">${prev
        ? `Comparação com o mesmo período do ano anterior · “momento” = ${label(l3from)}–${label(lastMi)} vs. um ano antes`
        : "Sem ano anterior para comparar setores neste período — escolha “Últimos 12 meses”, 2026 ou 2025 para ver todas as regras."}</p>`;
  }

  function renderList(alerts) {
    $("#aList").innerHTML = alerts.map((a) => `
      <li class="alert sev-${a.sev}">
        <span class="sev-badge"><span aria-hidden="true">${SEV[a.sev].icon}</span>${SEV[a.sev].label}</span>
        <div class="alert-body"><div class="alert-title">${ui.esc(a.title)}</div><div class="alert-text">${a.text}</div></div>
        ${a.mi != null ? `<button type="button" class="btn-link alert-go" data-mi="${a.mi}">Ver mês →</button>` : ""}
      </li>`).join("") || `<li class="empty">Nada fora do normal neste recorte.</li>`;
    $("#aList").onclick = (e) => { const b = e.target.closest("[data-mi]"); if (b) openMonth(+b.dataset.mi); };
  }
  function openMonth(mi) { NX.views.monthly.select(mi); location.hash = "#/mensal"; }
  NX.openMonth = openMonth;

  // ---------------------------------------------------------------- meses (barras divergentes)
  function renderMonths(M, months, consolidated, f) {
    // mês em andamento: compara os mesmos dias do ano anterior
    const ly = (mi) => (store.isPartial(mi) && mi >= 12 ? store.aggregate(store.shiftRange(store.monthRange(mi)), f).revenue : M[mi - 12]?.revenue);
    const rows = months.map((mi) => ({ mi, g: growth(M[mi].revenue, ly(mi)), m: M[mi] }));
    const max = Math.max(0.01, ...rows.map((r) => Math.abs(r.g ?? 0)));
    $("#aMonths").innerHTML = rows.map(({ mi, g, m }) => {
      const w = g == null ? 0 : (Math.abs(g) / max) * 50;
      const tg = consolidated && NX.goals.isClosed(mi) ? NX.goals.resolve("revenue", mi).value : null;
      const miss = tg && NX.goals.level("revenue", NX.goals.attainment("revenue", m.revenue, tg)) !== "good";
      return `<li><button type="button" class="yoy-row" data-mi="${mi}" title="Abrir ${label(mi)}">
        <span class="yoy-month">${label(mi)}${store.isPartial(mi) ? "*" : ""}</span>
        <span class="yoy-track"><i class="${g < 0 ? "neg" : "pos"}" style="${g < 0 ? `right:50%` : `left:50%`};width:${w}%"></i></span>
        <span class="yoy-val">${g == null ? "—" : signed(g)}</span>
        <span class="yoy-flag">${miss ? `<span class="sev-badge sev-warning-txt" title="Abaixo da meta">meta ✗</span>` : ""}</span>
      </button></li>`;
    }).join("");
    $("#aMonths").onclick = (e) => { const b = e.target.closest("[data-mi]"); if (b) openMonth(+b.dataset.mi); };
  }

  // ---------------------------------------------------------------- termômetro dos setores
  function situation(g, g3) {
    if (g == null) return ["flat", "●", "Sem base"];
    if (g < 0) return ["critical", "▼", "Em queda"];
    if (g3 != null && g3 < 0) return ["warning", "◢", "Virando para queda"];
    if (g3 != null && g3 < g - TH.slowGap) return ["warning", "◢", "Desacelerando"];
    if (g >= TH.hot) return ["good", "▲", "Em alta"];
    return ["flat", "●", "Estável"];
  }

  function renderSectors(S, cur, prev, l3from, lastMi) {
    const rows = S.cur[dim].map((s, i) => {
      const p0 = S.prev?.[dim][i];
      const g = p0 ? growth(s.v, p0.v) : null;
      const g3 = S.l3py ? growth(S.l3[dim][i].v, S.l3py[dim][i].v) : null;
      const share = s.v / (cur.revenue || 1);
      const dShare = p0 && prev?.revenue ? share - p0.v / prev.revenue : null;
      const margin = dim === "cat" && s.v ? (s.v - s.cost) / s.v : null;
      const dMargin = margin != null && p0?.v ? margin - (p0.v - p0.cost) / p0.v : null;
      return { ...s, g, g3, share, dShare, margin, dMargin, sit: situation(g, g3) };
    }).filter((r) => r.v > 0).sort((a, b) => (a.g ?? 0) - (b.g ?? 0));   // piores primeiro

    const d = (v, kind) => (v == null ? `<span class="muted">—</span>` :
      `<span class="delta ${Math.abs(v) < 0.0005 ? "flat" : v > 0 ? "up-good" : "down-bad"}">${v > 0 ? "↑" : v < 0 ? "↓" : "→"} ${kind === "pp" ? pp(v) : signed(v)}</span>`);
    $("#aSectorTable").innerHTML = `<thead><tr>
        <th>${cap(DIM_NAMES[dim])}</th><th class="num">Receita</th><th class="num">vs. ano ant.</th>
        <th class="num" title="${label(l3from)}–${label(lastMi)} vs. um ano antes">Últimos 3 meses</th>
        <th class="num">Participação</th>${dim === "cat" ? `<th class="num">Margem</th>` : ""}<th>Situação</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td class="prod">${r.name}</td>
        <td class="num"><strong>${fmt.money(r.v)}</strong></td>
        <td class="num">${d(r.g)}</td>
        <td class="num">${d(r.g3)}</td>
        <td class="num">${fmt.pct(r.share, 0)} ${r.dShare == null ? "" : `<span class="muted">(${pp(r.dShare)})</span>`}</td>
        ${dim === "cat" ? `<td class="num">${fmt.pct(r.margin, 0)} ${r.dMargin == null ? "" : `<span class="muted">(${pp(r.dMargin)})</span>`}</td>` : ""}
        <td><span class="sit sit-${r.sit[0]}"><span aria-hidden="true">${r.sit[1]}</span>${r.sit[2]}</span></td>
      </tr>`).join("")}</tbody>`;
  }

  document.querySelector("#aDim").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-dim]");
    if (!b) return;
    dim = b.dataset.dim;
    document.querySelectorAll("#aDim button").forEach((x) => x.setAttribute("aria-checked", x === b));
    if (last) render(last);
  });

  return { render, compute, SEV };
})();
