/* ==========================================================================
   Tema (Configurações → Aparência). Carregado no <head>, antes de qualquer
   pintura, para a página já nascer no tema certo (sem "piscar").
   Aplica atributos no <html> (data-theme, data-density, data-text) e as
   variáveis da cor de destaque. A cor de destaque é só da MARCA: as cores
   dos dados não mudam (leitura e acessibilidade para daltônicos).
   ========================================================================== */
window.NX = window.NX || {};

NX.theme = (() => {
  const KEY = "fluxo.tema";
  // limpeza única: chaves da antiga tela de login/contas (removida), para não sobrar dado de conta no navegador
  try {
    Object.keys(localStorage).filter((k) => /^nexora\.(contas|sessao|tentativas|perfil)$|^nexora\.(u|visitante|anon)\./.test(k))
      .forEach((k) => localStorage.removeItem(k));
    sessionStorage.removeItem("nexora.sessao");
    // a marca mudou de Nexora para Fluxo: leva tema, metas e "hoje" para as chaves novas (uma vez)
    Object.keys(localStorage).filter((k) => k.startsWith("nexora.")).forEach((k) => {
      const novo = "fluxo." + k.slice(7);
      if (localStorage.getItem(novo) == null) localStorage.setItem(novo, localStorage.getItem(k));
      localStorage.removeItem(k);
    });
  } catch { /* sem localStorage: nada a limpar */ }
  const root = document.documentElement;

  /** Cores de destaque. text = cor de texto legível no fundo escuro/claro; on = texto sobre o botão. */
  const PRESETS = {
    violeta: { label: "Violeta", b1: "#8b7cff", b2: "#38bdf8", deep: "#6d5cf0", text: { dark: "#b9b0ff", light: "#5443c9" }, on: "#fff" },
    azul: { label: "Azul", b1: "#4c8dff", b2: "#22d3ee", deep: "#2f6fe0", text: { dark: "#9fc1ff", light: "#1f5bc4" }, on: "#fff" },
    verde: { label: "Verde-água", b1: "#14b8a6", b2: "#84cc16", deep: "#0f8f82", text: { dark: "#7fe3d6", light: "#0b6f65" }, on: "#fff" },
    ambar: { label: "Âmbar", b1: "#f5a524", b2: "#f97316", deep: "#d98309", text: { dark: "#fcd27a", light: "#8a5100" }, on: "#1a1205" },
    rosa: { label: "Rosa", b1: "#ec4899", b2: "#a855f7", deep: "#d02c7d", text: { dark: "#f9a8d4", light: "#a3195f" }, on: "#fff" },
    grafite: { label: "Grafite", b1: "#94a3b8", b2: "#64748b", deep: "#64748b", text: { dark: "#cbd5e1", light: "#3f4b5c" }, on: "#0b0f17" },
  };
  const OPTIONS = {
    mode: ["dark", "light", "auto"],
    accent: Object.keys(PRESETS),
    density: ["comfortable", "compact"],
    text: ["normal", "lg"],
  };
  const DEFAULTS = { mode: "dark", accent: "violeta", density: "comfortable", text: "normal" };

  /** Qualquer valor desconhecido volta ao padrão (preferências de outra versão, edição manual…). */
  function normalize(obj) {
    const out = { ...DEFAULTS };
    for (const k of Object.keys(OPTIONS)) if (obj && OPTIONS[k].includes(obj[k])) out[k] = obj[k];
    return out;
  }

  let prefs = DEFAULTS;
  try { prefs = normalize(JSON.parse(localStorage.getItem(KEY) || "null")); } catch { /* sem localStorage: usa o padrão */ }

  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const resolvedMode = (p = prefs) => (p.mode === "auto" ? (mq.matches ? "dark" : "light") : p.mode);
  const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return `${n >> 16} ${(n >> 8) & 255} ${n & 255}`; };
  const listeners = [];

  function paint() {
    const mode = resolvedMode();
    root.dataset.theme = mode;
    if (prefs.density === "compact") root.dataset.density = "compact"; else delete root.dataset.density;
    if (prefs.text === "lg") root.dataset.text = "lg"; else delete root.dataset.text;
    const a = PRESETS[prefs.accent];
    const vars = { "--brand-1": a.b1, "--brand-2": a.b2, "--brand-deep": a.deep, "--accent-rgb": hexRgb(a.b1), "--accent2-rgb": hexRgb(a.b2),
      "--accent-text": a.text[mode], "--on-accent": a.on };
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = mode === "light" ? "#f3f4f8" : "#06070b";
  }

  /** Aplica e salva. Retorna aviso se o navegador não deixar salvar. */
  function set(partial) {
    prefs = normalize({ ...prefs, ...partial });
    paint();
    let warning = null;
    try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { warning = "O navegador não permite salvar: a aparência vale só até fechar a página."; }
    listeners.forEach((fn) => fn(prefs));
    return warning;
  }
  const reset = () => set(DEFAULTS);

  // modo automático acompanha o sistema em tempo real
  mq.addEventListener("change", () => { if (prefs.mode === "auto") { paint(); listeners.forEach((fn) => fn(prefs)); } });

  paint();
  return {
    PRESETS, OPTIONS, DEFAULTS, normalize, set, reset, resolvedMode,
    get prefs() { return prefs; },
    onChange: (fn) => listeners.push(fn),
  };
})();
