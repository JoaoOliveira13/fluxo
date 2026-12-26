/* ==========================================================================
   Camada de dados: carrega o dataset colunar e agrega em uma única passada.
   Toda a lógica de negócio (o que é "receita", "pedido", "cliente novo")
   vive aqui — a camada visual só consome os resultados.
   ========================================================================== */
window.NX = window.NX || {};

NX.store = (() => {
  const D = window.FLUXO_DATA;
  if (!D) throw new Error("dataset.js não carregado — rode: python data/generate_data.py");

  const START = new Date(D.meta.inicio + "T00:00:00Z");
  const END = new Date(D.meta.fim + "T00:00:00Z");
  const DAY_MS = 86400000;
  const N = D.rows.length;
  const C = Object.fromEntries(D.cols.map((c, i) => [c, i]));
  const STATUS_DELIVERED = 0;

  // ---- colunas em typed arrays (rápido para filtrar ~100k linhas) ----
  const col = (name, T = Int32Array) => { const a = new T(N); const k = C[name]; for (let i = 0; i < N; i++) a[i] = D.rows[i][k]; return a; };
  const order = col("pedido"), day = col("dia", Int16Array), hour = col("hora", Int8Array),
        cust = col("cliente"), channel = col("canal", Int8Array), uf = col("uf", Int8Array),
        status = col("status", Int8Array), isNew = col("novo", Int8Array), cat = col("cat", Int8Array),
        product = col("produto", Int16Array), qty = col("qtd", Int16Array),
        revenue = col("receita", Float64Array), cost = col("custo", Float64Array);

  // dia → mês absoluto e dia da semana (0 = segunda)
  const dayCount = Math.round((END - START) / DAY_MS) + 1;
  const dayMonth = new Int16Array(dayCount), dayWeekday = new Int8Array(dayCount);
  for (let d = 0; d < dayCount; d++) {
    const dt = new Date(START.getTime() + d * DAY_MS);
    dayMonth[d] = (dt.getUTCFullYear() - START.getUTCFullYear()) * 12 + dt.getUTCMonth();
    dayWeekday[d] = (dt.getUTCDay() + 6) % 7;
  }
  const maxOrder = order[N - 1] + 1;
  const maxCust = cust.reduce((m, c) => (c > m ? c : m), 0) + 1; // sem spread: ~95k args estouraria a pilha

  const regions = [...new Set(D.dim.regioes)];

  // ---- "hoje" simulado: tudo depois desta data é ignorado (mês corrente fica parcial) ----
  let todayDay = dayCount - 1;

  // ---- utilidades de data ----
  const dayOf = (iso) => Math.round((new Date(iso + "T00:00:00Z") - START) / DAY_MS);
  const isoOf = (d) => new Date(START.getTime() + d * DAY_MS).toISOString().slice(0, 10);
  const monthToYM = (mi) => [START.getUTCFullYear() + Math.floor(mi / 12), mi % 12];
  /** Mesmo dia n anos antes/depois; 29/02 vira 28/02 em ano não bissexto. */
  function shiftYear(iso, n) {
    const y = +iso.slice(0, 4) + n, m = +iso.slice(5, 7);
    const d = Math.min(+iso.slice(8, 10), new Date(Date.UTC(y, m, 0)).getUTCDate());
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  /** Dias do mês no calendário (não depende de "hoje"). */
  const daysInMonth = (mi) => { const [y, m] = monthToYM(mi); return new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); };
  function setToday(iso) {
    const d = dayOf(iso);
    if (!Number.isFinite(d)) throw new Error("Data inválida");
    todayDay = Math.max(0, Math.min(dayCount - 1, d));
    return isoOf(todayDay);
  }
  const today = () => todayDay;
  /** O mês de "hoje" ainda não terminou? */
  const isPartial = (mi) => dayMonth[todayDay] === mi && monthDay(todayDay) < daysInMonth(mi);
  const monthDay = (d) => +isoOf(d).slice(8, 10);

  /** Presets de período + comparação com o mesmo período do ano anterior. */
  function period(key) {
    const last = isoOf(todayDay);
    let from, to, label;
    if (key === "12m") {
      const y = +last.slice(0, 4), m = +last.slice(5, 7);
      from = `${m === 12 ? y : y - 1}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`;
      to = last; label = "últimos 12 meses";
    } else if (key === "all") {
      from = D.meta.inicio; to = last; label = "todo o histórico";
    } else {
      from = `${key}-01-01`; to = `${key}-12-31` > last ? last : `${key}-12-31`;
      label = to === last && key === last.slice(0, 4) ? `${key} (acumulado até ${NX.fmt.monthLong(+key, +last.slice(5, 7) - 1)})` : key;
    }
    const range = [Math.max(0, dayOf(from)), Math.min(dayCount - 1, dayOf(to))];
    let prev = null;
    if (key !== "all") {
      const pf = dayOf(shiftYear(from, -1)), pt = dayOf(shiftYear(to, -1));
      if (pf >= 0) prev = [pf, pt];
    }
    return { key, range, prev, label };
  }

  /**
   * Agrega tudo que o dashboard precisa em uma passada.
   * Regras de negócio:
   *  - Receita/custo: somente itens de pedidos ENTREGUES.
   *  - Pedidos: distintos (um pedido conta se tiver ≥1 item no recorte).
   *  - Perdas: pedidos cancelados ou devolvidos ÷ pedidos totais.
   *  - Cliente novo: pedido é a primeira compra do cliente.
   */
  function aggregate([d0, d1], f = {}) {
    const stSet = f.region ? new Set(D.dim.regioes.map((r, i) => (r === f.region ? i : -1)).filter((i) => i >= 0)) : null;
    const m0 = dayMonth[d0], m1 = dayMonth[d1], nm = m1 - m0 + 1;

    const seenOrder = new Uint8Array(maxOrder), seenCust = new Uint8Array(maxCust);
    const nCat = D.dim.categorias.length;
    const out = {
      byCatQty: new Float64Array(nCat),
      catMonth: new Float64Array(nm * nCat),   // receita [mês × categoria]
      revenue: 0, cost: 0, orders: 0, delivered: 0, lost: 0, customers: 0, newCustomers: 0,
      months: Array.from({ length: nm }, (_, i) => ({
        mi: m0 + i, revenue: 0, cost: 0, orders: 0, delivered: 0, lost: 0,
        newC: new Set(), retC: new Set(),
      })),
      byChannel: new Float64Array(D.dim.canais.length),
      byCat: new Float64Array(D.dim.categorias.length), byCatCost: new Float64Array(D.dim.categorias.length),
      byUf: new Float64Array(D.dim.ufs.length),
      byProduct: new Map(),
      heat: Array.from({ length: 7 }, () => new Float64Array(24)),
    };

    for (let i = 0; i < N; i++) {
      const d = day[i];
      if (d < d0 || d > d1) continue;
      if (f.channel != null && channel[i] !== f.channel) continue;
      if (f.category != null && cat[i] !== f.category) continue;
      if (stSet && !stSet.has(uf[i])) continue;

      const mo = out.months[dayMonth[d] - m0];
      const o = order[i], s = status[i];
      if (!seenOrder[o]) {                       // primeira linha deste pedido no recorte
        seenOrder[o] = 1;
        out.orders++; mo.orders++;
        if (s === STATUS_DELIVERED) { out.delivered++; mo.delivered++; } else { out.lost++; mo.lost++; }
        out.heat[dayWeekday[d]][hour[i]]++;
        const c = cust[i];
        if (!seenCust[c]) { seenCust[c] = 1; out.customers++; }
        if (isNew[i]) { out.newCustomers++; mo.newC.add(c); } else mo.retC.add(c);
      }
      if (s !== STATUS_DELIVERED) continue;
      const r = revenue[i], k = cost[i];
      out.revenue += r; out.cost += k; mo.revenue += r; mo.cost += k;
      out.byChannel[channel[i]] += r;
      out.byCat[cat[i]] += r; out.byCatCost[cat[i]] += k; out.byCatQty[cat[i]] += qty[i];
      out.catMonth[(dayMonth[d] - m0) * nCat + cat[i]] += r;
      out.byUf[uf[i]] += r;
      const p = out.byProduct.get(product[i]) || out.byProduct.set(product[i], { rev: 0, cost: 0, qty: 0 }).get(product[i]);
      p.rev += r; p.cost += k; p.qty += qty[i];
    }
    return Object.assign(out, kpis(out));
  }

  /** Única definição de ticket, margem e perdas — vale para o total e para cada mês. */
  function kpis(m) {
    if (!m) return null;
    return {
      revenue: m.revenue, orders: m.orders,
      ticket: m.delivered ? m.revenue / m.delivered : null,
      margin: m.revenue ? (m.revenue - m.cost) / m.revenue : null,
      lossRate: m.orders ? m.lost / m.orders : null,
    };
  }

  /** Primeiro e último dia (índices) de um mês absoluto, dentro da base e até "hoje". */
  function monthRange(mi) {
    let d0 = -1, d1 = -1;
    for (let d = 0; d <= todayDay; d++) if (dayMonth[d] === mi) { if (d0 < 0) d0 = d; d1 = d; }
    return d0 < 0 ? null : [d0, d1];
  }
  /** Mesmo trecho de dias um ano antes (ex.: 01–18/11/2026 → 01–18/11/2025). */
  const shiftRange = ([d0, d1], n = -1) => [dayOf(shiftYear(isoOf(d0), n)), dayOf(shiftYear(isoOf(d1), n))];

  // ---- pesquisa textual (nível item) ----
  const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  let idx = null; // índices de texto montados na 1ª pesquisa
  function buildIndex() {
    idx = {
      prod: D.dim.produtos.map(([nome, c, sku]) => norm(`${nome} ${sku} ${D.dim.categorias[c]}`)),
      ch: D.dim.canais.map(norm),
      uf: D.dim.ufs.map((u, i) => norm(`${u} ${D.dim.regioes[i]}`)),
      st: D.dim.status.map(norm),
      day: Array.from({ length: dayCount }, (_, d) => isoOf(d)),
    };
  }
  /**
   * Cada termo precisa casar com algum campo: produto/SKU/categoria, canal, UF/região,
   * status ou data (AAAA-MM-DD; prefixos como "2026-11" valem).
   * "#123" = só o pedido 123 · "cliente:42" = só o cliente 42 · número puro = pedido ou cliente.
   */
  function parseQuery(query) {
    return norm(query).split(/\s+/).filter(Boolean).map((t) => {
      let m;
      if ((m = t.match(/^#(\d+)$/))) return { order: +m[1] };
      if ((m = t.match(/^cliente:(\d+)$/))) return { cust: +m[1] };
      return { t, n: /^\d+$/.test(t) ? +t : null };
    });
  }
  function search([d0, d1], f = {}, query = "", statusFilter = null) {
    if (!idx) buildIndex();
    const terms = parseQuery(query);
    const stSet = f.region ? new Set(D.dim.regioes.map((r, i) => (r === f.region ? i : -1)).filter((i) => i >= 0)) : null;
    const hits = [];
    for (let i = 0; i < N; i++) {
      const d = day[i];
      if (d < d0 || d > d1) continue;
      if (f.channel != null && channel[i] !== f.channel) continue;
      if (f.category != null && cat[i] !== f.category) continue;
      if (stSet && !stSet.has(uf[i])) continue;
      if (statusFilter != null && status[i] !== statusFilter) continue;
      let ok = true;
      for (const { t, n, order: o, cust: c } of terms) {
        if (o != null) { if (order[i] === o) continue; ok = false; break; }
        if (c != null) { if (cust[i] === c) continue; ok = false; break; }
        if (n != null && (order[i] === n || cust[i] === n)) continue;
        if (idx.prod[product[i]].includes(t) || idx.ch[channel[i]].includes(t) || idx.uf[uf[i]].includes(t) ||
            idx.st[status[i]].includes(t) || idx.day[d].startsWith(t)) continue;
        ok = false; break;
      }
      if (ok) hits.push(i);
    }
    return hits;
  }
  const cols = { order, day, hour, cust, channel, uf, status, isNew, cat, product, qty, revenue, cost };

  /** Exporta o recorte filtrado (nível item) como CSV. */
  function toCSV([d0, d1], f = {}) {
    const lines = ["data;hora;pedido;canal;uf;regiao;categoria;produto;status;cliente_novo;quantidade;receita;custo"];
    for (let i = 0; i < N; i++) {
      const d = day[i];
      if (d < d0 || d > d1) continue;
      if (f.channel != null && channel[i] !== f.channel) continue;
      if (f.category != null && cat[i] !== f.category) continue;
      if (f.region && D.dim.regioes[uf[i]] !== f.region) continue;
      lines.push([isoOf(d), hour[i], order[i], D.dim.canais[channel[i]], D.dim.ufs[uf[i]], D.dim.regioes[uf[i]],
        D.dim.categorias[cat[i]], D.dim.produtos[product[i]][0], D.dim.status[status[i]], isNew[i], qty[i],
        revenue[i], cost[i]].join(";"));
    }
    return lines.join("\n");
  }

  const monthOf = (d) => dayMonth[d];   // dia → mês absoluto (0 = jan/2024)
  return { D, period, aggregate, kpis, toCSV, monthToYM, monthRange, monthOf, search, cols, isoOf, dayOf, regions, N,
    setToday, today, isPartial, daysInMonth, monthDay, shiftRange, lastDataDay: dayCount - 1 };
})();
