// MRE·AI · pricing plans (Tabela de preços v2.0, 04/12/2026: planos por funções e pessoas, preço por região, condição de fundador)
// Load AFTER trial.js. Renders into <div id="plans"></div>.
// On the public page the buttons open the contact form of contact.js (data-lead*); the mailto: href stays as the fallback. Inside the app, app.js sets window.TS_PLANS =
// { currency: 'BRL'|'USD'|null (fixed account currency), checkout({plan, cycle, currency}, btn), pack({currency}, btn) }
// and the buttons start Stripe Checkout instead. window.TSPlans.render() re-renders.
// R$ prices are set for the Brazilian market; they are not an exchange-rate conversion. Region: Brazil sees and pays R$,
// every other country US$ (GET /api/region on the Worker; checkout enforces the same rule).
'use strict';

(function () {
  const CUR_KEY = 'ts_trial_currency';
  const CYCLE_KEY = 'ts_trial_cycle';
  const SUPPORT = 'support@tecnologiasantos.com';

  // Prices per plan: [monthly, 3 months, annual]
  // The per-month equivalent (3 months and annual) is calculated in render(), always to the cent.
  const PRICES = {
    USD: {
      essencial: [29, 79, 290],
      profissional: [69, 189, 690],
      equipe: [149, 399, 1490],
      pacote: 9,
    },
    BRL: {
      essencial: [149, 399, 1490],
      profissional: [349, 939, 3490],
      equipe: [790, 2129, 7900],
      pacote: 49,
    },
  };
  // v2.0 has no struck-through prices. The founder offer (30% for 12 months, first 20 companies) is applied at checkout.
  const FULL = {
    USD: { essencial: null, profissional: null, equipe: null, pacote: null },
    BRL: { essencial: null, profissional: null, equipe: null, pacote: null },
  };
  const AGENCY_FROM = { BRL: 1490, USD: null };   // Agency plan: sales contact only, no checkout
  const MONTHS = [1, 3, 12]; // months covered by each cycle (monthly, 3 months, annual)
  const PLANS = [
    { id: 'essencial', credits: 60, seats: 1 },
    { id: 'profissional', credits: 200, seats: 3, featured: true },
    { id: 'equipe', credits: 600, seats: 10 },
  ];

  const TXT = {
    pt: {
      pl_label: 'Planos MRE·AI',
      pl_title: 'Planos simples, preço de lançamento',
      pl_badge: 'Preço de lançamento até 31/03/2027 · garantido por 12 meses',
      pl_fixed: 'Preço fixo', pl_launch: p => `Lançamento −${p}%`,
      pl_cvs: n => `até ${n.toLocaleString('pt-BR')} currículos`,
      n_agencia: 'Agência', pl_from: v => `a partir de ${v}/mês`, pl_agency_limit: 'Sob medida, com vários usuários',
      d_agencia: 'Aprovação do cliente, quadro de vagas, avisos automáticos, entrevistas agendadas pelo candidato e indicadores para mostrar ao cliente.',
      pl_cta_agency: 'Fale conosco',
      pl_agency_subject: 'MRE·AI · Plano Agência',
      pl_agency_body: 'Olá! Quero saber mais sobre o plano Agência do MRE·AI.\n\nEmpresa:\nNome:\nTelefone:\n',
      pl_lead: 'Cada comparação avalia 1 vaga com até 5 currículos e devolve um ranking de 0 a 100, com pontos fortes, lacunas e justificativa.',
      pl_monthly: 'Mensal', pl_quarterly: '3 meses', pl_annual: 'Anual',
      pl_save_q: 'economize ~11%', pl_save_a: 'economize ~28%',
      pl_currency: 'Moeda',
      pl_per_month: '/mês', pl_per_quarter: 'a cada 3 meses', pl_per_year: '/ano',
      pl_equiv: v => `equivale a ${v}/mês`,
      pl_credits: n => `${n.toLocaleString('pt-BR')} comparações por mês`,
      pl_popular: 'Mais escolhido',
      n_essencial: 'Essencial', n_profissional: 'Profissional', n_equipe: 'Equipe', n_pacote: 'Pacote avulso',
      d_essencial: 'Para quem contrata de vez em quando.',
      d_profissional: 'Para RH e recrutadores com vagas abertas todo mês.',
      d_equipe: 'Para equipes de recrutamento e consultorias com volume.',
      d_pacote: '25 comparações, válidas por 60 dias. Para picos de contratação ou para completar o plano.',
      pl_cta: 'Contratar', pl_cta_pack: 'Comprar pacote',
      pl_rules: [
        'Créditos por empresa: colegas do mesmo domínio de e-mail dividem o saldo.',
        'Créditos mensais não passam para o mês seguinte.',
        'Quem assina em reais renova em reais; quem assina em dólar renova em dólar.',
        'Até 5 currículos por comparação e 1 avaliação por minuto por usuário.',
      ],
      pl_upgrade: 'Precisa de vagas, busca de talentos, chat e pipeline? O MiraTech Premium já inclui o MRE·AI, com até 500 comparações por mês.',
      pl_upgrade_link: 'Conhecer a MiraTech',
      pl_note: '* Preço de lançamento válido para assinaturas feitas até 31/03/2027, garantido por 12 meses a partir da assinatura. Quem já assina também tem o preço garantido por 12 meses. Depois desse prazo, a renovação segue o preço vigente, com aviso por e-mail com pelo menos 30 dias de antecedência. Cancele quando quiser: o plano fica ativo até o fim do período pago. Dúvidas: ' + SUPPORT,
      pl_subject: (plan, cycle, cur) => `MRE·AI · Plano ${plan} (${cycle}, ${cur})`,
      pl_body: 'Olá! Quero contratar este plano do MRE·AI.\n\nEmpresa:\nNome:\n',
    },
    en: {
      pl_label: 'MRE·AI plans',
      pl_title: 'Simple plans, launch pricing',
      pl_badge: 'Launch price until March 31, 2027 · locked in for 12 months',
      pl_fixed: 'Fixed price', pl_launch: p => `Launch −${p}%`,
      pl_cvs: n => `up to ${n.toLocaleString('en')} CVs`,
      n_agencia: 'Agency', pl_from: v => `from ${v}/month`, pl_agency_limit: 'Tailored, with multiple users',
      d_agencia: 'Client approval, job board, automatic notices, candidate self-scheduled interviews and reports to show your clients.',
      pl_cta_agency: 'Talk to us',
      pl_agency_subject: 'MRE·AI · Agency plan',
      pl_agency_body: 'Hi! I would like to know more about the MRE·AI Agency plan.\n\nCompany:\nName:\nPhone:\n',
      pl_lead: 'Each comparison scores 1 job description against up to 5 CVs and returns a 0–100 ranking with strengths, gaps and reasoning.',
      pl_monthly: 'Monthly', pl_quarterly: '3 months', pl_annual: 'Annual',
      pl_save_q: 'save ~11%', pl_save_a: 'save ~28%',
      pl_currency: 'Currency',
      pl_per_month: '/month', pl_per_quarter: 'every 3 months', pl_per_year: '/year',
      pl_equiv: v => `equals ${v}/month`,
      pl_credits: n => `${n.toLocaleString('en')} comparisons per month`,
      pl_popular: 'Most popular',
      n_essencial: 'Essential', n_profissional: 'Professional', n_equipe: 'Team', n_pacote: 'Top-up pack',
      d_essencial: 'For occasional hiring.',
      d_profissional: 'For HR and recruiters with open roles every month.',
      d_equipe: 'For recruiting teams and consultancies hiring at volume.',
      d_pacote: '25 comparisons, valid for 60 days. For hiring peaks or to top up your plan.',
      pl_cta: 'Subscribe', pl_cta_pack: 'Buy pack',
      pl_rules: [
        'Credits are per company: colleagues on the same e-mail domain share the balance.',
        'Monthly credits do not roll over to the next month.',
        'Plans renew in the currency you subscribed in (BRL or USD).',
        'Up to 5 CVs per comparison and 1 evaluation per minute per user.',
      ],
      pl_upgrade: 'Need job posts, talent search, chat and pipeline too? MiraTech Premium already includes MRE·AI, with up to 500 comparisons per month.',
      pl_upgrade_link: 'Discover MiraTech',
      pl_note: '* Launch price applies to subscriptions started by March 31, 2027 and is locked in for 12 months from the subscription date. Current subscribers also keep their price for 12 months. After that, renewals follow the price in effect, with at least 30 days\' notice by e-mail. Cancel anytime: your plan stays active until the end of the paid period. Questions: ' + SUPPORT,
      pl_subject: (plan, cycle, cur) => `MRE·AI · ${plan} plan (${cycle}, ${cur})`,
      pl_body: 'Hi! I would like to subscribe to this MRE·AI plan.\n\nCompany:\nName:\n',
    },
    es: {
      pl_label: 'Planes MRE·AI',
      pl_title: 'Planes simples, precio de lanzamiento',
      pl_badge: 'Precio de lanzamiento hasta el 31/03/2027 · garantizado por 12 meses',
      pl_fixed: 'Precio fijo', pl_launch: p => `Lanzamiento −${p}%`,
      pl_cvs: n => `hasta ${n.toLocaleString('es')} currículos`,
      n_agencia: 'Agencia', pl_from: v => `desde ${v}/mes`, pl_agency_limit: 'A medida, con varios usuarios',
      d_agencia: 'Aprobación del cliente, tablero de vacantes, avisos automáticos, entrevistas agendadas por el candidato e indicadores para mostrar al cliente.',
      pl_cta_agency: 'Hablemos',
      pl_agency_subject: 'MRE·AI · Plan Agencia',
      pl_agency_body: '¡Hola! Quiero saber más sobre el plan Agencia de MRE·AI.\n\nEmpresa:\nNombre:\nTeléfono:\n',
      pl_lead: 'Cada comparación evalúa 1 vacante con hasta 5 CVs y devuelve un ranking de 0 a 100, con fortalezas, brechas y justificación.',
      pl_monthly: 'Mensual', pl_quarterly: '3 meses', pl_annual: 'Anual',
      pl_save_q: 'ahorra ~11%', pl_save_a: 'ahorra ~28%',
      pl_currency: 'Moneda',
      pl_per_month: '/mes', pl_per_quarter: 'cada 3 meses', pl_per_year: '/año',
      pl_equiv: v => `equivale a ${v}/mes`,
      pl_credits: n => `${n.toLocaleString('es')} comparaciones por mes`,
      pl_popular: 'Más elegido',
      n_essencial: 'Esencial', n_profissional: 'Profesional', n_equipe: 'Equipo', n_pacote: 'Paquete adicional',
      d_essencial: 'Para quien contrata de vez en cuando.',
      d_profissional: 'Para RR. HH. y reclutadores con vacantes abiertas cada mes.',
      d_equipe: 'Para equipos de reclutamiento y consultoras con volumen.',
      d_pacote: '25 comparaciones, válidas por 60 días. Para picos de contratación o para completar tu plan.',
      pl_cta: 'Contratar', pl_cta_pack: 'Comprar paquete',
      pl_rules: [
        'Créditos por empresa: los colegas del mismo dominio de correo comparten el saldo.',
        'Los créditos mensuales no se acumulan para el mes siguiente.',
        'El plan se renueva en la moneda en que se contrató (BRL o USD).',
        'Hasta 5 CVs por comparación y 1 evaluación por minuto por usuario.',
      ],
      pl_upgrade: '¿Necesitas también vacantes, búsqueda de talento, chat y pipeline? MiraTech Premium ya incluye MRE·AI, con hasta 500 comparaciones por mes.',
      pl_upgrade_link: 'Conocer MiraTech',
      pl_note: '* Precio de lanzamiento válido para suscripciones realizadas hasta el 31/03/2027, garantizado por 12 meses desde la suscripción. Quienes ya están suscritos también mantienen su precio por 12 meses. Después, la renovación sigue el precio vigente, con aviso por correo con al menos 30 días de anticipación. Cancela cuando quieras: el plan sigue activo hasta el final del período pagado. Dudas: ' + SUPPORT,
      pl_subject: (plan, cycle, cur) => `MRE·AI · Plan ${plan} (${cycle}, ${cur})`,
      pl_body: '¡Hola! Quiero contratar este plan de MRE·AI.\n\nEmpresa:\nNombre:\n',
    },
  };
  // ── Tabela v2.0 (04/12/2026): texts that replace the v1.x ones above ──
  Object.assign(TXT.pt, {
    pl_title: 'Planos para cada tamanho de operação',
    pl_badge: 'Condição de fundador: 30% de desconto por 12 meses para as 20 primeiras empresas',
    pl_lead: 'Do recrutador independente à consultoria com várias vagas por mês. Todos os planos têm ranking explicável com IA; os maiores levam o processo até a contratação.',
    pl_save_q: '~10%', pl_save_a: '2 meses grátis',
    pl_seats: n => n === 1 ? '1 pessoa' : `até ${n} pessoas`,
    f_essencial: ['Ranking de 0 a 100 com justificativa', 'Análise da descrição da vaga', 'Critérios com pesos', 'Perguntas de entrevista por candidato', 'Meu dia'],
    f_profissional: ['Tudo do Essencial', 'Currículos por e-mail em cada vaga', 'Quadro de vagas e avisos aos candidatos', 'Entrevistas agendadas pelo candidato', 'Shortlist com link para o gestor'],
    f_equipe: ['Tudo do Profissional', 'Aprovações antes da entrevista e da proposta', 'Indicadores completos (funil, tempo até contratar)', 'Até 10 pessoas com permissões', 'Suporte prioritário'],
    d_essencial: 'Para recrutadores independentes.',
    d_profissional: 'Para RH e consultorias com vagas abertas todo mês.',
    d_equipe: 'Para equipes de recrutamento e consultorias com volume.',
    pl_agency_limit: 'Sob medida: mais pessoas e comparações',
    d_agencia: 'Tudo do plano Equipe, a partir de 15 pessoas e 1.500 comparações por mês, com implantação acompanhada e suporte prioritário. Gestão por cliente em breve.',
    pl_region: 'Preços em reais para empresas no Brasil e em dólares nos demais países.',
    pl_cur_br: 'No Brasil, a assinatura é cobrada em reais. Os valores em dólar são só para consulta.',
    pl_cur_int: 'Fora do Brasil, a assinatura é cobrada em dólares. Os valores em reais são só para consulta.',
    pl_rules: [
      'Comparações por empresa: todos do mesmo domínio de e-mail dividem o saldo, dentro do número de pessoas do plano.',
      'Comparações do mês não passam para o mês seguinte.',
      'Até 5 currículos por comparação (até 50 por vaga, em lotes) e 1 avaliação por minuto por pessoa.',
      'O teste grátis libera as funções para a sua equipe conhecer a plataforma.',
    ],
    pl_note: '* A condição de fundador vale para as 20 primeiras empresas que assinarem um plano e é aplicada no checkout, por 12 meses. Aumentos de preço só valem na renovação, com aviso por e-mail com pelo menos 30 dias de antecedência. Cancele quando quiser: o plano fica ativo até o fim do período pago. Dúvidas: ' + SUPPORT,
  });
  Object.assign(TXT.en, {
    pl_title: 'Plans for every size of operation',
    pl_badge: 'Founder offer: 30% off for 12 months for the first 20 companies',
    pl_lead: 'From the independent recruiter to the agency with many jobs a month. Every plan has explainable AI ranking; the larger ones take the process all the way to the hire.',
    pl_save_q: '~10%', pl_save_a: '2 months free',
    pl_seats: n => n === 1 ? '1 person' : `up to ${n} people`,
    f_essencial: ['0–100 ranking with reasoning', 'Job description analysis', 'Weighted criteria', 'Interview questions per candidate', 'My day'],
    f_profissional: ['Everything in Essential', 'CVs by e-mail for each job', 'Job board and notices to candidates', 'Interviews booked by the candidate', 'Shortlist link for the hiring manager'],
    f_equipe: ['Everything in Professional', 'Approvals before interview and offer', 'Full indicators (funnel, time to hire)', 'Up to 10 people with permissions', 'Priority support'],
    d_essencial: 'For independent recruiters.',
    d_profissional: 'For HR teams and agencies with open roles every month.',
    d_equipe: 'For recruiting teams and agencies at volume.',
    pl_agency_limit: 'Tailored: more people and comparisons',
    d_agencia: 'Everything in Team, from 15 people and 1,500 comparisons a month, with guided onboarding and priority support. Per-client management coming soon.',
    pl_region: 'Prices in Brazilian reais for companies in Brazil and in US dollars everywhere else.',
    pl_cur_br: 'In Brazil, subscriptions are charged in reais. Dollar prices are for reference only.',
    pl_cur_int: 'Outside Brazil, subscriptions are charged in US dollars. Real prices are for reference only.',
    pl_rules: [
      'Comparisons are per company: everyone on the same e-mail domain shares the balance, within the plan’s number of people.',
      'Monthly comparisons do not roll over to the next month.',
      'Up to 5 CVs per comparison (up to 50 per job, in batches) and 1 evaluation per minute per person.',
      'The free trial opens the features so your team can try the platform.',
    ],
    pl_note: '* The founder offer applies to the first 20 companies that subscribe to a plan and is applied at checkout for 12 months. Price increases only apply at renewal, with at least 30 days’ notice by e-mail. Cancel anytime: your plan stays active until the end of the paid period. Questions: ' + SUPPORT,
  });
  Object.assign(TXT.es, {
    pl_title: 'Planes para cada tamaño de operación',
    pl_badge: 'Condición de fundador: 30% de descuento por 12 meses para las 20 primeras empresas',
    pl_lead: 'Del reclutador independiente a la consultora con muchas vacantes al mes. Todos los planes tienen ranking explicable con IA; los mayores llevan el proceso hasta la contratación.',
    pl_save_q: '~10%', pl_save_a: '2 meses gratis',
    pl_seats: n => n === 1 ? '1 persona' : `hasta ${n} personas`,
    f_essencial: ['Ranking de 0 a 100 con justificación', 'Análisis de la descripción de la vacante', 'Criterios con pesos', 'Preguntas de entrevista por candidato', 'Mi día'],
    f_profissional: ['Todo lo del Esencial', 'CVs por correo en cada vacante', 'Tablero de vacantes y avisos a los candidatos', 'Entrevistas agendadas por el candidato', 'Shortlist con enlace para el gerente'],
    f_equipe: ['Todo lo del Profesional', 'Aprobaciones antes de la entrevista y la oferta', 'Indicadores completos (embudo, tiempo hasta contratar)', 'Hasta 10 personas con permisos', 'Soporte prioritario'],
    d_essencial: 'Para reclutadores independientes.',
    d_profissional: 'Para RR. HH. y consultoras con vacantes abiertas cada mes.',
    d_equipe: 'Para equipos de reclutamiento y consultoras con volumen.',
    pl_agency_limit: 'A medida: más personas y comparaciones',
    d_agencia: 'Todo lo del plan Equipo, desde 15 personas y 1.500 comparaciones por mes, con implementación acompañada y soporte prioritario. Gestión por cliente próximamente.',
    pl_region: 'Precios en reales para empresas en Brasil y en dólares en los demás países.',
    pl_cur_br: 'En Brasil, la suscripción se cobra en reales. Los valores en dólares son solo de referencia.',
    pl_cur_int: 'Fuera de Brasil, la suscripción se cobra en dólares. Los valores en reales son solo de referencia.',
    pl_rules: [
      'Comparaciones por empresa: todos los del mismo dominio de correo comparten el saldo, dentro del número de personas del plan.',
      'Las comparaciones del mes no se acumulan para el mes siguiente.',
      'Hasta 5 CVs por comparación (hasta 50 por vacante, en lotes) y 1 evaluación por minuto por persona.',
      'La prueba gratuita abre las funciones para que tu equipo conozca la plataforma.',
    ],
    pl_note: '* La condición de fundador vale para las 20 primeras empresas que se suscriban a un plan y se aplica en el checkout, por 12 meses. Los aumentos de precio solo valen en la renovación, con aviso por correo con al menos 30 días de anticipación. Cancela cuando quieras: el plan sigue activo hasta el final del período pagado. Dudas: ' + SUPPORT,
  });
  // Merge into the shared dictionary used by trial.js
  Object.keys(TXT).forEach(l => { if (T[l]) Object.assign(T[l], TXT[l]); });

  const CSS = `
.plans{margin-top:48px}
.plans-head{text-align:center;max-width:720px;margin:0 auto 20px}
.plans-head .lead{margin-bottom:0}
.plans-ctl{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;align-items:center;margin:0 0 24px}
.seg{display:inline-flex;background:var(--white);border:1px solid var(--border);border-radius:10px;padding:4px;gap:4px}
.seg button{border:0;background:transparent;border-radius:7px;padding:7px 12px;font-weight:600;font-size:13px;color:var(--muted);cursor:pointer;display:inline-flex;align-items:center;gap:6px}
.seg button.on{background:var(--blue);color:#fff}
.seg .save{font-size:11px;font-weight:700;color:var(--teal);background:var(--teal-light);border-radius:999px;padding:1px 7px}
.seg button.on .save{background:rgba(255,255,255,.2);color:#fff}
.seg button{white-space:nowrap}
@media (max-width:520px){.seg button{flex-direction:column;gap:2px;padding:6px 10px}.seg .save{font-size:10px}}
.seg-label{font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.08em;margin-right:4px}
.plan-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;align-items:stretch}
@media (max-width:900px){.plan-grid{grid-template-columns:1fr}}
.plan{position:relative;display:flex;flex-direction:column;gap:10px;background:var(--white);border:1px solid var(--border);border-radius:var(--radius);box-shadow:var(--shadow);padding:24px}
.plan.featured{border:2px solid var(--blue)}
.plan .pill{position:absolute;top:-13px;left:24px}
.plan-price{font-size:32px;font-weight:800;line-height:1.1}
.plan-price small{font-size:14px;font-weight:600;color:var(--muted)}
.plan-eq{font-size:13px;color:var(--teal);font-weight:600;min-height:20px}
.plan-cr{font-weight:700;color:var(--blue)}
.plan .btn{margin-top:auto}
.pack{display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between;margin-top:18px}
.pack .plan-price{font-size:24px}
.plans-foot{display:grid;grid-template-columns:1.2fr .8fr;gap:18px;margin-top:18px}
@media (max-width:900px){.plans-foot{grid-template-columns:1fr}}
.plans-foot ul{margin-left:18px;font-size:14px;color:var(--muted);display:grid;gap:4px}
.upgrade{background:var(--blue-light);border-radius:var(--radius);padding:20px;color:#1e3a8a;font-size:14px}
.upgrade a{font-weight:700;display:inline-block;margin-top:8px}
.plans-note{text-align:center;font-size:12px;color:var(--muted);margin:16px auto 0;max-width:820px}
.plans-badge{display:inline-block;margin-top:12px;font-size:13px;font-weight:700;color:var(--teal);background:var(--teal-light);border-radius:999px;padding:5px 14px}
.plan-was{font-size:18px;font-weight:600;color:var(--muted);text-decoration:line-through;margin-right:6px}
.pack .plan-was{font-size:15px}
.plan-tag{display:inline-block;align-self:flex-start;font-size:12px;font-weight:700;border-radius:999px;padding:2px 10px;background:var(--teal-light);color:var(--teal)}
.plan-tag.fixed{background:var(--blue-light);color:var(--blue)}
.plan-cvs{font-weight:500;color:var(--muted)}
.agency{display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between;margin-top:18px}
.agency .plan-price{font-size:20px}
.agency>div:first-child{flex:1 1 420px}
.plan-feats{list-style:none;margin:2px 0 0;padding:0;display:grid;gap:6px;font-size:14px}
.plan-feats li{position:relative;padding-left:22px}
.plan-feats li:before{content:'✓';position:absolute;left:0;color:var(--teal);font-weight:700}
.plans-region{font-size:12px;color:var(--muted);text-align:center;margin:-12px 0 18px}
.plans-region.plans-curnote{color:#92400e;font-weight:600}
@media print{.plans{display:none!important}}`;

  const tx = k => (T[LANG] && T[LANG][k]) || T.en[k];

  function ls(get, k, v) {
    try { return get ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch (e) { return null; }
  }
  const state = {
    cur: null,                     // the visitor's choice in this visit; null = the region's currency (not kept between visits)
    cycle: ls(true, CYCLE_KEY) || 'm',
  };
  const hook = () => window.TS_PLANS || null;
  const lockedCur = () => (hook() && (hook().currency === 'BRL' || hook().currency === 'USD')) ? hook().currency : null;
  // Region (Worker GET /api/region): BRL in Brazil, USD elsewhere. Until it answers, the language decides.
  let region = null;
  // The selector only changes what is shown: checkout charges the region's currency (Worker, by country).
  const currency = () => lockedCur() || state.cur || region || (LANG === 'pt' ? 'BRL' : 'USD');
  function loadRegion() {
    if (typeof TRIAL === 'undefined' || !TRIAL.API || !window.fetch) return;
    fetch(TRIAL.API + '/api/region').then(r => (r.ok ? r.json() : null)).then(d => {
      const c = d && String(d.currency || '').toUpperCase();
      if (c === 'BRL' || c === 'USD') { region = c; render(); }
    }).catch(() => {});
  }
  const CYCLE_API = { m: 'mensal', q: 'trimestral', a: 'anual' };

  function money(v, cur) {
    const loc = LANG === 'pt' ? 'pt-BR' : LANG === 'es' ? 'es' : 'en-US';
    const dec = Number.isInteger(v) ? 0 : 2;
    const n = v.toLocaleString(loc, { minimumFractionDigits: dec, maximumFractionDigits: dec });
    return (cur === 'BRL' ? 'R$ ' : 'US$ ') + n;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  // Full (struck-through) price for a plan in the current cycle; null when the plan has a fixed price
  function fullPrice(cur, id, ci) {
    const f = FULL[cur][id];
    if (!f) return null;
    if (id === 'pacote') return f;
    const pr = PRICES[cur][id];
    return ci === 0 ? f : Math.round(pr[ci] * f / pr[0]);
  }
  const pct = (launch, full) => Math.round((1 - launch / full) * 100);

  function mailto(planName, cycleName, cur) {
    return 'mailto:' + SUPPORT +
      '?subject=' + encodeURIComponent(tx('pl_subject')(planName, cycleName, cur === 'BRL' ? 'R$' : 'US$')) +
      '&body=' + encodeURIComponent(tx('pl_body'));
  }

  function render() {
    const root = document.getElementById('plans');
    if (!root) return;
    const cur = currency();
    const P = PRICES[cur];
    const ci = { m: 0, q: 1, a: 2 }[state.cycle] || 0;
    const cycleName = tx(['pl_monthly', 'pl_quarterly', 'pl_annual'][ci]);
    const per = tx(['pl_per_month', 'pl_per_quarter', 'pl_per_year'][ci]);

    const packOnly = !!(hook() && hook().packOnly);   // in the app, for companies that already subscribe
    const cards = PLANS.map(p => {
      const pr = P[p.id];
      const name = tx('n_' + p.id);
      const full = fullPrice(cur, p.id, ci);
      // Per-month equivalent for 3 months and annual, same rule in R$ and US$ (rounded to the cent)
      const eq = ci > 0 ? tx('pl_equiv')(money(Math.round(pr[ci] / MONTHS[ci] * 100) / 100, cur)) : '';
      return `<div class="plan${p.featured ? ' featured' : ''}">
        ${p.featured ? `<span class="pill">${esc(tx('pl_popular'))}</span>` : ''}
        <h3>${esc(name)}</h3>
        <div class="plan-price">${full ? `<span class="plan-was">${money(full, cur)}</span>` : ''}${money(pr[ci], cur)} <small>${esc(per)}</small></div>
        <span class="plan-tag fixed">${esc(tx('pl_seats')(p.seats))}</span>
        <div class="plan-eq">${esc(eq)}</div>
        <div class="plan-cr">${esc(tx('pl_credits')(p.credits))} <span class="plan-cvs">(${esc(tx('pl_cvs')(p.credits * 5))})</span></div>
        <p class="muted small">${esc(tx('d_' + p.id))}</p>
        <ul class="plan-feats">${tx('f_' + p.id).map(f => `<li>${esc(f)}</li>`).join('')}</ul>
        ${hook()
          ? `<button type="button" class="btn ${p.featured ? 'btn-primary' : 'btn-ghost'} btn-block" data-buy="${p.id}">${esc(tx('pl_cta'))}</button>`
          : `<a class="btn ${p.featured ? 'btn-primary' : 'btn-ghost'} btn-block" href="${mailto(name, cycleName, cur)}" data-lead="${p.id}" data-lead-cycle="${CYCLE_API[state.cycle] || 'mensal'}" data-lead-cur="${cur}">${esc(tx('pl_cta'))}</a>`}
      </div>`;
    }).join('');

    const seg = (items, active, attr) => items.map(([v, label, extra]) =>
      `<button type="button" data-${attr}="${v}" class="${v === active ? 'on' : ''}">${esc(label)}${extra ? ` <span class="save">${esc(extra)}</span>` : ''}</button>`).join('');

    root.className = 'plans';
    root.innerHTML = `
      <div class="plans-head">
        <div class="label">${esc(tx('pl_label'))}</div>
        <h2>${esc(tx('pl_title'))}</h2>
        <p class="lead">${esc(tx('pl_lead'))}</p>
        <span class="plans-badge">${esc(tx('pl_badge'))}</span>
      </div>
      ${packOnly ? '' : `<div class="plans-ctl">
        <div class="seg">${seg([['m', tx('pl_monthly')], ['q', tx('pl_quarterly'), tx('pl_save_q')], ['a', tx('pl_annual'), tx('pl_save_a')]], state.cycle, 'cycle')}</div>
        ${lockedCur() ? '' : `<div class="seg"><span class="seg-label" style="align-self:center;padding-left:6px">${esc(tx('pl_currency'))}</span>${seg([['BRL', 'R$'], ['USD', 'US$']], cur, 'cur')}</div>`}
      </div>
      <p class="plans-region${region && !lockedCur() && cur !== region ? ' plans-curnote' : ''}">${esc(region && !lockedCur() && cur !== region ? tx(region === 'BRL' ? 'pl_cur_br' : 'pl_cur_int') : tx('pl_region'))}</p>
      <div class="plan-grid">${cards}</div>`}
      <div class="card pack">
        <div><h3>${esc(tx('n_pacote'))}</h3><p class="muted small">${esc(tx('d_pacote'))}</p></div>
        <div style="display:flex;gap:16px;align-items:center">
          <div class="plan-price">${fullPrice(cur, 'pacote', 0) ? `<span class="plan-was">${money(fullPrice(cur, 'pacote', 0), cur)}</span>` : ''}${money(P.pacote, cur)}</div>
          ${hook()
            ? `<button type="button" class="btn btn-ghost" data-pack>${esc(tx('pl_cta_pack'))}</button>`
            : `<a class="btn btn-ghost" href="${mailto(tx('n_pacote'), '25', cur)}" data-lead="pacote" data-lead-cur="${cur}">${esc(tx('pl_cta_pack'))}</a>`}
        </div>
      </div>
      ${packOnly ? '' : `<div class="card agency">
        <div><h3>${esc(tx('n_agencia'))}</h3><p class="plan-cr" style="margin:2px 0 4px">${esc(tx('pl_agency_limit'))}</p><p class="muted small">${esc(tx('d_agencia'))}</p></div>
        <div style="display:flex;gap:16px;align-items:center">
          ${AGENCY_FROM[cur] ? `<div class="plan-price">${esc(tx('pl_from')(money(AGENCY_FROM[cur], cur)))}</div>` : ''}
          <a class="btn btn-ghost" href="mailto:${SUPPORT}?subject=${encodeURIComponent(tx('pl_agency_subject'))}&body=${encodeURIComponent(tx('pl_agency_body'))}" data-lead="agencia" data-lead-cur="${cur}">${esc(tx('pl_cta_agency'))}</a>
        </div>
      </div>`}
      <div class="plans-foot">
        <div class="card"><ul>${tx('pl_rules').map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>
        <div class="upgrade">${esc(tx('pl_upgrade'))}<br><a href="https://miratech.tecnologiasantos.com" target="_blank" rel="noopener">${esc(tx('pl_upgrade_link'))} →</a></div>
      </div>
      <p class="plans-note">${esc(tx('pl_note'))}</p>`;

    root.querySelectorAll('[data-cycle]').forEach(b => b.addEventListener('click', () => {
      state.cycle = b.dataset.cycle; ls(false, CYCLE_KEY, state.cycle); render();
    }));
    root.querySelectorAll('[data-cur]').forEach(b => b.addEventListener('click', () => {
      state.cur = b.dataset.cur; render();
    }));
    const h = hook();
    if (h) {
      root.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', () =>
        h.checkout({ plan: b.dataset.buy, cycle: CYCLE_API[state.cycle] || 'mensal', currency: cur.toLowerCase() }, b)));
      root.querySelectorAll('[data-pack]').forEach(b => b.addEventListener('click', () =>
        h.pack({ currency: cur.toLowerCase() }, b)));
    }
  }
  window.TSPlans = { render };

  function init() {
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    render();
    loadRegion();
    // Re-render after trial.js switches the language (its handler runs first)
    document.querySelectorAll('.langs button').forEach(b => b.addEventListener('click', () => setTimeout(render, 0)));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
