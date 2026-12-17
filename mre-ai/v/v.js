// MRE·AI · public job page of an agency: /mre-ai/v/?a=<name> (GET /api/public/jobs; publicjobs.js on the Worker).
// "Candidatar-se" opens an e-mail to the job's own address, so the CV arrives through the agency's reception.
'use strict';
(function () {
  const API = 'https://mre-ai-trial.patient-hall-77b9.workers.dev';
  const T = {
    pt: { label: 'Vagas abertas', lead: n => (n ? `${n} vaga${n === 1 ? '' : 's'} aberta${n === 1 ? '' : 's'}.` : ''), none: 'Nenhuma vaga aberta no momento. Volte em breve.',
      gone: 'Esta página de vagas não foi encontrada.', error: 'Não foi possível carregar as vagas agora. Tente de novo em alguns minutos.',
      desc: 'Ver descrição', apply: 'Candidatar-se por e-mail', subject: t => `Candidatura: ${t}`, body: t => `Olá,\n\nQuero me candidatar à vaga ${t}. Envio meu currículo em anexo (PDF ou DOCX).\n\n`,
      how: 'Para se candidatar, envie seu currículo em PDF ou DOCX para o e-mail da vaga. Seus dados são tratados pela empresa que publicou a vaga, conforme a Política de Privacidade do MRE·AI.',
      model: { onsite: 'Presencial', hybrid: 'Híbrido', remote: 'Remoto' }, seniority: { intern: 'Estágio', junior: 'Júnior', mid: 'Pleno', senior: 'Sênior', lead: 'Liderança' },
      foot: 'Vagas publicadas com MRE·AI', title: o => `Vagas abertas · ${o}` },
    en: { label: 'Open jobs', lead: n => (n ? `${n} open job${n === 1 ? '' : 's'}.` : ''), none: 'No open jobs right now. Please come back soon.',
      gone: 'This job page was not found.', error: 'The jobs could not be loaded right now. Please try again in a few minutes.',
      desc: 'See description', apply: 'Apply by e-mail', subject: t => `Application: ${t}`, body: t => `Hello,\n\nI would like to apply for the ${t} job. My CV is attached (PDF or DOCX).\n\n`,
      how: 'To apply, send your CV as PDF or DOCX to the job\'s e-mail. Your data is handled by the company that posted the job, under the MRE·AI Privacy Policy.',
      model: { onsite: 'On-site', hybrid: 'Hybrid', remote: 'Remote' }, seniority: { intern: 'Internship', junior: 'Junior', mid: 'Mid-level', senior: 'Senior', lead: 'Lead' },
      foot: 'Jobs posted with MRE·AI', title: o => `Open jobs · ${o}` },
    es: { label: 'Vacantes abiertas', lead: n => (n ? `${n} vacante${n === 1 ? '' : 's'} abierta${n === 1 ? '' : 's'}.` : ''), none: 'No hay vacantes abiertas por ahora. Vuelve pronto.',
      gone: 'No se encontró esta página de vacantes.', error: 'No fue posible cargar las vacantes ahora. Inténtalo de nuevo en unos minutos.',
      desc: 'Ver descripción', apply: 'Postularse por correo', subject: t => `Postulación: ${t}`, body: t => `Hola,\n\nQuiero postularme a la vacante ${t}. Adjunto mi currículum (PDF o DOCX).\n\n`,
      how: 'Para postularte, envía tu currículum en PDF o DOCX al correo de la vacante. Tus datos los trata la empresa que publicó la vacante, según la Política de Privacidad de MRE·AI.',
      model: { onsite: 'Presencial', hybrid: 'Híbrido', remote: 'Remoto' }, seniority: { intern: 'Prácticas', junior: 'Junior', mid: 'Semi senior', senior: 'Senior', lead: 'Liderazgo' },
      foot: 'Vacantes publicadas con MRE·AI', title: o => `Vacantes abiertas · ${o}` },
  };
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const params = new URLSearchParams(location.search);
  const slug = (params.get('a') || '').toLowerCase();
  let lang = params.get('lang');
  if (!T[lang]) { try { lang = localStorage.getItem('ts_trial_lang'); } catch (e) { lang = null; } }
  if (!T[lang]) lang = (navigator.language || 'pt').slice(0, 2);
  if (!T[lang]) lang = 'pt';
  let data = null, state = 'loading';

  function render() {
    const L = T[lang];
    document.documentElement.lang = lang === 'pt' ? 'pt-BR' : lang;
    document.querySelectorAll('.langs button').forEach(b => b.classList.toggle('on', b.dataset.l === lang));
    $('pv-label').textContent = L.label; $('pv-foot').textContent = L.foot;
    const list = $('pv-list'); list.textContent = '';
    if (state !== 'ok') {
      $('pv-org').textContent = state === 'loading' ? '…' : L.label; $('pv-lead').textContent = '';
      $('pv-how').textContent = '';
      if (state !== 'loading') list.appendChild(el('p', 'pv-empty', state === 'gone' ? L.gone : L.error));
      return;
    }
    $('pv-org').textContent = data.organization.name;
    document.title = L.title(data.organization.name) + ' · MRE·AI';
    $('pv-lead').textContent = L.lead(data.jobs.length);
    $('pv-how').textContent = data.jobs.length ? L.how : '';
    if (!data.jobs.length) list.appendChild(el('p', 'pv-empty', L.none));
    data.jobs.forEach(j => {
      const card = el('article', 'pv-job');
      card.appendChild(el('h2', '', j.title));
      const tags = el('div', 'pv-tags');
      [j.location, L.model[j.work_model], L.seniority[j.seniority], j.area].filter(Boolean).forEach(x => tags.appendChild(el('span', '', x)));
      if (tags.childNodes.length) card.appendChild(tags);
      const d = el('details'); d.appendChild(el('summary', '', L.desc)); d.appendChild(el('div', 'pv-desc', j.description)); card.appendChild(d);
      const a = el('a', 'btn btn-primary pv-apply', L.apply);
      a.href = `mailto:${j.apply_email}?subject=${encodeURIComponent(L.subject(j.title))}&body=${encodeURIComponent(L.body(j.title))}`;
      card.appendChild(a);
      card.appendChild(el('div', 'pv-mail', j.apply_email));
      list.appendChild(card);
    });
  }
  document.querySelectorAll('.langs button').forEach(b => b.addEventListener('click', () => {
    lang = b.dataset.l; try { localStorage.setItem('ts_trial_lang', lang); } catch (e) { /* private mode */ }
    render();
  }));
  async function load() {
    if (!/^[a-z0-9-]{3,40}$/.test(slug)) { state = 'gone'; return render(); }
    try {
      const res = await fetch(`${API}/api/public/jobs?org=${encodeURIComponent(slug)}`);
      if (res.status === 404) state = 'gone';
      else if (!res.ok) state = 'error';
      else { data = await res.json(); state = 'ok'; }
    } catch (e) { state = 'error'; }
    render();
  }
  render(); load();
})();
