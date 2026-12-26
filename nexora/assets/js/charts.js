/* ==========================================================================
   Camada visual: tema do Chart.js, tooltip HTML compartilhado e construtores
   de gráfico. Cada construtor cria o gráfico uma vez e devolve update(data).
   ========================================================================== */
window.NX = window.NX || {};

NX.charts = (() => {
  // As cores vêm dos tokens do CSS. T é mutado no lugar (nunca trocado), então quem guarda
  // a referência NX.charts.T sempre lê o tema atual depois de um retheme().
  const v = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const T = {};
  function readTheme() {
    Object.assign(T, {
      surface: v("--surface-1"), grid: v("--grid"), axis: v("--axis"), text: v("--text-primary"),
      text2: v("--text-secondary"), muted: v("--text-muted"),
      series: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => v(`--series-${i}`)),
      target: v("--target-line"), crosshair: v("--crosshair"), spark: v("--spark-line"),
      fs: parseFloat(v("--fs")) || 1,
    });
  }
  readTheme();
  const alpha = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

  // ---------------------------------------------------------------- tema global
  function applyDefaults() {
    Chart.defaults.font.size = 11.5 * T.fs;
    Chart.defaults.color = T.muted;
    Chart.defaults.borderColor = T.grid;
  }
  Chart.defaults.font.family = v("--font");
  applyDefaults();
  Chart.defaults.animation.duration = 600;
  Chart.defaults.animation.easing = "easeOutQuart";
  Chart.defaults.maintainAspectRatio = false;
  Chart.defaults.plugins.legend.display = false;    // legendas são HTML (fora do canvas)

  // ---------------------------------------------------------------- tooltip HTML
  const tipEl = document.getElementById("tooltip");
  function showTip(html, x, y) {
    tipEl.innerHTML = html; tipEl.hidden = false;
    const r = tipEl.getBoundingClientRect();
    let left = x + 14, top = y + 14;
    if (left + r.width > innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > innerHeight - 8) top = y - r.height - 14;
    tipEl.style.left = `${left}px`; tipEl.style.top = `${top}px`;
  }
  const hideTip = () => { tipEl.hidden = true; };
  const tipRow = (color, key, val) =>
    `<div class="tt-row"><span class="tt-key">${color ? `<i class="tt-swatch" style="background:${color}"></i>` : ""}${key}</span><span class="tt-val">${val}</span></div>`;

  /** Tooltip externo do Chart.js: format(ctx) → html */
  const external = (format) => ({ chart, tooltip }) => {
    if (!tooltip.opacity || !tooltip.dataPoints?.length) return hideTip();
    const box = chart.canvas.getBoundingClientRect();
    showTip(format(tooltip.dataPoints), box.left + tooltip.caretX, box.top + tooltip.caretY);
  };
  const tooltipOpts = (format) => ({ enabled: false, external: external(format) });

  // ---------------------------------------------------------------- plugins
  /** Linha vertical (crosshair) no índice ativo. */
  const crosshair = {
    id: "crosshair",
    afterDatasetsDraw(chart) {
      const a = chart.tooltip?.getActiveElements?.();
      if (!a?.length) return;
      const { ctx, chartArea: { top, bottom } } = chart;
      const x = a[0].element.x;
      ctx.save(); ctx.strokeStyle = T.crosshair; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); ctx.restore();
    },
  };
  /** Rótulo na ponta de barras horizontais — texto em tinta neutra, nunca na cor da série. */
  const endLabels = {
    id: "endLabels",
    afterDatasetsDraw(chart, _args, opts) {
      if (!opts?.format) return;
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      ctx.save(); ctx.font = `500 ${11.5 * T.fs}px ${v("--font")}`; ctx.fillStyle = T.text2; ctx.textBaseline = "middle";
      meta.data.forEach((bar, i) => ctx.fillText(opts.format(i), bar.x + 8, bar.y));
      ctx.restore();
    },
  };

  const axisY = (fmt) => ({
    beginAtZero: true, border: { display: false }, grid: { color: T.grid, drawTicks: false },
    ticks: { padding: 10, maxTicksLimit: 5, callback: fmt },
  });
  const axisX = () => ({ grid: { display: false }, border: { color: T.axis }, ticks: { padding: 8, maxRotation: 0, autoSkipPadding: 14 } });

  // ---------------------------------------------------------------- troca de tema sem recriar gráficos
  const registry = [];
  /** Recolore eixos e grades de qualquer gráfico com as cores atuais. */
  function recolorScales(chart) {
    for (const sc of Object.values(chart.options.scales || {})) {
      if (sc.grid && sc.grid.display !== false) sc.grid.color = T.grid;
      if (sc.border && sc.border.display !== false) sc.border.color = T.axis;
    }
  }
  /** Relê os tokens do CSS e redesenha todos os gráficos (modo claro/escuro, texto grande). */
  function retheme() {
    readTheme();
    applyDefaults();
    for (const { chart, recolor } of registry) {
      recolorScales(chart);
      recolor();
      chart.update("none");
    }
  }

  // ---------------------------------------------------------------- receita vs meta
  function revenueChart(canvas) {
    const ctx = canvas.getContext("2d");
    const grad = () => {
      const g = ctx.createLinearGradient(0, 0, 0, canvas.clientHeight);
      g.addColorStop(0, alpha(T.series[0], 0.22)); g.addColorStop(1, alpha(T.series[0], 0));
      return g;
    };
    let fullLabels = [], partialIndex = -1;
    const chart = new Chart(canvas, {
      type: "line",
      data: { labels: [], datasets: [
        { label: "Receita", data: [], borderColor: T.series[0], backgroundColor: grad(), fill: true, borderWidth: 2,
          tension: 0.32, pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: T.series[0],
          pointHoverBorderColor: T.surface, pointHoverBorderWidth: 2, borderCapStyle: "round", borderJoinStyle: "round" },
        { label: "Meta", data: [], borderColor: T.target, borderDash: [5, 4], borderWidth: 1.5, fill: false,
          tension: 0.32, pointRadius: 0, pointHoverRadius: 4, pointHoverBackgroundColor: T.target,
          pointHoverBorderColor: T.surface, pointHoverBorderWidth: 2 },
        // fechamento estimado do mês em andamento e dos meses futuros (pontilhado, mesma cor da receita)
        { label: "Projeção", data: [], borderColor: T.series[0], borderDash: [2, 4], borderWidth: 2, fill: false,
          tension: 0.32, pointRadius: 3, pointBackgroundColor: T.surface, pointBorderColor: T.series[0], pointBorderWidth: 1.5,
          pointHoverRadius: 5, spanGaps: false },
      ] },
      options: {
        interaction: { mode: "index", intersect: false },
        scales: { x: axisX(), y: axisY(NX.fmt.axisMoney) },
        plugins: {
          tooltip: tooltipOpts((pts) => {
            const i = pts[0].dataIndex;
            const rev = chart.data.datasets[0].data[i], tgt = chart.data.datasets[1].data[i], proj = chart.data.datasets[2].data[i];
            const isProj = proj != null && (rev == null || i === partialIndex);
            let html = `<div class="tt-title">${fullLabels[i]}</div>`;
            if (rev != null) html += tipRow(T.series[0], i === partialIndex ? "Receita até hoje" : "Receita", NX.fmt.money(rev));
            if (isProj) html += tipRow(T.series[0], "Projeção de fechamento", NX.fmt.money(proj));
            if (tgt != null) {
              html += tipRow(T.target, "Meta", NX.fmt.money(tgt));
              html += tipRow(null, isProj ? "Atingimento projetado" : "Atingimento", NX.fmt.pct((isProj ? proj : rev) / tgt));
            }
            return html;
          }),
        },
      },
      plugins: [crosshair],
    });
    canvas.addEventListener("mouseleave", hideTip);
    registry.push({ chart, recolor() {
      const [r, m, pr] = chart.data.datasets;
      Object.assign(r, { borderColor: T.series[0], backgroundColor: grad(), pointHoverBackgroundColor: T.series[0], pointHoverBorderColor: T.surface,
        pointBackgroundColor: T.surface, pointBorderColor: T.series[0] });
      Object.assign(m, { borderColor: T.target, pointHoverBackgroundColor: T.target, pointHoverBorderColor: T.surface });
      Object.assign(pr, { borderColor: T.series[0], pointBackgroundColor: T.surface, pointBorderColor: T.series[0] });
    } });
    return {
      update({ labels, full, revenue, target, projection = null, partialIndex: pi = -1 }) {
        fullLabels = full; partialIndex = pi;
        chart.data.labels = labels;
        chart.data.datasets[0].data = revenue;
        chart.data.datasets[0].backgroundColor = grad();
        // mês parcial: ponto vazado no fim da linha do realizado
        chart.data.datasets[0].pointRadius = revenue.map((_, i) => (i === pi ? 4 : 0));
        chart.data.datasets[0].pointBackgroundColor = T.surface;
        chart.data.datasets[0].pointBorderColor = T.series[0];
        chart.data.datasets[1].data = target;
        chart.data.datasets[1].hidden = !target;
        chart.data.datasets[2].data = projection || [];
        chart.data.datasets[2].hidden = !projection;
        chart.update();
      },
    };
  }

  // ---------------------------------------------------------------- barras horizontais
  function hBarChart(canvas, { label = "Receita" } = {}) {
    let extra = { tip: () => "", end: () => "", click: null };
    const chart = new Chart(canvas, {
      type: "bar",
      data: { labels: [], datasets: [{ label, data: [], backgroundColor: T.series[0], hoverBackgroundColor: alpha(T.series[0], 0.8),
        borderRadius: 4, borderSkipped: "start", maxBarThickness: 16, categoryPercentage: 0.8 }] },
      options: {
        indexAxis: "y",
        layout: { padding: { right: 56 } },
        onClick: (_e, els) => { if (extra.click && els.length) extra.click(els[0].index); },
        onHover: (e, els) => { e.native.target.style.cursor = extra.click && els.length ? "pointer" : "default"; },
        interaction: { mode: "index", intersect: false, axis: "y" },
        scales: {
          x: { ...axisY(NX.fmt.axisMoney), ticks: { ...axisY().ticks, callback: NX.fmt.axisMoney, maxTicksLimit: 4 } },
          y: { grid: { display: false }, border: { display: false }, ticks: { color: T.text2, padding: 6 } },
        },
        plugins: {
          endLabels: { format: (i) => extra.end(i) },
          tooltip: tooltipOpts((pts) => {
            const i = pts[0].dataIndex;
            return `<div class="tt-title">${chart.data.labels[i]}</div>${tipRow(T.series[0], label, NX.fmt.money(pts[0].raw))}${extra.tip(i)}`;
          }),
        },
      },
      plugins: [endLabels],
    });
    canvas.addEventListener("mouseleave", hideTip);
    registry.push({ chart, recolor() {
      Object.assign(chart.data.datasets[0], { backgroundColor: T.series[0], hoverBackgroundColor: alpha(T.series[0], 0.8) });
      chart.options.scales.y.ticks.color = T.text2;
    } });
    return {
      update({ labels, values, tip, end, click }) {
        extra = { tip: tip || (() => ""), end: end || (() => ""), click: click || null };
        chart.data.labels = labels; chart.data.datasets[0].data = values; chart.update();
      },
    };
  }

  // ---------------------------------------------------------------- colunas empilhadas
  function stackedChart(canvas, series) {
    let fullLabels = [];
    const chart = new Chart(canvas, {
      type: "bar",
      data: { labels: [], datasets: series.map((s, k) => ({
        label: s.label, data: [], backgroundColor: T.series[s.colorIndex], stack: "a", maxBarThickness: 18,
        categoryPercentage: 0.78, borderSkipped: false,
        // 2px de "gap" na cor da superfície entre os segmentos; só o topo é arredondado
        borderWidth: k === 0 ? { top: 2 } : 0, borderColor: T.surface,
        borderRadius: k === series.length - 1 ? { topLeft: 4, topRight: 4 } : 0,
      })) },
      options: {
        interaction: { mode: "index", intersect: false },
        scales: { x: { ...axisX(), stacked: true }, y: { ...axisY(NX.fmt.compactInt), stacked: true } },
        plugins: {
          tooltip: tooltipOpts((pts) => {
            const i = pts[0].dataIndex;
            const total = pts.reduce((a, p) => a + p.raw, 0);
            return `<div class="tt-title">${fullLabels[i]}</div>` +
              [...pts].reverse().map((p) => tipRow(p.dataset.backgroundColor, p.dataset.label, `${NX.fmt.int(p.raw)} <span class="muted">(${NX.fmt.pct(p.raw / total, 0)})</span>`)).join("") +
              tipRow(null, "Total", NX.fmt.int(total));
          }),
        },
      },
    });
    canvas.addEventListener("mouseleave", hideTip);
    registry.push({ chart, recolor() {
      chart.data.datasets.forEach((d, k) => Object.assign(d, { backgroundColor: T.series[series[k].colorIndex], borderColor: T.surface }));
    } });
    return {
      update({ labels, full, values }) {
        fullLabels = full;
        chart.data.labels = labels;
        values.forEach((vals, k) => { chart.data.datasets[k].data = vals; });
        chart.update();
      },
    };
  }

  // ---------------------------------------------------------------- sparkline (SVG)
  function sparkline(values, { color = T.series[0], width = 160 } = {}) {
    if (!values.length) return "";
    const w = Math.max(60, Math.round(width)), h = 34, pad = 5;
    const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
    const pts = values.map((val, i) => [
      (i / Math.max(1, values.length - 1)) * w,
      pad + (1 - (val - min) / span) * (h - pad * 2),
    ]);
    const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
    const [lx, ly] = pts[pts.length - 1];
    return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true">
      <path d="${d}L${w},${h}L0,${h}Z" fill="${color}" opacity=".08"/>
      <path d="${d}" fill="none" stroke="${T.spark}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
      <circle cx="${lx}" cy="${ly}" r="3.5" fill="${color}" stroke="${T.surface}" stroke-width="2" vector-effect="non-scaling-stroke"/>
    </svg>`;
  }

  return { T, retheme, revenueChart, hBarChart, stackedChart, sparkline, showTip, hideTip, tipRow };
})();
