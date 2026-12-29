// =========================================================
  // FAIXA AZUL DO PORTAL + DIPLOMAÇÃO (ENVELOPE ANIMADO)
  // =========================================================

  function initPortalTabs() {
    const tabs = document.querySelectorAll('[data-portal-tab]');
    const panels = {
      eleicao: $('portalTab-eleicao'),
      titulo: $('portalTab-titulo'),
      diplomacao: $('portalTab-diplomacao')
    };

    tabs.forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.portalTab;
        tabs.forEach(b => b.classList.toggle('active', b === btn));
        Object.entries(panels).forEach(([key, panel]) => {
          panel?.classList.toggle('hidden', key !== target);
        });
      });
    });
  }

  function initDiplomacyFlow() {
    const openBtn = $('diploma-open-btn');
    const codeInput = $('diploma-code-input');
    const errEl = $('diploma-error');
    const stage = $('envelope-stage');
    const wrapper = $('envelope-wrapper');
    const seal = $('wax-seal');
    const hint = $('seal-hint');
    const img = $('diploma-img');
    const meta = $('diploma-meta');
    const dlBtn = $('diploma-download-btn');
    const resetBtn = $('diploma-reset-btn');

    if (!openBtn || !codeInput || !wrapper || !seal) return;

    openBtn.addEventListener('click', async () => {
      const code = codeInput.value.trim().toUpperCase();
      errEl?.classList.add('hidden');
      if (!code) {
        if (errEl) {
          errEl.textContent = 'Digite o código do diploma.';
          errEl.classList.remove('hidden');
        }
        return;
      }

      try {
        openBtn.disabled = true;
        openBtn.textContent = 'Consultando...';

        const data = await rpc('sesg_get_diploma_by_code', { p_code: code });
        if (!data || !data.image_url) {
          throw new Error('Código não encontrado. Verifique e tente novamente.');
        }

        if (meta) {
          meta.innerHTML = `
            <strong>${esc(data.candidate_name)}</strong> · ${esc(data.office)}<br>
            <small>${esc(data.election_label || 'Eleição 04/2026')} · Código: ${esc(data.code)}</small>
          `;
        }

        img.src = data.image_url;
        dlBtn.href = data.image_url;
        wrapper.classList.remove('open');
        hint?.classList.remove('hidden');
        dlBtn.classList.add('hidden');
        resetBtn.classList.add('hidden');
        stage.classList.remove('hidden');
      } catch (error) {
        if (errEl) {
          errEl.textContent = error.message || 'Não foi possível abrir o diploma.';
          errEl.classList.remove('hidden');
        }
      } finally {
        openBtn.disabled = false;
        openBtn.textContent = 'Abrir envelope';
      }
    });

    seal.addEventListener('click', () => {
      wrapper.classList.add('open');
      hint?.classList.add('hidden');
      setTimeout(() => {
        dlBtn.classList.remove('hidden');
        resetBtn.classList.remove('hidden');
      }, 900);
    });

    resetBtn?.addEventListener('click', () => {
      wrapper.classList.remove('open');
      stage.classList.add('hidden');
      codeInput.value = '';
      codeInput.focus();
    });
  }

  initPortalTabs();
  initDiplomacyFlow();
