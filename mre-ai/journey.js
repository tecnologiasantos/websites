// MRE·AI landing · positioning v2.0 (04/12/2026): from screening to hiring.
// Load AFTER trial.js and BEFORE signup.js: it replaces the hero texts in T and renders <div id="journey"></div>.
// No prices here: plans and prices live only in plans.js.
'use strict';

(function () {
  const TXT = {
    pt: {
      s_label: 'MRE·AI · Recrutamento com IA',
      s_title: 'Triagem de currículos com IA, do ranking à contratação',
      s_lead: 'O MRE·AI ranqueia os currículos com IA na sua vaga e conduz o resto do processo: shortlist para o gestor, aprovações, entrevistas agendadas pelo candidato e indicadores. Feito para RH e consultorias que precisam contratar rápido e mostrar resultado ao cliente.',
      f1_t: 'Teste grátis por 14 dias', f1_d: '3 comparações com até 5 currículos cada, sem cartão de crédito. Sua equipe conhece a plataforma na própria vaga.',
      f2_t: 'Privacidade desde o começo', f2_d: 'Nome, e-mail, telefone, CPF e links saem do currículo no seu navegador, antes de qualquer envio. Os rankings ficam 30 dias e depois são apagados.',
      f3_t: 'Nota que se explica', f3_d: 'Cada nota vem com pontos fortes, lacunas e trechos do currículo. A IA apoia a decisão; quem decide é você.',
      f4_t: 'Feito para equipes e consultorias', f4_d: 'Titular, administradores e recrutadores, com permissões por pessoa e auditoria. O gestor do cliente participa pelo link, sem precisar de conta.',
      j_label: 'Do currículo à contratação',
      j_title: 'Tudo o que acontece depois do ranking também está aqui',
      j_lead: 'Ferramentas de triagem param no ranking. O MRE·AI segue com você até a proposta, com o gestor e o candidato acompanhando cada passo.',
      j_steps: [
        ['Vaga clara', 'A IA revisa a descrição (clareza, linguagem que afasta candidatos, o que falta) e sugere critérios com pesos e requisitos obrigatórios.'],
        ['Currículos chegam sozinhos', 'Cada vaga tem seu e-mail de recepção. Os currículos ficam guardados com criptografia até você comparar.'],
        ['Ranking de 0 a 100', 'Até 50 currículos por vez, avaliados pelos seus critérios, com pontos fortes, lacunas, evidências e perguntas de entrevista para cada candidato.'],
        ['Shortlist para o gestor', 'Um link que o gestor abre sem conta: ele vê os finalistas e responde quem segue. Sem planilha, sem troca de e-mails.'],
        ['Aprovações e entrevistas', 'Até 5 aprovadores antes da entrevista ou da proposta. O candidato escolhe o horário e recebe avisos automáticos a cada etapa.'],
        ['Contratação e indicadores', 'Quadro da vaga por etapa, fichas de entrevista, Meu dia com as pendências e indicadores de funil e tempo até contratar.'],
      ],
      j_why_title: 'Por que consultorias escolhem o MRE·AI',
      j_why: [
        ['Shortlist em horas, não em dias', 'O que levava uma tarde de leitura vira um ranking justificado em minutos.'],
        ['Cliente acompanhando sem ligar', 'O gestor responde pelo link e o processo anda sem cobrança manual.'],
        ['Processo organizado e auditável', 'Cada etapa, aprovação e mudança fica registrada, com papéis e permissões.'],
        ['Qualquer área, qualquer país', 'Vagas de TI, saúde, varejo ou finanças, em português, inglês e espanhol.'],
      ],
      j_cta: 'Começar o teste grátis', j_plans: 'Ver planos',
    },
    en: {
      s_label: 'MRE·AI · AI recruiting',
      s_title: 'From screening to hiring, on one platform',
      s_lead: 'MRE·AI ranks CVs with AI on your own job and runs the rest of the process: shortlist for the hiring manager, approvals, interviews booked by the candidate and indicators. Built for HR teams and agencies that need to hire fast and show results to their clients.',
      f1_t: '14-day free trial', f1_d: '3 comparisons of up to 5 CVs each, no credit card. Your team tries the platform on a real job.',
      f2_t: 'Privacy from the start', f2_d: 'Names, e-mails, phones, ID numbers and links are removed from the CV in your browser before anything is sent. Rankings are kept for 30 days, then deleted.',
      f3_t: 'Scores that explain themselves', f3_d: 'Every score comes with strengths, gaps and quotes from the CV. The AI supports the decision; you make it.',
      f4_t: 'Built for teams and agencies', f4_d: 'Account holder, administrators and recruiters, with per-person permissions and an audit log. The client’s hiring manager joins through a link, with no account needed.',
      j_label: 'From CV to hire',
      j_title: 'Everything that happens after the ranking is here too',
      j_lead: 'Screening tools stop at the ranking. MRE·AI stays with you until the offer, with the hiring manager and the candidate following every step.',
      j_steps: [
        ['A clear job', 'The AI reviews the job description (clarity, wording that puts candidates off, what is missing) and suggests weighted criteria and must-haves.'],
        ['CVs arrive on their own', 'Each job has its own reception e-mail. CVs are kept encrypted until you compare them.'],
        ['A 0–100 ranking', 'Up to 50 CVs at once, scored against your criteria, with strengths, gaps, evidence and interview questions for each candidate.'],
        ['Shortlist for the manager', 'A link the hiring manager opens without an account: they see the finalists and answer who moves on. No spreadsheets, no e-mail threads.'],
        ['Approvals and interviews', 'Up to 5 approvers before the interview or the offer. Candidates pick their own slot and get automatic notices at every stage.'],
        ['Hiring and indicators', 'A job board by stage, interview scorecards, My day with what needs attention and indicators for the funnel and time to hire.'],
      ],
      j_why_title: 'Why recruitment agencies choose MRE·AI',
      j_why: [
        ['Shortlists in hours, not days', 'An afternoon of reading becomes a justified ranking in minutes.'],
        ['Clients follow along without calling', 'The hiring manager answers through the link and the process keeps moving.'],
        ['An organized, auditable process', 'Every stage, approval and change is recorded, with roles and permissions.'],
        ['Any field, any country', 'Jobs in tech, healthcare, retail or finance, in English, Portuguese and Spanish.'],
      ],
      j_cta: 'Start the free trial', j_plans: 'See plans',
    },
    es: {
      s_label: 'MRE·AI · Reclutamiento con IA',
      s_title: 'De la selección a la contratación, en una sola plataforma',
      s_lead: 'MRE·AI ordena los CVs con IA en tu vacante y conduce el resto del proceso: shortlist para el gerente, aprobaciones, entrevistas agendadas por el candidato e indicadores. Hecho para RR. HH. y consultoras que necesitan contratar rápido y mostrar resultados al cliente.',
      f1_t: 'Prueba gratis por 14 días', f1_d: '3 comparaciones de hasta 5 CVs cada una, sin tarjeta de crédito. Tu equipo conoce la plataforma en una vacante real.',
      f2_t: 'Privacidad desde el inicio', f2_d: 'Nombre, correo, teléfono, documentos y enlaces se eliminan del CV en tu navegador antes de cualquier envío. Los rankings se guardan 30 días y luego se borran.',
      f3_t: 'Puntajes que se explican', f3_d: 'Cada puntaje trae fortalezas, brechas y citas del CV. La IA apoya la decisión; quien decide eres tú.',
      f4_t: 'Hecho para equipos y consultoras', f4_d: 'Titular, administradores y reclutadores, con permisos por persona y auditoría. El gerente del cliente participa por el enlace, sin necesidad de cuenta.',
      j_label: 'Del CV a la contratación',
      j_title: 'Todo lo que pasa después del ranking también está aquí',
      j_lead: 'Las herramientas de selección se detienen en el ranking. MRE·AI sigue contigo hasta la oferta, con el gerente y el candidato acompañando cada paso.',
      j_steps: [
        ['Vacante clara', 'La IA revisa la descripción (claridad, lenguaje que aleja candidatos, lo que falta) y sugiere criterios con pesos y requisitos obligatorios.'],
        ['Los CVs llegan solos', 'Cada vacante tiene su correo de recepción. Los CVs se guardan cifrados hasta que los compares.'],
        ['Ranking de 0 a 100', 'Hasta 50 CVs a la vez, evaluados con tus criterios, con fortalezas, brechas, evidencias y preguntas de entrevista para cada candidato.'],
        ['Shortlist para el gerente', 'Un enlace que el gerente abre sin cuenta: ve a los finalistas y responde quién sigue. Sin planillas ni cadenas de correos.'],
        ['Aprobaciones y entrevistas', 'Hasta 5 aprobadores antes de la entrevista o de la oferta. El candidato elige su horario y recibe avisos automáticos en cada etapa.'],
        ['Contratación e indicadores', 'Tablero de la vacante por etapa, fichas de entrevista, Mi día con los pendientes e indicadores de embudo y tiempo hasta contratar.'],
      ],
      j_why_title: 'Por qué las consultoras eligen MRE·AI',
      j_why: [
        ['Shortlist en horas, no en días', 'Una tarde de lectura se convierte en un ranking justificado en minutos.'],
        ['El cliente acompaña sin llamar', 'El gerente responde por el enlace y el proceso avanza solo.'],
        ['Proceso ordenado y auditable', 'Cada etapa, aprobación y cambio queda registrado, con roles y permisos.'],
        ['Cualquier área, cualquier país', 'Vacantes de TI, salud, retail o finanzas, en español, portugués e inglés.'],
      ],
      j_cta: 'Empezar la prueba gratis', j_plans: 'Ver planes',
    },
  };
  Object.keys(TXT).forEach(l => { if (T[l]) Object.assign(T[l], TXT[l]); });

  const CSS = `
.journey{margin:8px 0 40px}
.journey .j-head{text-align:center;max-width:760px;margin:0 auto 26px}
.journey .j-head h2{margin:6px 0 10px}
.j-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;counter-reset:j}
@media (max-width:900px){.j-steps{grid-template-columns:1fr}}
.j-step{position:relative;background:var(--white);border:1px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow);padding:22px 20px 20px 64px}
.j-step:before{counter-increment:j;content:counter(j);position:absolute;left:20px;top:20px;width:30px;height:30px;border-radius:50%;background:var(--blue);color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:14px}
.j-step h3{font-size:16px;margin:0 0 6px}
.j-step p{font-size:14px;color:var(--muted);margin:0}
.j-why{margin-top:24px;background:var(--blue-light);border-radius:var(--radius);padding:24px}
.j-why h3{margin:0 0 14px;color:#1e3a8a}
.j-why-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}
@media (max-width:900px){.j-why-grid{grid-template-columns:1fr 1fr}}
@media (max-width:560px){.j-why-grid{grid-template-columns:1fr}}
.j-why-grid b{display:block;color:#1e3a8a;margin-bottom:4px}
.j-why-grid span{font-size:14px;color:#334155}
.j-cta{display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-top:22px}`;

  const tx = k => (T[LANG] && T[LANG][k]) || T.en[k];
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function render() {
    const root = document.getElementById('journey');
    if (!root) return;
    root.className = 'journey';
    root.innerHTML = `
      <div class="j-head">
        <div class="label">${esc(tx('j_label'))}</div>
        <h2>${esc(tx('j_title'))}</h2>
        <p class="lead">${esc(tx('j_lead'))}</p>
      </div>
      <div class="j-steps">${tx('j_steps').map(([t, d]) => `<div class="j-step"><h3>${esc(t)}</h3><p>${esc(d)}</p></div>`).join('')}</div>
      <div class="j-why">
        <h3>${esc(tx('j_why_title'))}</h3>
        <div class="j-why-grid">${tx('j_why').map(([t, d]) => `<div><b>${esc(t)}</b><span>${esc(d)}</span></div>`).join('')}</div>
      </div>
      <div class="j-cta">
        <a class="btn btn-primary" href="#" data-j-top>${esc(tx('j_cta'))}</a>
        <a class="btn btn-ghost" href="#plans">${esc(tx('j_plans'))}</a>
      </div>`;
    const top = root.querySelector('[data-j-top]');
    if (top) top.addEventListener('click', e => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  }
  window.TSJourney = { render };

  function init() {
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    render();
    document.querySelectorAll('.langs button').forEach(b => b.addEventListener('click', () => setTimeout(render, 0)));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
