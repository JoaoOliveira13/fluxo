/* Formatação pt-BR — números, moeda compacta, variações. */
window.NX = window.NX || {};

NX.fmt = (() => {
  const nf0 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  /** R$ 79,4 mi · R$ 812 mil · R$ 950 */
  function money(v, { compact = true } = {}) {
    if (v == null || !isFinite(v)) return "—";
    if (!compact) return brl.format(v);
    const a = Math.abs(v);
    if (a >= 1e9) return `R$ ${nf1.format(v / 1e9)} bi`;
    if (a >= 1e6) return `R$ ${nf1.format(v / 1e6)} mi`;
    if (a >= 1e4) return `R$ ${nf0.format(v / 1e3)} mil`;
    return brl.format(v);
  }
  /** eixo: 0 · 2 mi · 4 mi */
  function axisMoney(v) {
    const a = Math.abs(v);
    if (a >= 1e6) return `${nf0.format(v / 1e6)} mi`;
    if (a >= 1e3) return `${nf0.format(v / 1e3)} mil`;
    return nf0.format(v);
  }
  const int = (v) => (v == null || !isFinite(v) ? "—" : nf0.format(v));
  const compactInt = (v) => (Math.abs(v) >= 1e4 ? `${nf1.format(v / 1e3)} mil` : nf0.format(v));
  const pct = (v, digits = 1) => (v == null || !isFinite(v) ? "—" :
    `${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v * 100)}%`);

  /**
   * Variação com direção × se "subir" é bom.
   * kind: "rel" (variação relativa) | "pp" (diferença em pontos percentuais)
   */
  function delta(curr, prev, { upIsGood = true, kind = "rel", neutral = false } = {}) {
    if (prev == null || curr == null || !isFinite(prev) || (kind === "rel" && prev === 0)) {
      return { html: `<span class="delta flat">sem base de comparação</span>`, value: null };
    }
    const d = kind === "rel" ? curr / prev - 1 : curr - prev;
    const flat = Math.abs(d) < (kind === "rel" ? 0.001 : 0.0005);
    const up = d > 0;
    const cls = flat || neutral ? "flat" : up ? (upIsGood ? "up-good" : "up-bad") : (upIsGood ? "down-bad" : "down-good");
    const arrow = flat ? "→" : up ? "↑" : "↓";
    const txt = kind === "rel"
      ? `${up ? "+" : ""}${pct(d)}`
      : `${up ? "+" : ""}${nf1.format(d * 100)} p.p.`;
    return { html: `<span class="delta ${cls}">${arrow} ${txt}</span>`, value: d, cls };
  }

  const monthLabel = (y, m, withYear = true) => (withYear ? `${MONTHS[m]}/${String(y).slice(2)}` : MONTHS[m]);
  const monthLong = (y, m) => `${MONTHS[m]} ${y}`;

  return { money, axisMoney, int, compactInt, pct, delta, monthLabel, monthLong, MONTHS };
})();
