/* ==========================================================================
   Metas — modelo híbrido (sem DOM).
   O cliente define metas por KPI (valor ou % sobre o ano anterior, mensal ou
   anual); quando não define, o sistema sugere uma pelo histórico.
   Prioridade de cada mês: ajuste mês a mês do cliente → meta do cliente → sugestão.
   ========================================================================== */
window.NX = window.NX || {};

NX.goals = (() => {
  const { store, fmt } = NX;
  const { D } = store;

  // ======================================================================
  // CONFIGURAÇÃO DAS REGRAS — edite aqui
  // ======================================================================
  const CONFIG = {
    growthWindow: 6,        // sugestão = mesmo mês do ano anterior × (1 + crescimento médio destes N meses)
    fallbackWindow: 3,      // sem 12 meses de histórico: média dos últimos N meses...
    fallbackUplift: 0.05,   // ...+5% (ou −5% quando "quanto menor, melhor")
    lowerBetterCut: 0.05,   // "quanto menor, melhor": sugestão = mesmo mês do ano anterior − 5%
    paceWindow: 3,          // projeção de meses futuros: crescimento dos últimos N meses fechados
    defaultYellow: 1.00,    // semáforo: amarelo abaixo de 100% da meta...
    defaultRed: 0.90,       // ...vermelho abaixo de 90%
    defaultToday: "2026-11-18", // "hoje" simulado (a base vai até 30/11/2026)
  };

  /** KPIs com meta. additive = soma ao longo dos meses (receita, pedidos); os demais são razões. */
  const KPIS = {
    revenue: { label: "Receita líquida", short: "Receita", unit: "money", additive: true, dir: "up" },
    orders: { label: "Pedidos", short: "Pedidos", unit: "int", additive: true, dir: "up" },
    ticket: { label: "Ticket médio", short: "Ticket", unit: "money", additive: false, dir: "up" },
    margin: { label: "Margem bruta", short: "Margem", unit: "pct", additive: false, dir: "up" },
    loss: { label: "Cancelamentos e devoluções", short: "Cancel./devol.", unit: "pct", additive: false, dir: "down" },
  };
  const KEYS = Object.keys(KPIS);
  const STORAGE_KEY = "fluxo.metas.v1", TODAY_KEY = "fluxo.hoje";
  const APP_ID = "fluxo-metas", LEGACY_APP_ID = "nexora-metas", VERSION = 1;
  const START_YEAR = +D.meta.inicio.slice(0, 4);
  const YEARS = []; for (let y = START_YEAR; y <= +D.meta.fim.slice(0, 4); y++) YEARS.push(y);

  // ---------------------------------------------------------------- formatação
  const label = (mi) => fmt.monthLong(...store.monthToYM(mi)).replace(" ", "/");
  const fmtValue = (kpi, v) => (v == null ? "—" : KPIS[kpi].unit === "money" ? fmt.money(v) : KPIS[kpi].unit === "int" ? fmt.int(v) : fmt.pct(v));
  const pctTxt = (v) => fmt.pct(Math.abs(v), 0);

  // ---------------------------------------------------------------- histórico (consolidado, até "hoje")
  let histCache = null;
  function history() {
    if (!histCache || histCache.today !== store.today()) {
      histCache = { today: store.today(), M: store.aggregate([0, store.today()]).months };   // índice = mês absoluto
    }
    return histCache.M;
  }
  const currentMi = () => store.monthOf(store.today());
  const isClosed = (mi) => mi >= 0 && (mi < currentMi() || (mi === currentMi() && !store.isPartial(mi)));
  const lastClosed = () => (isClosed(currentMi()) ? currentMi() : currentMi() - 1);
  function valueOf(kpi, m) {
    if (!m) return null;
    const k = store.kpis(m);
    return { revenue: k.revenue, orders: k.orders, ticket: k.ticket, margin: k.margin, loss: k.lossRate }[kpi];
  }
  /** Valor de um mês fechado (null se o mês está aberto ou fora da base). */
  const closedValue = (kpi, mi) => (isClosed(mi) ? valueOf(kpi, history()[mi]) : null);
  const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;

  // ---------------------------------------------------------------- configurações do cliente
  const defaultKpi = (kpi) => ({ dir: KPIS[kpi].dir, yellow: CONFIG.defaultYellow, red: CONFIG.defaultRed });
  const defaults = () => ({ app: APP_ID, version: VERSION, kpis: Object.fromEntries(KEYS.map((k) => [k, defaultKpi(k)])), goals: {} });
  let settings = defaults();
  let storageWarning = null;
  const listeners = [];

  const dir = (kpi, S = settings) => S.kpis[kpi]?.dir || KPIS[kpi].dir;

  // ---------------------------------------------------------------- sugestão automática
  /** Meta sugerida de um mês + uma frase que explica o cálculo. */
  function suggest(kpi, mi, S = settings) {
    const down = dir(kpi, S) === "down";
    const end = Math.min(mi, lastClosed() + 1);              // só meses fechados antes do mês da meta
    const base = closedValue(kpi, mi - 12);
    if (base != null && base > 0) {
      if (down) {
        return { value: base * (1 - CONFIG.lowerBetterCut),
          explain: `${label(mi - 12)} (${fmtValue(kpi, base)}) − ${pctTxt(CONFIG.lowerBetterCut)}, porque quanto menor, melhor` };
      }
      const gs = [];
      for (let j = end - CONFIG.growthWindow; j < end; j++) {
        const a = closedValue(kpi, j), b = closedValue(kpi, j - 12);
        if (a != null && b) gs.push(a / b - 1);
      }
      if (gs.length) {
        const g = avg(gs);
        return { value: base * (1 + g),
          explain: `${label(mi - 12)} (${fmtValue(kpi, base)}) ${g >= 0 ? "+" : "−"} ${pctTxt(g)} de crescimento médio dos últimos ${gs.length} meses` };
      }
    }
    // menos de 12 meses de histórico: média dos últimos N meses ± 5%
    const last = [];
    for (let j = end - 1; j >= 0 && last.length < CONFIG.fallbackWindow; j--) {
      const v = closedValue(kpi, j);
      if (v != null) last.push(v);
    }
    if (!last.length) return { value: null, explain: "Sem histórico suficiente para sugerir uma meta" };
    const mean = avg(last), f = down ? 1 - CONFIG.fallbackUplift : 1 + CONFIG.fallbackUplift;
    return { value: mean * f,
      explain: `média dos últimos ${last.length} meses (${fmtValue(kpi, mean)}) ${down ? "−" : "+"} ${pctTxt(CONFIG.fallbackUplift)}, por haver menos de 12 meses de histórico` };
  }

  /** Crescimento sugerido (para o tipo "% sobre o ano anterior"). */
  function suggestGrowth(kpi, year, S = settings) {
    if (dir(kpi, S) === "down") return -CONFIG.lowerBetterCut;
    const end = Math.min((year - START_YEAR) * 12, lastClosed() + 1);
    const gs = [];
    for (let j = end - CONFIG.growthWindow; j < end; j++) {
      const a = closedValue(kpi, j), b = closedValue(kpi, j - 12);
      if (a != null && b) gs.push(a / b - 1);
    }
    return gs.length ? avg(gs) : CONFIG.fallbackUplift;
  }

  // ---------------------------------------------------------------- ano anterior e distribuição
  const yearStart = (y) => (y - START_YEAR) * 12;
  /** Valores do ano anterior mês a mês (null onde não há dado fechado). */
  const lastYearValues = (kpi, y) => Array.from({ length: 12 }, (_, m) => closedValue(kpi, yearStart(y - 1) + m));
  /** Valor do ano anterior inteiro: soma (somáveis) ou razão do ano (demais). */
  function lastYearTotal(kpi, y) {
    const ms = Array.from({ length: 12 }, (_, m) => yearStart(y - 1) + m);
    if (!ms.every(isClosed) || ms[0] < 0) return null;
    const H = history();
    const sum = ms.reduce((a, mi) => {
      const m = H[mi];
      a.revenue += m.revenue; a.cost += m.cost; a.orders += m.orders; a.delivered += m.delivered; a.lost += m.lost;
      return a;
    }, { revenue: 0, cost: 0, orders: 0, delivered: 0, lost: 0 });
    return valueOf(kpi, sum);
  }

  /** Reparte uma meta anual pelo peso de cada mês no ano anterior (sazonalidade). */
  function distribute(kpi, y, annual) {
    if (!KPIS[kpi].additive) return { values: Array(12).fill(annual), weights: null, basis: "o mesmo valor em todos os meses" };
    const ly = lastYearValues(kpi, y);
    const ok = ly.every((v) => v != null && v > 0);
    const total = ok ? ly.reduce((a, v) => a + v, 0) : 0;
    const weights = ok ? ly.map((v) => v / total) : Array(12).fill(1 / 12);
    return { values: weights.map((w) => annual * w), weights, basis: ok ? `sazonalidade de ${y - 1}` : `partes iguais (sem ${y - 1} completo)` };
  }

  // ---------------------------------------------------------------- meta efetiva de um mês
  /** Meta do cliente (sem ajuste mês a mês) para um mês, ou null. */
  function clientValue(kpi, y, m, g) {
    if (g.value == null) return null;
    const mi = yearStart(y) + m;
    // semanal (só valor): o mês recebe a meta proporcional aos seus dias (ex.: 30 dias = 30/7 semanas)
    if (g.period === "week" && g.mode === "abs") {
      const days = store.daysInMonth(mi);
      return { value: (g.value * days) / 7, explain: `meta semanal de ${fmtValue(kpi, g.value)} × ${days}/7 (dias do mês), definida pelo cliente` };
    }
    if (g.period === "month" || g.period === "week") {
      if (g.mode === "abs") return { value: g.value, explain: `meta mensal de ${fmtValue(kpi, g.value)} definida pelo cliente` };
      const base = closedValue(kpi, mi - 12);
      return base == null ? null : { value: base * (1 + g.value),
        explain: `${label(mi - 12)} (${fmtValue(kpi, base)}) ${g.value >= 0 ? "+" : "−"} ${pctTxt(g.value)}, definido pelo cliente` };
    }
    // anual
    let annual = g.value, how = `meta anual de ${fmtValue(kpi, g.value)}`;
    if (g.mode === "growth") {
      const ly = lastYearTotal(kpi, y);
      if (ly == null) return null;
      annual = ly * (1 + g.value);
      how = `${y - 1} (${fmtValue(kpi, ly)}) ${g.value >= 0 ? "+" : "−"} ${pctTxt(g.value)}`;
    }
    const d = distribute(kpi, y, annual);
    return { value: d.values[m], explain: `${how} definida pelo cliente, distribuída por ${d.basis}` };
  }

  /** Meta de um mês: { value, origin: "cliente"|"sugerida"|"nenhuma", explain }. */
  function resolve(kpi, mi, S = settings) {
    const [y, m] = store.monthToYM(mi);
    const g = S.goals[y]?.[kpi];
    if (g) {
      const ov = g.months?.[m];
      if (ov != null) return { value: ov, origin: "cliente", explain: `ajuste de ${label(mi)} definido pelo cliente` };
      const c = clientValue(kpi, y, m, g);
      if (c && c.value != null) return { ...c, origin: "cliente" };
    }
    const s = suggest(kpi, mi, S);
    return { ...s, origin: s.value == null ? "nenhuma" : "sugerida" };
  }

  // ---------------------------------------------------------------- semáforo
  /** Atingimento (≥ 1 = meta cumprida) já considerando a direção do KPI. */
  const attainment = (kpi, real, target) => (real == null || !target ? null : dir(kpi) === "down" ? (real ? target / real : Infinity) : real / target);
  function level(kpi, r) {
    if (r == null) return null;
    const { yellow, red } = settings.kpis[kpi];
    return r >= yellow ? "good" : r >= red ? "warning" : "critical";
  }
  const LEVEL = {
    good: { icon: "●", text: "Dentro da meta" },
    warning: { icon: "!", text: "Perto da meta" },
    critical: { icon: "▼", text: "Longe da meta" },
  };
  /** Nome da faixa no jeito do KPI: meta a alcançar ("quanto maior, melhor") ou limite a respeitar ("quanto menor"). */
  const LEVEL_DOWN = { good: "Dentro do limite", warning: "Pouco acima do limite", critical: "Muito acima do limite" };
  const levelText = (kpi, lv) => (lv ? (dir(kpi) === "down" ? LEVEL_DOWN[lv] : LEVEL[lv].text) : "");
  /** Tolerância ("quanto abaixo da meta ainda é aceitável") ↔ limites do semáforo. */
  const tolerance = (kpi, S = settings) => Math.max(0, 1 - S.kpis[kpi].red);
  const thresholdsFor = (tol) => ({ yellow: 1, red: Math.round((1 - tol) * 1000) / 1000 });

  // ---------------------------------------------------------------- cálculos automáticos
  /** Meses que a meta de um período cobre: meses inteiros; nos presets de ano, até dezembro. */
  function goalWindow(p) {
    const from = store.monthOf(p.range[0]);
    const to = /^\d{4}$/.test(p.key) ? yearStart(+p.key) + 11 : store.monthOf(p.range[1]);
    return { from, to };
  }

  /** Ritmo dos últimos N meses fechados vs. os mesmos meses um ano antes. */
  function pace(kpi) {
    let a = 0, b = 0;
    for (let j = lastClosed() - CONFIG.paceWindow + 1; j <= lastClosed(); j++) {
      const x = closedValue(kpi, j), y = closedValue(kpi, j - 12);
      if (x != null && y != null) { a += x; b += y; }
    }
    return b ? a / b - 1 : 0;
  }

  /** Projeção de fechamento do mês em andamento: realizado até hoje × (mês inteiro ÷ mesmos dias) do ano anterior. */
  function projectPartial(kpi, mi) {
    const r = store.monthRange(mi);
    const mtd = valueOf(kpi, store.aggregate(r));
    const lyFull = closedValue(kpi, mi - 12);
    const lyMtd = mi >= 12 ? valueOf(kpi, store.aggregate(store.shiftRange(r))) : null;
    if (!KPIS[kpi].additive) return { value: mtd, how: "valor do mês até hoje" };
    if (lyFull && lyMtd) return { value: mtd * (lyFull / lyMtd), how: `projetado pelo padrão de ${label(mi - 12)}, quando os dias restantes trouxeram mais ${pctTxt(lyFull / lyMtd - 1)} sobre o vendido até a mesma data` };
    const days = store.daysInMonth(mi), done = store.monthDay(r[1]);
    return { value: (mtd / done) * days, how: "média diária até hoje × dias do mês" };
  }

  /**
   * Tudo que um card/gráfico precisa sobre a meta de um KPI num período (visão consolidada).
   * real = realizado até hoje · target = meta do período inteiro · projection = fechamento estimado.
   */
  function evaluate(kpi, p, real) {
    const { from, to } = goalWindow(p);
    const additive = KPIS[kpi].additive;
    const months = [];
    for (let mi = from; mi <= to; mi++) months.push({ mi, ...resolve(kpi, mi) });
    const withMeta = months.filter((m) => m.value != null);
    if (!withMeta.length) return { kpi, target: null, months, origin: "nenhuma", explain: "Sem meta e sem histórico para sugerir" };
    const target = additive ? withMeta.reduce((a, m) => a + m.value, 0) : avg(withMeta.map((m) => m.value));

    // projeção (somáveis): fechados = real; em andamento = projetado; futuros = ano anterior × ritmo
    const g = pace(kpi);
    let projection = 0, open = false;
    for (const m of months) {
      if (isClosed(m.mi)) { m.real = closedValue(kpi, m.mi); m.projected = m.real; }
      else if (m.mi === currentMi()) { open = true; const pp = projectPartial(kpi, m.mi); m.real = valueOf(kpi, store.aggregate(store.monthRange(m.mi))); m.projected = pp.value; m.how = pp.how; }
      else { open = true; const ly = closedValue(kpi, m.mi - 12); m.real = null; m.projected = ly != null ? ly * (1 + g) : null; }
      if (additive) projection += m.projected ?? 0;
    }
    if (!additive) projection = real;

    // dias restantes até o fim do último mês da meta
    const [ly, lm] = store.monthToYM(to);
    const endDay = store.dayOf(`${ly}-${String(lm + 1).padStart(2, "0")}-${String(store.daysInMonth(to)).padStart(2, "0")}`);
    const remainingDays = Math.max(0, endDay - store.today());
    const gap = additive ? target - real : null;
    const needPerDay = additive && remainingDays > 0 && gap > 0 ? gap / remainingDays : null;

    const nClient = withMeta.filter((m) => m.origin === "cliente").length;
    const origin = nClient === withMeta.length ? "cliente" : nClient === 0 ? "sugerida" : "mista";
    const sample = withMeta.find((m) => m.mi === currentMi()) || withMeta[withMeta.length - 1];
    const explain = withMeta.length === 1 ? `Meta = ${sample.explain}.`
      : `${additive ? "Soma" : "Média"} de ${withMeta.length} metas mensais${origin === "mista" ? ` (${nClient} do cliente, ${withMeta.length - nClient} sugeridas)` : ""}. Ex.: ${label(sample.mi)} = ${sample.explain}.`;

    const rNow = attainment(kpi, real, target);
    const rProj = attainment(kpi, projection, target);
    const lv = level(kpi, open && additive ? rProj : rNow);
    return { kpi, target, real, months, open, projection, pace: g, remainingDays, gap, needPerDay,
      ratio: rNow, projRatio: rProj, level: lv, origin, explain };
  }

  // ---------------------------------------------------------------- persistência
  function validate(obj) {
    const errs = [];
    const num = (v) => typeof v === "number" && Number.isFinite(v);
    if (!obj || typeof obj !== "object") return ["O arquivo não contém um objeto JSON."];
    if (obj.app !== APP_ID && obj.app !== LEGACY_APP_ID) errs.push(`Não é um arquivo de metas do Fluxo (campo "app" deveria ser "${APP_ID}").`);
    if (obj.version !== VERSION) errs.push(`Versão ${obj.version} não suportada (esperada ${VERSION}).`);
    for (const [k, c] of Object.entries(obj.kpis || {})) {
      if (!KPIS[k]) { errs.push(`KPI desconhecido: "${k}".`); continue; }
      if (!["up", "down"].includes(c.dir)) errs.push(`${KPIS[k].short}: direção inválida.`);
      if (!num(c.yellow) || !num(c.red) || c.yellow < 0 || c.yellow > 2 || c.red < 0 || c.red > 2) errs.push(`${KPIS[k].short}: limites do semáforo devem estar entre 0% e 200%.`);
      else if (c.red > c.yellow) errs.push(`${KPIS[k].short}: o limite do vermelho não pode ser maior que o do amarelo.`);
    }
    for (const [y, byKpi] of Object.entries(obj.goals || {})) {
      if (!/^\d{4}$/.test(y)) { errs.push(`Ano inválido: "${y}".`); continue; }
      for (const [k, g] of Object.entries(byKpi || {})) {
        const where = `${KPIS[k]?.short || k} ${y}`;
        if (!KPIS[k]) { errs.push(`KPI desconhecido: "${k}".`); continue; }
        if (!["week", "month", "year"].includes(g.period)) errs.push(`${where}: período inválido.`);
        if (!["abs", "growth"].includes(g.mode)) errs.push(`${where}: tipo de meta inválido.`);
        if (g.value != null && (!num(g.value) || (g.mode === "abs" && g.value < 0) || (g.mode === "growth" && (g.value <= -1 || g.value > 10)))) errs.push(`${where}: valor da meta inválido.`);
        if (!Array.isArray(g.months) || g.months.length !== 12 || g.months.some((v) => v != null && (!num(v) || v < 0))) errs.push(`${where}: ajustes mensais inválidos (precisa de 12 valores ≥ 0 ou vazios).`);
      }
    }
    return errs;
  }
  /** Completa campos que faltam (KPIs sem configuração ganham os padrões). */
  function normalize(obj) {
    const out = defaults();
    for (const k of KEYS) if (obj.kpis?.[k]) out.kpis[k] = { ...out.kpis[k], ...obj.kpis[k] };
    out.goals = JSON.parse(JSON.stringify(obj.goals || {}));
    return out;
  }
  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const obj = JSON.parse(raw);
        if (!validate(obj).length) settings = normalize(obj);
        else storageWarning = "As metas salvas neste navegador estavam inválidas e foram ignoradas.";
      }
      store.setToday(localStorage.getItem(TODAY_KEY) || CONFIG.defaultToday);
    } catch {
      storageWarning = "Este navegador não permite salvar dados (modo anônimo?). As metas valem só até fechar a página.";
      store.setToday(CONFIG.defaultToday);
    }
    histCache = null;
  }
  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      localStorage.setItem(TODAY_KEY, store.isoOf(store.today()));
      return null;
    } catch {
      return "Não foi possível salvar no navegador (modo anônimo?). As metas valem só até fechar a página.";
    }
  }
  /** Aplica uma configuração já validada (e a data de hoje), salva e avisa o painel. */
  function apply(next, todayIso) {
    const errs = validate(next);
    if (errs.length) return { ok: false, errors: errs };
    settings = normalize(next);
    if (todayIso) store.setToday(todayIso);
    histCache = null;
    const warn = persist();
    listeners.forEach((fn) => fn());
    return { ok: true, warning: warn };
  }
  const exportJSON = () => JSON.stringify({ ...settings, exportadoEm: new Date().toISOString() }, null, 2);
  function importJSON(text) {
    let obj;
    try { obj = JSON.parse(text); } catch { return { ok: false, errors: ["O arquivo não é um JSON válido."] }; }
    return apply(obj);
  }
  /** Metas mensais de receita que vieram na base (diretoria), no formato de metas do cliente. */
  function baseGoals() {
    const goals = {};
    for (const [y, m, v] of D.metas) {
      if (!YEARS.includes(y)) continue;
      goals[y] = goals[y] || {};
      goals[y].revenue = goals[y].revenue || { period: "month", mode: "abs", value: null, months: Array(12).fill(null) };
      goals[y].revenue.months[m - 1] = v;
    }
    return goals;
  }

  // ---------------------------------------------------------------- números no formato brasileiro
  /**
   * "1.400.000" · "1.234,56" · "R$ 1.400.000" · "10%" → número.
   * Ponto só como separador de milhar; vírgula para decimais.
   */
  function parseBR(raw, { allowNegative = false } = {}) {
    const t = String(raw ?? "").trim().replace(/^R\$\s*/i, "").replace(/\s*%$/, "").replace(/\s/g, "");
    if (t === "") return { empty: true, value: null };
    if (!/^[-−]?[\d.,]+$/.test(t)) return { error: "Digite apenas números (ex.: 1.234,56)." };
    const neg = /^[-−]/.test(t);
    if (neg && !allowNegative) return { error: "A meta não pode ser negativa." };
    const [intPart, dec, ...rest] = t.replace(/^[-−]/, "").split(",");
    if (rest.length) return { error: "Use só uma vírgula, para os decimais." };
    if (intPart.includes(".") && !/^\d{1,3}(\.\d{3})+$/.test(intPart)) return { error: "Use ponto só para milhar e vírgula para decimais (ex.: 19,5)." };
    const digits = intPart.replace(/\./g, "");
    if (!/^\d+$/.test(digits) || (dec != null && !/^\d+$/.test(dec))) return { error: "Número inválido." };
    const v = Number(`${digits}${dec != null ? `.${dec}` : ""}`);
    return { value: neg ? -v : v };
  }
  const nfInput = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  /** Número → texto de campo (sem "R$"; % já multiplicado por 100). */
  const toInput = (v, isPct) => (v == null ? "" : nfInput.format(isPct ? v * 100 : v));

  load();

  return {
    CONFIG, KPIS, KEYS, YEARS, LEVEL, levelText, tolerance, thresholdsFor,
    get settings() { return settings; },
    get storageWarning() { return storageWarning; },
    defaults, dir, suggest, suggestGrowth, resolve, distribute, lastYearValues, lastYearTotal,
    attainment, level, evaluate, goalWindow, isClosed,
    validate, apply, exportJSON, importJSON, baseGoals,
    parseBR, toInput, fmtValue, label,
    onChange: (fn) => listeners.push(fn),
  };
})();
