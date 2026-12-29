(function () {
  const VALID = ['terminos', 'privacidad', 'pagos', 'comunidad'];
  const PATH_MAP = {
    '/terminos': 'terminos',
    '/terms': 'terminos',
    '/terminos-y-condiciones': 'terminos',
    '/legal': 'terminos',
    '/privacidad': 'privacidad',
    '/privacy': 'privacidad',
    '/politica-de-privacidad': 'privacidad',
    '/pagos': 'pagos',
    '/reembolsos': 'pagos',
    '/refunds': 'pagos',
    '/comunidad': 'comunidad',
    '/normas': 'comunidad',
    '/seguridad-infantil': 'comunidad',
    '/csae': 'comunidad',
    '/child-safety': 'comunidad',
  };

  function normalizeTab(raw) {
    const k = String(raw || '').trim().toLowerCase();
    if (k === 'reembolsos' || k === 'refunds') return 'pagos';
    return VALID.includes(k) ? k : '';
  }

  function resolveInitialTab() {
    const p = location.pathname.replace(/\/+$/, '').toLowerCase();
    if (PATH_MAP[p]) return PATH_MAP[p];
    const h = normalizeTab((location.hash || '').replace(/^#/, ''));
    if (h) return h;
    const q = normalizeTab(new URLSearchParams(location.search).get('doc'));
    if (q) return q;
    return 'terminos';
  }

  function activate(tab, pushUrl) {
    tab = normalizeTab(tab) || 'terminos';
    document.querySelectorAll('.tab-btn').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.doc-panel').forEach((p) => {
      p.hidden = p.id !== 'panel-' + tab;
    });
    const titles = {
      terminos: 'Términos y Condiciones — Credo',
      privacidad: 'Política de Privacidad y Uso Funcional de Datos — Credo',
      pagos: 'Política de Pagos y Ventas Definitivas (No Reembolsos) — Credo',
      comunidad: 'Normas de Comunidad y Aviso Legal — Credo',
    };
    document.title = titles[tab] || 'Centro Legal — Credo';
    if (pushUrl && history.replaceState) {
      history.replaceState(null, '', '/' + tab);
    }
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activate(btn.dataset.tab, true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  document.querySelectorAll('[data-jump-tab]').forEach((lnk) => {
    lnk.addEventListener('click', (e) => {
      e.preventDefault();
      activate(lnk.dataset.jumpTab, true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  activate(resolveInitialTab(), false);
})();
