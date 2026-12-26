/* ==========================================================================
   Aba "Configurações": aparência (tema) e atalhos de metas.
   Cada mudança vale na hora e fica salva — não há botão Salvar.
   ========================================================================== */
window.NX = window.NX || {};
NX.views = NX.views || {};

NX.views.config = (() => {
  const { theme, goals: G } = NX;
  const $ = (s) => document.querySelector(s);
  const root = $("#configView");

  const seg = (name, value, opts, label) => `<div class="segmented" role="radiogroup" aria-label="${label}" data-pref="${name}">${
    opts.map(([v, l]) => `<button type="button" role="radio" data-v="${v}" aria-checked="${v === value}">${l}</button>`).join("")}</div>`;

  function render() {
    const t = theme.prefs;
    const nClient = Object.values(G.settings.goals).reduce((a, byKpi) => a + Object.keys(byKpi).length, 0);
    const today = NX.store.isoOf(NX.store.today()).split("-").reverse().join("/");

    root.innerHTML = `
      <section class="grid">
        <article class="card span-8 cfg-card">
          <div class="card-head"><div><h2>Aparência</h2><p class="card-sub">Vale na hora e fica salva neste navegador</p></div></div>
          <div class="cfg-row"><span class="g-label">Modo</span>${seg("mode", t.mode, [["dark", "◐ Escuro"], ["light", "☀ Claro"], ["auto", "⟳ Automático"]], "Modo de cor")}</div>
          <p class="cfg-hint">${t.mode === "auto" ? `Seguindo o sistema: agora está no modo ${theme.resolvedMode() === "dark" ? "escuro" : "claro"}.` : "Automático segue a configuração de claro/escuro do computador ou celular."}</p>
          <div class="cfg-row"><span class="g-label">Destaque</span>
            <div class="swatches" role="radiogroup" aria-label="Cor de destaque">
              ${Object.entries(theme.PRESETS).map(([k, a]) => `
                <button type="button" role="radio" class="swatch" data-pref-accent="${k}" aria-checked="${k === t.accent}" title="${a.label}">
                  <i style="background:linear-gradient(135deg, ${a.b1}, ${a.b2})" aria-hidden="true"></i><span>${a.label}</span></button>`).join("")}
            </div>
          </div>
          <p class="cfg-hint">A cor de destaque muda só a marca (botões, abas, realces). As cores dos gráficos ficam fixas para manter a leitura e a acessibilidade para daltônicos.</p>
          <div class="cfg-row"><span class="g-label">Densidade</span>${seg("density", t.density, [["comfortable", "Confortável"], ["compact", "Compacta"]], "Densidade")}</div>
          <div class="cfg-row"><span class="g-label">Texto</span>${seg("text", t.text, [["normal", "A Normal"], ["lg", "A+ Grande"]], "Tamanho do texto")}</div>
          <div class="cfg-msg" id="cfgThemeMsg" role="status" aria-live="polite"></div>
        </article>

        <article class="card span-4 cfg-card">
          <div class="card-head"><div><h2>Prévia</h2><p class="card-sub">Como o painel fica com essas escolhas</p></div></div>
          <div class="cfg-preview">
            <div class="tile-label">Receita líquida</div>
            <div class="tile-value">R$ 59,3 mi</div>
            <span class="delta up-good">↑ +28,3%</span>
            <div class="meter lv-warning" style="margin:12px 0 8px"><div class="meter-fill" style="width:92%"></div></div>
            <div class="goal-foot"><span class="sev-badge lv-warning"><span aria-hidden="true">!</span>Perto da meta</span><span class="origin-tag o-cliente">Meta definida pelo cliente</span></div>
            <div class="cfg-preview-actions"><button type="button" class="btn-primary" tabindex="-1">Botão principal</button><span class="chip">Chip</span></div>
          </div>
        </article>
      </section>

      <section class="grid">
        <article class="card span-6 cfg-card">
          <div class="card-head"><div><h2>Metas</h2><p class="card-sub">Metas do cliente, sugestões automáticas e data de referência</p></div></div>
          <ul class="cfg-facts">
            <li><span>Metas definidas pelo cliente</span><strong>${nClient ? `${nClient} ${nClient === 1 ? "configuração" : "configurações"}` : "nenhuma (usando sugestões)"}</strong></li>
            <li><span>Hoje (simulação)</span><strong>${today}</strong></li>
          </ul>
          <button type="button" class="btn-primary" id="cfgGoals">◎ Abrir configuração de metas</button>
        </article>
        <article class="card span-6 cfg-card">
          <div class="card-head"><div><h2>Dados deste navegador</h2><p class="card-sub">Metas e aparência ficam só aqui (localStorage). Nada é enviado.</p></div></div>
          <div class="cfg-actions">
            <button type="button" class="btn-ghost" id="cfgResetTheme">Restaurar aparência padrão</button>
            <button type="button" class="btn-ghost danger" id="cfgWipe">Apagar metas e preferências</button>
          </div>
        </article>
      </section>`;
  }
  const msg = (id, text) => { const el = $(id); if (el) el.textContent = text || ""; };

  // ---------------------------------------------------------------- eventos (delegados: o conteúdo é recriado)
  root.addEventListener("click", (e) => {
    const s = e.target.closest("[data-pref] [data-v]");
    if (s) {
      const w = theme.set({ [s.closest("[data-pref]").dataset.pref]: s.dataset.v });
      render();
      return msg("#cfgThemeMsg", w || "Aparência atualizada.");
    }
    const sw = e.target.closest("[data-pref-accent]");
    if (sw) {
      const w = theme.set({ accent: sw.dataset.prefAccent });
      render();
      $(`[data-pref-accent="${sw.dataset.prefAccent}"]`)?.focus();
      return msg("#cfgThemeMsg", w || `Cor de destaque: ${theme.PRESETS[sw.dataset.prefAccent].label}.`);
    }
    if (e.target.closest("#cfgGoals")) return NX.goalsUI.open();
    if (e.target.closest("#cfgResetTheme")) { theme.reset(); render(); return msg("#cfgThemeMsg", "Aparência padrão restaurada."); }
    if (e.target.closest("#cfgWipe")) {
      if (!confirm("Apagar metas e preferências deste navegador? O painel volta às metas sugeridas e à aparência padrão. Isso não pode ser desfeito.")) return;
      try { Object.keys(localStorage).filter((k) => k.startsWith("fluxo.")).forEach((k) => localStorage.removeItem(k)); } catch { /* ok */ }
      location.replace(location.pathname);   // recarrega do zero
    }
  });

  return { render };
})();
