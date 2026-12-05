// MRE·AI · "Contratar" form (05/12/2026)
// The plan buttons of plans.js (data-lead, data-lead-cycle, data-lead-cur) open this dialog instead of an e-mail.
// It posts to the same route as the contact form of tecnologiasantos.com (POST /api/contact on the MRE·AI Worker:
// Turnstile, per-IP limit, Resend with EmailJS as the fallback, auto-reply in the visitor's language).
// The plan data goes twice: as the "lead" object (for the Worker and the bots) and as a fixed block at the top of
// the message, so the e-mail to support@ already carries it while the Worker does not read "lead" yet.
// If this file fails to load, the buttons keep their mailto: link.
// Needs trial.js (LANG, TRIAL, renderTurnstile) loaded first.
'use strict';

(function () {
  const SOURCE = 'mre-ai-precos';
  const SEATS = { essencial: 1, profissional: 3, equipe: 10 };
  const ORDER = ['essencial', 'profissional', 'equipe'];

  const TXT = {
    pt: {
      title: 'Contratar o MRE·AI',
      sub: 'Preencha os dados e nossa equipe responde em até 1 dia útil com os próximos passos.',
      plan: 'Plano', cycle: 'Período',
      plans: { essencial: 'Essencial', profissional: 'Profissional', equipe: 'Equipe', pacote: 'Pacote avulso (25 comparações)', agencia: 'Agência (sob medida)' },
      cycles: { mensal: 'Mensal', trimestral: '3 meses', anual: 'Anual' },
      name: 'Nome completo', email: 'E-mail de trabalho', company: 'Empresa', phone: 'Telefone / WhatsApp',
      optional: '(opcional)',
      seats: 'Quantas pessoas vão usar?', jobs: 'Vagas abertas por mês',
      seatOpts: { '1': '1 pessoa', '2-3': '2 a 3 pessoas', '4-10': '4 a 10 pessoas', '11+': 'Mais de 10' },
      jobOpts: { '1-2': '1 a 2', '3-5': '3 a 5', '6-15': '6 a 15', '16+': 'Mais de 15' },
      choose: 'Selecione',
      message: 'Mensagem', msgPh: 'Conte um pouco sobre suas vagas ou dúvidas.',
      namePh: 'Maria Silva', emailPh: 'voce@empresa.com.br', companyPh: 'Nome da empresa', phonePh: '+55 16 99999-9999',
      consent: 'Autorizo a Tecnologia Santos a usar estes dados para responder ao meu pedido, conforme a <a href="../privacy-policy.html" target="_blank" rel="noopener">Política de Privacidade</a>.',
      send: 'Enviar pedido', sending: 'Enviando…', cancel: 'Cancelar', close: 'Fechar',
      hintSeats: (n, p) => `Para ${n}, o plano ${p} atende melhor.`,
      hintAgency: 'Para mais de 10 pessoas, o plano Agência é feito sob medida.',
      errName: 'Informe seu nome.', errEmail: 'Informe um e-mail válido.', errCompany: 'Informe a empresa.',
      errConsent: 'Marque a autorização para enviarmos a resposta.', errTs: 'Aguarde a verificação de segurança e tente de novo.',
      errRate: 'Muitos envios em pouco tempo. Tente de novo em alguns minutos.',
      errSend: 'Não foi possível enviar agora. Escreva para support@tecnologiasantos.com.',
      okTitle: 'Pedido recebido!',
      okText: 'Obrigado. Enviamos uma confirmação para o seu e-mail e respondemos em até 1 dia útil.',
      head: 'Pedido de plano · MRE·AI', lPlan: 'Plano', lCycle: 'Período', lCur: 'Moeda', lCompany: 'Empresa',
      lSeats: 'Pessoas', lJobs: 'Vagas por mês', lSource: 'Origem', lMsg: 'Mensagem', none: '(sem mensagem)',
    },
    en: {
      title: 'Get MRE·AI',
      sub: 'Fill in your details and our team will reply within 1 business day with the next steps.',
      plan: 'Plan', cycle: 'Billing period',
      plans: { essencial: 'Essential', profissional: 'Professional', equipe: 'Team', pacote: 'One-time pack (25 comparisons)', agencia: 'Agency (tailored)' },
      cycles: { mensal: 'Monthly', trimestral: '3 months', anual: 'Yearly' },
      name: 'Full name', email: 'Work e-mail', company: 'Company', phone: 'Phone / WhatsApp',
      optional: '(optional)',
      seats: 'How many people will use it?', jobs: 'Open positions per month',
      seatOpts: { '1': '1 person', '2-3': '2 to 3 people', '4-10': '4 to 10 people', '11+': 'More than 10' },
      jobOpts: { '1-2': '1 to 2', '3-5': '3 to 5', '6-15': '6 to 15', '16+': 'More than 15' },
      choose: 'Select',
      message: 'Message', msgPh: 'Tell us a little about your positions or questions.',
      namePh: 'Jane Smith', emailPh: 'you@company.com', companyPh: 'Company name', phonePh: '+1 555 000 0000',
      consent: 'I allow Tecnologia Santos to use this data to answer my request, as described in the <a href="../privacy-policy.html" target="_blank" rel="noopener">Privacy Policy</a>.',
      send: 'Send request', sending: 'Sending…', cancel: 'Cancel', close: 'Close',
      hintSeats: (n, p) => `For ${n}, the ${p} plan is a better fit.`,
      hintAgency: 'For more than 10 people, the Agency plan is tailored to you.',
      errName: 'Please enter your name.', errEmail: 'Please enter a valid e-mail.', errCompany: 'Please enter your company.',
      errConsent: 'Please tick the authorization so we can reply.', errTs: 'Wait for the security check and try again.',
      errRate: 'Too many requests in a short time. Try again in a few minutes.',
      errSend: 'We could not send it now. Please write to support@tecnologiasantos.com.',
      okTitle: 'Request received!',
      okText: 'Thank you. We sent a confirmation to your e-mail and will reply within 1 business day.',
      head: 'Plan request · MRE·AI', lPlan: 'Plan', lCycle: 'Period', lCur: 'Currency', lCompany: 'Company',
      lSeats: 'People', lJobs: 'Positions per month', lSource: 'Source', lMsg: 'Message', none: '(no message)',
    },
    es: {
      title: 'Contratar MRE·AI',
      sub: 'Completa tus datos y nuestro equipo responde en 1 día hábil con los próximos pasos.',
      plan: 'Plan', cycle: 'Período',
      plans: { essencial: 'Esencial', profissional: 'Profesional', equipe: 'Equipo', pacote: 'Paquete único (25 comparaciones)', agencia: 'Agencia (a medida)' },
      cycles: { mensal: 'Mensual', trimestral: '3 meses', anual: 'Anual' },
      name: 'Nombre completo', email: 'Correo de trabajo', company: 'Empresa', phone: 'Teléfono / WhatsApp',
      optional: '(opcional)',
      seats: '¿Cuántas personas lo usarán?', jobs: 'Vacantes abiertas por mes',
      seatOpts: { '1': '1 persona', '2-3': '2 a 3 personas', '4-10': '4 a 10 personas', '11+': 'Más de 10' },
      jobOpts: { '1-2': '1 a 2', '3-5': '3 a 5', '6-15': '6 a 15', '16+': 'Más de 15' },
      choose: 'Selecciona',
      message: 'Mensaje', msgPh: 'Cuéntanos un poco sobre tus vacantes o dudas.',
      namePh: 'María García', emailPh: 'tu@empresa.com', companyPh: 'Nombre de la empresa', phonePh: '+52 55 0000 0000',
      consent: 'Autorizo a Tecnologia Santos a usar estos datos para responder a mi solicitud, según la <a href="../privacy-policy.html" target="_blank" rel="noopener">Política de Privacidad</a>.',
      send: 'Enviar solicitud', sending: 'Enviando…', cancel: 'Cancelar', close: 'Cerrar',
      hintSeats: (n, p) => `Para ${n}, el plan ${p} es más adecuado.`,
      hintAgency: 'Para más de 10 personas, el plan Agencia se hace a medida.',
      errName: 'Escribe tu nombre.', errEmail: 'Escribe un correo válido.', errCompany: 'Escribe la empresa.',
      errConsent: 'Marca la autorización para poder responderte.', errTs: 'Espera la verificación de seguridad e inténtalo de nuevo.',
      errRate: 'Demasiados envíos en poco tiempo. Inténtalo en unos minutos.',
      errSend: 'No pudimos enviarlo ahora. Escribe a support@tecnologiasantos.com.',
      okTitle: '¡Solicitud recibida!',
      okText: 'Gracias. Enviamos una confirmación a tu correo y respondemos en 1 día hábil.',
      head: 'Solicitud de plan · MRE·AI', lPlan: 'Plan', lCycle: 'Período', lCur: 'Moneda', lCompany: 'Empresa',
      lSeats: 'Personas', lJobs: 'Vacantes por mes', lSource: 'Origen', lMsg: 'Mensaje', none: '(sin mensaje)',
    },
  };
  const L = () => TXT[(typeof LANG !== 'undefined' && TXT[LANG]) ? LANG : 'pt'];
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const opts = (map, sel, blank) => (blank ? `<option value="">${esc(blank)}</option>` : '') +
    Object.keys(map).map(k => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(map[k])}</option>`).join('');

  const CSS = `
.ct-dlg{max-width:560px;padding:0;overflow:hidden}
.ct-dlg form,.ct-dlg .ct-ok{padding:24px 26px;max-height:calc(100vh - 48px);overflow:auto}
.ct-dlg h3{margin:0 0 4px;color:var(--text);font-family:'Space Grotesk',Inter,sans-serif}
.ct-sub{margin:0 0 16px;color:var(--muted);font-size:14px}
.ct-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
.ct-grid .full{grid-column:1/-1}
.ct-dlg .field textarea{min-height:76px}
.ct-dlg .field select{appearance:auto}
.ct-dlg .opt{color:#94a3b8;font-weight:400;font-size:12px}
.ct-hint{grid-column:1/-1;margin:-6px 0 12px;font-size:13px;color:var(--amber,#b45309);font-weight:600}
.ct-err{color:var(--danger,#e02424);font-size:13px;margin:8px 0 0;min-height:1em}
.ct-ok{text-align:center}
.ct-ok .ct-ic{font-size:44px;margin-bottom:6px}
.ct-ok p{color:var(--muted)}
@media (max-width:560px){.ct-grid{grid-template-columns:1fr}}`;

  let dlg = null, tsId = null, state = { plan: 'profissional', cycle: 'mensal', cur: 'BRL' };

  function build() {
    const t = L();
    const s = state;
    const recurring = SEATS[s.plan] !== undefined;
    dlg.innerHTML = `
<form novalidate>
  <h3>${esc(t.title)}</h3>
  <p class="ct-sub">${esc(t.sub)}</p>
  <div class="ct-grid">
    <div class="field${recurring ? '' : ' full'}"><label for="ct-plan">${esc(t.plan)}</label>
      <select id="ct-plan">${opts(t.plans, s.plan)}</select></div>
    <div class="field" id="ct-cycle-f"${recurring ? '' : ' hidden'}><label for="ct-cycle">${esc(t.cycle)}</label>
      <select id="ct-cycle">${opts(t.cycles, s.cycle)}</select></div>
    <div class="field"><label for="ct-name">${esc(t.name)} *</label>
      <input id="ct-name" maxlength="100" autocomplete="name" placeholder="${esc(t.namePh)}" required></div>
    <div class="field"><label for="ct-email">${esc(t.email)} *</label>
      <input id="ct-email" type="email" maxlength="254" autocomplete="email" placeholder="${esc(t.emailPh)}" required></div>
    <div class="field"><label for="ct-company">${esc(t.company)} *</label>
      <input id="ct-company" maxlength="120" autocomplete="organization" placeholder="${esc(t.companyPh)}" required></div>
    <div class="field"><label for="ct-phone">${esc(t.phone)} <span class="opt">${esc(t.optional)}</span></label>
      <input id="ct-phone" type="tel" maxlength="40" autocomplete="tel" placeholder="${esc(t.phonePh)}"></div>
    <div class="field"><label for="ct-seats">${esc(t.seats)}</label>
      <select id="ct-seats">${opts(t.seatOpts, '', t.choose)}</select></div>
    <div class="field"><label for="ct-jobs">${esc(t.jobs)}</label>
      <select id="ct-jobs">${opts(t.jobOpts, '', t.choose)}</select></div>
    <p class="ct-hint" id="ct-hint" hidden></p>
    <div class="field full"><label for="ct-msg">${esc(t.message)} <span class="opt">${esc(t.optional)}</span></label>
      <textarea id="ct-msg" maxlength="3000" placeholder="${esc(t.msgPh)}"></textarea></div>
  </div>
  <div class="hp" aria-hidden="true"><input id="ct-website" tabindex="-1" autocomplete="off"></div>
  <label class="check"><input type="checkbox" id="ct-consent"><span>${t.consent}</span></label>
  <div class="ts-box" id="ct-ts"></div>
  <p class="ct-err" id="ct-err" role="alert"></p>
  <div class="dlg-actions">
    <button type="button" class="btn btn-ghost" id="ct-cancel">${esc(t.cancel)}</button>
    <button type="submit" class="btn btn-primary" id="ct-send">${esc(t.send)}</button>
  </div>
</form>`;
    const $ = id => dlg.querySelector('#' + id);
    $('ct-plan').addEventListener('change', e => {
      state.plan = e.target.value;
      const rec = SEATS[state.plan] !== undefined;
      $('ct-cycle-f').hidden = !rec;
      $('ct-plan').parentElement.classList.toggle('full', !rec);
      hint();
    });
    $('ct-cycle').addEventListener('change', e => { state.cycle = e.target.value; });
    $('ct-seats').addEventListener('change', hint);
    $('ct-cancel').addEventListener('click', () => dlg.close());
    dlg.querySelector('form').addEventListener('submit', submit);
    tsId = null;
    if (typeof renderTurnstile === 'function') renderTurnstile($('ct-ts')).then(id => { tsId = id; }).catch(() => {});
  }

  // Suggest a bigger plan when the team does not fit (the Worker refuses extra seats later anyway)
  function hint() {
    const t = L(), $ = id => dlg.querySelector('#' + id), h = $('ct-hint');
    const seats = $('ct-seats').value, need = { '1': 1, '2-3': 3, '4-10': 10, '11+': 11 }[seats];
    let msg = '';
    if (need && SEATS[state.plan] !== undefined) {
      if (need > 10) msg = t.hintAgency;
      else if (need > SEATS[state.plan]) {
        const better = ORDER.find(p => SEATS[p] >= need);
        msg = t.hintSeats(t.seatOpts[seats].toLowerCase(), t.plans[better]);
      }
    }
    h.textContent = msg; h.hidden = !msg;
  }

  function open(o) {
    state = Object.assign({}, state, o);
    if (!dlg) {
      const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
      dlg = document.createElement('dialog'); dlg.className = 'dlg ct-dlg';
      dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });   // click on the backdrop
      document.body.appendChild(dlg);
    }
    build();
    dlg.showModal();
    setTimeout(() => { const n = dlg.querySelector('#ct-name'); if (n) n.focus(); }, 50);
  }

  async function submit(e) {
    e.preventDefault();
    const t = L(), $ = id => dlg.querySelector('#' + id), err = $('ct-err');
    const v = id => $(id).value.trim();
    const name = v('ct-name'), email = v('ct-email'), company = v('ct-company'), phone = v('ct-phone');
    err.textContent = '';
    if (!name) return (err.textContent = t.errName, $('ct-name').focus());
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return (err.textContent = t.errEmail, $('ct-email').focus());
    if (!company) return (err.textContent = t.errCompany, $('ct-company').focus());
    if (!$('ct-consent').checked) return (err.textContent = t.errConsent);
    const cfToken = tsId !== null && window.turnstile ? window.turnstile.getResponse(tsId) : '';
    if (!cfToken) return (err.textContent = t.errTs);

    const recurring = SEATS[state.plan] !== undefined;
    const lead = {
      source: SOURCE, plan: state.plan, cycle: recurring ? state.cycle : null, currency: state.cur,
      company, seats: v('ct-seats') || null, jobs_per_month: v('ct-jobs') || null, consent: true,
      page: location.pathname,
    };
    // Fixed labels in Portuguese for the team; values are ids, so bots can read them in any language
    const P = TXT.pt;
    const block = [
      `[${P.head}]`,
      `${P.lPlan}: ${P.plans[lead.plan]} (${lead.plan})`,
      recurring ? `${P.lCycle}: ${P.cycles[lead.cycle]} (${lead.cycle})` : null,
      `${P.lCur}: ${lead.currency}`,
      `${P.lCompany}: ${company}`,
      `${P.lSeats}: ${lead.seats || '-'}`,
      `${P.lJobs}: ${lead.jobs_per_month || '-'}`,
      `${P.lSource}: ${SOURCE}`,
      '',
      `${P.lMsg}:`,
      v('ct-msg') || P.none,
    ].filter(x => x !== null).join('\n');

    const send = $('ct-send');
    send.disabled = true; send.textContent = t.sending;
    try {
      const res = await fetch(TRIAL.API + '/api/contact', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, message: block, lang: LANG, cfToken, website: $('ct-website').value, lead }),
      });
      if (!res.ok) throw Object.assign(new Error('http_' + res.status), { status: res.status });
      dlg.innerHTML = `<div class="ct-ok"><div class="ct-ic">✅</div><h3>${esc(t.okTitle)}</h3><p>${esc(t.okText)}</p>
        <div class="dlg-actions" style="justify-content:center"><button type="button" class="btn btn-primary" id="ct-close">${esc(t.close)}</button></div></div>`;
      dlg.querySelector('#ct-close').addEventListener('click', () => dlg.close());
    } catch (x) {
      console.warn('[Contratar]', x);
      err.textContent = x.status === 429 ? t.errRate : t.errSend;
      send.disabled = false; send.textContent = t.send;
      try { if (tsId !== null) window.turnstile.reset(tsId); } catch (y) {}
    }
  }

  // Intercept the plan buttons (rendered and re-rendered by plans.js); the mailto: href is the fallback
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[data-lead]');
    if (!a || !window.HTMLDialogElement) return;
    e.preventDefault();
    open({ plan: a.dataset.lead, cycle: a.dataset.leadCycle || state.cycle, cur: a.dataset.leadCur || state.cur });
  });

  window.TSContact = { open };
})();
