// MRE·AI · candidate's interview scheduling page (no account; the link carries the token after "#").
// POST /api/i/view { token } shows the job, the format and the free times (UTC); they are shown in the
// browser's time zone, which is written on the page. Opening the link never books anything (e-mail link
// previews open it too): only the Confirm button does (POST /api/i/book), and Cancel (POST /api/i/cancel).
'use strict';
(function () {
  const $ = id => document.getElementById(id);
  const m = location.hash.match(/t=([A-Za-z0-9_-]{30,60})/);
  const token = m ? m[1] : '';
  let tz = 'UTC';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) {}
  let data = null, picked = null, changing = false, showAll = false, note = null;
  const loc = () => (LANG === 'pt' ? 'pt-BR' : LANG === 'es' ? 'es-ES' : 'en-US');
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const day = ms => cap(new Intl.DateTimeFormat(loc(), { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(ms)));
  const hour = ms => new Intl.DateTimeFormat(loc(), { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
  const full = ms => new Intl.DateTimeFormat(loc(), { timeZone: tz, dateStyle: 'full', timeStyle: 'short' }).format(new Date(ms));
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function btn(label, cls, fn) { const b = el('button', 'btn ' + cls, label); b.type = 'button'; b.addEventListener('click', fn); return b; }

  function contactLine(box) {
    const p = el('p', 'small');
    if (data.contact_email) {
      p.appendChild(document.createTextNode(t('i_closed') + ' '));
      const a = el('a', '', data.contact_email); a.href = 'mailto:' + data.contact_email; p.appendChild(a);
    } else p.textContent = t('i_closed_none');
    box.appendChild(p);
  }
  function slotsView(box) {
    const slots = data.slots || [];
    if (!slots.length) { box.appendChild(el('div', 'msg info', t('i_none'))); contactLine(box); return; }
    box.appendChild(el('div', 'small', t('i_pick'))).style.fontWeight = '700';
    const byDay = new Map();
    slots.forEach(s => { const k = day(s); (byDay.get(k) || byDay.set(k, []).get(k)).push(s); });
    const days = [...byDay.entries()];
    const wrap = el('div', 'i-days');
    (showAll ? days : days.slice(0, 5)).forEach(([label, list]) => {
      const d = el('div', 'i-day'); d.appendChild(el('b', 'small', label));
      const row = el('div', 'i-slots');
      list.forEach(s => {
        const b = el('button', 'i-slot', hour(s)); b.type = 'button'; b.setAttribute('aria-pressed', String(picked === s));
        b.setAttribute('aria-label', full(s));
        b.addEventListener('click', () => { picked = s; render(); });
        row.appendChild(b);
      });
      d.appendChild(row); wrap.appendChild(d);
    });
    box.appendChild(wrap);
    if (!showAll && days.length > 5) box.appendChild(btn(t('i_more'), 'btn-ghost btn-sm', () => { showAll = true; render(); }));
    const bar = el('div', 'i-bar');
    const ok = btn(t('i_confirm'), 'btn-primary', book); ok.disabled = picked === null;
    bar.appendChild(ok);
    if (picked !== null) bar.appendChild(el('span', 'small', full(picked)));
    if (changing) bar.appendChild(btn(t('iv_back'), 'btn-ghost btn-sm', () => { changing = false; picked = null; render(); }));
    box.appendChild(bar);
  }
  function render() {
    if (!data) return;
    $('i-lead').textContent = t('i_lead')(data.organization || '—', data.job_title || '—');
    const info = $('i-info'); info.textContent = '';
    info.appendChild(el('div', '', `${t('i_fmt')}: ${t('ivj_fmt')[data.format] || data.format}`));
    info.appendChild(el('div', 'muted', t('i_tz')(tz)));
    if (data.note) info.appendChild(el('div', '', data.note));
    const box = $('i-body'); box.textContent = '';
    if (note) showMsg($('i-msg'), note[0], note[1]); else $('i-msg').hidden = true;
    const live = ['booked', 'rescheduled'].includes(data.status);
    if (data.status === 'unavailable') { box.appendChild(el('div', 'msg info', t('i_unavailable'))); contactLine(box); return; }
    if (data.status === 'waiting') { box.appendChild(el('p', 'muted small', t('i_rules')(data.change_hours || 12))); slotsView(box); return; }
    if (live && changing) { slotsView(box); return; }
    if (live) {
      box.appendChild(el('div', 'small', t('i_booked'))).style.fontWeight = '700';
      box.appendChild(el('div', 'i-when', full(data.starts_at)));
      if (data.format === 'phone') box.appendChild(el('p', 'small', t('i_phone')));
      else if (data.location) {
        const p = el('p', 'small'); p.appendChild(document.createTextNode(t('i_where') + ': '));
        if (/^https:\/\//.test(data.location)) { const a = el('a', '', data.location); a.href = data.location; a.rel = 'noopener'; a.target = '_blank'; p.appendChild(a); }
        else p.appendChild(document.createTextNode(data.location));
        box.appendChild(p);
      }
      const acts = el('div', 'i-bar');
      if (data.can_reschedule) acts.appendChild(btn(t('i_change'), 'btn-ghost', () => { changing = true; picked = null; note = null; render(); }));
      if (data.can_cancel) acts.appendChild(btn(t('i_cancel'), 'btn-ghost', askCancel));
      if (acts.childNodes.length) box.appendChild(acts);
      if (!data.can_reschedule || !data.can_cancel) contactLine(box);
      return;
    }
    if (data.status === 'canceled') box.appendChild(el('div', 'msg info', t('i_canceled')));
    else box.appendChild(el('div', 'msg info', t('i_held')));
    contactLine(box);
  }
  function askCancel() {
    const box = $('i-body'); box.textContent = '';
    box.appendChild(el('p', '', t('i_cancel_q')));
    const bar = el('div', 'i-bar');
    bar.append(btn(t('i_cancel_yes'), 'btn-primary', cancel), btn(t('i_keep'), 'btn-ghost', () => render()));
    box.appendChild(bar);
  }
  function gone(text) {
    $('i-lead').textContent = ''; $('i-info').textContent = ''; $('i-body').textContent = '';
    showMsg($('i-msg'), 'err', text || t('i_gone'));
  }
  async function load() {
    if (!token) return gone();
    try {
      data = await api('POST', '/api/i/view', { token });
      // The candidate's page opens in the language of the job (the e-mails' language), even when this browser
      // chose another one on the site before; ?lang= in the link, or the EN/PT/ES buttons here, still change it.
      if (!new URLSearchParams(location.search).get('lang') && data.lang && T[data.lang] && data.lang !== LANG) { LANG = data.lang; applyTexts(); }
      render();
    } catch (err) { gone(err.code === 'link_not_found' ? t('i_gone') : err.message); }
  }
  async function book() {
    if (picked === null) return;
    const wasLive = ['booked', 'rescheduled'].includes(data.status);
    try {
      data = await api('POST', '/api/i/book', { token, starts_at: picked, tz });
      changing = false; picked = null; note = ['ok', wasLive ? t('i_done_r') : t('i_done_b')];
    } catch (err) {
      note = ['err', err.message];
      if (err.code === 'slot_taken' || err.code === 'change_closed') { picked = null; try { data = await api('POST', '/api/i/view', { token }); } catch (e) {} }
    }
    render();
  }
  async function cancel() {
    try { data = await api('POST', '/api/i/cancel', { token }); note = ['ok', t('i_done_c')]; }
    catch (err) { note = ['err', err.message]; try { data = await api('POST', '/api/i/view', { token }); } catch (e) {} }
    render();
  }

  setupLangButtons(render);
  applyTexts();
  load();
})();
