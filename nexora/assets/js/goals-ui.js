/* ==========================================================================
   Painel "Configurar metas" (drawer lateral). Edita um RASCUNHO das metas;
   nada muda no painel até o cliente clicar em Salvar.
   ========================================================================== */
window.NX = window.NX || {};

NX.goalsUI = (() => {
  const G = NX.goals, { fmt, store, ui } = NX;
  const $ = (s, root = document) => root.querySelector(s);
  const dlg = $("#goalsDialog");
  const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const isPct = (kpi) => G.KPIS[kpi].unit === "pct";

  let draft = null, draftToday = null, year = null, kpi = "revenue", dirty = false;
  const errors = {};   // "kpi:campo" → mensagem

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const goal = (k = kpi, y = year) => draft.goals[y]?.[k] || null;
  function ensureGoal(k = kpi, y = year) {
    draft.goals[y] = draft.goals[y] || {};
    draft.goals[y][k] = draft.goals[y][k] || { period: "month", mode: "abs", value: null, months: Array(12).fill(null) };
    return draft.goals[y][k];
  }
  const touch = () => { dirty = true; };

  // ---------------------------------------------------------------- estrutura fixa do drawer
  dlg.innerHTML = `
    <form method="dialog" class="g-shell" novalidate>
      <header class="g-head">
        <div><h2 id="goalsTitle">Configurar metas</h2><p class="muted">Defina as metas do cliente. Onde não houver meta, o painel usa a sugestão do histórico.</p></div>
        <button type="button" class="g-close" data-act="close" aria-label="Fechar">✕</button>
      </header>
      <div class="g-top">
        <div class="select"><span class="select-label">Ano</span><select id="gYear"></select></div>
        <label class="g-date"><span>Hoje (simulação)</span>
          <input type="date" id="gToday" min="${store.D.meta.inicio}" max="${store.D.meta.fim}" aria-describedby="gTodayErr"></label>
        <div class="g-error" id="gTodayErr" role="alert"></div>
      </div>
      <div class="segmented g-tabs" id="gTabs" role="tablist" aria-label="KPI">
        ${G.KEYS.map((k) => `<button type="button" role="tab" data-kpi="${k}">${G.KPIS[k].short}<span class="g-tab-err" aria-hidden="true">!</span></button>`).join("")}
      </div>
      <div class="g-body" id="gBody"></div>
      <div class="g-msg" id="gMsg" role="status" aria-live="polite"></div>
      <footer class="g-foot">
        <div class="g-foot-row">
          <button type="button" class="btn-primary" data-act="save">Salvar</button>
          <button type="button" class="btn-ghost" data-act="restore">Restaurar sugestões</button>
          <button type="button" class="btn-link" data-act="close">Cancelar</button>
        </div>
        <div class="g-foot-row small">
          <button type="button" class="btn-link" data-act="export">⭳ Exportar .json</button>
          <button type="button" class="btn-link" data-act="import">⭱ Importar .json</button>
          <button type="button" class="btn-link" data-act="base">Carregar metas da base</button>
          <input type="file" id="gFile" accept=".json,application/json" hidden>
        </div>
      </footer>
    </form>`;

  $("#gYear", dlg).innerHTML = G.YEARS.map((y) => `<option value="${y}">${y}</option>`).join("");
  ui.enhance($("#gYear", dlg).closest(".select"));

  // ---------------------------------------------------------------- abrir / fechar
  function open() {
    draft = clone(G.settings);
    draftToday = store.isoOf(store.today());
    year = +draftToday.slice(0, 4);
    dirty = false;
    Object.keys(errors).forEach((k) => delete errors[k]);
    $("#gYear", dlg).value = year; ui.syncAll();
    $("#gToday", dlg).value = draftToday;
    msg(G.storageWarning || "", G.storageWarning ? "warn" : "");
    render();
    dlg.showModal();
  }
  function close(force = false) {
    if (!force && dirty && !confirm("Descartar as alterações que não foram salvas?")) return;
    dlg.close();
  }
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });   // tecla Esc
  dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });   // clique no fundo

  function msg(text, kind = "") { const el = $("#gMsg", dlg); el.textContent = text; el.className = `g-msg ${kind}`; }

  // ---------------------------------------------------------------- formulário do KPI atual
  const seg = (name, value, opts) => `<div class="segmented g-seg" role="radiogroup" data-seg="${name}">${
    opts.map(([v, l]) => `<button type="button" role="radio" data-v="${v}" aria-checked="${v === value}">${l}</button>`).join("")}</div>`;

  function render() {
    // abas
    $("#gTabs", dlg).querySelectorAll("button").forEach((b) => {
      b.setAttribute("aria-selected", b.dataset.kpi === kpi);
      b.setAttribute("aria-checked", b.dataset.kpi === kpi);
      b.classList.toggle("has-err", Object.keys(errors).some((k) => k.startsWith(`${b.dataset.kpi}:`)));
    });
    const K = G.KPIS[kpi], kc = draft.kpis[kpi], g = goal() || { period: "month", mode: "abs", value: null, months: Array(12).fill(null) };
    const growth = g.mode === "growth";
    const unitTxt = growth ? "%" : K.unit === "money" ? "R$" : K.unit === "pct" ? "%" : "pedidos";
    const fieldLabel = growth
      ? (g.period === "year" ? `Crescimento sobre o total de ${year - 1}` : "Crescimento sobre o mesmo mês do ano anterior")
      : ({ week: "Meta semanal (cada mês recebe a proporção dos seus dias)", month: "Meta mensal (vale para todos os meses)" }[g.period] || `Meta anual de ${year}`);
    const tol = G.tolerance(kpi, draft), down = kc.dir === "down";
    const fieldValue = g.value == null ? "" : G.toInput(g.value, growth || isPct(kpi));
    const sug = suggestionText(g);

    $("#gBody", dlg).innerHTML = `
      <section class="g-sec">
        <div class="g-row"><span class="g-label">Direção</span>${seg("dir", kc.dir, [["up", "▲ Quanto maior, melhor"], ["down", "▼ Quanto menor, melhor"]])}</div>
        <div class="g-row"><span class="g-label">Período</span>${seg("period", g.period, [["week", "Semanal"], ["month", "Mensal"], ["year", "Anual"]])}</div>
        <div class="g-row"><span class="g-label">Tipo</span>${seg("mode", g.mode, [["abs", "Valor"], ["growth", "% sobre o ano anterior"]])}</div>
      </section>

      <section class="g-sec">
        <label class="g-field-label" for="gValue">${fieldLabel} <span class="muted">· ${K.label}</span></label>
        <div class="g-input-row">
          <span class="g-unit">${unitTxt === "R$" ? "R$" : ""}</span>
          <input id="gValue" type="text" inputmode="decimal" autocomplete="off" value="${fieldValue}"
            placeholder="${g.period === "month" && !growth ? "opcional" : "vazio = usar a sugestão"}"
            aria-describedby="gValueHint gValueErr" aria-invalid="${!!errors[`${kpi}:value`]}">
          <span class="g-unit">${unitTxt !== "R$" ? unitTxt : ""}</span>
          <button type="button" class="btn-ghost" data-act="suggest">Usar sugestão</button>
        </div>
        <div class="g-hint" id="gValueHint">${sug}</div>
        <div class="g-error" id="gValueErr" role="alert">${errors[`${kpi}:value`] || ""}</div>
      </section>

      <section class="g-sec">
        <div class="g-field-label">Quando avisar <span class="muted">· ${K.label}</span></div>
        <label class="g-q" for="gTol">${down ? "Quanto acima do limite ainda é aceitável?" : "Quanto abaixo da meta ainda é aceitável?"}</label>
        <div class="tol-row">
          ${[0.05, 0.1, 0.15, 0.2].map((t) => `<button type="button" class="tol-chip" data-tol="${t}" aria-pressed="${Math.abs(t - tol) < 1e-9}">${Math.round(t * 100)}%</button>`).join("")}
          <span class="tol-custom"><span class="muted">Outro:</span>
            <input id="gTol" type="text" inputmode="decimal" value="${G.toInput(tol, true)}" aria-describedby="gThErr" aria-invalid="${!!errors[`${kpi}:th`]}"> %</span>
        </div>
        ${ui.zones(tol, down)}
        <div class="g-error" id="gThErr" role="alert">${errors[`${kpi}:th`] || ""}</div>
      </section>

      <section class="g-sec">
        <div class="g-field-label">Metas mês a mês de ${year}
          <span class="muted">· ${K.additive ? "a meta anual é distribuída pelo peso de cada mês no ano anterior" : "indicador de razão: a meta anual vale para todos os meses"}. Edite um mês para ajustá-lo.</span></div>
        <div class="table-wrap"><table class="table g-table">${monthTable(g)}</table></div>
        <div class="g-error" id="gMonthsErr" role="alert">${errors[`${kpi}:months`] || ""}</div>
        <button type="button" class="btn-link" data-act="clearMonths" ${g.months.some((v) => v != null) ? "" : "hidden"}>Limpar ajustes mês a mês</button>
      </section>`;
    $("#gTabs", dlg).closest("form").querySelector('[data-act="save"]').disabled = Object.keys(errors).length > 0;
  }

  /** Texto da sugestão para o campo principal, no modo escolhido. */
  function suggestionText(g) {
    const S = { ...draft };
    if (g.mode === "growth") {
      const gr = G.suggestGrowth(kpi, year, S);
      return `Sugestão: ${gr >= 0 ? "+" : "−"}${fmt.pct(Math.abs(gr))} (${G.dir(kpi, S) === "down" ? "redução padrão para “quanto menor, melhor”" : "crescimento médio dos últimos 6 meses"})`;
    }
    const mis = Array.from({ length: 12 }, (_, m) => (year - G.YEARS[0]) * 12 + m);
    const sugs = mis.map((mi) => G.suggest(kpi, mi, S).value);
    if (sugs.every((v) => v == null)) return "Sem histórico suficiente para sugerir uma meta neste ano.";
    const valid = sugs.filter((v) => v != null);
    if (g.period === "week") return `Sugestão: ${G.fmtValue(kpi, weeklySuggestion())} por semana (média das sugestões mensais ÷ semanas do mês)`;
    if (g.period === "year") {
      const annual = G.KPIS[kpi].additive ? valid.reduce((a, v) => a + v, 0) : valid.reduce((a, v) => a + v, 0) / valid.length;
      return `Sugestão: ${G.fmtValue(kpi, annual)} no ano (${G.KPIS[kpi].additive ? "soma" : "média"} das sugestões mensais)`;
    }
    return `Sugestão: varia mês a mês pela sazonalidade (veja a tabela) · “Usar sugestão” preenche os 12 meses`;
  }

  /** Meta semanal sugerida = média, nos meses do ano, de (sugestão do mês × 7 ÷ dias do mês). */
  function weeklySuggestion() {
    const v = Array.from({ length: 12 }, (_, m) => {
      const mi = (year - G.YEARS[0]) * 12 + m, s = G.suggest(kpi, mi, draft).value;
      return s == null ? null : (s * 7) / store.daysInMonth(mi);
    }).filter((x) => x != null);
    return v.length ? v.reduce((a, x) => a + x, 0) / v.length : null;
  }

  function monthTable(g) {
    const K = G.KPIS[kpi];
    const ly = G.lastYearValues(kpi, year);
    const S = { ...draft };
    const d = K.additive ? G.distribute(kpi, year, 1) : null;
    let total = 0, n = 0;
    const rows = MONTHS.map((name, m) => {
      const mi = (year - G.YEARS[0]) * 12 + m;
      const r = G.resolve(kpi, mi, S);
      const ov = g.months[m];
      if (r.value != null) { total += r.value; n++; }
      const err = errors[`${kpi}:m${m}`];
      return `<tr>
        <td>${name}</td>
        <td class="num muted">${G.fmtValue(kpi, ly[m])}</td>
        ${K.additive ? `<td class="num muted">${d.weights ? fmt.pct(d.weights[m]) : "—"}</td>` : ""}
        <td class="num"><input type="text" inputmode="decimal" class="g-month ${ov != null ? "is-set" : ""}" data-m="${m}"
          value="${ov != null ? G.toInput(ov, isPct(kpi)) : ""}" placeholder="${r.value != null ? G.toInput(r.value, isPct(kpi)) : "—"}"
          aria-label="Meta de ${name}/${year}" aria-invalid="${!!err}" title="${err || r.explain}"></td>
        <td><span class="g-origin o-${ov != null ? "ajuste" : r.origin}">${ov != null ? "ajuste" : r.origin}</span></td>
      </tr>`;
    }).join("");
    const tot = K.additive ? total : n ? total / n : null;
    return `<thead><tr><th>Mês</th><th class="num">${year - 1}</th>${K.additive ? `<th class="num">Peso</th>` : ""}<th class="num">Meta ${year}${isPct(kpi) ? " (%)" : ""}</th><th>Origem</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td>${K.additive ? "Total" : "Média"}</td><td class="num muted">${G.fmtValue(kpi, K.additive ? (ly.every((v) => v != null) ? ly.reduce((a, v) => a + v, 0) : null) : null)}</td>${K.additive ? "<td></td>" : ""}
        <td class="num"><strong>${G.fmtValue(kpi, tot)}</strong></td><td></td></tr></tfoot>`;
  }

  // ---------------------------------------------------------------- edição
  function setError(key, text) { if (text) errors[key] = text; else delete errors[key]; }

  /** Lê o campo principal e valida (sem negativos; % pode ser negativo só como crescimento > −100%). */
  function readValue(raw) {
    const g = ensureGoal();
    const growth = g.mode === "growth";
    const r = G.parseBR(raw, { allowNegative: growth });
    if (r.error) return setError(`${kpi}:value`, r.error);
    let v = r.value;
    if (v != null && (growth || isPct(kpi))) v /= 100;
    if (v != null && growth && v <= -1) return setError(`${kpi}:value`, "A redução não pode chegar a −100% (a meta ficaria zero ou negativa).");
    if (v != null && !growth && isPct(kpi) && v > 1) return setError(`${kpi}:value`, "Um percentual não pode passar de 100%.");
    setError(`${kpi}:value`, null);
    g.value = v;
  }
  function readMonth(m, raw) {
    const g = ensureGoal();
    const r = G.parseBR(raw);
    if (r.error) return setError(`${kpi}:m${m}`, `${MONTHS[m]}: ${r.error}`);
    let v = r.value;
    if (v != null && isPct(kpi)) v /= 100;
    setError(`${kpi}:m${m}`, null);
    g.months[m] = v;
    setError(`${kpi}:months`, Object.keys(errors).filter((k) => k.startsWith(`${kpi}:m`)).map((k) => errors[k])[0] || null);
  }
  function setTolerance(t) {
    if (!(t >= 0 && t <= 0.5)) return setError(`${kpi}:th`, "Use um valor entre 0% e 50%.");
    setError(`${kpi}:th`, null);
    Object.assign(draft.kpis[kpi], G.thresholdsFor(t));
  }
  function readTolerance(raw) {
    const r = G.parseBR(raw);
    if (r.error) return setError(`${kpi}:th`, r.error);
    if (r.empty) return setError(`${kpi}:th`, "Digite um percentual (ex.: 10).");
    setTolerance(r.value / 100);
  }


  dlg.addEventListener("click", (e) => {
    const tab = e.target.closest("#gTabs [data-kpi]");
    if (tab) { kpi = tab.dataset.kpi; return render(); }
    const chip = e.target.closest("[data-tol]");
    if (chip) { setTolerance(+chip.dataset.tol); touch(); return render(); }
    const s = e.target.closest("[data-seg] [data-v]");
    if (s) {
      const name = s.closest("[data-seg]").dataset.seg, v = s.dataset.v;
      if (name === "dir") draft.kpis[kpi].dir = v;
      else {
        const g = ensureGoal();
        if (g[name] !== v) { g[name] = v; g.value = null; setError(`${kpi}:value`, null); }   // trocar o tipo zera o valor (unidades diferentes)
        if (name === "period" && v === "week") g.mode = "abs";          // meta semanal é sempre um valor
        if (name === "mode" && v === "growth" && g.period === "week") g.period = "month";
      }
      touch(); return render();
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act) actions[act]?.();
  });
  dlg.addEventListener("change", (e) => {
    if (e.target.id === "gValue") { readValue(e.target.value); touch(); render(); }
    else if (e.target.classList.contains("g-month")) { readMonth(+e.target.dataset.m, e.target.value); touch(); render(); }
    else if (e.target.id === "gTol") { readTolerance(e.target.value); touch(); render(); }
    else if (e.target.id === "gYear") { year = +e.target.value; render(); }
    else if (e.target.id === "gToday") {
      const v = e.target.value;
      const ok = v && v >= store.D.meta.inicio && v <= store.D.meta.fim;
      $("#gTodayErr", dlg).textContent = ok ? "" : `Escolha uma data entre ${br(store.D.meta.inicio)} e ${br(store.D.meta.fim)}.`;
      setError("today", ok ? null : "data");
      if (ok) draftToday = v;
      touch(); render();
    }
  });
  // Enter no campo aplica sem fechar o diálogo
  dlg.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input[type=text]")) { e.preventDefault(); e.target.blur(); } });
  const br = (iso) => iso.split("-").reverse().join("/");

  const actions = {
    close: () => close(),
    suggest() {
      const g = ensureGoal();
      if (g.mode === "growth") g.value = G.suggestGrowth(kpi, year, draft);
      else if (g.period === "week") {
        const w = weeklySuggestion();
        if (w == null) return msg("Sem histórico suficiente para sugerir.", "warn");
        g.value = w;
      } else if (g.period === "year") {
        const sugs = Array.from({ length: 12 }, (_, m) => G.suggest(kpi, (year - G.YEARS[0]) * 12 + m, draft).value).filter((v) => v != null);
        if (!sugs.length) return msg("Sem histórico suficiente para sugerir.", "warn");
        g.value = G.KPIS[kpi].additive ? sugs.reduce((a, v) => a + v, 0) : sugs.reduce((a, v) => a + v, 0) / sugs.length;
      } else {
        g.value = null;
        g.months = Array.from({ length: 12 }, (_, m) => G.suggest(kpi, (year - G.YEARS[0]) * 12 + m, draft).value);
      }
      setError(`${kpi}:value`, null);
      touch(); render();
      msg("Sugestão aplicada como meta do cliente. Clique em Salvar para usar no painel.");
    },
    clearMonths() { ensureGoal().months = Array(12).fill(null); Object.keys(errors).filter((k) => k.startsWith(`${kpi}:m`)).forEach((k) => delete errors[k]); setError(`${kpi}:months`, null); touch(); render(); },
    restore() {
      delete draft.goals[year];
      Object.keys(errors).filter((k) => k !== "today" && !k.endsWith(":th")).forEach((k) => delete errors[k]);
      touch(); render();
      msg(`Metas de ${year} voltaram para as sugestões. Clique em Salvar para aplicar.`);
    },
    save() {
      if (Object.keys(errors).length) return msg("Corrija os campos marcados antes de salvar.", "error");
      // remove metas vazias (sem valor e sem ajustes): ficam como "sugerida"
      for (const y of Object.keys(draft.goals)) {
        for (const k of Object.keys(draft.goals[y])) { const g = draft.goals[y][k]; if (g.value == null && g.months.every((v) => v == null)) delete draft.goals[y][k]; }
        if (!Object.keys(draft.goals[y]).length) delete draft.goals[y];
      }
      const res = G.apply(draft, draftToday);
      if (!res.ok) return msg(res.errors.join(" "), "error");
      dirty = false;
      close(true);
      if (res.warning) alert(res.warning);
    },
    export() {
      const blob = new Blob([G.exportJSON()], { type: "application/json" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "fluxo-metas.json" });
      a.click(); URL.revokeObjectURL(a.href);
      msg("Arquivo fluxo-metas.json exportado com as metas salvas.");
    },
    import() { $("#gFile", dlg).click(); },
    base() {
      const bg = G.baseGoals();
      for (const y of Object.keys(bg)) { draft.goals[y] = draft.goals[y] || {}; draft.goals[y].revenue = bg[y].revenue; }
      touch(); kpi = "revenue"; render();
      msg("Metas de receita da base carregadas como metas do cliente. Clique em Salvar para aplicar.");
    },
  };

  $("#gFile", dlg).addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const res = G.importJSON(await file.text());
    if (!res.ok) return msg(`Importação cancelada: ${res.errors.join(" ")}`, "error");
    draft = clone(G.settings); dirty = false; render();
    msg(`Metas importadas de “${file.name}” e salvas.${res.warning ? ` ${res.warning}` : ""}`, "ok");
  });

  document.getElementById("goalsBtn").addEventListener("click", open);
  return { open };
})();
