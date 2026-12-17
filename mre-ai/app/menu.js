// MRE·AI app: side menu (Dec 2026, "novo estilo" step 2).
// Builds a menu from the sections app.js already shows and hides. It only scrolls to a section and marks the one on
// screen: it never shows or hides a section itself, so every flow of app.js (results after a comparison, the board
// of a job, "Meu dia") works as before. A link is shown only while its section is visible.
(function () {
  'use strict';
  const L = {
    pt: { nav: 'Menu do MRE·AI', g1: 'Recrutamento', g2: 'Gestão', md: 'Meu dia', jobs: 'Vagas', board: 'Funil da vaga', ia: 'Agenda de entrevistas', new: 'Nova comparação', results: 'Ranking', history: 'Comparações anteriores', insights: 'Painel da liderança', team: 'Equipe', audit: 'Auditoria', integrations: 'Integrações', billing: 'Plano e cobrança', referral: 'Indique e ganhe', bonus: 'Código promocional', account: 'Sua conta' },
    en: { nav: 'MRE·AI menu', g1: 'Hiring', g2: 'Management', md: 'My day', jobs: 'Jobs', board: 'Job board', ia: 'Interview calendar', new: 'New comparison', results: 'Ranking', history: 'Previous comparisons', insights: 'Leadership dashboard', team: 'Team', audit: 'Audit log', integrations: 'Integrations', billing: 'Plan and billing', referral: 'Refer and earn', bonus: 'Promo code', account: 'Your account' },
    es: { nav: 'Menú de MRE·AI', g1: 'Reclutamiento', g2: 'Gestión', md: 'Mi día', jobs: 'Vacantes', board: 'Tablero de la vacante', ia: 'Agenda de entrevistas', new: 'Nueva comparación', results: 'Ranking', history: 'Comparaciones anteriores', insights: 'Panel de liderazgo', team: 'Equipo', audit: 'Auditoría', integrations: 'Integraciones', billing: 'Plan y facturación', referral: 'Recomienda y gana', bonus: 'Código promocional', account: 'Tu cuenta' }
  };
  const GROUPS = [['g1', ['md', 'jobs', 'board', 'ia', 'new', 'results', 'history']], ['g2', ['insights', 'team', 'audit', 'integrations', 'billing', 'referral', 'bonus', 'account']]];

  function start() {
    const app = document.getElementById('app');
    if (!app || document.getElementById('side')) return;
    // The account card has no id in the page; give it one so the menu can point at it.
    const del = document.getElementById('delete');
    const acc = del && del.closest('section');
    if (acc && !acc.id) acc.id = 'account';

    const nav = document.createElement('nav');
    nav.id = 'side'; nav.className = 'side no-print';
    const links = {};
    const heads = [];
    for (const [g, ids] of GROUPS) {
      const h = document.createElement('div'); h.className = 'side-h'; h.dataset.k = g; nav.appendChild(h); heads.push([h, ids]);
      for (const id of ids) {
        const a = document.createElement('a');
        a.href = '#' + id; a.className = 'side-a'; a.dataset.k = id;
        const t = document.createElement('span'); t.className = 'side-t'; a.appendChild(t);
        if (id === 'md') { const b = document.createElement('span'); b.className = 'side-badges'; a.appendChild(b); }
        a.addEventListener('click', (e) => { e.preventDefault(); go(id); });
        nav.appendChild(a); links[id] = a;
      }
    }
    app.insertBefore(nav, app.firstChild);
    document.body.classList.add('has-side');

    function lang() { const l = (document.documentElement.lang || 'en').slice(0, 2); return L[l] ? l : 'en'; }
    function label() {
      const d = L[lang()];
      nav.setAttribute('aria-label', d.nav);
      nav.querySelectorAll('[data-k]').forEach((el) => { const t = el.querySelector('.side-t') || el; t.textContent = d[el.dataset.k]; });
    }
    function sec(id) { return document.getElementById(id); }
    function visible(id) {
      if (id === 'md') { const b = document.getElementById('md-btn'); return !!b && !b.hidden; }
      const s = sec(id); return !!s && !s.hidden;
    }
    function sync() {
      for (const id in links) links[id].hidden = !visible(id);
      for (const [h, ids] of heads) h.hidden = !ids.some(visible);
      const src = document.getElementById('md-badges'), dst = links.md.querySelector('.side-badges');
      if (src && dst) dst.replaceChildren(...[...src.childNodes].map((n) => n.cloneNode(true)));
    }
    function go(id) {
      if (id === 'md' && sec('md') && sec('md').hidden) { const b = document.getElementById('md-btn'); if (b) b.click(); return; }
      const s = sec(id); if (!s) return;
      s.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      const h = s.querySelector('h2, h3');
      if (h) { if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
      mark(id);
    }
    function mark(id) { for (const k in links) { if (k === id) links[k].setAttribute('aria-current', 'true'); else links[k].removeAttribute('aria-current'); } }

    // Mark the section nearest the top of the screen.
    const seen = new Map();
    const io = new IntersectionObserver((es) => {
      for (const e of es) seen.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : null);
      let best = null, top = Infinity;
      for (const [id, t] of seen) if (t !== null && Math.abs(t) < top && links[id] && !links[id].hidden) { top = Math.abs(t); best = id; }
      if (best) mark(best);
    }, { rootMargin: '-80px 0px -55% 0px' });
    for (const id in links) { const s = sec(id); if (s) io.observe(s); }

    const mo = new MutationObserver(sync);
    for (const id in links) { const s = sec(id); if (s) mo.observe(s, { attributes: true, attributeFilter: ['hidden'] }); }
    const mb = document.getElementById('md-btn'); if (mb) mo.observe(mb, { attributes: true, attributeFilter: ['hidden'] });
    const bd = document.getElementById('md-badges'); if (bd) mo.observe(bd, { childList: true, subtree: true, characterData: true });
    new MutationObserver(label).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    label(); sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
