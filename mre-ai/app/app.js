// MRE·AI free trial · authenticated app page
// CVs are read and anonymized here, in the browser. Only anonymized text is sent.
'use strict';
(function () {
  const $ = id => document.getElementById(id);
  // Up to MAX_ROUND CVs per comparison, sent in batches of BATCH (1 comparison each). Ids A … Z, AA … AX.
  const BATCH = 5, MAX_ROUND = 50, MAX_CV_CHARS = 12000, MAX_JOB = 6000, MAX_CRITERIA = 10, MAX_SHARE = 10;
  const IDS = Array.from({ length: MAX_ROUND }, (_, i) => (i < 26 ? '' : 'A') + String.fromCharCode(65 + (i % 26)));
  // A comparison interrupted mid-round: the next run adds the remaining CVs to it (same job text).
  let pending = null;   // { id, job, offset }
  let criteria = [];    // [{ name, required, weight }] for the next new comparison
  // Jobs (Vagas): the company's open positions; currentJob is the one the next new comparison is for.
  let intake = { address: null, items: [], gmail: null, retention_days: 30 };
  let jobs = [], jobsMailbox = null, canSetMailbox = false, showClosed = false, editingJob = null, currentJob = null;
  const offset = () => (pending ? pending.offset : 0);
  let me = null, cvs = [], current = null, past = [], usage = null, team = [], auditEvents = null;
  const isManager = () => me && (me.role === 'owner' || me.role === 'admin');
  const roleName = r => t('role_' + (r === 'owner' ? 'owner' : r === 'admin' ? 'admin' : 'member'));

  // ── Helpers ──────────────────────────────────────────────────────────────
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const fmtDate = ms => new Date(ms).toLocaleDateString(LANG === 'pt' ? 'pt-BR' : LANG, { day: 'numeric', month: 'short', year: 'numeric' });
  const namesKey = id => 'mre_trial_names_' + id;
  function saveNames(id, names) { try { sessionStorage.setItem(namesKey(id), JSON.stringify(names)); } catch (e) {} }
  function loadNames(id) { try { return JSON.parse(sessionStorage.getItem(namesKey(id)) || '{}'); } catch (e) { return {}; } }

  // ── Text extraction ──────────────────────────────────────────────────────
  let pdfjsPromise = null, mammothPromise = null;
  function loadPdfjs() {
    if (!pdfjsPromise) pdfjsPromise = import(new URL('../vendor/pdf.min.mjs', location.href).href).then(m => {
      m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', location.href).href;
      return m;
    });
    return pdfjsPromise;
  }
  function loadMammoth() {
    if (!mammothPromise) mammothPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL('../vendor/mammoth.browser.min.js', location.href).href;
      s.onload = () => resolve(window.mammoth); s.onerror = reject;
      document.head.appendChild(s);
    });
    return mammothPromise;
  }
  // info (when given) gets hidden: characters a person cannot see in the file (white or background-coloured
  // text, tiny fonts, hidden runs in Word) and hiddenText: that text. Hidden text is left out of what is
  // read, so it never reaches the AI; the count and an anonymized excerpt go to the server as hidden_chars /
  // hidden_sample for the security report (shield.js).
  async function extractText(file, info) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.pdf') || file.type === 'application/pdf') {
      const pdfjs = await loadPdfjs();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
      let out = '', hidden = 0; const hiddenText = [];
      for (let p = 1; p <= Math.min(doc.numPages, 15); p++) {
        const page = await doc.getPage(p);
        const tc = await page.getTextContent();
        let skip = null;
        if (info) { try { const r = await pdfHidden(pdfjs, page, tc); skip = r.idx; hidden += r.n; hiddenText.push(...r.texts); } catch (e) { /* best-effort */ } }
        tc.items.forEach((it, k) => {
          if (skip && skip.has(k)) { if (it.hasEOL) out += '\n'; return; }
          out += (it.str || '') + (it.hasEOL ? '\n' : ' ');
        });
        out += '\n';
      }
      if (info) { info.hidden = hidden; info.hiddenText = hiddenText.join(' ').replace(/\s+/g, ' ').trim().slice(0, 2000); }
      return out;
    }
    if (name.endsWith('.docx')) {
      const buf = await file.arrayBuffer();
      const mammoth = await loadMammoth();
      const r = await mammoth.extractRawText({ arrayBuffer: buf });
      let out = r.value || '';
      if (info) {
        try {
          const h = await docxHidden(buf);
          info.hidden = h.n;
          info.hiddenText = h.texts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 2000);
          // Leave hidden runs out of the text (long ones only, so a short word also shown elsewhere is kept).
          for (const x of h.texts) if (x.trim().length >= 12) out = out.split(x).join(' ');
        } catch (e) { info.hidden = 0; info.hiddenText = ''; }
      }
      return out;
    }
    if (name.endsWith('.txt') || file.type.startsWith('text/')) return await file.text();
    throw new Error('unsupported');
  }

  // ── Hidden text detection (see extractText) ─────────────────────────────
  // PDF: draw the page and look at the pixels under each piece of text. Text a reader can see leaves
  // ink (contrast) in its box; white-on-white, invisible-mode or covered text does not. Scanned PDFs
  // with an OCR layer are not flagged, because the scanned image shows the same words.
  // Returns { n: hidden characters, idx: Set of hidden item indexes in tc.items, texts: hidden strings }.
  async function pdfHidden(pdfjs, page, tc) {
    const res = { n: 0, idx: new Set(), texts: [] };
    if (!tc.items.some(it => it.str && it.str.trim())) return res;
    const vp = page.getViewport({ scale: 1 });
    const W = Math.ceil(vp.width), H = Math.ceil(vp.height);
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const px = ctx.getImageData(0, 0, W, H).data;
    const mark = (k, it, n) => { res.n += n; res.idx.add(k); res.texts.push(it.str); };
    tc.items.forEach((it, k) => {
      if (!it.str || !it.str.trim()) return;
      const n = it.str.replace(/\s/g, '').length;
      const m = pdfjs.Util.transform(vp.transform, it.transform);
      const h = Math.hypot(m[2], m[3]);                       // font height in px (1 px = 1 pt here)
      const w = Math.max(1, (it.width || 0) * vp.scale);
      const x0 = m[4], y1 = m[5], y0 = y1 - h;
      if (h < 2) return mark(k, it, n);                       // under 2 pt: unreadable
      if (x0 + w <= 0 || x0 >= W || y1 <= 0 || y0 >= H) return mark(k, it, n);   // off the page
      const xa = Math.max(0, Math.floor(x0)), xb = Math.min(W, Math.ceil(x0 + w));
      const ya = Math.max(0, Math.floor(y0)), yb = Math.min(H, Math.ceil(y1));
      const sx = Math.max(1, Math.floor((xb - xa) / 150)), sy = Math.max(1, Math.floor((yb - ya) / 12));
      let lo = 255, hi = 0;
      for (let y = ya; y < yb && hi - lo < 40; y += sy) {
        for (let x = xa; x < xb; x += sx) {
          const i = (y * W + x) * 4;
          const l = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
          if (l < lo) lo = l;
          if (l > hi) hi = l;
        }
      }
      if (hi - lo < 24) mark(k, it, n);                       // no visible ink where the text is
    });
    canvas.width = canvas.height = 0;
    return res;
  }
  // DOCX: read word/document.xml and count text in runs that are hidden (w:vanish), white on a light
  // background, or under 2 pt.
  // Returns { n: hidden characters, texts: text of the hidden runs }.
  async function docxHidden(buf) {
    const res = { n: 0, texts: [] };
    const xml = await zipEntryText(buf, 'word/document.xml');
    if (!xml) return res;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const attr = (e, a) => (e ? e.getAttributeNS(W, a) || e.getAttribute('w:' + a) : null);
    const one = (e, tag) => (e ? e.getElementsByTagNameNS(W, tag)[0] || null : null);
    const dark = hex => {
      if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return false;
      const v = parseInt(hex, 16);
      return ((v >> 16) * 299 + ((v >> 8) & 255) * 587 + (v & 255) * 114) / 1000 < 128;
    };
    for (const r of doc.getElementsByTagNameNS(W, 'r')) {
      const pr = one(r, 'rPr');
      if (!pr) continue;
      const raw = [...r.getElementsByTagNameNS(W, 't')].map(t => t.textContent).join('');
      const n = raw.replace(/\s/g, '').length;
      if (!n) continue;
      const mark = () => { res.n += n; res.texts.push(raw); };
      const vanish = one(pr, 'vanish'), vv = attr(vanish, 'val');
      if (vanish && vv !== '0' && vv !== 'false') { mark(); continue; }
      const sz = Number(attr(one(pr, 'sz'), 'val'));          // half-points
      if (sz && sz < 4) { mark(); continue; }
      const color = (attr(one(pr, 'color'), 'val') || '').toUpperCase();
      if (/^F[0-9A-F]F[0-9A-F]F[0-9A-F]$/.test(color)) {      // white or almost white text
        // On a dark run shading, highlight or table cell it is visible.
        const hl = attr(one(pr, 'highlight'), 'val');
        let bg = attr(one(pr, 'shd'), 'fill');
        for (let a = r.parentNode; a && !bg; a = a.parentNode) if (a.localName === 'tc') bg = attr(one(one(a, 'tcPr'), 'shd'), 'fill');
        if (!(hl && hl !== 'none' && hl !== 'white') && !dark(bg)) mark();
      }
    }
    return res;
  }
  // One file from a ZIP (DOCX) without a library: central directory → local header → inflate.
  async function zipEntryText(buf, want) {
    const v = new DataView(buf), u8 = new Uint8Array(buf);
    let e = buf.byteLength - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) return null;
    let p = v.getUint32(e + 16, true);
    const count = v.getUint16(e + 10, true), dec = new TextDecoder();
    for (let i = 0; i < count && v.getUint32(p, true) === 0x02014b50; i++) {
      const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
      const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
      const local = v.getUint32(p + 42, true);
      if (dec.decode(u8.subarray(p + 46, p + 46 + nlen)) === want) {
        const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        const data = u8.subarray(start, start + size);
        if (method === 0) return dec.decode(data);
        if (method !== 8 || typeof DecompressionStream === 'undefined') return null;
        const out = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return await new Response(out).text();
      }
      p += 46 + nlen + xlen + clen;
    }
    return null;
  }

  // ── Anonymization (before anything leaves the browser) ───────────────────
  const PERSONAL_LINE = /^.*\b(data de nascimento|nascimento|nascid[oa]|date of birth|birth ?date|born|fecha de nacimiento|idade|age|edad|estado civil|marital status|nacionalidade|nationality|nacionalidad|naturalidade|endere[cç]o|address|direcci[oó]n|sexo|g[eê]nero|gender|religi[aãoó]n?|religion|filhos|children|hijos|CNH|RG|CPF|DNI|passaporte|passport|pasaporte)\b.*$/gim;
  const looksLikeName = s => /^[\p{L}][\p{L}'.\- ]{2,48}$/u.test(s) && s.split(/\s+/).length >= 2 && s.split(/\s+/).length <= 5;
  function guessName(text, fileName) {
    const found = [];
    // "Nome: Maria Silva" / "Name: ..." / "Nombre: ..."
    const labeled = text.match(/^[ \t]*(?:nome(?: completo)?|full name|name|nombre(?: completo)?)[ \t]*[:\-–][ \t]*(.+)$/im);
    if (labeled) found.push(labeled[1]);
    // First line, also when it carries a title: "Maria Silva - Analista de TI", "Maria Silva | Engenheira"
    const first = text.split('\n').map(s => s.trim()).find(s => s.length > 2) || '';
    found.push(first, first.split(/\s+[-–—|·•,]\s+|\s*[|·•,]\s*/)[0]);
    for (const c of found) { const v = (c || '').trim(); if (looksLikeName(v)) return v; }
    return fileName.replace(/\.[^.]+$/, '').replace(/[_\-.]+/g, ' ').replace(/\b(cv|resume|r[eé]sum[eé]|curr[ií]culo|curriculum|vitae|final|novo|new|\d+)\b/gi, '').replace(/\s+/g, ' ').trim();
  }
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function anonymize(raw, name, label) {
    let s = raw.replace(/\r/g, '');
    s = s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]');
    s = s.replace(/\b(https?:\/\/|www\.)\S+/gi, '[link]');
    s = s.replace(/\b(linkedin\.com|github\.com|gitlab\.com|behance\.net|instagram\.com|facebook\.com)\/\S*/gi, '[link]');
    s = s.replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[doc]');                  // CPF
    s = s.replace(/\b\d{5}-\d{3}\b/g, '[cep]');                                     // CEP
    s = s.replace(/(\+?\d{1,3}[\s.-]?)?(\(?\d{2,3}\)?[\s.-]?)?\d{4,5}[\s.-]?\d{4}\b/g, m => {
      const digits = m.replace(/\D/g, '');
      if (/^\s*(19|20)\d{2}\s*[-–.\/]\s*(19|20)\d{2}\s*$/.test(m)) return m;   // year range, e.g. 2019-2026
      return digits.length >= 8 ? '[phone]' : m;
    });
    s = s.replace(PERSONAL_LINE, '');
    const full = (name || '').trim();
    if (full) {
      s = s.replace(new RegExp(escRe(full), 'giu'), label);
      for (const part of full.split(/\s+/)) {
        if (part.length >= 3 && !/^(de|da|do|dos|das|del|van|von)$/i.test(part)) {
          s = s.replace(new RegExp('(?<![\\p{L}])' + escRe(part) + '(?![\\p{L}])', 'giu'), label);
        }
      }
    }
    s = s.replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return s;
  }
  function prepare(cv, i) {
    const label = 'Candidate ' + IDS[offset() + i];
    const text = anonymize(cv.raw, cv.name, label);
    cv.truncated = text.length > MAX_CV_CHARS;
    cv.sent = text.slice(0, MAX_CV_CHARS);
    // Excerpt of the hidden text for the security report, anonymized like the CV.
    cv.hiddenSent = cv.hiddenRaw ? anonymize(cv.hiddenRaw, cv.name, label).slice(0, 300) : '';
  }

  // ── CV list ──────────────────────────────────────────────────────────────
  function renderCvs() {
    renderIntakeBox();
    const box = $('cvs'); box.textContent = '';
    cvs.forEach((cv, i) => {
      if (cv.status === 'ok') prepare(cv, i);
      const card = el('div', 'cv');
      const head = el('div', 'cv-head');
      head.appendChild(el('div', 'cv-id', IDS[offset() + i]));
      const inp = el('input'); inp.value = cv.name; inp.placeholder = t('cv_name'); inp.title = t('cv_name'); inp.maxLength = 80;
      inp.addEventListener('change', () => { cv.name = inp.value.trim(); renderCvs(); });
      head.appendChild(inp);
      const x = el('button', 'x', '×'); x.type = 'button'; x.title = 'Remove';
      x.addEventListener('click', () => { cvs.splice(i, 1); renderCvs(); });
      head.appendChild(x);
      card.appendChild(head);
      const meta = el('div', 'cv-meta');
      meta.appendChild(el('span', '', cv.file));
      if (cv.intakeId) { const it = intake.items.find(i => i.id === cv.intakeId); const seal = it && rxSeal(it.return_kind, it.previous); if (seal) meta.appendChild(seal); }
      if (cv.status === 'reading') meta.appendChild(el('span', '', t('cv_reading')));
      else if (cv.status === 'error') meta.appendChild(el('span', 'bad', t('cv_err')));
      else if (cv.sent.length < 100) meta.appendChild(el('span', 'bad', t('cv_empty')));
      else {
        meta.appendChild(el('span', '', t('cv_chars')(cv.sent.length)));
        if (cv.truncated) meta.appendChild(el('span', 'warn', t('cv_trunc')));
        if (cv.hidden >= 20) meta.appendChild(el('span', 'warn', t('cv_hidden')));
      }
      card.appendChild(meta);
      if (cv.status === 'ok' && cv.sent.length >= 100) {
        const d = el('details'); d.appendChild(el('summary', '', t('cv_preview'))); d.appendChild(el('pre', '', cv.sent));
        card.appendChild(d);
      }
      box.appendChild(card);
    });
    $('drop').hidden = offset() + cvs.length >= MAX_ROUND;
    runNote();
  }
  // How many comparisons the CVs on the list will use, next to the button.
  function runNote() {
    if (!me) return;
    const n = Math.ceil(cvs.length / BATCH);
    $('run-note').textContent = n > 1 ? t('run_cost')(cvs.length, n)
      : (isPaid() && t('run_note_paid')) || (hasPackOnly() && t('run_note_pack')) || t('run_note');
    $('run-label').textContent = pending ? t('b_continue') : t('b_run');
    $('round-note').hidden = !pending;
    if (pending) $('round-text').textContent = t('round_continue')(pending.title || '', pending.offset);
  }

  async function addFiles(list) {
    const room = MAX_ROUND - offset() - cvs.length;
    const files = [...list].slice(0, Math.max(0, room));
    if (list.length > files.length) showMsg($('run-msg'), 'info', t('cv_limit')(MAX_ROUND));
    for (const f of files) {
      const cv = { file: f.name, name: '', raw: '', sent: '', status: 'reading', intakeId: f.intakeId || null };
      cvs.push(cv); renderCvs();
      try {
        if (f.size > 15 * 1024 * 1024) throw new Error('too big');
        const info = {};
        cv.raw = await extractText(f, info);
        cv.hidden = info.hidden || 0;
        cv.hiddenRaw = info.hiddenText || '';
        cv.name = guessName(cv.raw, f.name);
        cv.status = 'ok';
      } catch (e) { cv.status = 'error'; }
      renderCvs();
    }
  }

  // ── Results ──────────────────────────────────────────────────────────────
  function renderResults(ev) {
    current = ev;
    const names = loadNames(ev.id);
    $('results').hidden = false;
    $('res-job').textContent = `${ev.job_title || ''} · ${fmtDate(ev.created_at)} · ${t('h_cvs')(ev.cv_count)}` +
      (ev.delete_after ? ` · ${t('r_kept')(fmtDate(ev.delete_after))}` : '');
    $('add-cvs').hidden = !canAddTo(ev);
    $('crit-report').hidden = true; renderCritReport(ev);
    $('q-all').hidden = !canEditQ(ev);
    renderPrintHead(ev);
    const sum = $('res-sum'); sum.textContent = '';
    // The model may write the label in the result language: "Candidate A", "Candidato A", "Candidata A".
    const labelRe = id => new RegExp('\\b(?:Candidate|Candidat[oa])\\s+' + id + '\\b', 'g');
    let summary = ev.ranking.summary;
    Object.entries(names).forEach(([id, nm]) => { summary = summary.replace(labelRe(id), () => nm); });
    sum.appendChild(el('b', '', t('r_summary') + ': ')); sum.appendChild(document.createTextNode(summary));
    renderShieldLine(ev);
    $('sec-report').hidden = true; renderSecReport(ev);
    const list = $('res-list'); list.textContent = '';
    setTimeout(() => markReturning(ev), 0);   // "Voltou" seals, once the cards are on the page
    ev.ranking.candidates.forEach((c, i) => {
      const nm = names[c.id] || (LANG === 'pt' ? 'Candidato ' : LANG === 'es' ? 'Candidato ' : 'Candidate ') + c.id;
      const restore = s => (names[c.id] ? s.replace(labelRe(c.id), () => names[c.id]) : s);
      const card = el('div', 'cand'); card.dataset.cand = c.id;
      const top = el('div', 'cand-top');
      top.appendChild(el('div', 'rank', String(i + 1)));
      top.appendChild(el('div', 'cand-name', nm));
      top.appendChild(stageSelect(c.id));
      top.appendChild(el('span', 'fit ' + c.fit, t('fit_' + c.fit)));
      top.appendChild(el('div', 'score', String(c.score)));
      card.appendChild(top);
      const tr = el('div', 'track'); const bar = el('i'); bar.style.width = Math.max(2, c.score) + '%'; tr.appendChild(bar); card.appendChild(tr);
      // Short summary (FEATURE_BRIEF, since 17 Dec 2026); older comparisons have none.
      if (c.brief) card.appendChild(el('p', 'brief', restore(c.brief)));
      // Hidden content or instructions aimed at the AI found in this CV (server: shield.js). Score unchanged.
      if (c.security && c.security.findings && c.security.findings.length) {
        const sec = el('div', 'sec');
        sec.appendChild(el('b', '', '⚠ ' + t('r_security') + ' '));
        sec.appendChild(document.createTextNode(c.security.note || ''));
        const d = el('details', 'sec-det'); d.appendChild(el('summary', '', t('sec_details')));
        d.appendChild(findingsList(c, restore)); sec.appendChild(d);
        card.appendChild(sec);
      }
      const apBox = el('div', 'ap no-print'); apBox.dataset.cand = c.id; card.appendChild(apBox);
      criteriaBlock(card, ev.ranking.criteria, c, restore);
      const cols = el('div', 'cols');
      [['s', 'r_strengths', c.strengths], ['g', 'r_gaps', c.gaps]].forEach(([k, key, items]) => {
        const col = el('div'); col.appendChild(el('h4', k, t(key)));
        const ul = el('ul'); (items || []).forEach(s => ul.appendChild(el('li', '', restore(s)))); col.appendChild(ul);
        cols.appendChild(col);
      });
      card.appendChild(cols);
      if (c.evidence && c.evidence.length) card.appendChild(el('div', 'ev', t('r_evidence') + ': “' + c.evidence.map(restore).join('” · “') + '”'));
      if ((c.interview_questions && c.interview_questions.length) || canEditQ(ev)) card.appendChild(questionsBlock(c, restore, nm, names[c.id]));
      const sc = el('div', 'sc'); sc.dataset.cand = c.id; card.appendChild(sc);
      list.appendChild(card);
    });
    loadShares(ev);
    loadScorecards(ev);
    loadStages(ev);
    loadApprovals(ev);
  }

  // ── Hiring stage per candidate ──────────────────────────────────────────
  // screening (default) → interview → offer → hired, or rejected / withdrew. Filter chips above the list.
  const STAGES = ['screening', 'interview', 'offer', 'hired', 'rejected', 'withdrew'];
  let stagesMap = {}, stagesFor = null, stageFilter = 'all', koOnly = false;
  const stageOf = id => (stagesMap[id] && stagesMap[id].stage) || 'screening';
  async function loadStages(ev) {
    if (stagesFor !== ev.id) { stagesMap = {}; stagesFor = ev.id; stageFilter = 'all'; koOnly = false; }
    renderStages();
    try { const r = await api('GET', '/api/stages?evaluation_id=' + encodeURIComponent(ev.id)); if (stagesFor === ev.id) { stagesMap = r.stages || {}; renderStages(); if (aps) renderApprovals(); } }
    catch (err) { if (err.status === 401) return gate(); }
  }
  function stageSelect(id) {
    const sel = el('select', 'stage-sel'); sel.dataset.cand = id; sel.setAttribute('aria-label', t('st_label'));
    STAGES.forEach(v => { const o = el('option', '', t('st')[v]); o.value = v; sel.appendChild(o); });
    sel.disabled = !canEditQ(current);
    sel.addEventListener('change', async () => {
      const prev = stageOf(id), v = sel.value;
      stagesMap[id] = { stage: v }; renderStages();
      try { const r = await api('POST', '/api/stages', { evaluation_id: current.id, candidate_id: id, stage: v }); stagesMap[id] = r; renderStages(); if (aps) loadApprovals(current); }
      catch (err) { if (err.status === 401) return gate(); stagesMap[id] = { stage: prev }; renderStages(); showMsg($('q-all-msg'), 'err', err.message); }
    });
    return sel;
  }
  function renderStages() {
    document.querySelectorAll('#res-list .stage-sel').forEach(sel => {
      const st = stageOf(sel.dataset.cand); sel.value = st; sel.className = 'stage-sel st-' + st;
      const info = stagesMap[sel.dataset.cand];
      sel.title = info && info.updated_by_name ? t('st_by')(info.updated_by_name, fmtDate(info.updated_at)) : t('st_label');
    });
    const bar = $('stage-filter'); if (!bar || !current) return;
    bar.textContent = '';
    const counts = { all: current.ranking.candidates.length };
    current.ranking.candidates.forEach(c => { const st = stageOf(c.id); counts[st] = (counts[st] || 0) + 1; });
    if (stageFilter !== 'all' && !counts[stageFilter]) stageFilter = 'all';
    ['all', ...STAGES].forEach(v => {
      if (v !== 'all' && !counts[v]) return;
      const b = el('button', 'chip' + (stageFilter === v ? ' on' : ''), `${v === 'all' ? t('st_all') : t('st')[v]} (${counts[v]})`); b.type = 'button';
      b.addEventListener('click', () => { stageFilter = v; renderStages(); });
      bar.appendChild(b);
    });
    // "Only those who meet the required criteria": shown when some candidates meet them and some do not.
    const crit = current.ranking.criteria || [];
    const meets = new Set(current.ranking.candidates.filter(c => meetsRequired(crit, c)).map(c => c.id));
    const koUseful = meets.size > 0 && meets.size < counts.all;
    if (!koUseful) koOnly = false;
    if (koUseful) {
      const b = el('button', 'chip ko-chip' + (koOnly ? ' on' : ''), `✓ ${t('r_ko_only')} (${meets.size})`); b.type = 'button';
      b.setAttribute('aria-pressed', String(koOnly));
      b.addEventListener('click', () => { koOnly = !koOnly; renderStages(); });
      bar.appendChild(b);
    }
    bar.hidden = Object.keys(counts).length <= 2 && !koUseful;   // only "all" and "screening", no seal split: nothing to filter yet
    document.querySelectorAll('#res-list .cand').forEach(card => {
      const id = card.dataset.cand;
      card.hidden = (stageFilter !== 'all' && stageOf(id) !== stageFilter) || (koOnly && !meets.has(id));
    });
  }

  // ── Interview scorecards ────────────────────────────────────────────────
  // Each person who sees the comparison fills one scorecard per candidate; everyone sees all of them.
  let cards = null, cardsFor = null, openCard = null;
  async function loadScorecards(ev) {
    if (cardsFor !== ev.id) { cards = null; cardsFor = ev.id; }
    renderScorecards();
    try { const r = await api('GET', '/api/scorecards?evaluation_id=' + encodeURIComponent(ev.id)); if (cardsFor === ev.id) { cards = r; renderScorecards(); } }
    catch (err) { if (err.status === 401) return gate(); }
  }
  const labelRe2 = id => new RegExp('\\b(?:Candidate|Candidat[oa])\\s+' + id + '\\b', 'g');
  function renderScorecards() {
    if (!current) return;
    const names = loadNames(current.id);
    document.querySelectorAll('#res-list .sc').forEach(box => {
      const id = box.dataset.cand, c = current.ranking.candidates.find(x => x.id === id);
      if (!c) return;
      const restore = x => (names[id] ? String(x || '').replace(labelRe2(id), () => names[id]) : String(x || ''));
      box.textContent = '';
      const list = cards ? cards.scorecards.filter(x => x.candidate_id === id) : [];
      const sum = cards && cards.summary[id];
      const head = el('div', 'sc-head');
      head.appendChild(el('b', '', t('sc_title')));
      head.appendChild(el('span', 'muted small', sum ? t('sc_sum')(sum.count, sum.average.toLocaleString(LANG === 'en' ? 'en' : LANG === 'pt' ? 'pt-BR' : 'es'), sum.advance, sum.maybe, sum.reject) : t('sc_none')));
      const mine = list.find(x => x.mine);
      const fill = el('button', 'btn btn-ghost btn-sm no-print', mine ? t('sc_edit') : t('sc_fill')); fill.type = 'button';
      fill.addEventListener('click', () => { openCard = id; box.querySelector('.sc-form') || box.appendChild(scorecardForm(c, mine, restore, names[id])); fill.hidden = true; });
      head.appendChild(fill);
      box.appendChild(head);
      if (list.length) {
        const d = el('details', 'sc-list'); d.appendChild(el('summary', '', t('sc_see')(list.length)));
        list.forEach(x => {
          const it = el('div', 'sc-item');
          const top = el('div', 'sc-top');
          top.appendChild(el('b', '', x.interviewer_name || '—'));
          top.appendChild(el('span', 'sc-stars', '★'.repeat(x.overall) + '☆'.repeat(5 - x.overall)));
          top.appendChild(el('span', 'dec ' + x.recommendation, t('dec')[x.recommendation]));
          top.appendChild(el('span', 'muted small', fmtDate(x.updated_at)));
          if (x.can_delete) {
            const del = el('button', 'btn btn-ghost btn-sm no-print', t('sc_delete')); del.type = 'button';
            del.addEventListener('click', () => askConfirm({ title: t('sc_delete'), text: t('sc_del_text'), ok: t('sc_delete'), danger: true,
              action: async () => { await api('POST', '/api/scorecards/delete', { id: x.id }); await loadScorecards(current); } }));
            top.appendChild(del);
          }
          it.appendChild(top);
          if (x.notes) it.appendChild(el('p', 'small', restore(x.notes)));
          const ans = (x.answers || []).filter(a => a.rating || a.note);
          if (ans.length) {
            const ul = el('ul', 'small');
            ans.forEach(a => ul.appendChild(el('li', '', `${restore(a.q)}${a.rating ? ` — ${a.rating}/5` : ''}${a.note ? ` · ${restore(a.note)}` : ''}`)));
            it.appendChild(ul);
          }
          d.appendChild(it);
        });
        box.appendChild(d);
      }
      if (openCard === id && !box.querySelector('.sc-form')) { box.appendChild(scorecardForm(c, mine, restore, names[id])); fill.hidden = true; }
    });
  }
  // Pills 1–5 as radio buttons (keyboard friendly).
  function ratingPills(name, value, onPick) {
    const g = el('div', 'sc-pills'); g.setAttribute('role', 'radiogroup');
    for (let v = 1; v <= 5; v++) {
      const lab = el('label', 'sc-pill'); lab.title = t('sc_scale')[v];
      const r = el('input'); r.type = 'radio'; r.name = name; r.value = v; r.checked = value === v;
      r.addEventListener('change', () => onPick(v));
      lab.appendChild(r); lab.appendChild(el('span', '', String(v)));
      g.appendChild(lab);
    }
    return g;
  }
  let formSeq = 0;
  function scorecardForm(c, mine, restore, typedName) {
    const f = el('div', 'sc-form'), seq = ++formSeq;
    const unname = x => (typedName ? x.split(typedName).join('Candidate ' + c.id) : x);
    const prevAns = Object.fromEntries(((mine && mine.answers) || []).map(a => [a.q, a]));
    const state = { overall: mine ? mine.overall : null, recommendation: mine ? mine.recommendation : null,
      answers: (c.interview_questions || []).map(q => ({ q: q.q, rating: prevAns[q.q] ? prevAns[q.q].rating : null, note: prevAns[q.q] && prevAns[q.q].note ? restore(prevAns[q.q].note) : '' })) };
    state.answers.forEach((a, i) => {
      const row = el('div', 'sc-q');
      row.appendChild(el('div', 'sc-qt', `${i + 1}. ${restore(a.q)}`));
      const line = el('div', 'sc-line');
      line.appendChild(ratingPills(`sc${seq}q${i}`, a.rating, v => { a.rating = v; }));
      const n = el('input'); n.maxLength = 500; n.placeholder = t('sc_note_ph'); n.value = a.note;
      n.addEventListener('input', () => { a.note = n.value; });
      line.appendChild(n); row.appendChild(line); f.appendChild(row);
    });
    const ov = el('div', 'sc-q'); ov.appendChild(el('div', 'sc-qt', t('sc_overall')));
    ov.appendChild(ratingPills(`sc${seq}ov`, state.overall, v => { state.overall = v; })); f.appendChild(ov);
    const rec = el('div', 'sc-q'); rec.appendChild(el('div', 'sc-qt', t('sc_rec')));
    const rg = el('div', 'sc-pills');
    ['advance', 'maybe', 'reject'].forEach(v => {
      const lab = el('label', 'sc-pill wide'); const r = el('input'); r.type = 'radio'; r.name = `sc${seq}rec`; r.value = v; r.checked = state.recommendation === v;
      r.addEventListener('change', () => { state.recommendation = v; });
      lab.appendChild(r); lab.appendChild(el('span', '', t('dec')[v])); rg.appendChild(lab);
    });
    rec.appendChild(rg); f.appendChild(rec);
    const notes = el('textarea'); notes.maxLength = 2000; notes.rows = 3; notes.placeholder = t('sc_notes'); notes.value = mine && mine.notes ? restore(mine.notes) : '';
    f.appendChild(notes);
    f.appendChild(el('p', 'muted small', t('sc_privacy')));
    const msg = el('div', 'msg'); msg.hidden = true;
    const bar = el('div', 'iq-acts');
    const save = el('button', 'btn btn-primary btn-sm', t('q_save')); save.type = 'button';
    save.addEventListener('click', async () => {
      if (!state.overall || !state.recommendation) return showMsg(msg, 'err', t('sc_need'));
      save.disabled = true;
      try {
        await api('POST', '/api/scorecards', { evaluation_id: current.id, candidate_id: c.id, overall: state.overall, recommendation: state.recommendation,
          notes: unname(notes.value.trim()), answers: state.answers.map(a => ({ q: a.q, rating: a.rating, note: unname((a.note || '').trim()) })) });
        openCard = null; await loadScorecards(current);
      } catch (err) { if (err.status === 401) return gate(); showMsg(msg, 'err', err.message); save.disabled = false; }
    });
    const cancel = el('button', 'btn btn-ghost btn-sm', t('q_cancel')); cancel.type = 'button';
    cancel.addEventListener('click', () => { openCard = null; renderScorecards(); });
    bar.appendChild(save); bar.appendChild(cancel); f.appendChild(bar); f.appendChild(msg);
    return f;
  }

  // ── Export: CSV for Excel / Google Sheets, and the print header for the PDF ─
  // Built here from what the page already has (names typed by the recruiter stay in this browser).
  // Every answer of every link, per candidate (a panel can answer the same link).
  function allAnswers() {
    const out = {};
    (shares || []).forEach(sl => (sl.responses || []).forEach(a => { (out[a.candidate_id] || (out[a.candidate_id] = [])).push(a); }));
    return out;
  }
  // "3 reviewers · Advance 2 · Maybe 1 · average 4.3"
  function panelSummary(list) {
    const n = k => list.filter(a => a.decision === k).length;
    const rated = list.filter(a => a.overall);
    const avg = rated.length ? Math.round(rated.reduce((x, a) => x + a.overall, 0) / rated.length * 10) / 10 : null;
    return t('panel_sum')(list.length, n('advance'), n('maybe'), n('reject'),
      avg === null ? null : avg.toLocaleString(LANG === 'en' ? 'en' : LANG === 'pt' ? 'pt-BR' : 'es'));
  }
  // Excel reads ';' in Portuguese and Spanish locales, ',' in English. A leading = + - @ would run as a formula: neutralize it.
  const csvCell = v => {
    let x = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(x)) x = "'" + x;
    return '"' + x.replace(/"/g, '""') + '"';
  };
  function exportCsv() {
    const ev = current; if (!ev) return;
    const names = loadNames(ev.id), crit = ev.ranking.criteria || [], answers = allAnswers();
    const labelRe = id => new RegExp('\\b(?:Candidate|Candidat[oa])\\s+' + id + '\\b', 'g');
    const H = t('csv_h');
    const head = [H.rank, H.candidate, H.stage, H.score, H.fit, ...crit.map(k => `${k.name} (${k.required ? t('cr_required') : t('cr_w')[k.weight]})`),
      H.ko, H.strengths, H.gaps, H.evidence, H.questions, H.decision, H.comment, H.interviews, H.average, H.recs,
      ...(ev.ranking.shield ? [H.security] : [])];
    const rows = ev.ranking.candidates.map((c, i) => {
      const nm = names[c.id] || (LANG === 'en' ? 'Candidate ' : 'Candidato ') + c.id;
      const restore = x => (names[c.id] ? String(x).replace(labelRe(c.id), () => names[c.id]) : String(x));
      const byId = Object.fromEntries((c.criteria || []).map(r => [r.id, r]));
      const a = answers[c.id];
      return [i + 1, nm, stagesFor === ev.id ? t('st')[stageOf(c.id)] : '', c.score, t('fit_' + c.fit),
        ...crit.map(k => { const r = byId[k.id]; return !r ? '' : `${r.rating}/4` + (r.evidence ? ' — ' + restore(r.evidence) : ''); }),
        (c.knockout_failed || []).map(id => (crit.find(k => k.id === id) || {}).name || id).join('; '),
        (c.strengths || []).map(restore).join('; '), (c.gaps || []).map(restore).join('; '), (c.evidence || []).map(restore).join('; '),
        (c.interview_questions || []).map(q => restore(q.q)).join(' | '),
        a ? (a.length > 1 ? panelSummary(a) + ' — ' : '') + a.map(x => `${x.reviewer_name || '—'}: ${t('dec')[x.decision]}${x.overall ? ` (${x.overall}/5)` : ''}`).join('; ') : '',
        a ? a.filter(x => x.comment).map(x => `${x.reviewer_name || '—'}: ${x.comment}`).join(' | ') : '',
        ...(() => { const sm = cards && cardsFor === ev.id && cards.summary[c.id];
          return sm ? [sm.count, sm.average, `${t('dec').advance}: ${sm.advance}; ${t('dec').maybe}: ${sm.maybe}; ${t('dec').reject}: ${sm.reject}`] : ['', '', '']; })(),
        ...(ev.ranking.shield ? [shieldFlagged(c) ? t('csv_sec_flag') : t('csv_sec_ok')] : [])];
    });
    const sep = LANG === 'en' ? ',' : ';';
    const text = '\ufeff' + [head, ...rows].map(r => r.map(csvCell).join(sep)).join('\r\n');
    const slug = (ev.job_title || 'ranking').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40).toLowerCase();
    const a = el('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = `mre-ai_${slug || 'ranking'}_${new Date(ev.created_at).toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  // Security check (server: shield.js). Comparisons started since 7 Dec 2026 carry ranking.shield;
  // older ones were not checked, so nothing is said about them.
  const shieldFlagged = c => !!(c.security && c.security.findings && c.security.findings.length);
  function shieldInfo(ev) {
    const sh = ev && ev.ranking && ev.ranking.shield;
    if (!sh) return null;
    const flagged = ev.ranking.candidates.filter(shieldFlagged).length;
    return { flagged, text: flagged ? t('r_shield_flag')(sh.checked, flagged) : t('r_shield_ok')(sh.checked) };
  }
  // What was found in one CV and what MRE·AI did about it, in plain words (card details and report).
  function findingsList(c, restore) {
    const ul = el('ul', 'sec-list');
    (c.security.findings || []).forEach(f => {
      const li = el('li');
      li.appendChild(el('b', '', (t('sec_kind')[f.type] || (() => f.type))(f.count || 0)));
      li.appendChild(document.createTextNode(' — ' + (t('sec_action')[f.type] || '')));
      const samples = f.samples || (f.sample ? [f.sample] : []);
      samples.forEach(s => li.appendChild(el('div', 'sec-sample', '“' + restore(s) + '”')));
      ul.appendChild(li);
    });
    return ul;
  }
  // Security report of a comparison: every flagged CV with the findings, the excerpts and the action taken.
  // Kept with the comparison (same retention); print or save as PDF from here.
  function renderSecReport(ev) {
    const btn = $('sec-report-btn'), box = $('sec-report');
    const info = shieldInfo(ev);
    btn.hidden = !(info && info.flagged); if (btn.hidden) { box.hidden = true; return; }
    if (box.hidden) return;
    const names = loadNames(ev.id);
    const labelRe = id => new RegExp('\\b(?:Candidate|Candidat[oa])\\s+' + id + '\\b', 'g');
    box.textContent = '';
    const head = el('div', 'sec-rep-head');
    head.appendChild(el('h3', '', '🛡️ ' + t('sec_rep_title')));
    const pr = el('button', 'btn btn-ghost btn-sm no-print', t('sec_rep_print')); pr.type = 'button';
    pr.addEventListener('click', () => {
      document.body.classList.add('print-sec');
      const done = () => { document.body.classList.remove('print-sec'); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      window.print();
    });
    head.appendChild(pr); box.appendChild(head);
    box.appendChild(el('p', 'small', t('sec_rep_meta')(ev.job_title || '—', fmtDate(ev.created_at), (me && me.organization) || '—', ev.ranking.shield.checked, info.flagged)));
    const tb = el('table', 'cr-table sec-table'); const hr = el('tr');
    t('sec_rep_cols').forEach(h => hr.appendChild(el('th', '', h))); tb.appendChild(hr);
    ev.ranking.candidates.forEach((c, i) => {
      if (!shieldFlagged(c)) return;
      const nm = names[c.id] || (LANG === 'en' ? 'Candidate ' : 'Candidato ') + c.id;
      const restore = s => (names[c.id] ? String(s).replace(labelRe(c.id), () => names[c.id]) : String(s));
      const row = el('tr');
      row.appendChild(el('td', '', `${nm} (${c.id})`));
      row.appendChild(el('td', '', `${i + 1}º · ${c.score}`));
      const td = el('td'); td.appendChild(findingsList(c, restore)); row.appendChild(td);
      row.appendChild(el('td', '', c.security.at ? new Date(c.security.at).toLocaleString(LANG === 'pt' ? 'pt-BR' : LANG) : fmtDate(ev.created_at)));
      tb.appendChild(row);
    });
    box.appendChild(tb);
    box.appendChild(el('p', 'small', t('sec_rep_note')));
    box.appendChild(el('p', 'muted small', t('sec_rep_ref')(ev.id)));
  }
  // One line above the summary, also in the printed PDF (not no-print).
  function renderShieldLine(ev) {
    let box = $('res-shield');
    if (!box) { box = el('div'); box.id = 'res-shield'; $('res-sum').before(box); }
    const info = shieldInfo(ev);
    box.hidden = !info;
    if (!info) return;
    box.className = 'res-shield' + (info.flagged ? ' flag' : '');
    box.textContent = '';
    box.appendChild(el('b', '', '🛡️ ' + t('r_shield') + ': '));
    box.appendChild(document.createTextNode(info.text));
  }
  // Printed header: company, job, date, number of CVs and the criteria with their weights.
  function renderPrintHead(ev) {
    const box = $('print-head'); box.textContent = '';
    box.appendChild(el('div', 'ph-brand', 'MRE·AI · ' + (me ? me.organization : '')));
    box.appendChild(el('h3', '', ev.job_title || ''));
    box.appendChild(el('div', 'muted small', `${fmtDate(ev.created_at)} · ${t('h_cvs')(ev.cv_count)}` + (ev.author && ev.author.name ? ` · ${ev.author.name}` : '')));
    const crit = ev.ranking.criteria || [];
    if (crit.length) box.appendChild(el('div', 'small', `${t('r_criteria')}: ` + crit.map(k => `${k.name} (${k.required ? t('cr_required') : t('cr_w')[k.weight]})`).join(' · ')));
  }

  // Saved jobs: more CVs can be added to a comparison whose job text was saved (from 27 Nov 2026),
  // by its author or a manager, until it holds MAX_ROUND CVs.
  const canAddTo = ev => !!(ev && ev.has_job && ev.cv_count < MAX_ROUND && ((ev.author && ev.author.mine) || isManager()));
  async function addToJob() {
    const ev = current; if (!canAddTo(ev)) return;
    const btn = $('add-cvs'); btn.disabled = true;
    try {
      const r = await api('GET', '/api/evaluations/job?id=' + encodeURIComponent(ev.id));
      $('job').value = r.job; $('job').dispatchEvent(new Event('input'));
      jx = null; renderJx();
      pending = { id: ev.id, job: r.job.trim(), offset: ev.cv_count, title: ev.job_title };
      const j = ev.job_id && jobs.find(x => x.id === ev.job_id);
      setCurrentJob(j ? { id: j.id, title: j.title, criteria: null } : null);
      cvs = []; renderCvs(); renderCriteria();
      $('run-msg').hidden = true;
      $('new').scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      if (err.status === 401) return gate();
      showMsg($('run-msg'), 'err', err.message);
    } finally { btn.disabled = false; }
  }
  function newJob() {
    setCurrentJob(null);
    pending = null; $('job').value = ''; $('job').dispatchEvent(new Event('input'));
    cvs = []; criteria = []; renderCvs(); renderCriteria(); $('job').focus();
  }

  // "Meets all required criteria" seal (since 17 Dec 2026): the comparison has at least one
  // required criterion, the candidate was rated on the criteria and failed none of the required ones.
  const meetsRequired = (list, c) => !!(list && list.some(k => k.required) && c.criteria && c.criteria.length && !(c.knockout_failed || []).length);
  // Criteria ratings and knock-outs of a candidate (comparisons with criteria only).
  function criteriaBlock(card, list, c, restore = s => s) {
    if (!list || !list.length || !c.criteria) return;
    const name = id => (list.find(k => k.id === id) || {}).name || id;
    if (c.knockout_failed && c.knockout_failed.length) card.appendChild(el('div', 'ko', '⚠ ' + t('r_ko')(c.knockout_failed.map(name).join(', '))));
    else if (meetsRequired(list, c)) card.appendChild(el('div', 'ko-ok', '✓ ' + t('r_ko_ok')));
    const box = el('div', 'crit-list'); box.setAttribute('aria-label', t('r_criteria'));
    c.criteria.forEach(r => {
      const k = list.find(x => x.id === r.id); if (!k) return;
      const chip = el('span', 'crit r' + r.rating + (k.required ? ' req' : ''));
      chip.title = `${k.name}: ${t('cr_r')[r.rating]}`;
      chip.appendChild(el('span', 'dots', '●'.repeat(r.rating) + '○'.repeat(4 - r.rating)));
      chip.appendChild(document.createTextNode(' ' + k.name));
      box.appendChild(chip);
    });
    card.appendChild(box);
    const why = critWhy(list, c, restore); if (why) card.appendChild(why);
  }
  // "Why these ratings": each criterion with its rating and the CV words it rests on (since 8 Dec 2026).
  function critWhy(list, c, restore) {
    const rows = (c.criteria || []).filter(r => r.evidence && list.some(k => k.id === r.id));
    if (!rows.length) return null;
    const d = el('details', 'crit-why'); d.appendChild(el('summary', '', t('cr_why')));
    const ul = el('ul');
    rows.forEach(r => {
      const k = list.find(x => x.id === r.id); const li = el('li', 'r' + r.rating);
      li.appendChild(el('b', '', `${k.name} · ${r.rating}/4`));
      li.appendChild(el('span', 'q', ' ' + (r.rating >= 2 ? '“' + restore(r.evidence) + '”' : restore(r.evidence))));
      ul.appendChild(li);
    });
    d.appendChild(ul); return d;
  }

  // Interview questions per candidate (comparisons made before 2026-11-24 have none).
  // The author of the comparison or a manager can edit them (saved for the whole team and the hiring manager).
  const canEditQ = ev => !!(ev && ((ev.author && ev.author.mine) || isManager()));
  let openQ = null;   // candidate whose questions stay open after saving
  function questionsBlock(c, restore, name, typedName) {
    const qs = c.interview_questions || [];
    const d = el('details', 'iq');
    if (openQ === c.id) d.open = true;
    d.appendChild(el('summary', '', `${t('r_questions')} (${qs.length})`));
    const view = el('div');
    const ol = el('ol');
    qs.forEach(q => {
      const li = el('li');
      li.appendChild(el('span', 'qt', (t('q_type') || {})[q.type] || q.type));
      li.appendChild(document.createTextNode(restore(q.q)));
      if (q.good_answer) li.appendChild(el('span', 'qa', `${t('r_good')}: ${restore(q.good_answer)}`));
      ol.appendChild(li);
    });
    view.appendChild(ol);
    const acts = el('div', 'iq-acts');
    if (qs.length) {
      const b = el('button', 'btn btn-ghost btn-sm copy', t('b_copy_q')); b.type = 'button';
      b.addEventListener('click', () => copyText(
        `${name}\n` + qs.map((q, i) => `${i + 1}. ${restore(q.q)}` + (q.good_answer ? `\n   ${t('r_good')}: ${restore(q.good_answer)}` : '')).join('\n'), b));
      acts.appendChild(b);
    }
    if (canEditQ(current)) {
      const e = el('button', 'btn btn-ghost btn-sm copy', qs.length ? t('b_edit_q') : t('b_add_qs')); e.type = 'button';
      e.addEventListener('click', () => { view.hidden = true; d.appendChild(questionsEditor(c, restore, typedName, () => { view.hidden = false; })); });
      acts.appendChild(e);
    }
    view.appendChild(acts);
    d.appendChild(view);
    return d;
  }
  // Names typed by the recruiter stay in this browser: shown in the editor, turned back into "Candidate X" before saving.
  function questionsEditor(c, restore, typedName, onClose) {
    const box = el('div', 'iq-edit');
    const unname = x => (typedName ? x.split(typedName).join('Candidate ' + c.id) : x);
    const rows = (c.interview_questions || []).map(q => ({ ...q, q: restore(q.q), good_answer: restore(q.good_answer || '') }));
    const list = el('div'), msg = el('div', 'msg'); msg.hidden = true;
    const draw = () => {
      list.textContent = '';
      rows.forEach((r, i) => {
        const row = el('div', 'iq-row');
        const sel = el('select'); sel.setAttribute('aria-label', t('r_questions'));
        ['verify', 'gap', 'behavioral', 'custom'].forEach(v => { const o = el('option', '', t('q_type')[v]); o.value = v; o.selected = r.type === v; sel.appendChild(o); });
        sel.addEventListener('change', () => { r.type = sel.value; });
        const q = el('textarea'); q.rows = 2; q.maxLength = 300; q.value = r.q; q.placeholder = t('q_ph');
        q.addEventListener('input', () => { r.q = q.value; });
        const g = el('input'); g.maxLength = 200; g.value = r.good_answer || ''; g.placeholder = t('qa_ph');
        g.addEventListener('input', () => { r.good_answer = g.value; });
        const x = el('button', 'x', '×'); x.type = 'button'; x.title = t('cr_remove');
        x.addEventListener('click', () => { rows.splice(i, 1); draw(); });
        const main = el('div', 'iq-main'); main.appendChild(q); main.appendChild(g);
        row.appendChild(sel); row.appendChild(main); row.appendChild(x);
        list.appendChild(row);
      });
      add.disabled = rows.length >= 8;
    };
    const bar = el('div', 'iq-acts');
    const add = el('button', 'btn btn-ghost btn-sm', t('b_add_q')); add.type = 'button';
    add.addEventListener('click', () => { rows.push({ q: '', type: 'custom', good_answer: '' }); draw(); const ts = list.querySelectorAll('textarea'); ts[ts.length - 1].focus(); });
    const sug = el('button', 'btn btn-ghost btn-sm', t('b_suggest_q')); sug.type = 'button';
    sug.addEventListener('click', async () => {
      sug.disabled = true; msg.hidden = true;
      try {
        const r = await api('POST', '/api/evaluations/questions/suggest', { evaluation_id: current.id, candidate_id: c.id, lang: LANG });
        r.questions.forEach(q => { if (rows.length < 8) rows.push({ ...q, q: restore(q.q), good_answer: restore(q.good_answer || '') }); });
        draw(); showMsg(msg, 'info', t('q_suggested'));
      } catch (err) { if (err.status === 401) return gate(); showMsg(msg, 'err', err.message); }
      finally { sug.disabled = false; }
    });
    const save = el('button', 'btn btn-primary btn-sm', t('q_save')); save.type = 'button';
    save.addEventListener('click', async () => {
      save.disabled = true; msg.hidden = true;
      try {
        const qs = rows.filter(r => r.q.trim()).map(r => ({ q: unname(r.q.trim()), type: r.type, good_answer: unname((r.good_answer || '').trim()) }));
        const r = await api('POST', '/api/evaluations/questions', { evaluation_id: current.id, candidate_id: c.id, questions: qs });
        applyRanking(r.ranking); openQ = c.id; renderResults(current);
      } catch (err) { if (err.status === 401) return gate(); showMsg(msg, 'err', err.message); save.disabled = false; }
    });
    const cancel = el('button', 'btn btn-ghost btn-sm', t('q_cancel')); cancel.type = 'button';
    cancel.addEventListener('click', () => { box.remove(); onClose(); });
    bar.appendChild(add); bar.appendChild(sug); bar.appendChild(save); bar.appendChild(cancel);
    box.appendChild(list); box.appendChild(bar); box.appendChild(msg);
    draw();
    return box;
  }
  // A ranking changed on the server (questions edited): update the open comparison and the history.
  function applyRanking(ranking) {
    current.ranking = ranking;
    const p = past.find(x => x.id === current.id); if (p) p.ranking = ranking;
  }
  // One question for every candidate of the comparison (e.g. a standard question of the company).
  async function addQuestionToAll() {
    const inp = $('q-all-text'), msg = $('q-all-msg'); msg.hidden = true;
    const text = inp.value.trim(); if (!text || !current) return;
    const btn = $('q-all-btn'); btn.disabled = true;
    try {
      const r = await api('POST', '/api/evaluations/questions', { evaluation_id: current.id, add_to_all: { q: text, type: 'custom' } });
      applyRanking(r.ranking); renderResults(current); inp.value = '';
      showMsg($('q-all-msg'), 'ok', t('q_all_done')(r.changed));
    } catch (err) { if (err.status === 401) return gate(); showMsg(msg, 'err', err.message); }
    finally { btn.disabled = false; }
  }
  async function copyText(text, btn) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) { const a = el('textarea'); a.value = text; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (x) {} a.remove(); }
    if (btn) { const old = btn.textContent; btn.textContent = t('ok_copied'); setTimeout(() => { btn.textContent = old; }, 1600); }
  }

  // ── Shortlists shared with hiring managers ───────────────────────────────
  let shares = null, sharesFor = null;
  async function loadShares(ev) {
    if (sharesFor !== ev.id) { shares = null; sharesFor = ev.id; renderShares(); }
    try { const r = await api('GET', '/api/shortlists?evaluation_id=' + encodeURIComponent(ev.id)); if (sharesFor === ev.id) { shares = r.shortlists || []; renderShares(); } }
    catch (err) { if (err.status === 401) return gate(); shares = []; renderShares(); }
  }
  function renderShares() {
    const box = $('share-list'); box.textContent = '';
    $('shares').hidden = !(shares && shares.length && current);
    if ($('shares').hidden) return;
    const names = loadNames(current.id);
    const nameOf = (id, label) => label || names[id] || (LANG === 'en' ? 'Candidate ' : 'Candidato ') + id;
    shares.forEach(sl => {
      const card = el('div', 'share');
      const top = el('div', 'share-top');
      const state = sl.revoked ? t('sh_revoked') : !sl.active ? t('sh_expired')
        : [t('sh_until')(fmtDate(sl.expires_at)), sl.viewed_at ? t('sh_viewed')(fmtDate(sl.viewed_at)) : t('sh_not_viewed')].join(' · ');
      top.appendChild(el('span', 'muted', `${t('sh_by')(sl.mine ? t('role_you') : sl.author_name || t('h_removed'))} · ${fmtDate(sl.created_at)} · ${state}`));
      if (sl.can_revoke) {
        const b = el('button', 'btn btn-ghost btn-sm', t('b_revoke')); b.type = 'button';
        b.addEventListener('click', () => askConfirm({ title: t('cf_revoke_title'), text: t('cf_revoke_text'), ok: t('b_revoke'), danger: true,
          action: async () => { await api('POST', '/api/shortlists/revoke', { id: sl.id }); await loadShares(current); } }));
        top.appendChild(b);
      }
      card.appendChild(top);
      const ul = el('ul');
      sl.candidates.forEach(cand => {
        const li = el('li'); li.appendChild(el('b', '', nameOf(cand.id, cand.label)));
        // A panel can answer the same link: one line per reviewer, and the consensus when there are several.
        const all = sl.responses.filter(r => r.candidate_id === cand.id);
        if (!all.length) li.appendChild(el('span', 'muted small', ' — ' + t('sh_waiting')));
        else {
          if (all.length > 1) li.appendChild(el('span', 'muted small', ' — ' + panelSummary(all)));
          const sub = el('ul', 'panel');
          all.forEach(a => {
            const it = el('li');
            it.appendChild(el('span', 'dec ' + a.decision, t('dec')[a.decision]));
            it.appendChild(el('span', 'muted small', ' ' + t('sh_answer_by')(a.reviewer_name || '—') + (a.overall ? ` · ${a.overall}/5` : '') + (a.comment ? ` — “${a.comment}”` : '')));
            sub.appendChild(it);
          });
          li.appendChild(sub);
        }
        ul.appendChild(li);
      });
      card.appendChild(ul);
      box.appendChild(card);
    });
  }

  const shDlg = $('sh-dlg');
  function openShare() {
    if (!current) return;
    const names = loadNames(current.id);
    const pick = $('sh-pick'); pick.textContent = '';
    current.ranking.candidates.forEach((c, i) => {
      const lab = el('label', 'check'); lab.style.marginBottom = '0';
      const box = el('input'); box.type = 'checkbox'; box.value = c.id; box.checked = i < 3;
      lab.appendChild(box);
      lab.appendChild(el('span', '', `${i + 1}. ${names[c.id] || (LANG === 'en' ? 'Candidate ' : 'Candidato ') + c.id} · ${c.score}`));
      pick.appendChild(lab);
    });
    $('sh-names').checked = false; $('sh-names').disabled = !Object.keys(names).length;
    $('sh-evidence').checked = true; $('sh-note').value = '';
    $('sh-form').hidden = false; $('sh-done').hidden = true; $('sh-ok').hidden = false; $('sh-msg').hidden = true;
    if (shDlg.showModal) shDlg.showModal();
  }
  $('share').addEventListener('click', openShare);
  $('sh-cancel').addEventListener('click', () => shDlg.close());
  $('sh-ok').addEventListener('click', async () => {
    const ids = [...$('sh-pick').querySelectorAll('input:checked')].map(x => x.value);
    if (!ids.length) return showMsg($('sh-msg'), 'err', t('sh_need'));
    if (ids.length > MAX_SHARE) return showMsg($('sh-msg'), 'err', t('sh_max')(MAX_SHARE));
    const names = loadNames(current.id), withNames = $('sh-names').checked;
    $('sh-ok').disabled = true; $('sh-msg').hidden = true;
    try {
      const r = await api('POST', '/api/shortlists', { evaluation_id: current.id, lang: LANG, note: $('sh-note').value.trim(),
        show_evidence: $('sh-evidence').checked, candidates: ids.map(id => ({ id, label: withNames && names[id] ? names[id] : undefined })) });
      $('sh-form').hidden = true; $('sh-ok').hidden = true; $('sh-done').hidden = false;
      $('sh-ready').textContent = t('sh_ready')(fmtDate(r.expires_at));
      $('sh-url').value = r.url; $('sh-url').select();
      loadShares(current);
    } catch (err) {
      if (err.status === 401) { shDlg.close(); return gate(); }
      showMsg($('sh-msg'), 'err', err.message);
    } finally { $('sh-ok').disabled = false; }
  });
  $('sh-copy').addEventListener('click', e => copyText($('sh-url').value, e.currentTarget));

  // ── Approval before moving on (approvals.js in the Worker) ──────────────
  // The job names the client's approvers; the team sends chosen candidates; each approver answers through a
  // personal link. While the job's rule is not met, the Worker refuses to move the candidate on.
  let aps = null, apsFor = null;
  const apOn = () => feat('approvals');
  const candName = id => loadNames(current.id)[id] || (LANG === 'en' ? 'Candidate ' : 'Candidato ') + id;
  async function loadApprovals(ev) {
    if (apsFor !== ev.id) { aps = null; apsFor = ev.id; }
    renderApprovals();
    if (!apOn()) return;
    try { const r = await api('GET', '/api/approvals?evaluation_id=' + encodeURIComponent(ev.id)); if (apsFor === ev.id) { aps = r; renderApprovals(); } }
    catch (err) { if (err.status === 401) return gate(); aps = null; renderApprovals(); }
  }
  const apMoments = () => (aps ? ['B', 'C'].filter(m => aps.required[m]) : []);
  function renderApprovals() {
    const moments = apMoments();
    $('ap-send').hidden = !current || !moments.length || (me && me.perms && me.perms.share === false);
    document.querySelectorAll('#res-list .ap').forEach(box => {
      box.textContent = '';
      if (!moments.length) return;
      const id = box.dataset.cand, mine = (aps.candidates || {})[id] || {};
      moments.forEach(m => {
        const a = mine[m], st = stageOf(id);
        // Not sent yet: show the moment only where the candidate is now (B in screening, C in interview).
        if (!a && (m === 'B' ? st !== 'screening' : st !== 'interview')) return;
        const line = el('div', 'ap-line');
        line.appendChild(el('span', 'ap-m', t('ap_m')[m]));
        if (!a) { line.appendChild(el('span', 'ap-badge none', t('ap_none'))); box.appendChild(line); return; }
        line.appendChild(el('span', 'ap-badge ' + a.status, t('ap_st')[a.status]));
        if (a.status === 'pending') {
          line.appendChild(el('span', 'muted small', ' ' + t('ap_count')(a.approved, a.total)));
          if (a.waiting.length) line.appendChild(el('span', 'muted small', ' · ' + (a.expired ? t('ap_expired') : t('ap_waiting')(a.waiting.join(', '), fmtDate(a.due_at)))));
        } else if (a.status !== 'overridden') line.appendChild(el('span', 'muted small', ' ' + t('ap_count')(a.approved, a.total)));
        if (a.can_override) {
          const b = el('button', 'btn btn-ghost btn-sm', t('ap_override')); b.type = 'button';
          b.addEventListener('click', () => {
            // Here the reason is required: the label says so until the dialog closes.
            const lab = $('cf-reason-f').querySelector('label'); lab.textContent = t('ap_ov_reason');
            $('cf-dlg').addEventListener('close', () => { lab.textContent = t('cf_reason'); }, { once: true });
            askConfirm({ title: t('ap_ov_title'), text: t('ap_ov_text'), ok: t('ap_override'), reason: true,
              action: async reason => { await api('POST', '/api/approvals/override', { evaluation_id: current.id, candidate_id: id, moment: m, reason }); await loadApprovals(current); } });
          });
          line.appendChild(b);
        }
        box.appendChild(line);
        // Each approver's answer and comment, with name and date
        if (a.answers.length || a.override) {
          const ul = el('ul', 'panel');
          a.answers.forEach(x => {
            const li = el('li');
            li.appendChild(el('span', 'dec ' + x.decision, t('dec')[x.decision]));
            li.appendChild(el('span', 'muted small', ` ${x.approver_name}${x.approver_role ? ' (' + x.approver_role + ')' : ''} · ${fmtDate(x.updated_at)}` + (x.comment ? ` — “${x.comment}”` : '')));
            ul.appendChild(li);
          });
          if (a.override) ul.appendChild(el('li', 'muted small', t('ap_over_by')(a.override.name || '—', fmtDate(a.override.at), a.override.reason)));
          box.appendChild(ul);
        }
      });
    });
    // Requests, with each approver's progress and "send the link again"
    const list = $('ap-req-list'); list.textContent = '';
    const reqs = aps && apOn() ? aps.requests || [] : [];
    $('ap-reqs').hidden = !current || !reqs.length;
    reqs.slice().reverse().forEach(r => {
      const card = el('div', 'share');
      const top = el('div', 'share-top');
      top.appendChild(el('span', 'muted', t('ap_req_line')(t('ap_m')[r.moment], r.author_name || '—', fmtDate(r.created_at), fmtDate(r.expires_at), r.expired)));
      if (r.waiting) {
        const b = el('button', 'btn btn-ghost btn-sm', t('ap_resend')); b.type = 'button';
        b.addEventListener('click', async () => {
          b.disabled = true;
          try { const x = await api('POST', '/api/approvals/resend', { request_id: r.id }); showMsg($('ap-msg'), 'ok', t('ap_resent')(x.sent_to.join(', ') || '—')); await loadApprovals(current); }
          catch (err) { if (err.status === 401) return gate(); showMsg($('ap-msg'), 'err', err.message); }
          finally { b.disabled = false; }
        });
        top.appendChild(b);
      }
      card.appendChild(top);
      card.appendChild(el('div', 'small', r.candidates.map(candName).join(' · ')));
      const ul = el('ul');
      r.approvers.forEach(a => ul.appendChild(el('li', 'muted small', t('ap_appr_line')(a.name, a.role, a.answered, r.candidates.length, a.viewed))));
      card.appendChild(ul);
      list.appendChild(card);
    });
  }

  const apDlg = $('ap-dlg');
  let apMoment = null;
  function apPickList() {
    const pick = $('ap-pick'); pick.textContent = '';
    const mine = (aps && aps.candidates) || {};
    let any = false;
    current.ranking.candidates.forEach((c, i) => {
      const st = stageOf(c.id), a = (mine[c.id] || {})[apMoment];
      const out = st === 'rejected' || st === 'withdrew' || (apMoment === 'B' ? st !== 'screening' : ['offer', 'hired'].includes(st));
      const busy = a && ['pending', 'approved', 'overridden'].includes(a.status);
      if (out || busy) return;
      any = true;
      const lab = el('label', 'check'); lab.style.marginBottom = '0';
      const box = el('input'); box.type = 'checkbox'; box.value = c.id; box.checked = false;
      lab.appendChild(box); lab.appendChild(el('span', '', `${i + 1}. ${candName(c.id)} · ${c.score}` + (a && a.status === 'held' ? ` · ${t('ap_st').held}` : '')));
      pick.appendChild(lab);
    });
    if (!any) pick.appendChild(el('div', 'muted small', t('ap_none_pick')));
  }
  function openApproval() {
    if (!current || !aps) return;
    const moments = apMoments();
    apMoment = moments.includes('B') && current.ranking.candidates.some(c => stageOf(c.id) === 'screening') ? 'B' : moments[moments.length - 1];
    const box = $('ap-moments'); box.textContent = '';
    moments.forEach(m => {
      const lab = el('label'); const r = el('input'); r.type = 'radio'; r.name = 'ap-m'; r.value = m; r.checked = m === apMoment;
      r.addEventListener('change', () => { apMoment = m; apPickList(); });
      lab.appendChild(r); lab.appendChild(el('span', '', `${t('ap_m')[m]} · ${t('ap_rule')[aps.rules[m]]}`)); box.appendChild(lab);
    });
    apPickList();
    $('ap-note').value = ''; $('ap-dlg-msg').hidden = true; $('ap-ok').hidden = false; $('ap-form').hidden = false;
    if (apDlg.showModal) apDlg.showModal();
  }
  $('ap-send').addEventListener('click', openApproval);
  $('ap-cancel').addEventListener('click', () => apDlg.close());
  $('ap-ok').addEventListener('click', async () => {
    const ids = [...$('ap-pick').querySelectorAll('input:checked')].map(x => x.value);
    if (!ids.length) return showMsg($('ap-dlg-msg'), 'err', t('ap_need_pick'));
    if (ids.length > MAX_SHARE) return showMsg($('ap-dlg-msg'), 'err', t('sh_max')(MAX_SHARE));
    $('ap-ok').disabled = true;
    try {
      const r = await api('POST', '/api/approvals', { evaluation_id: current.id, moment: apMoment, candidates: ids, note: $('ap-note').value.trim(), lang: LANG });
      $('ap-form').hidden = true; $('ap-ok').hidden = true;
      showMsg($('ap-dlg-msg'), 'ok', t('ap_sent')(r.request.approvers.length, fmtDate(r.request.expires_at)));
      loadApprovals(current);
    } catch (err) {
      if (err.status === 401) { apDlg.close(); return gate(); }
      showMsg($('ap-dlg-msg'), 'err', err.message);
    } finally { $('ap-ok').disabled = false; }
  });

  // Job form: approvers, moments and deadline (saved with the job).
  let apForm = null;
  function renderApForm(cfg) {
    const box = $('j-ap'); box.textContent = '';
    box.hidden = !apOn();
    if (!apOn()) { apForm = null; return; }
    apForm = cfg ? JSON.parse(JSON.stringify(cfg)) : { approvers: [], moments: {}, days: 3 };
    apForm.initial = JSON.stringify({ a: apForm.approvers, m: apForm.moments, d: apForm.days });
    box.appendChild(el('div', 'small', t('ap_title'))).style.fontWeight = '700';
    box.appendChild(el('div', 'muted small', t('ap_lead')));
    const ms = el('div', 'ap-cfg');
    ['B', 'C'].forEach(m => {
      const row = el('div', 'ap-cfg-row');
      const lab = el('label', 'check'); lab.style.margin = '0';
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!apForm.moments[m];
      const sel = el('select'); ['all', 'majority', 'any'].forEach(r => { const o = el('option', '', t('ap_rule')[r]); o.value = r; sel.appendChild(o); });
      sel.value = apForm.moments[m] || 'all'; sel.disabled = !cb.checked; sel.setAttribute('aria-label', t('ap_m')[m]);
      cb.addEventListener('change', () => { apForm.moments[m] = cb.checked ? sel.value : null; sel.disabled = !cb.checked; });
      sel.addEventListener('change', () => { if (cb.checked) apForm.moments[m] = sel.value; });
      lab.appendChild(cb); lab.appendChild(el('span', '', t('ap_m')[m]));
      row.appendChild(lab); row.appendChild(sel); ms.appendChild(row);
    });
    const dr = el('div', 'ap-cfg-row'); dr.appendChild(el('span', 'small', t('ap_days')));
    const ds = el('select'); for (let d = 1; d <= 7; d++) { const o = el('option', '', t('ap_days_n')(d)); o.value = d; ds.appendChild(o); }
    ds.value = apForm.days || 3; ds.addEventListener('change', () => { apForm.days = Number(ds.value); }); dr.appendChild(ds); ms.appendChild(dr);
    box.appendChild(ms);
    box.appendChild(el('div', 'small', t('ap_approvers'))).style.cssText = 'font-weight:600;margin-top:8px';
    const list = el('div', 'ap-list'); box.appendChild(list);
    const addBtn = el('button', 'btn btn-ghost btn-sm', t('ap_add')); addBtn.type = 'button';
    const draw = () => {
      list.textContent = '';
      apForm.approvers.forEach((a, i) => {
        const row = el('div', 'ap-row');
        [['name', 'ap_name_ph', 100], ['email', 'ap_email_ph', 120], ['role', 'ap_role_ph', 60]].forEach(([k, ph, max]) => {
          const inp = el('input'); inp.maxLength = max; inp.placeholder = t(ph); inp.setAttribute('aria-label', t(ph)); inp.value = a[k] || '';
          if (k === 'email') inp.type = 'email';
          inp.addEventListener('input', () => { a[k] = inp.value.trim(); });
          row.appendChild(inp);
        });
        ['B', 'C'].forEach(m => {
          const lab = el('label', 'check'); lab.style.margin = '0';
          const cb = el('input'); cb.type = 'checkbox'; cb.checked = (a.moments || ['B', 'C']).includes(m);
          cb.addEventListener('change', () => { const s = new Set(a.moments || ['B', 'C']); cb.checked ? s.add(m) : s.delete(m); a.moments = ['B', 'C'].filter(x => s.has(x)); });
          lab.appendChild(cb); lab.appendChild(el('span', 'small', t('ap_m_short')[m])); row.appendChild(lab);
        });
        const rm = el('button', 'btn btn-ghost btn-sm', t('ap_remove')); rm.type = 'button';
        rm.addEventListener('click', () => { apForm.approvers.splice(i, 1); draw(); });
        row.appendChild(rm);
        list.appendChild(row);
      });
      addBtn.hidden = apForm.approvers.length >= 5;
    };
    addBtn.addEventListener('click', () => { apForm.approvers.push({ name: '', email: '', role: '', moments: ['B', 'C'] }); draw(); });
    draw(); box.appendChild(addBtn);
  }
  // Saves the job's approval settings when they changed. Throws with a translated message on errors.
  async function saveApForm(jobId) {
    if (!apForm || !apOn()) return;
    const approvers = apForm.approvers.filter(a => a.name || a.email);
    const moments = Object.fromEntries(Object.entries(apForm.moments).filter(([, v]) => v));
    if (JSON.stringify({ a: approvers, m: moments, d: apForm.days }) === JSON.stringify({ a: JSON.parse(apForm.initial).a, m: Object.fromEntries(Object.entries(JSON.parse(apForm.initial).m).filter(([, v]) => v)), d: JSON.parse(apForm.initial).d })) return;
    if (Object.keys(moments).some(m => !approvers.some(a => (a.moments || []).includes(m))) || approvers.some(a => !a.name || !a.email)) throw new Error(t('ap_need'));
    await api('POST', '/api/jobs/approval', { id: jobId, approvers, moments, days: apForm.days });
  }

  // ── Notices to the candidate: job settings (board on) ────────────────────
  // GET/POST /api/jobs/notices: which notices go out, their language and one optional message per notice.
  let ntForm = null;
  const NT_MSG_KINDS = ['received', 'advanced', 'closed', 'filled'];
  function renderNtForm(r, loading) {
    const box = $('j-nt'); box.textContent = '';
    box.hidden = !feat('board');
    if (box.hidden) { ntForm = null; return; }
    const cfg = r ? r.notices : { received: true, advanced: true, filled: false, lang: null, messages: {} };
    ntForm = { received: cfg.received !== false, advanced: cfg.advanced !== false, filled: cfg.filled === true, lang: cfg.lang || '', messages: { ...(cfg.messages || {}) } };
    ntForm.initial = JSON.stringify(ntForm);
    box.appendChild(el('div', 'small', t('nt_title'))).style.fontWeight = '700';
    box.appendChild(el('div', 'muted small', t('nt_lead')));
    [['received', 'nt_received'], ['advanced', 'nt_advanced'], ['filled', 'nt_filled']].forEach(([k, key]) => {
      const lab = el('label', 'check'); lab.style.margin = '6px 0 0';
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = ntForm[k];
      cb.addEventListener('change', () => { ntForm[k] = cb.checked; });
      lab.append(cb, el('span', '', t(key))); box.appendChild(lab);
    });
    box.appendChild(el('div', 'muted small', t('nt_closed_info')));
    const lr = el('div', 'ap-cfg-row'); lr.style.margin = '8px 0';
    lr.appendChild(el('span', 'small', t('nt_lang')));
    const ls = el('select'); ls.setAttribute('aria-label', t('nt_lang'));
    [['', t('nt_lang_auto')], ['pt', t('nt_lang_n').pt], ['en', t('nt_lang_n').en], ['es', t('nt_lang_n').es]].forEach(([v, n]) => { const o = el('option', '', n); o.value = v; ls.appendChild(o); });
    ls.value = ntForm.lang; ls.addEventListener('change', () => { ntForm.lang = ls.value; });
    lr.appendChild(ls); box.appendChild(lr);
    const det = el('details', 'nt-msgs'); det.appendChild(el('summary', 'small', t('nt_msgs')));
    NT_MSG_KINDS.forEach(k => {
      const f = el('div', 'field'); f.style.margin = '6px 0';
      const id = 'nt-m-' + k;
      const lab = el('label', 'small', t('nt_kind')[k]); lab.htmlFor = id;
      const ta = el('textarea'); ta.id = id; ta.maxLength = 500; ta.rows = 2; ta.placeholder = t('nt_msg_ph'); ta.value = ntForm.messages[k] || '';
      ta.addEventListener('input', () => { ntForm.messages[k] = ta.value.trim(); });
      f.append(lab, ta); det.appendChild(f);
    });
    if (ntForm.messages && Object.values(ntForm.messages).some(Boolean)) det.open = true;
    box.appendChild(det);
    const pv = el('details', 'nt-msgs'); pv.appendChild(el('summary', 'small', t('nt_preview')));
    if (r && r.preview) {
      ['received', 'interview', 'closed', 'filled'].forEach(k => {
        const p = r.preview[k]; if (!p) return;
        const b = el('div', 'nt-prev'); b.appendChild(el('b', 'small', p.subject)); b.appendChild(el('pre', '', p.text)); pv.appendChild(b);
      });
    } else pv.appendChild(el('p', 'muted small', loading ? t('u_loading') : t('nt_saved_first')));   // a saved job: its texts are on their way
    box.appendChild(pv);
  }
  async function saveNtForm(jobId) {
    if (!ntForm || !feat('board')) return;
    const { initial, ...now } = ntForm;
    if (JSON.stringify(now) === initial) return;   // unchanged (a new job keeps the defaults without a call)
    const messages = Object.fromEntries(Object.entries(now.messages).filter(([, v]) => v));
    await api('POST', '/api/jobs/notices', { id: jobId, received: now.received, advanced: now.advanced, filled: now.filled, lang: now.lang || null, messages });
  }

  // ── Interview scheduling: job settings (interviews on) ───────────────────
  // GET/POST /api/jobs/interviews: on/off, format, who interviews, link or address, note.
  let ivForm = null;
  const ivOn = () => feat('interviews');
  function renderIvForm(r, loading) {
    const box = $('j-iv'); box.textContent = '';
    box.hidden = !(ivOn() || feat('interviews_locked'));
    if (box.hidden) { ivForm = null; return; }
    box.appendChild(el('div', 'small', t('ivj_title'))).style.fontWeight = '700';
    if (!ivOn()) {
      const lk = el('div', 'msg info'); lk.appendChild(document.createTextNode(t('ivj_locked') + ' '));
      const a = el('a', '', t('mt_plans')); a.href = '#plans'; a.addEventListener('click', e => { e.preventDefault(); const p = $('plans'); if (p) { p.hidden = false; p.scrollIntoView({ behavior: 'smooth' }); } });
      lk.appendChild(a); box.appendChild(lk); ivForm = null; return;
    }
    if (!r) { box.appendChild(el('p', 'muted small', loading ? t('u_loading') : t('nt_saved_first'))); ivForm = null; return; }
    const cfg = r.config || {};
    ivForm = { enabled: !!r.enabled, format: cfg.format || 'video', interviewer_id: cfg.interviewer_id || '', location: cfg.location || '', note: cfg.note || '' };
    ivForm.initial = JSON.stringify(ivForm);
    box.appendChild(el('div', 'muted small', t('ivj_lead')));
    const lab = el('label', 'check'); lab.style.margin = '6px 0 0';
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = ivForm.enabled;
    lab.append(cb, el('span', '', t('ivj_on'))); box.appendChild(lab);
    const opts = el('div'); box.appendChild(opts);
    const draw = () => {
      opts.textContent = ''; opts.hidden = !ivForm.enabled;
      const fr = el('div', 'ap-cfg-row'); fr.style.margin = '8px 0';
      fr.appendChild(el('span', 'small', t('ivj_format')));
      const fs = el('select'); fs.setAttribute('aria-label', t('ivj_format'));
      ['video', 'phone', 'in_person'].forEach(k => { const o = el('option', '', t('ivj_fmt')[k]); o.value = k; fs.appendChild(o); });
      fs.value = ivForm.format; fs.addEventListener('change', () => { ivForm.format = fs.value; draw(); });
      fr.appendChild(fs); opts.appendChild(fr);
      if (ivForm.format !== 'phone') {
        const f = el('div', 'field'); f.style.margin = '6px 0';
        const l = el('label', 'small', ivForm.format === 'video' ? t('ivj_loc_video') : t('ivj_loc_addr')); l.htmlFor = 'iv-loc';
        const inp = el('input'); inp.id = 'iv-loc'; inp.maxLength = 400; inp.value = ivForm.location; if (ivForm.format === 'video') { inp.type = 'url'; inp.placeholder = 'https://meet.google.com/…'; }
        inp.addEventListener('input', () => { ivForm.location = inp.value.trim(); });
        f.append(l, inp);
        if (ivForm.format === 'video' && agenda && 'video_url' in agenda) f.appendChild(el('div', 'muted small', t('ivj_room_hint')));   // video rooms on
        opts.appendChild(f);
      }
      const wr = el('div', 'ap-cfg-row'); wr.style.margin = '8px 0';
      wr.appendChild(el('span', 'small', t('ivj_who')));
      const ws = el('select'); ws.setAttribute('aria-label', t('ivj_who'));
      const o0 = el('option', '', t('ivj_who_author')); o0.value = ''; ws.appendChild(o0);
      (r.team || []).forEach(u => { const o = el('option', '', u.name + (u.configured ? '' : t('ivj_noagenda'))); o.value = u.id; ws.appendChild(o); });
      ws.value = ivForm.interviewer_id; ws.addEventListener('change', () => { ivForm.interviewer_id = ws.value; });
      wr.appendChild(ws); opts.appendChild(wr);
      const nf = el('div', 'field'); nf.style.margin = '6px 0';
      const nl = el('label', 'small', t('ivj_note')); nl.htmlFor = 'iv-note';
      const ta = el('textarea'); ta.id = 'iv-note'; ta.maxLength = 300; ta.rows = 2; ta.placeholder = t('ivj_note_ph'); ta.value = ivForm.note;
      ta.addEventListener('input', () => { ivForm.note = ta.value.trim(); });
      nf.append(nl, ta); opts.appendChild(nf);
      const pv = el('details', 'nt-msgs'); pv.appendChild(el('summary', 'small', t('ivj_preview')));
      ['invite', 'booked', 'reminder', 'rescheduled', 'canceled'].forEach(k => {
        const p = r.preview && r.preview[k]; if (!p) return;
        const b = el('div', 'nt-prev'); b.appendChild(el('b', 'small', p.subject)); b.appendChild(el('pre', '', p.text)); pv.appendChild(b);
      });
      opts.appendChild(pv);
    };
    cb.addEventListener('change', () => { ivForm.enabled = cb.checked; draw(); });
    draw();
  }
  async function saveIvForm(jobId) {
    if (!ivForm || !ivOn()) return;
    const { initial, ...now } = ivForm;
    if (JSON.stringify(now) === initial) return;
    await api('POST', '/api/jobs/interviews', { id: jobId, enabled: now.enabled, format: now.format, interviewer_id: now.interviewer_id || null,
      location: now.format === 'phone' ? null : (now.location || null), note: now.note || null });
  }

  // ── Integrations: outgoing webhooks (FEATURE_WEBHOOKS; Equipe and Agência; managers) ──
  // GET /api/webhooks answers 404 (off), 402 (plan) or 403 (role): the section stays hidden.
  let wh = null;
  const WH_EVENTS = ['candidate.stage_changed', 'shortlist.answered', 'interview.booked', 'approval.decided'];
  async function loadWebhooks() {
    const box = $('integrations');
    if (!isManager()) { box.hidden = true; return; }
    try { wh = await api('GET', '/api/webhooks'); } catch (err) { if (err.status === 401) return gate(); box.hidden = true; return; }
    box.hidden = false; renderWebhooks();
  }
  function whEventBoxes(holder, chosen) {
    holder.textContent = '';
    WH_EVENTS.forEach(ev => {
      const lab = el('label', 'wh-ev'); const cb = el('input'); cb.type = 'checkbox'; cb.value = ev; cb.checked = chosen.includes(ev);
      lab.append(cb, el('span', '', t('wh_ev')[ev]), el('code', 'muted', ev)); holder.appendChild(lab);
    });
  }
  const whPicked = holder => [...holder.querySelectorAll('input:checked')].map(x => x.value);
  function whShowSecret(secret) {
    const b = $('wh-secret'); b.textContent = ''; b.hidden = false;
    b.appendChild(el('div', '', t('wh_secret_once')));
    const code = el('code', 'wh-secret-code', secret); b.appendChild(code);
    const cp = el('button', 'btn btn-ghost btn-sm', t('in_copy')); cp.type = 'button'; cp.addEventListener('click', e => copyText(secret, e.currentTarget));
    b.appendChild(cp);
  }
  async function whCall(path, body, okMsg) {
    try { const r = await api('POST', path, body); if (okMsg) showMsg($('wh-msg'), 'ok', okMsg); await loadWebhooks(); return r; }
    catch (err) { if (err.status === 401) return gate(); showMsg($('wh-msg'), 'err', err.message); return null; }
  }
  function renderWebhooks() {
    const list = $('wh-list'); list.textContent = '';
    $('wh-help-text').textContent = t('wh_help_text');
    if (!wh.webhooks.length) list.appendChild(el('p', 'muted small', t('wh_none')));
    wh.webhooks.forEach(w => {
      const card = el('div', 'wh-item' + (w.active ? '' : ' off'));
      const top = el('div', 'wh-top');
      top.appendChild(el('code', 'wh-url', w.url));
      top.appendChild(el('span', 'wh-state ' + (w.active ? 'on' : 'off'), w.active ? t('wh_on') : (w.disabled_reason === 'failures' ? t('wh_off_failures') : t('wh_off'))));
      card.appendChild(top);
      card.appendChild(el('div', 'muted small', w.events.map(e => t('wh_ev')[e] || e).join(' · ')));
      const acts = el('div', 'wh-acts');
      const btn = (label, fn, cls = 'btn btn-ghost btn-sm') => { const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', fn); acts.appendChild(b); return b; };
      btn(t('wh_test'), async e => {
        const b = e.currentTarget; b.disabled = true;
        try { const r = await api('POST', '/api/webhooks/test', { id: w.id }); showMsg($('wh-msg'), r.ok ? 'ok' : 'err', r.ok ? t('wh_test_ok')(r.status) : t('wh_test_fail')(r.status || r.error)); }
        catch (err) { if (err.status === 401) return gate(); showMsg($('wh-msg'), 'err', err.message); }
        finally { b.disabled = false; }
      });
      btn(w.active ? t('wh_turn_off') : t('wh_turn_on'), () => whCall('/api/webhooks/update', { id: w.id, active: !w.active }));
      btn(t('wh_edit_events'), () => {
        const ed = el('div', 'wh-events'); whEventBoxes(ed, w.events);
        const save = el('button', 'btn btn-primary btn-sm', t('wh_save')); save.type = 'button';
        save.addEventListener('click', () => whCall('/api/webhooks/update', { id: w.id, events: whPicked(ed) }, t('wh_saved')));
        ed.appendChild(save); card.appendChild(ed);
      });
      btn(t('wh_rotate'), () => askConfirm({ title: t('wh_rotate'), text: t('wh_rotate_text'), ok: t('wh_rotate'),
        action: async () => { const r = await whCall('/api/webhooks/rotate', { id: w.id }); if (r && r.secret) whShowSecret(r.secret); } }));
      btn(t('wh_delete'), () => askConfirm({ title: t('wh_delete'), text: t('wh_delete_text'), ok: t('wh_delete'), danger: true,
        action: () => whCall('/api/webhooks/delete', { id: w.id }, t('wh_deleted')) }));
      card.appendChild(acts);
      if (w.recent && w.recent.length) {
        const d = el('details', 'wh-recent'); d.appendChild(el('summary', 'small', t('wh_recent')));
        const tb = el('table', 'mt-table'); const hr = el('tr');
        [t('wh_col_when'), t('wh_col_event'), t('wh_col_result')].forEach(h => hr.appendChild(el('th', '', h))); tb.appendChild(hr);
        w.recent.forEach(x => {
          const tr = el('tr');
          const res = x.status === 'ok' ? `✓ ${x.last_status}` : x.status === 'pending' ? t('wh_pending')(x.attempts, x.last_status || x.last_error || '') : `✗ ${x.last_status || x.last_error || ''}`;
          [fmtDate(x.created_at) + ' ' + new Date(x.created_at).toLocaleTimeString(LANG === 'pt' ? 'pt-BR' : LANG, { hour: '2-digit', minute: '2-digit' }), x.event, res]
            .forEach(v => tr.appendChild(el('td', '', v)));
          tb.appendChild(tr);
        });
        d.appendChild(tb); card.appendChild(d);
      }
      list.appendChild(card);
    });
    $('wh-add').hidden = wh.webhooks.length >= wh.max;
    if (!$('wh-events').childNodes.length) whEventBoxes($('wh-events'), WH_EVENTS);
  }
  $('wh-create').addEventListener('click', async () => {
    const url = $('wh-url').value.trim(), events = whPicked($('wh-events'));
    if (!/^https:\/\//i.test(url)) return showMsg($('wh-msg'), 'err', t('wh_need_url'));
    if (!events.length) return showMsg($('wh-msg'), 'err', t('wh_need_events'));
    const btn = $('wh-create'); btn.disabled = true;
    const r = await whCall('/api/webhooks', { url, events }, t('wh_created'));
    btn.disabled = false;
    if (r && r.secret) { $('wh-url').value = ''; $('wh-add').open = false; whShowSecret(r.secret); }
  });

  // ── My interview calendar (each recruiter, once) ─────────────────────────
  // GET/POST /api/interviews/availability
  let agenda = null;
  async function loadAgenda() {
    $('ia').hidden = !ivOn();
    if (!ivOn()) return;
    try { agenda = await api('GET', '/api/interviews/availability'); renderAgenda(); } catch (e) { $('ia').hidden = true; }
  }
  function renderAgenda() {
    if (!agenda) return;
    const a = agenda.availability, body = $('ia-body'); body.textContent = '';
    $('ia-state').textContent = agenda.configured ? '' : '· ' + t('iv_not_set');
    if (!agenda.configured) $('ia-det').open = true;
    const days = el('div', 'ia-days');
    [1, 2, 3, 4, 5, 6, 0].forEach(d => {
      const k = String(d), list = a.windows[k] || (a.windows[k] = []);
      const row = el('div', 'ia-day');
      row.appendChild(el('b', 'small', t('iv_days')[d]));
      const ranges = el('div', 'ia-ranges');
      list.forEach((r, i) => {
        const rr = el('span', 'ia-range');
        const f = el('input'); f.type = 'time'; f.step = 300; f.value = r[0]; f.setAttribute('aria-label', `${t('iv_days')[d]} ${t('iv_from')}`);
        const z = el('input'); z.type = 'time'; z.step = 300; z.value = r[1]; z.setAttribute('aria-label', `${t('iv_days')[d]} ${t('iv_to')}`);
        f.addEventListener('change', () => { r[0] = f.value; }); z.addEventListener('change', () => { r[1] = z.value; });
        const x = el('button', 'btn btn-ghost btn-sm', '×'); x.type = 'button'; x.title = t('iv_rm'); x.setAttribute('aria-label', t('iv_rm'));
        x.addEventListener('click', () => { list.splice(i, 1); renderAgenda(); });
        rr.append(el('span', 'small muted', t('iv_from')), f, el('span', 'small muted', t('iv_to')), z, x);
        ranges.appendChild(rr);
      });
      const ad = el('button', 'btn btn-ghost btn-sm', t('iv_add')); ad.type = 'button';
      ad.addEventListener('click', () => { const last = list[list.length - 1]; list.push(last ? [last[1], last[1] < '23:00' ? String(Math.min(23, +last[1].slice(0, 2) + 2)).padStart(2, '0') + last[1].slice(2) : '23:59'] : ['14:00', '17:00']); renderAgenda(); });
      ranges.appendChild(ad);
      row.appendChild(ranges); days.appendChild(row);
    });
    body.appendChild(days);
    const grid = el('div', 'ia-grid');
    const sel = (label, key, values, fmt) => {
      const w = el('label', 'small ia-opt'); w.appendChild(el('span', '', label));
      const s = el('select'); values.forEach(v => { const o = el('option', '', fmt ? fmt(v) : String(v)); o.value = v; s.appendChild(o); });
      s.value = String(a[key]); s.addEventListener('change', () => { a[key] = Number(s.value); });
      w.appendChild(s); grid.appendChild(w);
    };
    sel(t('iv_duration'), 'duration_min', [30, 45, 60], t('iv_min'));
    sel(t('iv_gap'), 'gap_min', [0, 10, 15], t('iv_min'));
    sel(t('iv_perday'), 'max_per_day', Array.from({ length: 20 }, (_, i) => i + 1));
    sel(t('iv_notice'), 'min_notice_hours', [0, 2, 4, 12, 24, 48, 72]);
    sel(t('iv_ahead'), 'max_days_ahead', [7, 14, 21, 30, 45, 60]);
    const tw = el('label', 'small ia-opt'); tw.appendChild(el('span', '', t('iv_tz')));
    const ts = el('select'); const o0 = el('option', '', t('iv_tz_company')(agenda.company_timezone)); o0.value = ''; ts.appendChild(o0);
    let zones = []; try { zones = Intl.supportedValuesOf('timeZone'); } catch (e) { zones = []; }
    if (a.timezone && !zones.includes(a.timezone)) zones.unshift(a.timezone);
    zones.forEach(z => { const o = el('option', '', z.replace(/_/g, ' ')); o.value = z; ts.appendChild(o); });
    ts.value = a.timezone || ''; ts.addEventListener('change', () => { a.timezone = ts.value || null; });
    tw.appendChild(ts); grid.appendChild(tw);
    body.appendChild(grid);
    // Fixed video room (FEATURE_VIDEO_ROOM; the Worker sends video_url only when it is on).
    if ('video_url' in agenda) {
      const vw = el('label', 'small ia-room'); vw.appendChild(el('span', '', t('iv_room')));
      const vi = el('input'); vi.type = 'url'; vi.placeholder = 'https://meet.google.com/…'; vi.maxLength = 400; vi.id = 'ia-room';
      vi.value = agenda.video_url || ''; vi.addEventListener('input', () => { agenda.video_url = vi.value.trim(); });
      vw.appendChild(vi); vw.appendChild(el('span', 'muted', t('iv_room_hint'))); body.appendChild(vw);
    }
    const bw = el('div', 'ia-blocked'); bw.appendChild(el('div', 'small', t('iv_blocked'))).style.fontWeight = '600';
    const chips = el('div', 'ia-chips');
    (a.blocked || []).forEach((d, i) => {
      const c = el('span', 'chip on', d + ' ×'); c.tabIndex = 0; c.setAttribute('role', 'button'); c.title = t('iv_rm');
      const rm = () => { a.blocked.splice(i, 1); renderAgenda(); };
      c.addEventListener('click', rm); c.addEventListener('keydown', e => { if (e.key === 'Enter') rm(); });
      chips.appendChild(c);
    });
    const di = el('input'); di.type = 'date'; di.setAttribute('aria-label', t('iv_blocked_add'));
    const db = el('button', 'btn btn-ghost btn-sm', t('iv_blocked_add')); db.type = 'button';
    db.addEventListener('click', () => { if (di.value && !(a.blocked || []).includes(di.value)) { (a.blocked = a.blocked || []).push(di.value); a.blocked.sort(); renderAgenda(); } });
    bw.append(chips, di, db); body.appendChild(bw);
  }
  $('ia-save').addEventListener('click', async () => {
    if (!agenda) return;
    const a = agenda.availability, btn = $('ia-save'); btn.disabled = true;
    const windows = Object.fromEntries(Object.entries(a.windows).filter(([, l]) => l.length));
    try {
      const body = { windows, duration_min: a.duration_min, gap_min: a.gap_min, max_per_day: a.max_per_day,
        min_notice_hours: a.min_notice_hours, max_days_ahead: a.max_days_ahead, blocked: a.blocked || [], timezone: a.timezone || null };
      if ('video_url' in agenda) body.video_url = agenda.video_url || '';
      agenda = await api('POST', '/api/interviews/availability', body);
      renderAgenda(); showMsg($('ia-msg'), 'ok', t('iv_saved'));
    } catch (err) { if (err.status === 401) return gate(); showMsg($('ia-msg'), 'err', err.message); }
    finally { btn.disabled = false; }
  });

  // ── Interview on the board card and in its details ───────────────────────
  const fmtWhen = ms => new Date(ms).toLocaleString(LANG === 'pt' ? 'pt-BR' : LANG, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function bdInterviewIcon(c, icons) {
    const iv = c.interview; if (!iv || c.stage !== 'interview') return;
    if (iv.interviewer_gone && ['waiting', 'booked', 'rescheduled'].includes(iv.status)) { const s = el('span', 'bd-ic warn', '⚠ 📅'); s.title = t('iv_gone'); icons.appendChild(s); }
    if (['booked', 'rescheduled'].includes(iv.status)) {
      const s = el('span', 'bd-ic' + (iv.ask_outcome ? ' warn' : ''), '📅 ' + fmtWhen(iv.starts_at)); s.title = iv.ask_outcome ? t('iv_held') : t('iv_st')[iv.status]; icons.appendChild(s);
    } else if (iv.status === 'waiting' && iv.has_contact) icons.appendChild(el('span', 'bd-ic muted', '📅 ' + t('iv_waiting')));
    else if (iv.status === 'no_show') icons.appendChild(el('span', 'bd-ic warn', '📅 ' + t('iv_st').no_show));
  }
  function renderBdInterview(c) {
    const box = $('bd-d-iv'); box.textContent = '';
    if (!ivOn() || !['interview', 'offer'].includes(c.stage) && !c.interview) return;
    const iv = c.interview;
    const canEdit = canEditQ({ author: { mine: c.mine } });
    box.appendChild(el('div', 'small', t('iv_sec'))).style.cssText = 'font-weight:700;margin-top:12px';
    const post = async (path, body, okKey) => {
      try { const r = await api('POST', path, { evaluation_id: c.evaluation_id, candidate_id: c.candidate_id, ...body }); c.interview = r.interview; showMsg($('bd-d-msg'), 'ok', t(okKey)); renderBdInterview(c); loadBoard(); }
      catch (err) { if (err.status === 401) return gate(); showMsg($('bd-d-msg'), 'err', err.message); }
    };
    if (iv) {
      const parts = [t('iv_st')[iv.status] || iv.status];
      if (iv.starts_at && ['booked', 'rescheduled', 'done', 'no_show', 'canceled'].includes(iv.status)) parts.push(new Date(iv.starts_at).toLocaleString(LANG === 'pt' ? 'pt-BR' : LANG, { dateStyle: 'full', timeStyle: 'short' }));
      parts.push(t('ivj_fmt')[iv.format]);
      if (iv.interviewer_name) parts.push(iv.interviewer_name);
      if (iv.booked_by && ['booked', 'rescheduled'].includes(iv.status)) parts.push(iv.booked_by === 'candidate' ? t('iv_by_cand') : t('iv_by_rec'));
      if (iv.candidate_reschedules) parts.push(t('iv_resched_n')(iv.candidate_reschedules));
      box.appendChild(el('div', 'muted small', parts.join(' · ')));
      if (iv.location && iv.format === 'video') { const a = el('a', 'small', iv.location); a.href = iv.location; a.target = '_blank'; a.rel = 'noopener'; box.appendChild(a); }
      else if (iv.location) box.appendChild(el('div', 'small', iv.location));
      if (!iv.has_contact) box.appendChild(el('div', 'muted small', t('iv_noemail')));
      else if (!iv.can_email) box.appendChild(el('div', 'muted small', t('iv_unsub')));
      if (iv.interviewer_gone && ['waiting', 'booked', 'rescheduled'].includes(iv.status)) {
        box.appendChild(el('div', 'msg warn small', t('iv_gone')));
        if (isManager() && team) {
          const row = el('div', 'ap-row'); const s = el('select'); s.setAttribute('aria-label', t('iv_reassign'));
          team.filter(u => u.status === 'active').forEach(u => { const o = el('option', '', u.name); o.value = u.id; s.appendChild(o); });
          const b = el('button', 'btn btn-ghost btn-sm', t('iv_reassign')); b.type = 'button';
          b.addEventListener('click', () => post('/api/interviews/reassign', { interviewer_id: s.value }, 'iv_ok_reassign'));
          row.append(s, b); box.appendChild(row);
        }
      }
    }
    if (!canEdit) return;
    const acts = el('div', 'ap-row');
    const btn = (label, fn, primary) => { const b = el('button', 'btn btn-sm ' + (primary ? 'btn-primary' : 'btn-ghost'), label); b.type = 'button'; b.addEventListener('click', fn); acts.appendChild(b); return b; };
    const live = iv && ['booked', 'rescheduled'].includes(iv.status);
    if (iv && iv.ask_outcome) {
      box.appendChild(el('div', 'small', t('iv_held'))).style.marginTop = '6px';
      btn(t('iv_yes'), () => post('/api/interviews/outcome', { outcome: 'done' }, 'iv_ok_outcome'), true);
      btn(t('iv_noshow'), () => post('/api/interviews/outcome', { outcome: 'no_show' }, 'iv_ok_outcome'));
    }
    const setBox = el('div'); setBox.hidden = true;
    const openSet = () => {
      setBox.textContent = ''; setBox.hidden = false;
      const row = el('div', 'ap-row');
      const w = el('input'); w.type = 'datetime-local'; w.setAttribute('aria-label', t('iv_when'));
      const base = live && !iv.ask_outcome ? new Date(iv.starts_at) : new Date(Date.now() + 864e5);
      const pad = n => String(n).padStart(2, '0');
      w.value = `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}T${pad(base.getHours())}:${pad(Math.floor(base.getMinutes() / 5) * 5)}`;
      const d = el('input'); d.type = 'number'; d.min = 15; d.max = 240; d.step = 5; d.value = iv && iv.ends_at && iv.starts_at ? Math.round((iv.ends_at - iv.starts_at) / 6e4) : 30; d.style.width = '80px'; d.setAttribute('aria-label', t('iv_dur'));
      row.append(w, d, el('span', 'small muted', t('iv_dur')));
      setBox.appendChild(row);
      const nl = el('label', 'check'); const ncb = el('input'); ncb.type = 'checkbox'; ncb.checked = !!(iv && iv.can_email); ncb.disabled = !(iv && iv.can_email);
      nl.append(ncb, el('span', 'small', t('iv_notify'))); setBox.appendChild(nl);
      const ok = el('button', 'btn btn-primary btn-sm', t('iv_go')); ok.type = 'button';
      ok.addEventListener('click', () => { const ms = new Date(w.value).getTime(); post('/api/interviews/set', { starts_at: ms, duration_min: Number(d.value), notify: ncb.checked }, live && !iv.ask_outcome ? 'iv_ok_resched' : 'iv_ok_set'); });
      setBox.appendChild(ok);
    };
    if (live && !iv.ask_outcome) btn(t('iv_resched'), openSet);
    if (!live || (iv && iv.ask_outcome)) { if (!iv || ['waiting', 'canceled', 'no_show', 'done'].includes(iv.status) || iv.ask_outcome) btn(t('iv_manual'), openSet); }
    if (iv && ['waiting', 'booked', 'rescheduled'].includes(iv.status) && !iv.ask_outcome) {
      btn(t('iv_cancel'), () => {
        setBox.textContent = ''; setBox.hidden = false;
        const l1 = el('label', 'check'); const c1 = el('input'); c1.type = 'checkbox'; c1.disabled = !iv.can_email; l1.append(c1, el('span', 'small', t('iv_notify')));
        const l2 = el('label', 'check'); const c2 = el('input'); c2.type = 'checkbox'; c2.disabled = !iv.can_email; l2.append(c2, el('span', 'small', t('iv_newlink_cb')));
        const ok = el('button', 'btn btn-primary btn-sm', t('iv_cancel')); ok.type = 'button';
        ok.addEventListener('click', () => post('/api/interviews/cancel', { notify: c1.checked, new_link: c2.checked }, 'iv_ok_cancel'));
        setBox.append(l1, l2, ok);
      });
    }
    if (iv && iv.can_new_link) btn(t('iv_newlink'), () => post('/api/interviews/new-link', {}, 'iv_ok_link'));
    if (acts.childNodes.length) box.appendChild(acts);
    box.appendChild(setBox);
  }

  // ── Company time zone (notices' sending hours, days of the indicators) ───
  function renderTz() {
    const row = $('tz-row'); if (!row) return;
    row.hidden = !(me && feat('board') && isManager());
    if (row.hidden) return;
    const sel = $('tz-sel');
    const cur = me.timezone || me.default_timezone || 'America/Sao_Paulo';
    if (sel.dataset.filled !== cur) {
      sel.textContent = '';
      let zones = [];
      try { zones = Intl.supportedValuesOf('timeZone'); } catch (e) { zones = []; }
      if (!zones.includes(cur)) zones.unshift(cur);
      zones.forEach(z => { const o = el('option', '', z.replace(/_/g, ' ')); o.value = z; sel.appendChild(o); });
      sel.value = cur; sel.dataset.filled = cur;
    }
  }
  $('tz-save').addEventListener('click', async () => {
    const btn = $('tz-save'); btn.disabled = true;
    try { const r = await api('POST', '/api/settings/timezone', { timezone: $('tz-sel').value }); me.timezone = r.timezone; showMsg($('tz-msg'), 'ok', t('tz_ok')); if (board) loadBoard(); }
    catch (err) { if (err.status === 401) return gate(); showMsg($('tz-msg'), 'err', err.message); }
    finally { btn.disabled = false; }
  });

  // ── Job board (columns per stage) ────────────────────────────────────────
  // GET /api/board?job_id= → every candidate of the job's comparisons, in the column of their stage.
  // Moving a card is POST /api/stages, as in the ranking; the server refuses it while an approval is pending.
  const BD_OPEN = ['screening', 'approval', 'interview', 'offer', 'hired'];
  const BD_CLOSED = ['rejected', 'withdrew'];
  let board = null, bdJob = null, bdTab = 'screening', bdApprovalOn = false, bdDrag = null;
  const bdBusy = new Set(); // cards with a move on its way to the server
  const bdKey = c => c.evaluation_id + '|' + c.candidate_id;
  function bdName(c) {
    const nm = loadNames(c.evaluation_id)[c.candidate_id];
    return nm || (LANG === 'en' ? 'Candidate ' : 'Candidato ') + c.candidate_id;
  }
  async function openBoard(j) {
    bdJob = j; board = null; bdTab = 'screening';
    $('board').hidden = false; $('bd-msg').hidden = true;
    $('bd-job').textContent = j.title; $('bd-sub').textContent = '';
    $('bd-cols').textContent = ''; $('bd-closed-cols').textContent = ''; $('bd-tabs').textContent = '';
    $('board').scrollIntoView({ behavior: 'smooth' });
    bdApprovalOn = false;
    if (apOn()) api('GET', '/api/jobs/get?id=' + encodeURIComponent(j.id))
      .then(r => { const m = r.job.approval && r.job.approval.moments; bdApprovalOn = !!(m && Object.values(m).some(Boolean)); if (board) renderBoard(); }).catch(() => {});
    await loadBoard();
  }
  async function loadBoard() {
    if (!bdJob) return;
    try {
      const r = await api('GET', '/api/board?job_id=' + encodeURIComponent(bdJob.id));
      board = r; renderBoard();
    } catch (err) { if (err.status === 401) return gate(); showMsg($('bd-msg'), 'err', err.message); }
  }
  function closeBoard() { board = null; bdJob = null; $('board').hidden = true; }
  $('bd-close').addEventListener('click', closeBoard);
  $('bd-reload').addEventListener('click', loadBoard);
  $('bd-stale').addEventListener('change', async () => {
    const days = Number($('bd-stale').value);
    try { await api('POST', '/api/jobs/stale', { id: bdJob.id, days }); showMsg($('bd-msg'), 'ok', t('bd_stale_ok')); await loadBoard(); }
    catch (err) { if (err.status === 401) return gate(); showMsg($('bd-msg'), 'err', err.code === 'invalid_days' ? t('bd_stale') + ' 1–60' : err.message); }
  });

  function renderBoard() {
    if (!board) return;
    const cands = board.candidates || [];
    $('bd-job').textContent = board.job.title;
    $('bd-sub').textContent = t('bd_sub')(cands.length, board.stale_days);
    // Stale days: whoever can edit jobs
    const canJobs = !me.perms || me.perms.jobs !== false;
    $('bd-stale-w').hidden = !canJobs;
    const ss = $('bd-stale'); ss.textContent = '';
    const opts = [2, 3, 5, 7, 10, 14, 21, 30, 45, 60];
    if (!opts.includes(board.stale_days)) opts.push(board.stale_days);
    opts.sort((a, b) => a - b).forEach(d => { const o = el('option', '', t('bd_days')(d)); o.value = d; ss.appendChild(o); });
    ss.value = board.stale_days;
    const byCol = {};
    cands.forEach(c => { (byCol[c.column] || (byCol[c.column] = [])).push(c); });
    Object.values(byCol).forEach(l => l.sort((a, b) => (b.stale - a.stale) || (b.score - a.score)));
    const cols = BD_OPEN.filter(k => k !== 'approval' || bdApprovalOn || (byCol.approval || []).length);
    if (!cols.includes(bdTab)) bdTab = 'screening';
    // Tabs (narrow screens)
    const tabs = $('bd-tabs'); tabs.textContent = '';
    cols.forEach(k => {
      const b = el('button', bdTab === k ? 'on' : '', `${t('bd_col')[k]} (${(byCol[k] || []).length})`); b.type = 'button'; b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', bdTab === k ? 'true' : 'false');
      b.addEventListener('click', () => { bdTab = k; renderBoard(); });
      tabs.appendChild(b);
    });
    const wrap = $('bd-cols'); wrap.textContent = '';
    wrap.style.setProperty('--bd-n', cols.length);
    if (!cands.length) { wrap.appendChild(el('p', 'muted small', t('bd_empty'))); }
    else cols.forEach(k => wrap.appendChild(bdColumn(k, byCol[k] || [])));
    const closedN = BD_CLOSED.reduce((n, k) => n + (byCol[k] || []).length, 0);
    $('bd-closed').hidden = !cands.length;
    $('bd-closed-sum').textContent = t('bd_closed')(closedN);
    const cw = $('bd-closed-cols'); cw.textContent = ''; cw.style.setProperty('--bd-n', 2);
    BD_CLOSED.forEach(k => cw.appendChild(bdColumn(k, byCol[k] || [])));
  }
  function bdColumn(k, list) {
    const col = el('div', 'bd-col bd-' + k + (bdTab === k ? ' on' : ''));
    col.dataset.stage = k;
    const h = el('div', 'bd-col-h'); h.append(el('b', '', t('bd_col')[k]), el('span', 'bd-n', String(list.length)));
    col.appendChild(h);
    const body = el('div', 'bd-col-b');
    if (!list.length) body.appendChild(el('div', 'bd-empty', t('bd_col_empty')));
    list.forEach(c => body.appendChild(bdCard(c)));
    col.appendChild(body);
    if (k !== 'approval') {
      col.addEventListener('dragover', e => { if (bdDrag && bdDrag.column !== k) { e.preventDefault(); col.classList.add('drop'); } });
      col.addEventListener('dragleave', () => col.classList.remove('drop'));
      col.addEventListener('drop', e => { e.preventDefault(); col.classList.remove('drop'); const c = bdDrag; bdDrag = null; if (c) bdMove(c, k); });
    }
    return col;
  }
  function bdCard(c) {
    const card = el('div', 'bd-card' + (c.stale ? ' stale' : '') + (c.column === 'approval' ? ' locked' : ''));
    card.tabIndex = 0;
    const canMove = canEditQ({ author: { mine: c.mine } });
    card.draggable = canMove && c.column !== 'approval';
    const top = el('div', 'bd-card-top');
    top.append(el('b', 'bd-name', bdName(c)), el('span', 'bd-score', String(c.score)));
    card.appendChild(top);
    card.appendChild(el('div', 'muted small', `${t('bd_rank')(c.rank, c.of)} · ${t('bd_in')(c.days_in_stage)}`));
    const icons = el('div', 'bd-icons');
    if (c.approval) icons.appendChild(el('span', 'bd-ic ap', '🔒 ' + t('bd_appr')(c.approval.approved, c.approval.needed)));
    const sent = (c.notices || []).filter(n => n.status === 'sent').length;
    if (sent) { const s = el('span', 'bd-ic', '✉ ' + sent); s.title = t('bd_sent')(sent); icons.appendChild(s); }
    bdInterviewIcon(c, icons);
    if (c.stale) { const s = el('span', 'bd-ic warn', '⚠ ' + t('bd_stale_t')); icons.appendChild(s); }
    if (c.contact && c.contact.bounced) { const s = el('span', 'bd-ic warn', '⚠ ✉'); s.title = t('bd_bounced'); icons.appendChild(s); }
    else if (c.contact && c.contact.unsubscribed) { const s = el('span', 'bd-ic muted', '✉̸'); s.title = t('bd_unsub'); icons.appendChild(s); }
    if (icons.childNodes.length) card.appendChild(icons);
    if (!c.mine && c.author_name) card.appendChild(el('div', 'muted small bd-by', c.author_name));
    if (canMove) {
      const sel = el('select', 'bd-move'); sel.setAttribute('aria-label', t('bd_move'));
      const o0 = el('option', '', t('bd_move')); o0.value = ''; sel.appendChild(o0);
      ['screening', 'interview', 'offer', 'hired', 'rejected', 'withdrew'].filter(k => k !== c.stage).forEach(k => { const o = el('option', '', t('bd_col')[k]); o.value = k; sel.appendChild(o); });
      sel.addEventListener('click', e => e.stopPropagation());
      sel.addEventListener('change', () => { const v = sel.value; sel.value = ''; if (v) bdMove(c, v); });
      card.appendChild(sel);
    }
    card.addEventListener('dragstart', e => { bdDrag = c; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', bdKey(c)); } catch (x) {} card.classList.add('dragging'); });
    card.addEventListener('dragend', () => { card.classList.remove('dragging'); bdDrag = null; });
    card.addEventListener('click', () => openBdCard(c));
    card.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === card) openBdCard(c); });
    return card;
  }
  async function bdMove(c, stage, opts = {}) {
    if (c.column === 'approval') return showMsg($('bd-msg'), 'err', t('bd_locked'));
    if ((stage === 'rejected' || stage === 'withdrew') && !opts.confirmed) return askClose(c, stage);
    if (stage === c.stage) return;
    // One move per card at a time: a second change event (a select firing twice, a drop right after the
    // menu) would repeat the POST after the first one went through, and its refusal used to leave a red
    // "needs approval" message over a move that worked.
    const key = bdKey(c);
    if (bdBusy.has(key)) return;
    bdBusy.add(key);
    const body = { evaluation_id: c.evaluation_id, candidate_id: c.candidate_id, stage };
    if (opts.notify) { body.notify_candidate = true; if (opts.message) body.message = opts.message; }
    try {
      const r = await api('POST', '/api/stages', body);
      c.stage = stage; // the old card object, if anything still points at it, now matches the server
      showMsg($('bd-msg'), 'ok', t('bd_moved')(bdName(c), t('bd_col')[stage]) + (r.notice_queued ? ' ✉ ' + t('bd_notice_q') : r.notice_skipped && t('bd_notice_skip')[r.notice_skipped] ? ' ' + t('bd_notice_skip')[r.notice_skipped] : ''));
      if (current && current.id === c.evaluation_id) loadStages(current);
      await loadBoard();
    } catch (err) {
      if (err.status === 401) return gate();
      showMsg($('bd-msg'), 'err', err.message);
      // The message says "use Send for approval": put that button right here, not only in the ranking.
      if (err.code === 'approval_required' && past.some(e => e.id === c.evaluation_id)) {
        const b = el('button', 'btn btn-primary btn-sm', t('ap_send')); b.type = 'button'; b.style.marginLeft = '8px';
        b.addEventListener('click', () => bdSendForApproval(c));
        $('bd-msg').appendChild(b);
      }
      if (opts.fromDialog) throw err;
    } finally {
      bdBusy.delete(key);
    }
  }
  // "Send for approval" from the board: opens the candidate's comparison and the same dialog as the
  // ranking, with this candidate already ticked.
  async function bdSendForApproval(c) {
    const ev = past.find(e => e.id === c.evaluation_id);
    if (!ev) return;
    const d = $('bd-dlg'); if (d.open) d.close();
    renderResults(ev);
    await loadApprovals(ev);
    if (!aps) return;
    openApproval();
    const box = $('ap-pick').querySelector(`input[value="${CSS.escape(String(c.candidate_id))}"]`);
    if (box) box.checked = true;
  }
  // Closing a candidate: the "Process closed" notice only goes out when the recruiter ticks it here.
  function askClose(c, stage) {
    const d = $('cl-dlg');
    $('cl-who').textContent = `${bdName(c)} · ${board.job.title}`;
    d.querySelectorAll('input[name="cl-why"]').forEach(r => { r.checked = r.value === stage; });
    const usable = c.contact && !c.contact.bounced && !c.contact.unsubscribed;
    const alreadySent = (c.notices || []).some(n => n.kind === 'closed');
    $('cl-nt').hidden = !usable || alreadySent; $('cl-none').hidden = !!usable || alreadySent;
    $('cl-notify').checked = false; $('cl-msg').value = ''; $('cl-msg-f').hidden = true; $('cl-err').hidden = true;
    const sync = () => {
      const why = (d.querySelector('input[name="cl-why"]:checked') || {}).value;
      $('cl-nt').hidden = !usable || alreadySent || why !== 'rejected';
      $('cl-msg-f').hidden = !$('cl-notify').checked;
    };
    d.querySelectorAll('input[name="cl-why"]').forEach(r => { r.onchange = sync; });
    $('cl-notify').onchange = sync; sync();
    $('cl-cancel').onclick = () => d.close();
    $('cl-ok').onclick = async () => {
      const why = (d.querySelector('input[name="cl-why"]:checked') || {}).value || stage;
      const notify = why === 'rejected' && !$('cl-nt').hidden && $('cl-notify').checked;
      $('cl-ok').disabled = true;
      try { await bdMove(c, why, { confirmed: true, notify, message: notify ? $('cl-msg').value.trim() : '', fromDialog: true }); d.close(); }
      catch (err) { showMsg($('cl-err'), 'err', err.message); }
      finally { $('cl-ok').disabled = false; }
    };
    d.showModal();
  }
  // Card details: approval, contact for the notices and the notices sent.
  function openBdCard(c) {
    const d = $('bd-dlg');
    $('bd-d-title').textContent = bdName(c);
    $('bd-d-meta').textContent = [t('bd_rank')(c.rank, c.of) + ' · ' + c.score, t('bd_col')[c.stage] + ' · ' + t('bd_in')(c.days_in_stage),
      c.author_name ? t('bd_by')(c.author_name) : ''].filter(Boolean).join(' · ');
    const apb = $('bd-d-ap'); apb.textContent = '';
    if (c.approval) apb.appendChild(el('div', 'msg info', `🔒 ${t('ap_m')[c.approval.moment] || ''}: ${t('bd_appr')(c.approval.approved, c.approval.needed)} · ${t('bd_locked')}`));
    else if (bdApprovalOn && ['screening', 'interview'].includes(c.stage) && past.some(e => e.id === c.evaluation_id)) {
      const b = el('button', 'btn btn-ghost btn-sm', t('ap_send')); b.type = 'button';
      b.addEventListener('click', () => bdSendForApproval(c));
      apb.appendChild(b);
    }
    $('bd-d-msg').hidden = true;
    renderBdInterview(c);
    renderBdContact(c);
    const ul = $('bd-d-hist'); ul.textContent = '';
    if (!(c.notices || []).length) ul.appendChild(el('li', 'muted small', t('bd_hist_none')));
    (c.notices || []).forEach(n => ul.appendChild(el('li', 'small', `${t('nt_kind')[n.kind] || n.kind} · ${t('nt_st')[n.status] || n.status} · ${fmtDate(n.at)}`)));
    const ev = past.find(e => e.id === c.evaluation_id);
    $('bd-d-rank').hidden = !ev;
    $('bd-d-rank').onclick = () => { d.close(); renderResults(ev); $('results').scrollIntoView({ behavior: 'smooth' }); };
    $('bd-d-close').onclick = () => d.close();
    d.showModal();
  }
  function renderBdContact(c) {
    const box = $('bd-d-ct'); box.textContent = '';
    box.appendChild(el('div', 'small', t('bd_ct'))).style.cssText = 'font-weight:700;margin-top:12px';
    const ct = c.contact;
    if (ct) {
      const st = [ct.source === 'intake' ? t('bd_ct_intake') : t('bd_ct_typed')];
      if (ct.bounced) st.push('⚠ ' + t('bd_bounced'));
      if (ct.unsubscribed) st.push(t('bd_unsub'));
      box.appendChild(el('div', 'muted small', st.join(' · ')));
    } else box.appendChild(el('div', 'muted small', t('bd_ct_none')));
    const canEdit = canEditQ({ author: { mine: c.mine } });
    if (!canEdit) return;
    const row = el('div', 'ap-row');
    const nm = el('input'); nm.maxLength = 80; nm.placeholder = t('bd_ct_name'); nm.setAttribute('aria-label', t('bd_ct_name')); nm.value = loadNames(c.evaluation_id)[c.candidate_id] || '';
    const em = el('input'); em.type = 'email'; em.maxLength = 200; em.placeholder = t('bd_ct_email'); em.setAttribute('aria-label', t('bd_ct_email'));
    const sv = el('button', 'btn btn-ghost btn-sm', t('bd_ct_save')); sv.type = 'button';
    sv.addEventListener('click', async () => {
      sv.disabled = true;
      try {
        await api('POST', '/api/contacts', { evaluation_id: c.evaluation_id, candidate_id: c.candidate_id, name: nm.value.trim() || undefined, email: em.value.trim() });
        showMsg($('bd-d-msg'), 'ok', t('bd_ct_saved'));
        c.contact = { source: 'typed', unsubscribed: false, bounced: false }; c.notices = [];
        renderBdContact(c); loadBoard();
      } catch (err) { if (err.status === 401) return gate(); showMsg($('bd-d-msg'), 'err', err.message); }
      finally { sv.disabled = false; }
    });
    row.append(nm, em, sv); box.appendChild(row);
    if (ct) {
      const rm = el('button', 'btn btn-ghost btn-sm', t('bd_ct_remove')); rm.type = 'button';
      rm.addEventListener('click', async () => {
        rm.disabled = true;
        try {
          await api('POST', '/api/contacts/remove', { evaluation_id: c.evaluation_id, candidate_id: c.candidate_id });
          showMsg($('bd-d-msg'), 'ok', t('bd_ct_removed')); c.contact = null; c.notices = []; renderBdContact(c); loadBoard();
        } catch (err) { if (err.status === 401) return gate(); showMsg($('bd-d-msg'), 'err', err.message); }
        finally { rm.disabled = false; }
      });
      box.appendChild(rm);
    }
    box.appendChild(el('div', 'muted small', t('bd_ct_note')));
    // Candidate's phone (phone interviews): only the interviewer's invitation carries it.
    if (ivOn()) {
      const pr = el('div', 'ap-row');
      const ph = el('input'); ph.type = 'tel'; ph.maxLength = 40; ph.placeholder = t('iv_phone_ph'); ph.setAttribute('aria-label', t('iv_phone')); ph.value = (ct && ct.phone) || '';
      const ps = el('button', 'btn btn-ghost btn-sm', t('iv_phone_save')); ps.type = 'button';
      ps.addEventListener('click', async () => {
        if (!c.contact) return showMsg($('bd-d-msg'), 'err', t('iv_phone_need'));
        ps.disabled = true;
        try {
          const r = await api('POST', '/api/contacts/phone', { evaluation_id: c.evaluation_id, candidate_id: c.candidate_id, phone: ph.value.trim() });
          c.contact.phone = r.phone; showMsg($('bd-d-msg'), 'ok', t('iv_phone_ok'));
        } catch (err) { if (err.status === 401) return gate(); showMsg($('bd-d-msg'), 'err', err.message); }
        finally { ps.disabled = false; }
      });
      box.appendChild(el('div', 'small', t('iv_phone'))).style.cssText = 'font-weight:600;margin-top:8px';
      pr.append(ph, ps); box.appendChild(pr);
      box.appendChild(el('div', 'muted small', t('iv_phone_note')));
    }
  }

  // ── Refer and earn ───────────────────────────────────────────────────────
  let referral = null;
  async function loadReferral() {
    try { referral = await api('GET', '/api/referral'); renderReferral(); } catch (e) { $('referral').hidden = true; }
  }
  function renderReferral() {
    if (!referral || !t('ref_title')) { $('referral').hidden = true; return; }
    $('referral').hidden = false;
    $('ref-lead').textContent = t('ref_lead')(referral.bonus_referrer, referral.bonus_referred, referral.bonus_days, referral.max);
    $('ref-url').value = referral.url;
    $('ref-stats').textContent = t('ref_stats')(referral.rewarded, referral.max, referral.pending);
  }
  $('ref-copy').addEventListener('click', e => copyText(referral ? referral.url : '', e.currentTarget));
  $('ref-copy-msg').addEventListener('click', e => copyText(referral ? t('ref_msg')(referral.url) : '', e.currentTarget));

  // ── Promo code (owners and admins): bonus comparisons, spent after the monthly ones ──
  function renderBonus() {
    $('bonus').hidden = !(me && isManager() && !me.needs_consent && t('bn_title'));
    $('bn-code').placeholder = t('bn_ph') || '';
    renderBonusMine();
  }
  // What the company received: the balance still available and a short history.
  function renderBonusMine() {
    const box = $('bn-mine'), list = (me && me.bonuses) || [];
    box.hidden = !list.length || !t('bn_hist');
    if (box.hidden) return;
    const now = Date.now();
    const src = b => b.source === 'code' && b.code ? t('bn_src_code')(b.code) : t('bn_src_team');
    const active = list.filter(b => !b.revoked && b.expires_at > now);
    const packLeft = me.pack_expires_at > now ? (me.pack_credits || 0) : 0;
    const n = Math.min(packLeft, active.reduce((a, b) => a + b.comparisons, 0));
    const have = $('bn-have');
    have.hidden = !(n > 0);
    if (n > 0) have.textContent = t('bn_have')(n, fmtDate(me.pack_expires_at), [...new Set(active.map(src))].join(', '));
    $('bn-hist-t').textContent = t('bn_hist');
    const ul = $('bn-hist'); ul.textContent = '';
    list.forEach(b => {
      const st = b.revoked ? t('bn_st').revoked : b.expires_at > now ? t('bn_st').until(fmtDate(b.expires_at)) : t('bn_st').expired(fmtDate(b.expires_at));
      ul.appendChild(el('li', '', t('bn_item')(fmtDate(b.received_at), src(b), b.comparisons) + ' · ' + st));
    });
  }
  $('bn-form').addEventListener('submit', async e => {
    e.preventDefault();
    const code = $('bn-code').value.trim();
    if (!code) return;
    $('bn-btn').disabled = true; $('bn-msg').hidden = true;
    try {
      const r = await api('POST', '/api/bonus/redeem', { code });
      me.pack_credits = r.pack_credits; me.pack_expires_at = r.pack_expires_at;
      try { me = await api('GET', '/api/me'); } catch (e) { /* keep the local numbers */ }
      showMsg($('bn-msg'), 'ok', t('bn_ok')(r.comparisons, fmtDate(r.pack_expires_at)));
      $('bn-code').value = '';
      renderMe();
    } catch (err) {
      if (err.status === 401) return gate();
      const m = t('bn_err') || {};
      showMsg($('bn-msg'), 'err', m[err.code] || err.message);
    } finally { $('bn-btn').disabled = false; }
  });

  function renderHistory() {
    const box = $('hist'); box.textContent = '';
    const u = $('usage'); u.textContent = ''; u.hidden = !(isManager() && usage && usage.total);
    if (!u.hidden) {
      u.appendChild(el('b', '', t('u_title') + ' · ' + t('u_total')(usage.total)));
      const ul = el('ul');
      usage.by_user.forEach(r => {
        const li = el('li');
        li.appendChild(el('span', '', (r.name || t('h_removed')) + (r.email ? ' · ' + r.email : '')));
        li.appendChild(el('span', 'muted', t('t_evals')(r.count)));
        ul.appendChild(li);
      });
      u.appendChild(ul);
    }
    if (!past.length) { box.appendChild(el('p', 'muted small', t('h_none'))); return; }
    past.forEach(ev => {
      const b = el('button'); b.type = 'button';
      b.appendChild(el('span', '', ev.job_title || '—'));
      const meta = el('span', 'muted small');
      if (isManager() && ev.author) {
        const who = ev.author.mine ? t('role_you') : (ev.author.name || ev.author.email || t('h_removed'));
        const by = el('span', 'by', t('h_by')(who)); if (ev.author.email) by.title = ev.author.email;
        meta.appendChild(by); meta.appendChild(document.createTextNode(' · '));
      }
      const st = Object.entries(ev.stages || {}).filter(([k]) => k !== 'screening').map(([k, n]) => `${n} ${t('st')[k].toLowerCase()}`).join(', ');
      meta.appendChild(document.createTextNode(`${t('h_cvs')(ev.cv_count)} · ${fmtDate(ev.created_at)}` + (st ? ` · ${st}` : '')));
      b.appendChild(meta);
      b.addEventListener('click', () => { renderResults(ev); $('results').scrollIntoView({ behavior: 'smooth' }); });
      box.appendChild(b);
    });
  }

  // Comparisons the company can use now: this month's (or the trial's) plus an unexpired pack.
  const creditsLeft = () => (me.trial_expires_at > Date.now() ? me.credits_remaining : 0) +
    (me.pack_expires_at > Date.now() ? (me.pack_credits || 0) : 0);
  const isPaid = () => me.plan && me.plan !== 'trial' && me.plan !== 'canceled' && me.plan !== 'pilot';
  // A bought pack without a paid plan: the page stops calling itself a free trial.
  const hasPackOnly = () => !isPaid() && me.pack_expires_at > Date.now() && (me.pack_credits || 0) > 0 && !!t('s_label_pack');

  // ── Features for paid plans (deployed off; the Worker says which are on in me.features) ──
  const feat = k => !!(me && me.features && me.features[k]);
  // Leadership dashboard (account holder and administrators)
  let inDays = 30;
  async function loadInsights() {
    const box = $('insights');
    // Managers see the company dashboard; with the board on, recruiters see the indicators of their own comparisons.
    box.hidden = !(feat('leadership') && (isManager() || feat('board')));
    if (box.hidden) return;
    if (!mvMonth) loadMonth();
    const per = $('in-period'); per.textContent = '';
    const choices = feat('board') ? [30, 90, 365, 'custom'] : [30, 90];
    choices.forEach(d => {
      const b = el('button', 'chip' + (inDays === d ? ' on' : ''), d === 'custom' ? t('mt_dates') : d === 365 ? t('in_12m') : t('in_days')(d)); b.type = 'button';
      b.addEventListener('click', () => { inDays = d; if (d !== 'custom') loadInsights(); else { $('in-range').hidden = false; per.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === b)); } });
      per.appendChild(b);
    });
    $('in-range').hidden = inDays !== 'custom';
    const qs = new URLSearchParams();
    if (inDays === 'custom') {
      const f = $('in-from').value, to = $('in-to').value;
      if (!f || !to) return;
      qs.set('from', f); qs.set('to', to);
    } else qs.set('days', inDays);
    if (mtJob) qs.set('job_id', mtJob);
    mtQuery = qs.toString();
    try {
      const r = await api('GET', '/api/insights?' + mtQuery);
      const cards = $('in-cards'); cards.textContent = '';
      const pp = $('in-people'); pp.textContent = '';
      $('in-note').textContent = '';
      if (isManager() && r.cvs_evaluated !== undefined) {
        const card = (label, value, sub) => { const c = el('div', 'in-card'); c.appendChild(el('b', '', value)); c.appendChild(el('span', '', label)); if (sub) c.appendChild(el('span', 'muted small', sub)); cards.appendChild(c); };
        card(t('in_cvs'), num(r.cvs_evaluated), t('in_comparisons')(num(r.comparisons_used)));
        card(t('in_saved'), num(r.hours_saved) + ' h', t('in_saved_sub')(r.minutes_per_cv));
        card(t('in_jobs'), num(r.active_jobs), t('in_cands')(num(r.active_candidates)));
        card(t('in_interviews'), num(r.interviews), r.interview_avg ? t('in_avg')(num(r.interview_avg)) : '');
        card(t('in_hired'), num(r.hired), Object.entries(r.stages || {}).map(([k, n]) => `${t('st')[k]} ${n}`).join(' · '));
        card(t('in_links'), `${num(r.links_answered)}/${num(r.links_shared)}`, r.answer_hours !== null ? t('in_hours')(num(r.answer_hours)) : '');
        if (r.per_person && r.per_person.length) {
          pp.appendChild(el('h3', '', t('in_people')));
          const ul = el('ul', 'in-list'); r.per_person.forEach(x => ul.appendChild(el('li', '', `${x.name || '—'} · ${t('in_comparisons')(num(x.comparisons))}`))); pp.appendChild(ul);
        }
        $('in-note').textContent = t('in_note');
      }
      renderMetrics(r.metrics || null);
    } catch (err) { if (err.status === 401) return gate(); box.hidden = true; }
  }
  const num = n => (n === null || n === undefined ? '—' : Number(n).toLocaleString(LANG === 'en' ? 'en' : LANG === 'pt' ? 'pt-BR' : 'es'));

  // ── Visão do mês (GET /api/insights/month, FEATURE_MONTH; since 17 Dec 2026) ──
  // Off (404) or not allowed: the block stays hidden. Counts of people under `few` come as null → "—".
  let mvMonth = '';
  const monthName = ym => { const [y, m] = ym.split('-').map(Number); const s = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(LANG === 'pt' ? 'pt-BR' : LANG, { month: 'long', year: 'numeric', timeZone: 'UTC' }); return s.charAt(0).toUpperCase() + s.slice(1); };
  const monthShort = ym => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString(LANG === 'pt' ? 'pt-BR' : LANG, { month: 'short', timeZone: 'UTC' }).replace('.', ''); };
  async function loadMonth(month) {
    const box = $('mv');
    try {
      const r = await api('GET', '/api/insights/month' + (month ? '?month=' + encodeURIComponent(month) : ''));
      mvMonth = r.month; renderMonth(r); box.hidden = false;
    } catch (err) { if (err.status === 401) return gate(); box.hidden = true; mvMonth = 'off'; }
  }
  function renderMonth(r) {
    const sel = $('mv-month'); sel.textContent = '';
    const latest = sel.dataset.latest || r.month; sel.dataset.latest = latest;   // first answer = the current month
    for (let i = 0; i < 12; i++) {
      const [y, m] = latest.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 - i, 1));
      const ym = d.toISOString().slice(0, 7); const o = el('option', '', monthName(ym)); o.value = ym; sel.appendChild(o);
    }
    sel.value = r.month;
    const body = $('mv-body'); body.textContent = '';
    if (r.own_only) body.appendChild(el('div', 'muted small', t('mv_own')));
    const grid = el('div', 'in-cards'); body.appendChild(grid);
    const card = (label, value, sub) => { const c = el('div', 'in-card'); c.appendChild(el('b', '', value)); c.appendChild(el('span', '', label)); if (sub) c.appendChild(el('span', 'muted small', sub)); grid.appendChild(c); };
    const k = r.cards;
    card(t('mv_cvs'), num(k.cvs), t('mv_cvs_sub'));
    if (k.notices) card(t('mv_notices'), num(k.notices), t('mv_notices_sub'));
    card(t('mv_adv'), num(k.advanced), t('mv_adv_sub'));
    card(t('mv_prog'), num(k.in_progress), t('mv_prog_sub'));
    card(t('mv_saved'), num(k.hours_saved) + ' h', t('mv_saved_sub')(k.minutes_per_cv));
    if ('time_to_shortlist' in k) card(t('mv_tts'), k.time_to_shortlist === null ? '—' : `${num(k.time_to_shortlist)} d`, t('mv_tts_sub'));
    const cols = el('div', 'mv-cols'); body.appendChild(cols);
    // Volume by month: CVs and people who reached interview, the chosen month highlighted.
    if (r.series) {
      const s = el('div', 'mt-sec'); s.appendChild(el('h4', '', t('mv_volume')));
      const leg = el('div', 'mv-legend small');
      leg.appendChild(el('span', 'mv-k mv-k-cvs', t('mv_vol_cvs'))); leg.appendChild(el('span', 'mv-k mv-k-adv', t('mv_vol_adv'))); s.appendChild(leg);
      const top = Math.max(1, ...r.series.map(x => x.cvs));
      const chart = el('div', 'mv-chart'); chart.setAttribute('role', 'img');
      chart.setAttribute('aria-label', r.series.map(x => `${monthName(x.month)}: ${num(x.cvs)} ${t('mv_vol_cvs')}, ${num(x.advanced)} ${t('mv_vol_adv')}`).join('; '));
      r.series.forEach(x => {
        const col = el('div', 'mv-col' + (x.month === r.month ? ' on' : ''));
        const bars = el('div', 'mv-bars');
        [['b-cvs', x.cvs], ['b-adv', x.advanced || 0]].forEach(([cls, v]) => { const b = el('i', cls); b.style.height = (v ? Math.max(3, Math.round((v / top) * 100)) : 0) + '%'; b.title = num(v); bars.appendChild(b); });
        col.appendChild(el('span', 'mv-n', `${num(x.cvs)} · ${num(x.advanced)}`));
        col.appendChild(bars); col.appendChild(el('span', 'mv-m', monthShort(x.month)));
        chart.appendChild(col);
      });
      s.appendChild(chart); cols.appendChild(s);
    }
    // Current stage
    const cs = el('div', 'mt-sec'); cs.appendChild(el('h4', '', t('mv_stage')));
    const stages = [['screening', t('st').screening], ['interview', t('st').interview], ['offer', t('st').offer], ['hired', t('st').hired], ['closed', t('mv_closed')]];
    const most = Math.max(1, ...stages.map(([key]) => r.current[key] || 0));
    stages.forEach(([key, label]) => {
      const row = el('div', 'mt-bar'); row.appendChild(el('span', 'mt-l', label));
      const tr = el('span', 'mt-track'); const bar = el('i'); bar.style.width = (r.current[key] ? Math.max(2, Math.round((r.current[key] / most) * 100)) : 0) + '%';
      tr.appendChild(bar); row.appendChild(tr); row.appendChild(el('span', 'mt-v', num(r.current[key]))); cs.appendChild(row);
    });
    cols.appendChild(cs);
    if (r.highlights) {
      const s = el('div', 'mt-sec'); s.appendChild(el('h4', '', t('mv_hot'))); s.appendChild(el('div', 'muted small', t('mv_hot_sub')));
      if (!r.highlights.length) s.appendChild(el('div', 'muted small', t('mv_hot_none')));
      const ul = el('ul', 'in-list'); r.highlights.forEach(h => ul.appendChild(el('li', '', `${h.title} · ${h.moves === null ? t('mt_few') : num(h.moves) + ' ' + t('mv_moves')}`))); s.appendChild(ul);
      body.appendChild(s);
    }
    if (r.locked) {
      const lk = el('div', 'msg info mt-locked'); lk.appendChild(document.createTextNode(t('mv_locked') + ' '));
      const a = el('a', '', t('mt_plans')); a.href = '#plans'; a.addEventListener('click', e => { e.preventDefault(); const p = $('plans'); if (p) { p.hidden = false; p.scrollIntoView({ behavior: 'smooth' }); } });
      lk.appendChild(a); body.appendChild(lk);
    }
    body.appendChild(el('p', 'muted small', t('mv_note')(r.few)));
  }
  $('mv-month').addEventListener('change', () => loadMonth($('mv-month').value));
  // Hiring indicators (board.js on the Worker): counts only, "few data" under 3 people.
  let mtJob = '', mtQuery = '';
  function renderMetrics(m) {
    const box = $('mt'); box.hidden = !m;
    if (!m) return;
    const few = v => (v === null || v === undefined ? t('mt_few') : num(v));
    $('mt-period').textContent = t('mt_period')(m.period.from, m.period.to, m.period.timezone) + (m.own_only ? ' · ' + t('mt_own') : '');
    const js = $('mt-job'); js.textContent = '';
    const o0 = el('option', '', t('mt_job_all')); o0.value = ''; js.appendChild(o0);
    jobs.forEach(j => { const o = el('option', '', j.title); o.value = j.id; js.appendChild(o); });
    js.value = mtJob;
    $('mt-csv').hidden = !!m.locked;
    const body = $('mt-body'); body.textContent = '';
    const sec = (title, lead) => { const s = el('div', 'mt-sec'); s.appendChild(el('h4', '', title)); if (lead) s.appendChild(el('div', 'muted small', lead)); body.appendChild(s); return s; };
    // Funnel
    const fs = sec(t('mt_funnel'), t('mt_funnel_lead'));
    const top = (m.funnel[0] && m.funnel[0].people) || 0;
    m.funnel.forEach(f => {
      const row = el('div', 'mt-bar');
      row.appendChild(el('span', 'mt-l', t('st')[f.stage] || f.stage));
      const tr = el('span', 'mt-track'); const bar = el('i');
      bar.style.width = (f.people && top ? Math.max(2, Math.round((f.people / top) * 100)) : 0) + '%';
      tr.appendChild(bar); row.appendChild(tr);
      row.appendChild(el('span', 'mt-v', few(f.people) + (f.people && top && f.stage !== 'screening' ? ` · ${Math.round((f.people / top) * 100)}%` : '')));
      fs.appendChild(row);
    });
    fs.appendChild(el('div', 'muted small', t('mt_closed')(few(m.closed.rejected), few(m.closed.withdrew))));
    if (m.locked) {
      const lk = el('div', 'msg info mt-locked'); lk.appendChild(document.createTextNode(t('mt_locked') + ' '));
      const a = el('a', '', t('mt_plans')); a.href = '#plans'; a.addEventListener('click', e => { e.preventDefault(); const p = $('plans'); if (p) { p.hidden = false; p.scrollIntoView({ behavior: 'smooth' }); } });
      lk.appendChild(a); body.appendChild(lk);
      return;
    }
    const grid = el('div', 'in-cards'); body.appendChild(grid);
    const card = (label, value, sub) => { const c = el('div', 'in-card'); c.appendChild(el('b', '', value)); c.appendChild(el('span', '', label)); if (sub) c.appendChild(el('span', 'muted small', sub)); grid.appendChild(c); };
    m.stage_days.forEach(x => card(`${t('mt_stage_days')} · ${t('st')[x.stage]}`, x.avg_days === null ? t('mt_few') : `${num(x.avg_days)} d`, ''));
    card(t('mt_tth'), m.time_to_hire.avg_days === null ? '—' : `${num(m.time_to_hire.avg_days)} d`, m.time_to_hire.avg_days === null ? t('mt_tth_none') : t('mt_tth_avg')(num(m.time_to_hire.avg_days)));
    // Time to shortlist (board.js, FEATURE_TIME_TO_SHORTLIST; since 17 Dec 2026): median, "—" under 3 jobs.
    const tts = m.time_to_shortlist;
    if (tts) card(t('mt_tts'), tts.median_days === null ? '—' : `${num(tts.median_days)} d`, tts.median_days === null ? t('mt_tts_few') : t('mt_tts_sub')(num(tts.jobs)));
    const srcTot = m.sources.email + m.sources.upload;
    card(t('mt_sources'), num(srcTot), `${t('mt_src_email')}: ${num(m.sources.email)} · ${t('mt_src_upload')}: ${num(m.sources.upload)}`);
    if (m.interviews && feat('interviews')) card(t('mt_iv'), num(m.interviews.booked), t('mt_iv_sub')(num(m.interviews.booked), num(m.interviews.rescheduled), num(m.interviews.canceled), num(m.interviews.no_show), num(m.interviews.waiting)));
    card(t('mt_notices'), num(m.notices.sent), `${num(m.notices.sent)} ${t('mt_sent')} · ${num(m.notices.bounced)} ${t('mt_bounced')}`);
    m.approvers.forEach(a => card(`${t('mt_approvers')} · ${t('ap_m')[a.moment] || a.moment}`, a.avg_hours === null ? t('mt_few') : `${num(a.avg_hours)} h`, ''));
    if (m.time_to_hire.jobs.length) {
      const s = sec(t('mt_tth'));
      const ul = el('ul', 'in-list'); m.time_to_hire.jobs.forEach(j => ul.appendChild(el('li', '', `${j.title} · ${t('bd_days')(j.days)}`))); s.appendChild(ul);
    }
    if (tts && tts.months.length > 1) {
      const s = sec(t('mt_tts_months'));
      const ul = el('ul', 'in-list'); tts.months.forEach(x => ul.appendChild(el('li', '', `${x.month} · ${x.median_days === null ? t('mt_few') : `${num(x.median_days)} d`}`))); s.appendChild(ul);
    }
    if (m.per_recruiter && m.per_recruiter.length) {
      const s = sec(t('mt_people'));
      const tb = el('table', 'mt-table'); const hr = el('tr');
      ['mt_name', 'mt_screened', 'mt_interviews', 'mt_hired'].forEach(k => hr.appendChild(el('th', '', t(k)))); tb.appendChild(hr);
      m.per_recruiter.forEach(p => { const tr = el('tr'); [p.name, num(p.screened), few(p.interviews), few(p.hired)].forEach(v => tr.appendChild(el('td', '', v))); tb.appendChild(tr); });
      s.appendChild(tb);
    }
  }
  $('in-apply').addEventListener('click', () => { if ($('in-from').value && $('in-to').value) loadInsights(); });
  $('mt-job').addEventListener('change', () => { mtJob = $('mt-job').value; loadInsights(); });
  $('mt-csv').addEventListener('click', async () => {
    const btn = $('mt-csv'); btn.disabled = true;
    try {
      const res = await fetch(TRIAL.API + '/api/insights/csv?' + mtQuery, { headers: { Authorization: 'Bearer ' + getSession() } });
      if (res.status === 401) return gate();
      if (!res.ok) throw new Error(t('err').server_error);
      const blob = new Blob(['﻿', await res.text()], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mre-ai-indicators.csv';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (err) { showMsg($('mt-msg'), 'err', err.message); }
    finally { btn.disabled = false; }
  });
  $('mt-print').addEventListener('click', () => {
    document.body.classList.add('print-mt');
    const done = () => { document.body.classList.remove('print-mt'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  });
  // Retention chosen by the company (paid plans)
  function renderRetention() {
    const box = $('retention');
    box.hidden = !(feat('retention') && isManager());
    if (box.hidden) return;
    const sel = $('ret-sel'); sel.textContent = '';
    (me.retention_choices || [30, 60, 90, 180]).forEach(d => { const o = el('option', '', t('in_days')(d)); o.value = d; o.selected = me.retention_days === d; sel.appendChild(o); });
  }
  // Criteria report of the open comparison: what weighed in the score, and what never does.
  function renderCritReport(ev) {
    const btn = $('crit-report-btn'), box = $('crit-report');
    btn.hidden = !(feat('criteria_report') && ev); if (btn.hidden) { box.hidden = true; return; }
    if (box.hidden) return;
    box.textContent = '';
    box.appendChild(el('h3', '', t('cr_rep_title')));
    const crit = ev.ranking.criteria || [];
    if (!crit.length) box.appendChild(el('p', 'small', t('cr_rep_none')));
    else {
      box.appendChild(el('p', 'small', t('cr_rep_formula')));
      const tb = el('table', 'cr-table'); const hr = el('tr');
      [t('r_criteria'), t('cr_rep_type'), t('cr_rep_avg'), t('cr_rep_ko')].forEach(h => hr.appendChild(el('th', '', h))); tb.appendChild(hr);
      crit.forEach(k => {
        const rs = ev.ranking.candidates.map(c => (c.criteria || []).find(r => r.id === k.id)).filter(Boolean);
        const avg = rs.length ? Math.round(rs.reduce((x, r) => x + r.rating, 0) / rs.length * 10) / 10 : null;
        const ko = ev.ranking.candidates.filter(c => (c.knockout_failed || []).includes(k.id)).length;
        const row = el('tr');
        [k.name, k.required ? t('cr_required') : t('cr_w')[k.weight], avg === null ? '—' : `${avg.toLocaleString(LANG === 'en' ? 'en' : 'pt-BR')}/4`, k.required ? String(ko) : '—']
          .forEach(v => row.appendChild(el('td', '', v)));
        tb.appendChild(row);
      });
      box.appendChild(tb);
    }
    const ul = el('ul', 'small'); t('cr_rep_never').forEach(x => ul.appendChild(el('li', '', x))); box.appendChild(el('h4', '', t('cr_rep_never_t'))); box.appendChild(ul);
    box.appendChild(el('p', 'muted small', t('cr_rep_meta')(ev.model || '—', fmtDate(ev.created_at), ev.cv_count, (ev.author && ev.author.name) || '—')));
  }

  function renderMe() {
    renderBonus();
    try { renderRetention(); } catch (e) {}
    $('org-name').textContent = me.organization;
    $('role').textContent = roleName(me.role);
    $('team').hidden = !isManager(); $('audit').hidden = !isManager();
    const left = creditsLeft();
    const c = $('credits'); c.textContent = t('a_credits')(left); c.classList.toggle('warn', left <= 1);
    $('until').textContent = me.demo ? ({ pt: 'Demonstração', en: 'Demo', es: 'Demostración' }[LANG] || 'Demo')   // demo company (demo.js): fictitious data, never paid
      : hasPackOnly() ? t('a_pack_until')(fmtDate(me.pack_expires_at))
      : !me.trial_expires_at ? '' : (isPaid() ? t('b_paid_until') : t('a_until'))(fmtDate(me.trial_expires_at));
    const active = left > 0, perms = me.perms || {};
    $('new').hidden = !active || perms.compare === false; $('over').hidden = active;
    $('j-new').hidden = perms.jobs === false;
    $('share').hidden = perms.share === false;
    renderWorkRole();
    // Hiring managers and directors usually come to compare CVs; recruiters start from their jobs.
    const jb = $('jobs'), nw = $('new'), cmpFirst = ['hiring_manager', 'executive'].includes(me.work_role);
    const nwAfter = !!(jb.compareDocumentPosition(nw) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (jb.parentNode === nw.parentNode && cmpFirst === nwAfter) jb.parentNode.insertBefore(cmpFirst ? nw : jb, cmpFirst ? jb : nw);
    $('over').querySelector('h2').textContent = (isPaid() && t('over_paid_title')) || t('over_title');
    $('over').querySelector('p').textContent = (isPaid() && t('over_paid_text')) || t('over_text');
    const planLabel = t('b_plan') && t('b_plan')[me.plan];
    $('s-label').textContent = isPaid() && t('s_label_paid') && planLabel ? t('s_label_paid')(planLabel)
      : hasPackOnly() ? t('s_label_pack') : t('s_label');
    runNote(); renderCriteria();
    // Billing never breaks the rest of the page (e.g. an old cached trial.js without its texts).
    try { renderBilling(); } catch (e) { $('billing').hidden = true; $('plans').hidden = true; }
    try { renderJx(); } catch (e) { $('jx').hidden = true; }
  }

  // ── Plan and billing (Stripe Checkout, card only) ───────────────────────
  let billingFlag = null;
  function renderBilling() {
    const b = me.billing, box = $('billing'), plans = $('plans');
    const live = !!b && ['active', 'trialing', 'past_due'].includes(b.status);
    // The Worker turns billing on per user (test mode: only listed e-mails). Companies that
    // already have a Stripe customer keep the card so they can manage it.
    if (!me.billing_enabled && !(b && b.has_customer)) {
      box.hidden = true; plans.hidden = true; window.TS_PLANS = null;
      return;
    }
    box.hidden = false;
    const msg = $('billing-msg');
    if (b && b.status === 'past_due') showMsg(msg, 'err', t('b_past_due'));
    else if (billingFlag === 'success') showMsg(msg, 'ok', t('b_success'));
    else if (billingFlag === 'cancel') showMsg(msg, 'info', t('b_cancel'));
    else msg.hidden = true;
    const planName = t('b_plan')[me.plan] || me.plan;
    const parts = [t('b_status')(planName, live && b.cycle ? t('b_cycle')[b.cycle] : '')];
    if (live && b.next_refill_at > Date.now()) parts.push(t('b_refill')(fmtDate(b.next_refill_at)));
    if (me.pack_credits > 0 && me.pack_expires_at > Date.now()) parts.push(t('b_pack')(me.pack_credits, fmtDate(me.pack_expires_at)));
    if (!isManager()) parts.push(t('b_members'));
    $('billing-status').textContent = parts.join(' ');
    $('billing-portal').hidden = !(isManager() && b && b.has_customer);
    // Plan cards: managers without an active subscription. The pack card stays available to them too.
    window.TS_PLANS = isManager()
      ? { currency: b && b.currency ? b.currency.toUpperCase() : null, packOnly: live, checkout: buyPlan, pack: buyPack } : null;
    plans.hidden = !isManager();
    if (window.TSPlans) window.TSPlans.render();
  }

  async function goToStripe(path, body, btn) {
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = t('b_opening');
    try {
      const r = await api('POST', path, body);
      location.assign(r.url);
    } catch (err) {
      if (err.status === 401) return gate();
      btn.disabled = false; btn.textContent = label;
      showMsg($('billing-msg'), 'err', err.message);
      $('billing').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
  const buyPlan = (body, btn) => goToStripe('/api/billing/checkout', body, btn);
  const buyPack = (body, btn) => goToStripe('/api/billing/pack', body, btn);

  // Back from Stripe: the webhook can take a few seconds, so reload /api/me until the change shows.
  async function afterCheckout() {
    for (let i = 0; i < 6; i++) {
      await new Promise(r => setTimeout(r, 2500));
      try {
        const fresh = await api('GET', '/api/me');
        const changed = fresh.plan !== me.plan || fresh.pack_credits !== me.pack_credits || fresh.credits_remaining !== me.credits_remaining;
        me = fresh;
        if (changed) { renderMe(); return; }
      } catch (e) { return; }
    }
    renderMe();
  }

  // ── "Meu dia": what needs attention today (GET /api/today) ──────────────
  // A button in the top bar with two small counters (red = late, orange = attention) opens the list.
  // Colour never goes alone: every item has an icon and a word. Candidates show the names typed in this
  // browser, else their letter, as on the board.
  let today = null, mdScope = null, mdOpen = false;
  const MD_ICON = { alert: '⚠', attention: '●', info: 'ℹ' };
  const MD_BOARD = ['stage_stale', 'stage_near_stale', 'interview_unbooked', 'interview_today', 'interview_tomorrow', 'notice_bounced'];
  const MD_EVAL = ['approval_overdue', 'approval_due', 'scorecard_pending', 'shortlist_unanswered'];
  function mdTag(it) {
    if (it.level === 'alert') return 'late';
    if (it.level === 'info') return it.kind === 'interview_tomorrow' ? 'tomorrow' : 'new';
    return it.kind === 'interview_today' || (it.kind === 'approval_due' && it.when === 'today') ? 'today' : 'soon';
  }
  function mdFmt(ms, opts) {
    try { return new Intl.DateTimeFormat(LANG === 'pt' ? 'pt-BR' : LANG, { ...opts, timeZone: today.timezone }).format(new Date(ms)); }
    catch (e) { return new Date(ms).toLocaleString(); }
  }
  // Where an item's button leads: the job board, the comparison, the CVs by e-mail or the plans.
  function mdAction(it) {
    const job = it.job_id && jobs.find(j => j.id === it.job_id);
    if (MD_BOARD.includes(it.kind) && job && feat('board')) return { label: t('md').go.board, run: () => openBoard(job) };
    const ev = it.evaluation_id && past.find(e => e.id === it.evaluation_id);
    if ((MD_EVAL.includes(it.kind) || MD_BOARD.includes(it.kind)) && ev) return { label: t('md').go.eval, run: () => { renderResults(ev); $('results').scrollIntoView({ behavior: 'smooth' }); } };
    if (it.kind === 'intake_cvs') return { label: t('md').go.intake, run: () => ($('in-unassigned').childElementCount ? $('in-unassigned') : $('jobs')).scrollIntoView({ behavior: 'smooth' }) };
    if (['credits_low', 'trial_ending', 'trial_expired', 'plan_ending', 'payment_failed'].includes(it.kind)) {
      const box = !$('plans').hidden ? $('plans') : !$('billing').hidden ? $('billing') : null;
      if (box) return { label: t('md').go.plans, run: () => box.scrollIntoView({ behavior: 'smooth' }) };
    }
    return null;
  }
  function mdText(it) {
    const md = t('md');
    const x = { ...it };
    if (it.candidate_id) x.cand = bdName(it);
    if (it.stage) x.stageName = (t('bd_col')[it.stage] || it.stage).toLowerCase();
    if (it.format) x.fmtName = md.fmt[it.format] || it.format;
    if (it.starts_at) x.time = mdFmt(it.starts_at, { hour: '2-digit', minute: '2-digit' });
    const when = it.expires_at && it.kind === 'approval_overdue' ? it.expires_at : it.ended_at;
    if (when) x.date = mdFmt(when, { day: 'numeric', month: 'short' });
    const [title, sub] = md.k[it.kind] ? md.k[it.kind](x) : [it.kind, ''];
    return { title, sub: [it.job_title, sub].filter(Boolean).join(' · ') };
  }
  // The MRE·AI plan, one quiet line (account holder and administrators): renews, ends, payment pending.
  function mdPlanLine(p) {
    const md = t('md');
    const d = ms => mdFmt(ms, { day: 'numeric', month: 'short', year: 'numeric' });
    const parts = [md.plan_names[p.plan] || (t('b_plan') || {})[p.plan] || p.plan];
    if (p.cycle) parts.push(md.cycles[p.cycle] || p.cycle);
    if (p.plan === 'trial' && p.period_end) parts.push((p.period_end > Date.now() ? md.trial_ends : md.trial_ended)(d(p.period_end)));
    else if (p.renews && p.period_end) parts.push(md.plan_renews(d(p.period_end)));
    else if (p.ends_at && p.plan !== 'canceled') parts.push(md.plan_ends(d(p.ends_at)));
    if (p.status === 'past_due') parts.push(md.plan_due);
    return parts.join(' · ');
  }
  // A message from Tecnologia Santos (admin panel → Recados), in the page's language when written in it.
  const mdPick = o => (o && (o[LANG] || o.pt || o.en || o.es)) || '';
  function mdMessage(m) {
    const md = t('md');
    const box = el('div', 'md-msg' + (m.importance === 'important' ? ' important' : ''));
    const head = el('div', 'md-msg-h');
    head.appendChild(el('span', 'label', md.msg_from));
    if (m.importance === 'important') head.appendChild(el('span', 'md-tag attention', '● ' + md.msg_important));
    box.appendChild(head);
    box.appendChild(el('b', 'md-msg-t', mdPick(m.title)));
    const body = mdPick(m.body); if (body) box.appendChild(el('p', 'md-msg-b', body));
    const acts = el('div', 'md-msg-a');
    const ok = el('button', 'btn btn-primary btn-sm', md.msg_ok); ok.type = 'button';
    ok.addEventListener('click', async () => {
      ok.disabled = true;
      try {
        await api('POST', '/api/today/read', { id: m.id });
        today.messages = today.messages.filter(x => x.id !== m.id);
        if (m.importance === 'important') today.counts.attention = Math.max(0, today.counts.attention - 1);
        renderToday();
      } catch (err) { ok.disabled = false; if (err.status === 401) return gate(); showMsg($('md-msg'), 'err', err.message); }
    });
    const reply = el('button', 'btn btn-ghost btn-sm', md.msg_reply); reply.type = 'button';
    reply.addEventListener('click', () => { const f = document.querySelector('.hp-fab'); if (f && f.getAttribute('aria-expanded') !== 'true') f.click(); });
    acts.append(ok, reply);
    if (m.link_url && /^https:\/\//.test(m.link_url)) {
      const a = el('a', 'btn btn-ghost btn-sm', md.msg_more); a.href = m.link_url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      acts.appendChild(a);
    }
    box.appendChild(acts);
    return box;
  }
  async function loadToday() {
    try {
      today = await api('GET', '/api/today' + (mdScope ? '?scope=' + mdScope : ''));
      mdScope = today.scope;
      $('md-msg').hidden = true;
    } catch (err) {
      if (err.status === 401) return gate();
      if (mdOpen) showMsg($('md-msg'), 'err', err.message);
    }
    renderToday();
  }
  // ── Radar do Recrutador (Dec 2026): e-mail choice, "Voltou" seal, optional job fields ──
  // Texts kept here, in the three languages, so the shared dictionary file does not change.
  const RX = {
    pt: { radar_l: 'Radar do dia por e-mail (8h)', radar_h: 'Um resumo do Meu dia nos dias úteis, às 8h no fuso da empresa. Só chega quando há algo a dizer.',
      modes: { 1: 'Todo dia útil com novidades', 2: 'Só quando houver atraso', 0: 'Não receber' }, saved: 'Salvo.',
      seal: { resend: 'Reenvio', other_job: 'Em outra vaga', came_back: 'Voltou' },
      tip: { resend: 'Já enviou currículo para esta vaga', other_job: 'Já está em outro processo da empresa', came_back: 'Já participou de um processo encerrado' },
      stages: { screening: 'Triagem', interview: 'Entrevista', offer: 'Proposta', hired: 'Contratado', rejected: 'Recusado', withdrew: 'Desistiu' },
      waiting: 'currículo aguardando', noJob: 'sem vaga', back: n => n === 1 ? '1 já se candidatou antes' : `${n} já se candidataram antes`,
      toCompare: n => n === 1 ? '1 currículo para comparar' : `${n} currículos para comparar`,
      toCompareTip: 'Chegaram pelo e-mail da vaga e ainda não entraram em nenhuma comparação.',
      kinds: { resend: n => n === 1 ? '1 reenvio' : `${n} reenvios`, other_job: n => `${n} em outra vaga`, came_back: n => n === 1 ? '1 voltou' : `${n} voltaram` },
      more: 'Mais sobre a vaga (opcional)', loc: 'Cidade/UF ou país', wm: 'Modelo de trabalho', sen: 'Senioridade', area: 'Área',
      more_h: 'Opcionais. Ajudam a encontrar candidatos para esta vaga no futuro.', none: '—',
      wms: { onsite: 'Presencial', hybrid: 'Híbrido', remote: 'Remoto' },
      sens: { intern: 'Estágio', junior: 'Júnior', mid: 'Pleno', senior: 'Sênior', lead: 'Liderança' } },
    en: { radar_l: "Today's Radar by e-mail (8 am)", radar_h: "A summary of My day on working days, at 8 am in the company's time zone. Only when there is something to say.",
      modes: { 1: 'Every working day with news', 2: 'Only when something is late', 0: 'Do not send' }, saved: 'Saved.',
      seal: { resend: 'Resent', other_job: 'In another job', came_back: 'Came back' },
      tip: { resend: 'Already sent a CV to this job', other_job: "Already in another of the company's processes", came_back: 'Took part in a process that is closed' },
      stages: { screening: 'Screening', interview: 'Interview', offer: 'Offer', hired: 'Hired', rejected: 'Rejected', withdrew: 'Withdrew' },
      waiting: 'CV waiting', noJob: 'no job', back: n => n === 1 ? '1 applied before' : `${n} applied before`,
      toCompare: n => n === 1 ? '1 CV to compare' : `${n} CVs to compare`,
      toCompareTip: "Arrived through the job's e-mail and are not in any comparison yet.",
      kinds: { resend: n => `${n} resent`, other_job: n => `${n} in another job`, came_back: n => `${n} came back` },
      more: 'More about the job (optional)', loc: 'City/State or country', wm: 'Work model', sen: 'Seniority', area: 'Area',
      more_h: 'Optional. They help find candidates for this job in the future.', none: '—',
      wms: { onsite: 'On-site', hybrid: 'Hybrid', remote: 'Remote' },
      sens: { intern: 'Intern', junior: 'Junior', mid: 'Mid-level', senior: 'Senior', lead: 'Lead' } },
    es: { radar_l: 'Radar del día por e-mail (8 h)', radar_h: 'Un resumen de Mi día en días hábiles, a las 8 h en la zona horaria de la empresa. Solo llega cuando hay algo que decir.',
      modes: { 1: 'Cada día hábil con novedades', 2: 'Solo cuando haya atrasos', 0: 'No recibir' }, saved: 'Guardado.',
      seal: { resend: 'Reenvío', other_job: 'En otra vacante', came_back: 'Volvió' },
      tip: { resend: 'Ya envió su currículum a esta vacante', other_job: 'Ya está en otro proceso de la empresa', came_back: 'Participó en un proceso cerrado' },
      stages: { screening: 'Selección', interview: 'Entrevista', offer: 'Oferta', hired: 'Contratado', rejected: 'Rechazado', withdrew: 'Desistió' },
      waiting: 'currículum en espera', noJob: 'sin vacante', back: n => n === 1 ? '1 ya se postuló antes' : `${n} ya se postularon antes`,
      toCompare: n => n === 1 ? '1 currículum por comparar' : `${n} currículums por comparar`,
      toCompareTip: 'Llegaron por el e-mail de la vacante y aún no están en ninguna comparación.',
      kinds: { resend: n => n === 1 ? '1 reenvío' : `${n} reenvíos`, other_job: n => `${n} en otra vacante`, came_back: n => n === 1 ? '1 volvió' : `${n} volvieron` },
      more: 'Más sobre la vacante (opcional)', loc: 'Ciudad/estado o país', wm: 'Modalidad de trabajo', sen: 'Seniority', area: 'Área',
      more_h: 'Opcionales. Ayudan a encontrar candidatos para esta vacante en el futuro.', none: '—',
      wms: { onsite: 'Presencial', hybrid: 'Híbrido', remote: 'Remoto' },
      sens: { intern: 'Pasantía', junior: 'Junior', mid: 'Semi senior', senior: 'Senior', lead: 'Liderazgo' } },
  };
  const rx = () => RX[LANG] || RX.en;
  // The seal for a candidate who applied before; its title lists up to 3 earlier appearances (job, stage, date).
  function rxSeal(kind, previous) {
    const R = rx();
    if (!kind || !R.seal[kind]) return null;
    const s = el('span', 'rx-seal ' + kind, '↩ ' + R.seal[kind]);
    const lines = (previous || []).map(p => `${p.job_title || R.noJob} · ${p.stage ? R.stages[p.stage] || p.stage : R.waiting} · ${fmtDate(p.at)}`);
    s.title = [R.tip[kind], ...lines].join('\n');
    s.setAttribute('aria-label', s.title);
    return s;
  }
  function renderRadarPref() {
    const box = $('md-radar'); if (!box) return;
    box.hidden = !(me && me.radar_on);
    if (box.hidden) return;
    const R = rx(), sel = $('md-radar-sel');
    $('md-radar-l').textContent = R.radar_l; $('md-radar-hint').textContent = R.radar_h;
    if (sel.dataset.lang !== LANG) {
      sel.textContent = '';
      [1, 2, 0].forEach(v => { const o = el('option', '', R.modes[v]); o.value = String(v); sel.appendChild(o); });
      sel.dataset.lang = LANG;
    }
    sel.value = String(me.radar_email === undefined || me.radar_email === null ? 1 : me.radar_email);
  }
  $('md-radar-sel').addEventListener('change', async () => {
    const sel = $('md-radar-sel'), msg = $('md-radar-msg'), mode = Number(sel.value);
    sel.disabled = true; msg.textContent = '';
    try { const r = await api('POST', '/api/settings/radar', { mode }); me.radar_email = r.radar_email; msg.textContent = rx().saved; }
    catch (err) { if (err.status === 401) return gate(); msg.textContent = err.message; renderRadarPref(); }
    finally { sel.disabled = false; }
  });
  // Candidates of a comparison who applied before (GET /api/candidates/returning), once per comparison.
  const rxReturning = {};
  async function markReturning(ev) {
    if (!ev || !ev.id) return;
    try {
      if (!rxReturning[ev.id]) rxReturning[ev.id] = (await api('GET', '/api/candidates/returning?evaluation_id=' + encodeURIComponent(ev.id))).candidates || {};
    } catch (e) { return; }
    if (!current || current.id !== ev.id) return;
    for (const [id, r] of Object.entries(rxReturning[ev.id])) {
      const top = document.querySelector(`#res-list .cand[data-cand="${CSS.escape(id)}"] .cand-top`);
      if (!top || top.querySelector('.rx-seal')) continue;
      const seal = rxSeal(r.kind, r.previous);
      if (seal) top.querySelector('.cand-name').after(seal);
    }
  }
  // Optional job fields in the job form.
  function fillJobMore(j) {
    const R = rx();
    $('j-more-s').textContent = R.more; $('j-loc-l').textContent = R.loc; $('j-wm-l').textContent = R.wm;
    $('j-sen-l').textContent = R.sen; $('j-area-l').textContent = R.area; $('j-more-h').textContent = R.more_h;
    for (const [id, opts] of [['j-wm', R.wms], ['j-sen', R.sens]]) {
      const sel = $(id); sel.textContent = '';
      sel.appendChild(Object.assign(el('option', '', R.none), { value: '' }));
      Object.entries(opts).forEach(([v, l]) => sel.appendChild(Object.assign(el('option', '', l), { value: v })));
    }
    $('j-loc').value = (j && j.location) || ''; $('j-area').value = (j && j.area) || '';
    $('j-wm').value = (j && j.work_model) || ''; $('j-sen').value = (j && j.seniority) || '';
    $('j-more').open = !!(j && (j.location || j.area || j.work_model || j.seniority));
  }
  function jobMoreValues() {
    return { location: $('j-loc').value.trim() || null, area: $('j-area').value.trim() || null, work_model: $('j-wm').value || null, seniority: $('j-sen').value || null };
  }
  function jobFacts(j) {
    const R = rx();
    return [j.work_model && R.wms[j.work_model], j.location, j.seniority && R.sens[j.seniority], j.area].filter(Boolean).join(' · ');
  }

  function renderToday() {
    const md = t('md');
    const btn = $('md-btn');
    btn.hidden = !me || !today;
    $('md-btn-t').textContent = md.btn;
    const badges = $('md-badges'); badges.textContent = '';
    const c = (today && today.counts) || { alert: 0, attention: 0 };
    if (c.alert) badges.appendChild(el('span', 'md-n alert', String(c.alert)));
    if (c.attention) badges.appendChild(el('span', 'md-n attention', String(c.attention)));
    btn.setAttribute('aria-label', md.btn + ' · ' + md.aria(c.alert, c.attention));
    btn.setAttribute('aria-expanded', mdOpen ? 'true' : 'false');
    $('md').hidden = !mdOpen || !today;
    if ($('md').hidden) return;
    $('md-title').textContent = md.title; $('md-lead').textContent = md.lead; $('md-reload').textContent = md.reload;
    renderRadarPref();
    const sc = $('md-scope'); sc.hidden = !today.can_see_all;
    if (!sc.hidden) {
      sc.textContent = '';
      [['all', md.scope_all], ['mine', md.scope_mine]].forEach(([v, l]) => { const o = el('option', '', l); o.value = v; sc.appendChild(o); });
      sc.value = today.scope;
    }
    const list = $('md-list'); list.textContent = '';
    if (today.plan) list.appendChild(el('div', 'md-plan', mdPlanLine(today.plan)));
    (today.messages || []).forEach(m => list.appendChild(mdMessage(m)));
    if (!today.items.length) { list.appendChild(el('div', 'md-empty', md.empty)); return; }
    let level = null;
    today.items.forEach(it => {
      if (it.level !== level) { level = it.level; list.appendChild(el('div', 'md-h', md.head[level])); }
      const row = el('div', 'md-row');
      const tag = el('span', 'md-tag ' + it.level);
      const icon = el('span', '', MD_ICON[it.level]); icon.setAttribute('aria-hidden', 'true');
      tag.append(icon, document.createTextNode(md.tag[mdTag(it)]));
      const { title, sub } = mdText(it);
      const txt = el('div', 'md-txt'); txt.appendChild(el('b', '', title)); if (sub) txt.appendChild(el('span', '', sub));
      row.append(tag, txt);
      const a = mdAction(it);
      if (a) { const b = el('button', 'btn btn-ghost btn-sm', a.label); b.type = 'button'; b.addEventListener('click', a.run); row.appendChild(b); }
      list.appendChild(row);
    });
  }
  $('md-btn').addEventListener('click', () => {
    mdOpen = !mdOpen; renderToday();
    if (mdOpen) { loadToday(); $('md').scrollIntoView({ behavior: 'smooth' }); }
  });
  $('md-reload').addEventListener('click', loadToday);
  $('md-scope').addEventListener('change', () => { mdScope = $('md-scope').value; loadToday(); });
  // Keeps the counters fresh while the page is open (every 5 minutes, only when the tab is visible).
  setInterval(() => { if (me && today && !document.hidden) loadToday(); }, 5 * 60e3);

  function rerender() { if (me) { renderToday(); if (agenda) renderAgenda(); renderMe(); renderCvs(); renderHistory(); renderTeam(); if (auditEvents) renderAudit(); if (current) renderResults(current); renderReferral(); renderJobs(); setCurrentJob(currentJob); renderIntake(); renderTz(); if (board) renderBoard(); } }

  // ── Job description analysis (Raio-X da Vaga inside MRE·AI) ─────────────
  // Only the job text is sent; CVs stay in this page. Free: never spends a comparison.
  let jx = null, jxOriginal = null;
  // The analysis box serves the comparison's description (#job) or the job being edited in Vagas (#j-desc).
  let jxTarget = 'job';
  function moveJx(target) {
    if (jxTarget === target) return;
    jxTarget = target; jx = null; jxOriginal = null; $('jx-msg').hidden = true;
    const box = $('jx');
    if (target === 'j-desc') $('j-desc').insertAdjacentElement('afterend', box);
    else $('job').parentElement.querySelector('.hint').insertAdjacentElement('afterend', box);
    renderJx();
  }

  const prettyModel = m => {
    const s = String(m || '');
    if (/^deepseek/i.test(s)) return 'DeepSeek ' + s.replace(/^deepseek-?/i, '').split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    if (/^glm/i.test(s)) return s.toUpperCase();
    return s;
  };
  function renderJx() {
    const box = $('jx'), out = $('jx-out');
    box.hidden = !(me && me.job_analysis);
    if (!jx) { out.hidden = true; out.textContent = ''; return; }
    out.textContent = ''; out.hidden = false;
    const a = jx;
    const head = el('div', 'jx-head');
    const sc = el('div', 'jx-score' + (a.score >= 85 ? '' : a.score >= 60 ? ' mid' : ' low'), String(a.score));
    sc.setAttribute('aria-label', t('jx_score') + ': ' + a.score);
    head.appendChild(sc);
    const hw = el('div', 'grow');
    hw.appendChild(el('div', 'small muted', `${t('jx_score')} · ${t('jx_score_hint')(a.score)}`));
    if (a.title) hw.appendChild(el('b', '', a.title));
    if (a.summary) hw.appendChild(el('p', 'small', a.summary));
    head.appendChild(hw);
    head.appendChild(Object.assign(el('button', 'btn btn-ghost btn-sm', t('jx_close')), { type: 'button', onclick: () => { jx = null; renderJx(); } }));
    out.appendChild(head);

    const cols = el('div', 'jx-cols');
    const bias = el('div'); bias.appendChild(el('h3', '', t('jx_bias')));
    if (!a.bias || !a.bias.length) bias.appendChild(el('p', 'small muted', t('jx_bias_none')));
    else {
      const ul = el('ul');
      a.bias.forEach(b => {
        const li = el('li'); li.appendChild(el('span', 'jx-term', '“' + b.term + '”'));
        if (b.why) li.appendChild(document.createTextNode(' — ' + b.why));
        if (b.suggestion) { li.appendChild(el('br')); li.appendChild(el('span', 'small muted', `${t('jx_suggest')}: ${b.suggestion}`)); }
        ul.appendChild(li);
      });
      bias.appendChild(ul);
    }
    cols.appendChild(bias);
    const miss = el('div'); miss.appendChild(el('h3', '', t('jx_missing')));
    if (!a.missing || !a.missing.length) miss.appendChild(el('p', 'small muted', t('jx_missing_none')));
    else { const ch = el('div', 'jx-chips'); a.missing.forEach(k => ch.appendChild(el('span', 'jx-chip', (t('jx_m') || {})[k] || k))); miss.appendChild(ch); }
    cols.appendChild(miss);
    out.appendChild(cols);

    if ((a.must_have && a.must_have.length) || (a.nice_to_have && a.nice_to_have.length)) {
      const req = el('div', 'jx-cols');
      [['jx_must', a.must_have], ['jx_nice', a.nice_to_have]].forEach(([k, list]) => {
        const d = el('div'); if (list && list.length) { d.appendChild(el('h3', '', t(k))); const ul = el('ul'); list.forEach(x => ul.appendChild(el('li', '', x))); d.appendChild(ul); }
        req.appendChild(d);
      });
      out.appendChild(req);
      if (a.too_many_requirements) out.appendChild(el('p', 'small', a.requirements_note || t('jx_too_many')));
    }

    const imp = el('div'); imp.appendChild(el('h3', '', t('jx_improved')));
    imp.appendChild(el('div', 'jx-improved', a.improved));
    out.appendChild(imp);
    const acts = el('div', 'jx-actions');
    const usingImproved = jxOriginal !== null && $(jxTarget).value === a.improved.slice(0, MAX_JOB);
    if (!usingImproved) {
      acts.appendChild(Object.assign(el('button', 'btn btn-primary btn-sm', t('jx_use')), { type: 'button', onclick: () => {
        jxOriginal = $(jxTarget).value;
        $(jxTarget).value = a.improved.slice(0, MAX_JOB); $(jxTarget).dispatchEvent(new Event('input'));
        if (jxTarget === 'job') { $('job-src').className = ''; $('job-src').textContent = ''; }
        showMsg($('jx-msg'), 'ok', t('jx_used')); renderJx();
      } }));
    } else {
      acts.appendChild(Object.assign(el('button', 'btn btn-ghost btn-sm', t('jx_undo')), { type: 'button', onclick: () => {
        $(jxTarget).value = jxOriginal; jxOriginal = null; $(jxTarget).dispatchEvent(new Event('input'));
        showMsg($('jx-msg'), 'info', t('jx_undone')); renderJx();
      } }));
    }
    out.appendChild(acts);
    out.appendChild(el('div', 'jx-foot', `${a.provider === 'claude' ? t('jx_by_claude') : t('jx_by_huawei')(prettyModel(a.model))} · ${t('jx_privacy')}`));
  }
  async function analyzeJob() {
    const msg = $('jx-msg'); msg.hidden = true;
    const job = $(jxTarget).value.trim();
    if (job.length < 80) return showMsg(msg, 'err', t('jx_need'));
    const btn = $('jx-btn'); btn.disabled = true;
    $('jx-label').textContent = t('jx_running');
    const sp = el('span', 'spinner'); btn.prepend(sp);
    try {
      jx = await api('POST', '/api/job-analysis', { job, lang: LANG });
      jxOriginal = null; renderJx();
    } catch (err) {
      if (err.status === 401) return gate();
      showMsg(msg, 'err', err.message);
      if (err.code === 'no_credits' || err.code === 'trial_expired') { me.credits_remaining = 0; me.pack_credits = 0; renderMe(); }
    } finally {
      btn.disabled = false; sp.remove(); $('jx-label').textContent = t('jx_btn');
    }
  }

  // ── Run ──────────────────────────────────────────────────────────────────
  async function run() {
    const msg = $('run-msg'); msg.hidden = true;
    const job = $('job').value.trim();
    const ready = cvs.filter(c => c.status === 'ok' && c.sent.length >= 100);
    if (job.length < 50) return showMsg(msg, 'err', t('need_job'));
    if (!ready.length) return showMsg(msg, 'err', t('need_cv'));
    if (pending && pending.job !== job) pending = null;
    // Keep only readable CVs, re-lettered in order (A, B, C… or after the ones already sent).
    cvs = ready; renderCvs();
    const start = offset(), total = start + cvs.length;
    const batches = [];
    for (let i = 0; i < cvs.length; i += BATCH) batches.push(cvs.slice(i, i + BATCH));
    if (batches.length > creditsLeft()) return showMsg(msg, 'err', t('need_credits')(batches.length, creditsLeft()));
    const crit = !pending ? criteriaForApi() : null;
    if (crit === false) return;
    const sentList = cvs.slice();   // CVs of this run, in order (received-by-e-mail ones carry intakeId)
    const btn = $('run'); btn.disabled = true;
    const sp = el('span', 'spinner'); btn.prepend(sp);
    let ev = null, done = 0, appendTo = pending ? pending.id : null;
    try {
      for (let k = 0; k < batches.length; k++) {
        $('run-label').textContent = batches.length > 1 ? t('running_batch')(k + 1, batches.length) : t('running');
        const body = { job, lang: LANG, cvs: batches[k].map(c => ({ text: c.sent, ...(c.intakeId ? { intake_id: c.intakeId } : {}), ...(c.hidden ? { hidden_chars: c.hidden, hidden_sample: c.hiddenSent || '' } : {}) })) };
        if (appendTo) body.append_to = appendTo; else { if (crit) body.criteria = crit; if (currentJob) body.job_id = currentJob.id; }
        let r;
        try { r = await api('POST', '/api/evaluate', body); }
        catch (err) {
          // Another batch was being added at the same moment: it was refunded, send it once more.
          if (err.code !== 'round_busy') throw err;
          await new Promise(res => setTimeout(res, 1500));
          r = await api('POST', '/api/evaluate', body);
        }
        const names = loadNames(r.id);
        batches[k].forEach((c, i) => { if (c.name) names[IDS[start + done + i]] = c.name; });
        saveNames(r.id, names);
        appendTo = r.id; done += batches[k].length;
        ev = { id: r.id, created_at: r.created_at, job_title: r.job_title, cv_count: r.cv_count || done, ranking: r.ranking, author: r.author,
          has_job: r.has_job, delete_after: r.delete_after, model: r.model, job_id: currentJob ? currentJob.id : (ev && ev.job_id) || null };
        if (me) me.credits_remaining = r.credits_remaining;
      }
      pending = null; cvs = [];
      // The job remembers the criteria of its first comparison.
      if (currentJob && crit && crit.length && !currentJob.criteria) {
        currentJob.criteria = crit;
        api('POST', '/api/jobs/update', { id: currentJob.id, criteria: crit }).catch(() => {});
      }
      intakeUsed(sentList);
      if (currentJob) loadJobs().catch(() => {});
    } catch (err) {
      if (err.status === 401) return gate();
      if (appendTo) {
        // Part of the round is done: keep it, and let the person send the rest later.
        pending = { id: appendTo, job, offset: start + done, title: ev ? ev.job_title : (pending && pending.title) };
        intakeUsed(sentList.slice(0, done));
        cvs = cvs.slice(done);
        showMsg(msg, 'err', err.message + ' ' + t('round_partial')(start + done, total));
      } else showMsg(msg, 'err', err.message);
      if (err.code === 'no_credits' || err.code === 'trial_expired') { me.credits_remaining = 0; me.pack_credits = 0; }
    } finally {
      btn.disabled = false; sp.remove();
      if (ev) {
        past = past.filter(x => x.id !== ev.id); past.unshift(ev);
        try { me = await api('GET', '/api/me'); } catch (e) {}
        if (isManager()) { try { await loadHistory(); } catch (e) {} }
        renderMe(); renderHistory(); renderResults(ev);
        if (!pending) $('results').scrollIntoView({ behavior: 'smooth' });
      } else if (me) renderMe();
      renderCvs();
    }
  }

  // ── Job criteria (optional) ──────────────────────────────────────────────
  // Suggested from the job text for free, then edited here. Sent only with the first batch of a comparison.
  function criteriaForApi() {
    const list = criteria.map(k => ({ name: k.name.trim(), required: !!k.required, weight: k.weight })).filter(k => k.name);
    if (list.length > MAX_CRITERIA) { showMsg($('cr-msg'), 'err', t('cr_max')(MAX_CRITERIA)); return false; }
    return list.length ? list : null;
  }
  function renderCriteria() {
    const box = $('cr-list'); if (!box) return;
    box.textContent = '';
    const locked = !!pending;
    $('cr-bar').hidden = locked; $('cr-locked').hidden = !locked;
    criteria.forEach((k, i) => {
      const row = el('div', 'cr-row');
      const name = el('input'); name.value = k.name; name.placeholder = t('cr_ph'); name.maxLength = 80; name.disabled = locked;
      name.setAttribute('aria-label', t('cr_title'));
      name.addEventListener('input', () => { k.name = name.value; });
      row.appendChild(name);
      const req = el('label', 'check cr-req'); const box2 = el('input'); box2.type = 'checkbox'; box2.checked = !!k.required; box2.disabled = locked;
      box2.addEventListener('change', () => { k.required = box2.checked; });
      req.appendChild(box2); req.appendChild(el('span', '', t('cr_required'))); row.appendChild(req);
      const w = el('select'); w.disabled = locked; w.setAttribute('aria-label', t('cr_title'));
      [1, 2, 3].forEach(v => { const o = el('option', '', t('cr_w')[v]); o.value = v; o.selected = k.weight === v; w.appendChild(o); });
      w.addEventListener('change', () => { k.weight = Number(w.value); });
      row.appendChild(w);
      if (!locked) {
        const x = el('button', 'x', '×'); x.type = 'button'; x.title = t('cr_remove');
        x.addEventListener('click', () => { criteria.splice(i, 1); renderCriteria(); });
        row.appendChild(x);
      }
      box.appendChild(row);
    });
    $('cr-add').disabled = criteria.length >= MAX_CRITERIA;
  }
  async function suggestCriteria() {
    const msg = $('cr-msg'); msg.hidden = true;
    const job = $('job').value.trim();
    if (job.length < 50) return showMsg(msg, 'err', t('cr_need_job'));
    const btn = $('cr-suggest'); btn.disabled = true;
    $('cr-label').textContent = t('cr_running');
    const sp = el('span', 'spinner'); btn.prepend(sp);
    try {
      const r = await api('POST', '/api/criteria', { job, lang: LANG });
      criteria = r.criteria.map(k => ({ name: k.name, required: !!k.required, weight: k.weight || 1 }));
      renderCriteria(); showMsg(msg, 'info', t('cr_done'));
    } catch (err) {
      if (err.status === 401) return gate();
      showMsg(msg, 'err', err.message);
    } finally { btn.disabled = false; sp.remove(); $('cr-label').textContent = t('cr_suggest'); }
  }

  // ── Session ──────────────────────────────────────────────────────────────
  function gate(textKey) {
    setSession(null);
    announceMe(false);
    $('loading').hidden = true; $('app').hidden = true; $('signout').hidden = true; $('md-btn').hidden = true; $('gate').hidden = false;
    today = null; mdOpen = false;
    if (textKey) $('gate-text').textContent = textKey;
  }


  // ── Jobs (Vagas) ─────────────────────────────────────────────────────────
  // Each job keeps its description and criteria; "Compare candidates" fills the new comparison with them.
  // With the company recruiting e-mail set, each job shows its address for the ad: local+slug@domain.
  const slugify = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  // Same as jobs.js slugBase on the server: short words dropped, up to 38 characters at a word boundary.
  const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'para', 'em', 'a', 'o', 'the', 'of', 'and', 'for', 'y', 'del', 'la', 'el', 'en']);
  const slugBase = v => { let out = ''; for (const w of slugify(v).split('-').filter(w => w && !STOP.has(w))) { if ((out ? out.length + 1 : 0) + w.length > 38) break; out = out ? out + '-' + w : w; } return out || 'vaga'; };
  const addrFor = slug => { if (!jobsMailbox || !slug) return null; const [l, d] = jobsMailbox.split('@'); return `${l}+${slug}@${d}`; };

  async function loadJobs() {
    const r = await api('GET', '/api/jobs');
    jobs = r.jobs || []; jobsMailbox = r.mailbox || null; canSetMailbox = !!r.can_set_mailbox;
    renderJobs();
    loadIntake().catch(() => {});
    loadPublicPage();
  }

  // ── Public job page (FEATURE_PUBLIC_JOBS; from Profissional; since 17 Dec 2026) ──
  // GET /api/settings/public-page answers 404 (off) or 402 (plan): nothing shows.
  let pubPg = null;
  async function loadPublicPage() {
    const box = $('pp');
    try { pubPg = await api('GET', '/api/settings/public-page'); } catch (err) { pubPg = null; box.hidden = true; return; }
    box.hidden = false; renderPublicPage(); renderJobs(true);
  }
  function renderPublicPage() {
    $('pp-in').value = pubPg.slug || ''; $('pp-in').disabled = !pubPg.can_edit; $('pp-save').hidden = !pubPg.can_edit;
    const link = $('pp-link'); link.textContent = '';
    if (pubPg.url) {
      const a = el('a', '', pubPg.url); a.href = pubPg.url; a.target = '_blank'; a.rel = 'noopener'; link.appendChild(a);
      const cp = el('button', 'btn btn-ghost btn-sm', t('in_copy')); cp.type = 'button'; cp.addEventListener('click', e => copyText(pubPg.url, e.currentTarget));
      link.appendChild(cp);
    } else link.appendChild(el('span', 'muted', t('pp_none')));
    $('pp-hint').textContent = pubPg.mailbox ? t('pp_hint') : t('pp_need_mailbox');
  }
  $('pp-save').addEventListener('click', async () => {
    const v = $('pp-in').value.trim().toLowerCase();
    try { pubPg = await api('POST', '/api/settings/public-page', { slug: v || null }); renderPublicPage(); renderJobs(true); showMsg($('pp-msg'), 'ok', t('pp_saved')); }
    catch (err) { if (err.status === 401) return gate(); showMsg($('pp-msg'), 'err', err.message); }
  });

  // ── CVs received by e-mail (intake) ──────────────────────────────────────
  // The recruiting mailbox forwards vagas+<job>@… to the company's reception address; the files wait here
  // (encrypted on the server) until a comparison reads them in this browser, like uploaded files.
  async function loadIntake() {
    if (me && me.perms && me.perms.intake === false) return;
    if (me && me.plan_limits && me.plan_limits.features && me.plan_limits.features.intake === false) return; // plan without CVs by e-mail (Essencial)
    intake = await api('GET', '/api/intake');
    renderIntake(); renderJobs(true); renderIntakeBox();
  }
  const intakeFor = jobId => intake.items.filter(i => (i.job_id || null) === jobId && !cvs.some(c => c.intakeId === i.id));
  function renderIntake() {
    const box = $('in-recv');
    box.hidden = !intake.address;
    if (intake.address) {
      const local = (jobsMailbox || '').split('@')[0];
      $('in-addr').textContent = intake.address;
      $('in-lead').textContent = jobsMailbox ? t('in_lead')(jobsMailbox, local) : '';
      $('in-gmail-steps').textContent = t('in_gmail_steps')(intake.address, local);
      $('in-outlook-steps').textContent = t('in_outlook_steps')(intake.address, local);
      $('in-privacy').textContent = t('in_privacy')(intake.retention_days || 30);
      $('in-rotate').hidden = !canSetMailbox;
      const g = $('in-gmail');
      g.hidden = !intake.gmail;
      if (intake.gmail) g.textContent = intake.gmail.code ? t('in_gmail_code')(intake.gmail.code) : t('in_gmail_link');
    }
    // CVs that came without a job: move to a job or discard.
    const un = $('in-unassigned'); un.textContent = '';
    const list = intake.items.filter(i => !i.job_id);
    if (!list.length) return;
    un.appendChild(el('b', '', t('in_unassigned')(list.length)));
    const wrap = el('div', 'in-list');
    for (const it of list) {
      const row = el('div', 'in-row');
      const who = el('span', 'grow', t('in_row')(it.from_name || it.from_email || '—', it.file_name, fmtDate(it.received_at)));
      const seal = rxSeal(it.return_kind, it.previous); if (seal) who.appendChild(seal);
      row.appendChild(who);
      const sel = el('select');
      sel.appendChild(Object.assign(el('option', '', t('in_move')), { value: '' }));
      jobs.filter(j => j.status === 'open').forEach(j => sel.appendChild(Object.assign(el('option', '', j.title), { value: j.id })));
      sel.addEventListener('change', async () => {
        if (!sel.value) return;
        try { await api('POST', '/api/intake/assign', { ids: [it.id], job_id: sel.value }); await loadIntake(); }
        catch (err) { if (err.status === 401) return gate(); showMsg($('j-mb-msg'), 'err', err.message); }
      });
      const del = el('button', 'btn btn-ghost btn-sm', t('in_discard')); del.type = 'button';
      del.addEventListener('click', () => askConfirm({ title: t('in_discard_title'), text: t('in_discard_text'), ok: t('in_discard'), danger: true,
        action: async () => { await api('POST', '/api/intake/remove', { ids: [it.id], reason: 'discarded' }); await loadIntake(); } }));
      row.append(sel, del);
      wrap.appendChild(row);
    }
    un.appendChild(wrap);
  }
  function renderIntakeBox() {
    const list = currentJob ? intakeFor(currentJob.id) : [];
    $('in-job').hidden = !list.length;
    if (list.length) {
      const back = list.filter(i => i.return_kind).length;
      $('in-job-text').textContent = t('in_box')(list.length) + (back ? ' · ' + rx().back(back) : '');
      $('in-job-add').textContent = t('in_add')(list.length);
    }
  }
  // Download the received files and add them like uploaded ones (read and anonymized here).
  async function addIntakeCvs() {
    if (!currentJob) return;
    const list = intakeFor(currentJob.id);
    const btn = $('in-job-add'); btn.disabled = true; btn.textContent = t('in_adding');
    const files = []; let gone = 0;
    for (const it of list) {
      try {
        const res = await fetch(TRIAL.API + '/api/intake/file?id=' + encodeURIComponent(it.id), { headers: { Authorization: 'Bearer ' + getSession() } });
        if (res.status === 401) return gate();
        if (!res.ok) { gone++; continue; }
        const f = new File([await res.blob()], it.file_name, { type: res.headers.get('content-type') || '' });
        f.intakeId = it.id;
        files.push(f);
      } catch (e) { gone++; }
    }
    btn.disabled = false;
    if (gone) showMsg($('run-msg'), 'info', t('in_gone'));
    await addFiles(files);
    renderIntakeBox();
  }
  // ── CVs without a job, offered when a job is created or reopened (FEATURE_INTAKE_SUGGEST; since 17 Dec 2026) ──
  // The recruiter picks which go to the job; they then appear in the "received for this job" box and are compared
  // in the usual batches. Off (404), no permission or a plan without CVs by e-mail: nothing shows.
  let svFor = null, svItems = [];
  async function offerUnassigned(jobId) {
    $('sv').hidden = true; svFor = null;
    if (me && me.perms && me.perms.intake === false) return;
    if (me && me.plan_limits && me.plan_limits.features && me.plan_limits.features.intake === false) return;
    let r;
    try { r = await api('GET', '/api/intake/unassigned'); } catch (err) { if (err.status === 401) return gate(); return; }
    if (!r.count || !currentJob || currentJob.id !== jobId) return;
    svFor = jobId; svItems = r.items || [];
    $('sv-text').textContent = t('sv_text')(r.count, r.days);
    $('sv-list').hidden = true; $('sv-list').textContent = '';
    $('sv').hidden = false;
  }
  function renderSvList() {
    const box = $('sv-list'); box.textContent = ''; box.hidden = false;
    const list = el('div', 'sv-items');
    svItems.forEach(it => {
      const lab = el('label', 'sv-item'); const cb = el('input'); cb.type = 'checkbox'; cb.value = it.id; cb.checked = true;
      lab.appendChild(cb);
      lab.appendChild(el('span', '', `${fmtDate(it.received_at)} · ${it.subject || t('sv_no_subject')} · ${it.file_name}`));
      list.appendChild(lab);
    });
    box.appendChild(list);
    const acts = el('div', 'sv-acts');
    const picked = () => [...list.querySelectorAll('input:checked')].map(x => x.value);
    const move = el('button', 'btn btn-primary btn-sm', t('sv_move')); move.type = 'button';
    move.addEventListener('click', () => svAssign(picked(), false, move));
    const cmp = el('button', 'btn btn-ghost btn-sm', t('sv_compare')); cmp.type = 'button';
    cmp.addEventListener('click', () => {
      const ids = picked(); if (!ids.length) return showMsg($('run-msg'), 'err', t('sv_need'));
      askConfirm({ title: t('sv_compare'), text: t('sv_cost')(ids.length, Math.ceil(ids.length / BATCH)), ok: t('sv_compare_ok'),
        action: () => svAssign(ids, true, cmp) });
    });
    acts.append(move, cmp, el('span', 'muted small', t('sv_note')));
    box.appendChild(acts);
  }
  async function svAssign(ids, compare, btn) {
    if (!ids.length) return showMsg($('run-msg'), 'err', t('sv_need'));
    if (!svFor) return;
    btn.disabled = true;
    try {
      await api('POST', '/api/intake/assign', { ids, job_id: svFor });
      $('sv').hidden = true; svFor = null;
      await loadIntake();
      if (compare) await addIntakeCvs();   // the files join this comparison; it runs only when the recruiter clicks Compare
      else showMsg($('run-msg'), 'ok', t('sv_moved')(ids.length));
    } catch (err) { if (err.status === 401) return gate(); showMsg($('run-msg'), 'err', err.message); }
    finally { btn.disabled = false; }
  }
  $('sv-review').addEventListener('click', () => ($('sv-list').hidden ? renderSvList() : ($('sv-list').hidden = true)));
  $('sv-close').addEventListener('click', () => { $('sv').hidden = true; svFor = null; });

  // After a comparison: the received files it read are deleted from the server.
  function intakeUsed(list) {
    const ids = list.filter(c => c.intakeId && c.status === 'ok').map(c => c.intakeId);
    if (!ids.length) return;
    api('POST', '/api/intake/remove', { ids, reason: 'used' }).then(() => loadIntake()).catch(() => {});
  }
  $('in-job-add').addEventListener('click', addIntakeCvs);
  $('in-copy').addEventListener('click', e => copyText(intake.address || '', e.currentTarget));
  $('in-rotate').addEventListener('click', () => askConfirm({ title: t('in_rotate_title'), text: t('in_rotate_text'), ok: t('in_rotate'),
    action: async () => { await api('POST', '/api/intake/rotate', {}); await loadIntake(); } }));
  window.addEventListener('focus', () => { if (me && !me.needs_consent && getSession()) loadIntake().catch(() => {}); });

  function renderJobs(fromIntake) {
    const list = $('j-list'); list.textContent = '';
    const open = jobs.filter(j => j.status === 'open'), closed = jobs.filter(j => j.status !== 'open');
    if (!jobs.length) list.appendChild(el('p', 'muted small', t('j_none')));
    for (const j of showClosed ? open.concat(closed) : open) {
      const box = el('div', 'j-item' + (j.status === 'open' ? '' : ' closed'));
      const top = el('div', 'j-top');
      const name = el('b', '', j.title);
      top.append(name, el('span', 'muted small', t('j_stats')(j.evaluations || 0, j.cvs || 0) + (j.status === 'open' ? '' : ' · ' + t('j_closed'))));
      const facts = jobFacts(j);
      if (facts) name.appendChild(el('span', 'muted small j-facts', facts));
      // CVs that came through the job's e-mail and are not in a comparison yet; who applied before, by kind.
      const waiting = intake.items.filter(i => i.job_id === j.id);
      if (waiting.length) {
        const R = rx(), parts = [R.toCompare(waiting.length)];
        for (const k of ['resend', 'other_job', 'came_back']) {
          const n = waiting.filter(i => i.return_kind === k).length;
          if (n) parts.push(R.kinds[k](n));
        }
        const badge = el('span', 'j-new-cvs', parts.join(' · '));
        badge.title = R.toCompareTip;
        top.appendChild(badge);
      }
      box.appendChild(top);
      if (j.address) box.appendChild(el('div', 'j-addr', j.address));
      else box.appendChild(el('div', 'muted small', t('j_no_addr')));
      // On the public job page: open jobs with an address, when the page exists and the person may edit jobs.
      if (pubPg && pubPg.slug && j.status === 'open' && j.address && (!me.perms || me.perms.jobs !== false)) {
        const lab = el('label', 'small j-pub'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!j.public;
        cb.addEventListener('change', async () => {
          cb.disabled = true;
          try { const r = await api('POST', '/api/jobs/public', { id: j.id, public: cb.checked }); j.public = r.public; }
          catch (err) { if (err.status === 401) return gate(); cb.checked = !cb.checked; showMsg($('j-mb-msg'), 'err', err.message); }
          finally { cb.disabled = false; }
        });
        lab.append(cb, el('span', '', t('pp_job'))); box.appendChild(lab);
      }
      box.appendChild(el('div', 'muted small', t('j_by')(j.created_by_name || '—', fmtDate(j.created_at))));
      const acts = el('div', 'j-acts');
      if (feat('board')) {
        const bd = el('button', 'btn btn-ghost btn-sm', t('bd_open')); bd.type = 'button';
        bd.addEventListener('click', () => openBoard(j));
        acts.appendChild(bd);
      }
      if (j.status === 'open') {
        const cmp = el('button', 'btn btn-primary btn-sm', t('j_compare')); cmp.type = 'button';
        cmp.addEventListener('click', () => useJob(j.id, cmp));
        acts.appendChild(cmp);
        if (j.address) {
          const ad = el('button', 'btn btn-ghost btn-sm', t('j_copy_ad')); ad.type = 'button';
          ad.addEventListener('click', () => copyText(t('j_ad')(j.title, j.address), ad));
          acts.appendChild(ad);
        }
      }
      const ed = el('button', 'btn btn-ghost btn-sm', t('j_edit')); ed.type = 'button';
      ed.addEventListener('click', () => openJobForm(j));
      const st = el('button', 'btn btn-ghost btn-sm', j.status === 'open' ? t('j_close') : t('j_reopen')); st.type = 'button';
      st.addEventListener('click', () => j.status === 'open'
        ? askConfirm({ title: t('j_close_title'), text: t('j_close_text'), ok: t('j_close'),
          check: feat('board') ? t('jc_filled') : null, checked: false, check2: ivOn() ? t('jc_iv') : null,
          action: (_, notify, notifyIv) => setJobStatus(j, 'closed', notify, notifyIv) })
        : setJobStatus(j, 'open'));
      if (!me.perms || me.perms.jobs !== false) acts.append(ed, st);
      if (me.perms && me.perms.compare === false) acts.querySelectorAll('.btn-primary').forEach(x => x.remove());
      box.appendChild(acts);
      list.appendChild(box);
    }
    const cb = $('j-closed');
    cb.hidden = !closed.length;
    cb.textContent = showClosed ? t('j_hide_closed') : t('j_show_closed')(closed.length);
    // Company recruiting e-mail: managers edit it, the others see it.
    $('j-mb-in').hidden = $('j-mb-save').hidden = !canSetMailbox;
    if (canSetMailbox && document.activeElement !== $('j-mb-in')) $('j-mb-in').value = jobsMailbox || '';
    $('j-mb-text').textContent = canSetMailbox ? '' : (jobsMailbox ? t('j_mb_is')(jobsMailbox) : t('j_mb_none'));
    renderJobAddrPreview();
    renderJobPick();
  }

  function renderJobAddrPreview() {
    const slug = slugify($('j-slug').value) || (editingJob && editingJob !== 'new' ? editingJob.slug : (slugify($('j-title').value) ? slugBase($('j-title').value) + '-…' : ''));
    const a = addrFor(slug);
    $('j-addr-prev').textContent = a ? t('j_addr_prev')(a) : '';
  }

  async function openJobForm(j) {
    editingJob = j || 'new';
    $('j-msg').hidden = true; $('j-form').hidden = false;
    fillJobMore(j);
    if (j) {
      $('j-title').value = j.title; $('j-slug').value = j.slug; $('j-desc').value = '';
      renderApForm(null); renderNtForm(null, true);
      try { const r = await api('GET', '/api/jobs/get?id=' + encodeURIComponent(j.id)); $('j-desc').value = r.job.job_text; renderApForm(r.job.approval); } catch (err) { showMsg($('j-msg'), 'err', err.message); }
      if (feat('board')) api('GET', '/api/jobs/notices?id=' + encodeURIComponent(j.id)).then(r => { if (editingJob && editingJob.id === j.id) renderNtForm(r); }).catch(() => { if (editingJob && editingJob.id === j.id) renderNtForm(null); });
      renderIvForm(null, true);
      if (ivOn()) api('GET', '/api/jobs/interviews?id=' + encodeURIComponent(j.id)).then(r => { if (editingJob && editingJob.id === j.id) renderIvForm(r); }).catch(() => { if (editingJob && editingJob.id === j.id) renderIvForm(null); });
    } else {
      renderApForm(null); renderNtForm(null); renderIvForm(null);
      $('j-title').value = ''; $('j-slug').value = '';
      $('j-desc').value = $('job').value.trim();   // the description already typed in the comparison, if any
    }
    moveJx('j-desc');
    renderJobAddrPreview();
    $('j-title').focus();
  }
  function closeJobForm() { editingJob = null; $('j-form').hidden = true; moveJx('job'); }

  async function saveJob() {
    const title = $('j-title').value.trim(), job_text = $('j-desc').value.trim(), slug = slugify($('j-slug').value);
    if (title.length < 3 || job_text.length < 50) return showMsg($('j-msg'), 'err', t('j_need'));
    const btn = $('j-save'); btn.disabled = true;
    let created = null;
    try {
      let pick = null;
      if (editingJob === 'new') {
        const body = { title, job_text };
        if (slug) body.slug = slug;
        for (const [k, v] of Object.entries(jobMoreValues())) if (v) body[k] = v;
        const createdJob = (await api('POST', '/api/jobs', body)).job;
        created = createdJob.id;
        pick = createdJob.id;
        editingJob = createdJob;   // saved: a retry after an approval error must not create it twice
      } else {
        const body = { id: editingJob.id, title, job_text, ...jobMoreValues() };
        if (slug && slug !== editingJob.slug) body.slug = slug;
        await api('POST', '/api/jobs/update', body);
        if (currentJob && currentJob.id === editingJob.id) pick = editingJob.id;
      }
      await saveApForm(editingJob.id);
      await saveNtForm(editingJob.id);
      await saveIvForm(editingJob.id);
      closeJobForm();
      await loadJobs();
      // The new comparison follows the job just saved, unless a round is half-way.
      if (pick && !pending && !cvs.length) await useJob(pick, null, false);
      if (created && currentJob && currentJob.id === created) offerUnassigned(created);
    } catch (err) { if (err.status === 401) return gate(); showMsg($('j-msg'), 'err', err.message); }
    finally { btn.disabled = false; }
  }

  async function setJobStatus(j, status, notify, notifyIv) {
    try {
      const body = { id: j.id, status };
      if (notify) body.notify_screening = true;
      if (notifyIv) body.notify_interviews = true;
      const r = await api('POST', '/api/jobs/status', body);
      if (r.notified) showMsg($('j-mb-msg'), 'ok', t('jc_notified')(r.notified));
      if (r.interviews_canceled) showMsg($('j-mb-msg'), 'ok', [r.notified ? t('jc_notified')(r.notified) : '', t('jc_iv_done')(r.interviews_canceled)].filter(Boolean).join(' '));
      if (status === 'closed' && currentJob && currentJob.id === j.id) {
        setCurrentJob(null); $('job').value = ''; $('job').dispatchEvent(new Event('input')); criteria = []; renderCriteria();
      }
      await loadJobs();
      if (status === 'open' && currentJob && currentJob.id === j.id) offerUnassigned(j.id);   // reopened job in use
    } catch (err) { if (err.status === 401) return gate(); showMsg($('j-mb-msg'), 'err', err.message); }
  }

  // Fill the new comparison with the job's description and criteria.
  async function useJob(id, btn, scroll = true) {
    if (btn) btn.disabled = true;
    try {
      const r = await api('GET', '/api/jobs/get?id=' + encodeURIComponent(id));
      pending = null; cvs = []; renderCvs();
      $('job').value = r.job.job_text; $('job').dispatchEvent(new Event('input'));
      criteria = (r.job.criteria || []).map(k => ({ name: k.name, required: !!k.required, weight: k.weight || 1 }));
      renderCriteria();
      jx = null; renderJx();
      setCurrentJob({ id: r.job.id, title: r.job.title, criteria: r.job.criteria && r.job.criteria.length ? r.job.criteria : null });
      if (scroll) $('new').scrollIntoView({ behavior: 'smooth' });
    } catch (err) { if (err.status === 401) return gate(); showMsg($('j-mb-msg'), 'err', err.message); }
    finally { if (btn) btn.disabled = false; }
  }

  // The new comparison is for a saved job (its description shown as a summary) or for no job (description typed here).
  function setCurrentJob(j) {
    currentJob = j;
    $('job-field').hidden = !!j;
    $('j-sum').hidden = !j;
    const lines = $('job').value.trim().split('\n').filter(l => l.trim());
    $('j-sum-text').textContent = j ? lines.slice(0, 4).join('\n') + (lines.length > 4 ? '\n…' : '') : '';
    renderJobPick();
    renderIntakeBox();
  }
  function renderJobPick() {
    const sel = $('j-pick'); sel.textContent = '';
    sel.appendChild(Object.assign(el('option', '', t('j_pick_none')), { value: '' }));
    const open = jobs.filter(j => j.status === 'open');
    for (const j of open) sel.appendChild(Object.assign(el('option', '', j.title), { value: j.id }));
    if (currentJob && !open.some(j => j.id === currentJob.id)) sel.appendChild(Object.assign(el('option', '', currentJob.title), { value: currentJob.id }));
    sel.value = currentJob ? currentJob.id : '';
    $('j-pick-field').hidden = !open.length && !currentJob;
  }

  $('j-new').addEventListener('click', () => openJobForm(null));
  $('j-cancel').addEventListener('click', closeJobForm);
  $('j-save').addEventListener('click', saveJob);
  $('j-title').addEventListener('input', renderJobAddrPreview);
  $('j-slug').addEventListener('input', renderJobAddrPreview);
  $('j-closed').addEventListener('click', () => { showClosed = !showClosed; renderJobs(); });
  $('j-pick').addEventListener('change', e => {
    const id = e.target.value;
    if (id) return useJob(id, e.target, false);
    pending = null; setCurrentJob(null);
    $('job').value = ''; $('job').dispatchEvent(new Event('input'));
    criteria = []; renderCriteria(); $('job').focus();
  });
  $('j-sum-edit').addEventListener('click', () => { const j = jobs.find(x => currentJob && x.id === currentJob.id); if (j) { $('jobs').scrollIntoView({ behavior: 'smooth' }); openJobForm(j); } });
  $('j-mb-save').addEventListener('click', async () => {
    const btn = $('j-mb-save'); btn.disabled = true;
    try {
      const r = await api('POST', '/api/settings/intake', { mailbox: $('j-mb-in').value.trim() });
      jobsMailbox = r.mailbox; showMsg($('j-mb-msg'), 'ok', t('j_mb_saved'));
      await loadJobs();
    } catch (err) { if (err.status === 401) return gate(); showMsg($('j-mb-msg'), 'err', err.message); }
    finally { btn.disabled = false; }
  });

  async function loadHistory() {
    const h = await api('GET', '/api/evaluations');
    past = h.evaluations || []; usage = h.usage || null;
  }

  // The help chat (support.js) shows its button from /api/me ("support"); null when signed out.
  const announceMe = signedIn => document.dispatchEvent(new CustomEvent('mre:me', { detail: signedIn ? me : null }));

  function showApp() {
    $('loading').hidden = true; $('gate').hidden = true; $('consent').hidden = true; $('app').hidden = false; $('signout').hidden = false;
    rerender();
    announceMe(true);
  }

  async function start() {
    const q = new URLSearchParams(location.search);
    if (q.has('billing')) {
      billingFlag = q.get('billing') === 'success' ? 'success' : 'cancel';
      q.delete('billing');
      window.history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    }
    const dm = location.hash.match(/delete=([A-Za-z0-9_-]{20,100})/);
    if (dm) { window.history.replaceState(null, '', location.pathname + location.search); return confirmDeletion(dm[1]); }
    const m = location.hash.match(/token=([A-Za-z0-9_-]{20,100})/);
    if (m) {
      window.history.replaceState(null, '', location.pathname + location.search);
      try { const r = await api('POST', '/api/verify', { token: m[1] }); setSession(r.session, r.expires_in); }
      catch (err) { return gate(err.message); }
    }
    if (!getSession()) return gate();
    try {
      me = await api('GET', '/api/me');
      if (me.lang && !new URLSearchParams(location.search).get('lang')) { try { if (!localStorage.getItem(TRIAL.LANG_KEY)) { LANG = me.lang; applyTexts(); } } catch (e) {} }
      if (me.deletion) return showDeletionScheduled();
      if (me.needs_consent) {
        $('loading').hidden = true; $('consent').hidden = false; $('signout').hidden = false;
        return;
      }
      await loadHistory();
      if (isManager()) await loadTeam();
    } catch (err) { return gate(err.status === 401 ? undefined : err.message); }
    showApp();
    loadJobs().catch(() => {});
    loadReferral();
    renderBonus();
    loadInsights();
    loadAgenda();
    loadToday();
    loadWebhooks();
    if (billingFlag === 'success') afterCheckout();
  }

  // What each person does (informative): on first sign-in and in "Your role in hiring".
  $('c-wrole').addEventListener('change', () => { $('c-title-f').hidden = $('c-wrole').value !== 'other'; });
  $('a-wrole').addEventListener('change', () => { $('a-title').hidden = $('a-wrole').value !== 'other'; });
  function renderWorkRole() {
    $('a-wrole').value = me.work_role || '';
    $('a-title').hidden = me.work_role !== 'other'; $('a-title').value = me.work_role === 'other' ? (me.job_title || '') : '';
  }
  $('a-wrole-save').addEventListener('click', async () => {
    const btn = $('a-wrole-save'); btn.disabled = true;
    try {
      const v = $('a-wrole').value || null;
      await api('POST', '/api/me/work-role', { work_role: v, job_title: v === 'other' ? $('a-title').value.trim() : null });
      me.work_role = v; if (v === 'other') me.job_title = $('a-title').value.trim();
      showMsg($('a-wrole-msg'), 'ok', t('acc_wrole_ok'));
    } catch (err) { if (err.status === 401) return gate(); showMsg($('a-wrole-msg'), 'err', err.message); }
    finally { btn.disabled = false; }
  });

  // Invited people accept the terms on their first sign-in.
  $('c-terms').addEventListener('change', () => { $('c-btn').disabled = !$('c-terms').checked; });
  $('c-btn').addEventListener('click', async () => {
    $('c-btn').disabled = true; $('c-msg').hidden = true;
    try {
      await api('POST', '/api/consent', { accept: true, marketing: $('c-mk').checked, work_role: $('c-wrole').value || null,
        job_title: $('c-wrole').value === 'other' ? $('c-title').value.trim() : null });
      me = await api('GET', '/api/me');
      me.needs_consent = false;
      await loadHistory();
      if (isManager()) await loadTeam();
      showApp();
      loadJobs().catch(() => {});
      loadReferral();
      renderBonus();
    } catch (err) { showMsg($('c-msg'), 'err', err.message); $('c-btn').disabled = false; }
  });

  // ── Generic confirmation dialog ──────────────────────────────────────────
  function askConfirm({ title, text, ok, danger, typed, typedLabel, reason, check, checked, check2, action }) {
    const d = $('cf-dlg'), okb = $('cf-ok'), w = $('cf-word'), msg = $('cf-msg');
    $('cf-title').textContent = title; $('cf-text').textContent = text || '';
    $('cf-title').className = danger ? '' : 'neutral';
    okb.textContent = ok || t('cf_confirm'); okb.className = 'btn btn-sm ' + (danger ? 'btn-danger-solid' : 'btn-primary');
    msg.hidden = true; w.value = '';
    $('cf-typed').hidden = !typed;
    $('cf-reason-f').hidden = !reason; $('cf-reason').value = '';
    $('cf-check-f').hidden = !check; $('cf-check').checked = !!checked; $('cf-check-l').textContent = check || '';
    $('cf-check2-f').hidden = !check2; $('cf-check2').checked = false; $('cf-check2-l').textContent = check2 || '';
    if (typed) { $('cf-word-label').textContent = typedLabel || t('del_type')(typed); w.placeholder = typed; }
    const ready = () => { okb.disabled = !!typed && w.value.trim().toLowerCase() !== typed.toLowerCase(); };
    w.oninput = ready; ready();
    okb.onclick = async () => {
      okb.disabled = true;
      try { await action($('cf-reason').value.trim(), !!check && $('cf-check').checked, !!check2 && $('cf-check2').checked); d.close(); }
      catch (err) { if (err.status === 401) { d.close(); return gate(); } showMsg(msg, 'err', err.message); ready(); }
    };
    $('cf-cancel').onclick = () => d.close();
    d.showModal();
    (typed ? w : $('cf-cancel')).focus();
  }

  // ── Team (account holder and administrators) ─────────────────────────────
  async function loadTeam() { const r = await api('GET', '/api/team'); team = r.members || []; }
  async function refreshTeam(okText) {
    await loadTeam(); me = await api('GET', '/api/me');
    renderMe(); renderTeam();
    if (okText) showMsg($('team-msg'), 'ok', okText);
  }
  const post = (path, body) => api('POST', path, body);

  function renderTeam() {
    if (!isManager()) return;
    const pend = $('team-pending');
    pend.hidden = !me.team_pending; if (me.team_pending) pend.textContent = t('team_pending')(me.team_pending);
    const box = $('members'); box.textContent = '';
    team.forEach(u => {
      const row = el('div', 'member');
      const who = el('div', 'who');
      who.appendChild(el('b', '', u.name + (u.me ? ` (${t('role_you')})` : '')));
      who.appendChild(el('span', 'muted small', u.email));
      const fn = u.work_role === 'other' ? u.job_title : u.work_role ? t('wr_' + u.work_role) : '';
      if (fn) who.appendChild(el('span', 'muted small', fn));
      const tags = el('div', 'tags');
      tags.appendChild(el('span', 'tg', roleName(u.role)));
      tags.appendChild(el('span', 'tg ' + (u.status === 'active' ? 'ok' : ['locked', 'blocked'].includes(u.status) ? 'bad' : 'warn'), t('st_' + u.status) || u.status));
      if (u.role === 'member' && u.perms) {
        const off = Object.keys(u.perms).filter(k => k !== 'team_view' && !u.perms[k]);
        if (off.length) tags.appendChild(el('span', 'tg warn', t('perm_without') + ' ' + off.map(k => t('perm_' + k)).join(', ')));
        if (u.perms.team_view) tags.appendChild(el('span', 'tg', t('perm_team_view')));
      }
      tags.appendChild(el('span', 'muted small', u.last_login_at ? t('t_last')(fmtDate(u.last_login_at)) : t('t_never')));
      tags.appendChild(el('span', 'muted small', '· ' + t('t_evals')(u.evaluations)));
      who.appendChild(tags);
      row.appendChild(who);
      const acts = el('div', 'acts');
      const b = (label, cls, fn) => { const x = el('button', 'btn btn-sm ' + cls, label); x.type = 'button'; x.addEventListener('click', fn); acts.appendChild(x); };
      const done = key => () => refreshTeam(t(key));
      if (u.status === 'pending_team') {
        b(t('b_approve'), 'btn-primary', () => post('/api/team/approve', { user_id: u.id }).then(done('ok_approved')).catch(e => showMsg($('team-msg'), 'err', e.message)));
        b(t('b_reject'), 'btn-danger', () => askConfirm({ title: t('cf_reject_title')(u.name), text: t('cf_reject_text'), ok: t('b_reject'), danger: true,
          action: () => post('/api/team/reject', { user_id: u.id }).then(done('ok_rejected')) }));
      } else if (u.can_manage) {
        if (u.status === 'pending_email') b(t('b_resend'), 'btn-ghost', () => post('/api/team/resend', { user_id: u.id }).then(done('ok_resent')).catch(e => showMsg($('team-msg'), 'err', e.message)));
        if (me.role === 'owner') {
          const to = u.role === 'admin' ? 'member' : 'admin';
          b(t(to === 'admin' ? 'b_make_admin' : 'b_make_member'), 'btn-ghost', () => askConfirm({ title: t('cf_role_title')(u.name), text: t(to === 'admin' ? 'cf_role_admin' : 'cf_role_member'),
            action: () => post('/api/team/role', { user_id: u.id, role: to }).then(done('ok_role')) }));
          if (u.status === 'active') b(t('b_transfer'), 'btn-ghost', () => askConfirm({ title: t('cf_transfer_title')(u.name), text: t('cf_transfer_text'), danger: true,
            ok: t('b_transfer'), typed: u.email, typedLabel: t('cf_type_email'),
            action: () => post('/api/team/transfer', { user_id: u.id, confirm_email: u.email }).then(done('ok_transferred')) }));
        }
        if (u.can_set_perms) b(t('b_perms'), 'btn-ghost', () => openPerms(u));
        if (u.can_set_status) {
          const st = (to, title, text, okKey, danger) => b(t(okKey), danger ? 'btn-danger' : 'btn-ghost', () => askConfirm({
            title: t(title)(u.name), text: t(text), ok: t(okKey), danger, reason: to !== 'active',
            action: reason => post('/api/team/status', { user_id: u.id, status: to, reason }).then(done(to === 'active' ? 'ok_reactivated' : to === 'paused' ? 'ok_paused' : 'ok_locked')) }));
          if (u.status === 'active') { st('paused', 'cf_pause_title', 'cf_pause_text', 'b_pause'); st('locked', 'cf_lock_title', 'cf_lock_text', 'b_lock', true); }
          else if (u.status === 'paused') { st('active', 'cf_unlock_title', 'cf_unlock_text', 'b_reactivate'); st('locked', 'cf_lock_title', 'cf_lock_text', 'b_lock', true); }
          else if (u.status === 'locked') st('active', 'cf_unlock_title', 'cf_unlock_text', 'b_unlock');
        }
        b(u.status === 'pending_email' ? t('b_cancel_invite') : t('b_remove'), 'btn-danger', () => askConfirm({ title: t('cf_remove_title')(u.name), text: t('cf_remove_text'),
          ok: t('b_remove'), danger: true, action: () => post('/api/team/remove', { user_id: u.id }).then(done('ok_removed')) }));
      }
      row.appendChild(acts);
      box.appendChild(row);
    });
    // Invite form
    $('invite').hidden = !me.can_invite; $('invite-hint').hidden = !me.can_invite;
    $('invite-off').hidden = !!me.can_invite; $('invite-off').textContent = t('t_no_invite');
    if (me.can_invite) $('invite-hint').textContent = t('t_invite_hint')(me.invite_domain);
    $('i-role').querySelector('option[value="admin"]').hidden = me.role !== 'owner';
    if (me.role !== 'owner') $('i-role').value = 'member';
  }

  // Permissions of one recruiter (managers always have everything).
  function openPerms(u) {
    const d = $('pm-dlg'), list = $('pm-list'), msg = $('pm-msg');
    $('pm-title').textContent = t('perms_title')(u.name); $('pm-title').className = 'neutral'; msg.hidden = true; list.textContent = '';
    const boxes = {};
    for (const k of Object.keys(u.perms)) {
      const row = el('label', 'pm-row');
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!u.perms[k]; boxes[k] = cb;
      const txt = el('span'); txt.appendChild(el('b', '', t('perm_' + k))); txt.appendChild(el('span', 'muted small', t('perm_' + k + '_d')));
      row.append(cb, txt); list.appendChild(row);
    }
    $('pm-ok').disabled = false;
    $('pm-ok').onclick = async () => {
      $('pm-ok').disabled = true;
      try {
        await post('/api/team/permissions', { user_id: u.id, perms: Object.fromEntries(Object.entries(boxes).map(([k, cb]) => [k, cb.checked])) });
        d.close(); await refreshTeam(t('ok_perms'));
      } catch (err) { if (err.status === 401) { d.close(); return gate(); } showMsg(msg, 'err', err.message); $('pm-ok').disabled = false; }
    };
    $('pm-cancel').onclick = () => d.close();
    d.showModal();
  }

  $('invite').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('team-msg'); msg.hidden = true;
    const name = $('i-name').value.trim(), email = $('i-email').value.trim().toLowerCase();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showMsg(msg, 'err', t('err').invalid_input);
    if (me.invite_domain && email.split('@')[1] !== me.invite_domain) return showMsg(msg, 'err', t('err').invite_domain);
    $('i-btn').disabled = true;
    try {
      await post('/api/team/invite', { name, email, role: $('i-role').value, lang: LANG });
      $('i-name').value = ''; $('i-email').value = '';
      await refreshTeam(t('t_invite_ok')(email));
    } catch (err) { if (err.status === 401) return gate(); showMsg(msg, 'err', err.message); }
    finally { $('i-btn').disabled = false; }
  });

  // ── Audit log (account holder and administrators) ────────────────────────
  const actName = a => (a.actor_role === 'ts_admin' ? t('act').admin + ' · ' : '') + (t('act')[a.action] || (a.action.startsWith('admin.') ? t('act').admin : a.action));
  function auditDetail(a) {
    const d = a.detail || {};
    return [d.job_title, d.name && d.email ? `${d.name} · ${d.email}` : d.email || d.to_email, d.cv_count ? t('h_cvs')(d.cv_count) : '',
      d.from && d.to && typeof d.to === 'string' ? `${roleName(d.from)} → ${roleName(d.to)}` : '', d.role && !d.from ? roleName(d.role) : '']
      .filter(Boolean).join(' · ');
  }
  // Deleting the whole company: e-mail confirmation, then 7 days blocked before it is deleted (account holder can cancel).
  const DEL_UI = {
    pt: {
      steps: 'Para proteger a sua empresa, a exclusão tem duas etapas: enviamos um link de confirmação para o seu e-mail e, depois de confirmar, a conta fica bloqueada por 7 dias antes de ser apagada. Até lá, você pode cancelar.',
      export: 'Antes, baixe o que quiser guardar: Exportar CSV na Auditoria e Baixar para Excel (CSV) em cada comparação',
      paid: 'Plano pago ativo? Cancele antes em Plano e cobrança › Gerenciar assinatura',
      ok: 'Enviar link de confirmação',
      sent: (e, h, d) => `Enviamos um link para ${e}. Abra o e-mail e confirme em até ${h} horas. Depois da confirmação, a conta fica bloqueada e é excluída ${d} dias depois.`,
      err: { subscription_active: 'Seu plano pago renova sozinho. Cancele antes em Plano e cobrança › Gerenciar assinatura e depois exclua a conta da empresa.', deletion_scheduled: 'A exclusão desta conta já está agendada.' },
      confirmed_title: 'Exclusão agendada',
      confirmed: (org, d) => `A conta da ${org} será excluída em ${d}. Até lá, ela fica bloqueada para todos. Para desistir, o titular entra no app e clica em Cancelar exclusão.`,
      bad_link: 'Este link não vale mais. Peça a exclusão de novo no app.',
      open_app: 'Abrir o app',
      pending_title: 'Exclusão da conta agendada',
      pending: (d, owner) => `A conta da sua empresa será excluída em ${d}, com pessoas, comparações, vagas e auditoria. Até lá, o app fica bloqueado. ` + (owner ? 'Se mudou de ideia, cancele abaixo.' : 'Só o titular pode cancelar.'),
      cancel: 'Cancelar exclusão', canceled: 'Exclusão cancelada. O app voltou a funcionar.',
      act: { 'account.delete_requested': 'Pediu a exclusão da empresa (link por e-mail)', 'account.delete_scheduled': 'Confirmou a exclusão da empresa (em 7 dias)', 'account.delete_canceled': 'Cancelou a exclusão da empresa' },
    },
    en: {
      steps: 'To protect your company, deletion has two steps: we e-mail you a confirmation link and, once you confirm, the account is blocked for 7 days before it is deleted. Until then you can cancel.',
      export: 'First, download what you want to keep: Export CSV in the audit log and Download for Excel (CSV) in each comparison',
      paid: 'Paid plan active? Cancel it first in Plan and billing › Manage subscription',
      ok: 'Send confirmation link',
      sent: (e, h, d) => `We sent a link to ${e}. Open the e-mail and confirm within ${h} hours. After you confirm, the account is blocked and deleted ${d} days later.`,
      err: { subscription_active: 'Your paid plan renews on its own. Cancel it first in Plan and billing › Manage subscription, then delete the company account.', deletion_scheduled: 'The deletion of this account is already scheduled.' },
      confirmed_title: 'Deletion scheduled',
      confirmed: (org, d) => `${org}'s account will be deleted on ${d}. Until then it is blocked for everyone. To change your mind, the account holder signs in and clicks Cancel deletion.`,
      bad_link: 'This link is not valid anymore. Ask for the deletion again in the app.',
      open_app: 'Open the app',
      pending_title: 'Account deletion scheduled',
      pending: (d, owner) => `Your company's account will be deleted on ${d}, with its people, comparisons, jobs and audit log. Until then the app is blocked. ` + (owner ? 'If you changed your mind, cancel below.' : 'Only the account holder can cancel.'),
      cancel: 'Cancel deletion', canceled: 'Deletion canceled. The app works again.',
      act: { 'account.delete_requested': 'Asked to delete the company (link by e-mail)', 'account.delete_scheduled': 'Confirmed the company deletion (in 7 days)', 'account.delete_canceled': 'Canceled the company deletion' },
    },
    es: {
      steps: 'Para proteger tu empresa, la eliminación tiene dos pasos: te enviamos un enlace de confirmación por correo y, después de confirmar, la cuenta queda bloqueada 7 días antes de eliminarse. Hasta entonces, puedes cancelar.',
      export: 'Antes, descarga lo que quieras guardar: Exportar CSV en la Auditoría y Descargar para Excel (CSV) en cada comparación',
      paid: '¿Plan de pago activo? Cancélalo antes en Plan y facturación › Gestionar suscripción',
      ok: 'Enviar enlace de confirmación',
      sent: (e, h, d) => `Enviamos un enlace a ${e}. Abre el correo y confirma en hasta ${h} horas. Después de confirmar, la cuenta queda bloqueada y se elimina ${d} días después.`,
      err: { subscription_active: 'Tu plan de pago se renueva solo. Cancélalo antes en Plan y facturación › Gestionar suscripción y después elimina la cuenta de la empresa.', deletion_scheduled: 'La eliminación de esta cuenta ya está programada.' },
      confirmed_title: 'Eliminación programada',
      confirmed: (org, d) => `La cuenta de ${org} se eliminará el ${d}. Hasta entonces, queda bloqueada para todos. Para cambiar de idea, el titular entra en la app y hace clic en Cancelar eliminación.`,
      bad_link: 'Este enlace ya no es válido. Pide la eliminación de nuevo en la app.',
      open_app: 'Abrir la app',
      pending_title: 'Eliminación de la cuenta programada',
      pending: (d, owner) => `La cuenta de tu empresa se eliminará el ${d}, con personas, comparaciones, vacantes y auditoría. Hasta entonces, la app queda bloqueada. ` + (owner ? 'Si cambiaste de idea, cancela abajo.' : 'Solo el titular puede cancelar.'),
      cancel: 'Cancelar eliminación', canceled: 'Eliminación cancelada. La app vuelve a funcionar.',
      act: { 'account.delete_requested': 'Pidió eliminar la empresa (enlace por correo)', 'account.delete_scheduled': 'Confirmó la eliminación de la empresa (en 7 días)', 'account.delete_canceled': 'Canceló la eliminación de la empresa' },
    },
  };
  try { ['pt', 'en', 'es'].forEach(l => Object.assign(T[l].act, DEL_UI[l].act)); } catch (e) {}
  const delDay = ms => new Date(ms).toLocaleDateString(LANG === 'pt' ? 'pt-BR' : LANG, { day: 'numeric', month: 'long', year: 'numeric' });
  function showDelPending(title, text, button, onClick) {
    ['loading', 'gate', 'consent', 'app'].forEach(id => { $(id).hidden = true; });
    $('del-pending').hidden = false;
    $('dp-title').textContent = title; $('dp-text').textContent = text; $('dp-msg').hidden = true;
    const b = $('dp-cancel'); b.hidden = !button; b.disabled = false;
    if (button) { b.textContent = button; b.onclick = onClick; }
  }
  // The link from the e-mail (#delete=…): schedules the deletion; no session needed.
  async function confirmDeletion(token) {
    const D = DEL_UI[LANG];
    try {
      const r = await api('POST', '/api/me/delete-confirm', { token });
      showDelPending(D.confirmed_title, D.confirmed(r.organization, delDay(r.delete_at)), D.open_app, () => location.reload());
    } catch (err) {
      showDelPending(D.confirmed_title, err.code === 'delete_link_invalid' ? D.bad_link : err.message, D.open_app, () => location.reload());
    }
  }
  // Signed in to a company whose deletion is scheduled: only this screen (and Cancel deletion for the account holder).
  function showDeletionScheduled() {
    const D = DEL_UI[LANG], d = me.deletion;
    $('signout').hidden = false;
    showDelPending(D.pending_title, D.pending(delDay(d.delete_at), d.can_cancel), d.can_cancel ? D.cancel : null, async () => {
      $('dp-cancel').disabled = true;
      try { await api('POST', '/api/me/delete-cancel', {}); showMsg($('dp-msg'), 'ok', D.canceled); setTimeout(() => location.reload(), 1200); }
      catch (err) { $('dp-cancel').disabled = false; showMsg($('dp-msg'), 'err', err.message); }
    });
  }

  const AUDIT_UI = {
    pt: { hide: 'Esconder auditoria', candidate: 'Candidato' },
    en: { hide: 'Hide audit log', candidate: 'Candidate' },
    es: { hide: 'Ocultar auditoría', candidate: 'Candidato' },
  };
  function renderAudit() {
    const box = $('audit-list'); box.textContent = '';
    if (!auditEvents.length) { box.appendChild(el('p', 'muted small', t('audit_none'))); return; }
    const tb = el('table', 'audit-t'), head = el('tr');
    const hdr = LANG === 'pt' ? ['Quando', 'Quem', 'Ação', 'Detalhes'] : LANG === 'es' ? ['Cuándo', 'Quién', 'Acción', 'Detalles'] : ['When', 'Who', 'Action', 'Details'];
    hdr.forEach(h => head.appendChild(el('th', '', h))); tb.appendChild(head);
    auditEvents.forEach(a => {
      const r = el('tr');
      r.appendChild(el('td', '', new Date(a.created_at).toLocaleString(LANG === 'pt' ? 'pt-BR' : LANG, { dateStyle: 'short', timeStyle: 'short' })));
      const who = el('td'); who.appendChild(el('div', '', a.actor_role === 'ts_admin' ? 'Tecnologia Santos' : a.actor_role === 'candidate' ? AUDIT_UI[LANG].candidate : (a.actor_name || '—')));
      if (a.actor_email && a.actor_role !== 'ts_admin') who.appendChild(el('div', 'muted', a.actor_email));
      r.appendChild(who);
      r.appendChild(el('td', '', actName(a)));
      r.appendChild(el('td', 'muted', auditDetail(a)));
      tb.appendChild(r);
    });
    box.appendChild(tb);
  }
  // "Ver auditoria" opens the list; the same button then hides it again ("Esconder auditoria").
  let auditOpen = false;
  function setAuditButton() {
    const b = $('audit-load');
    b.textContent = auditOpen ? AUDIT_UI[LANG].hide : t('b_audit_load');
    b.setAttribute('aria-expanded', auditOpen ? 'true' : 'false');
    $('audit-list').hidden = !auditOpen;
  }
  $('audit-load').setAttribute('aria-controls', 'audit-list');
  $('audit-load').addEventListener('click', async () => {
    if (auditOpen) { auditOpen = false; setAuditButton(); return; }
    $('audit-load').disabled = true;
    try { auditEvents = (await api('GET', '/api/audit')).events || []; auditOpen = true; renderAudit(); setAuditButton(); $('audit-csv').hidden = false; }
    catch (err) { if (err.status === 401) return gate(); showMsg($('team-msg'), 'err', err.message); }
    finally { $('audit-load').disabled = false; }
  });
  document.querySelectorAll('.langs button').forEach(b => b.addEventListener('click', () => setTimeout(setAuditButton, 0)));
  $('audit-csv').addEventListener('click', () => {
    const q = v => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';
    const rows = [['date', 'name', 'email', 'role', 'action', 'details'].map(q).join(',')].concat((auditEvents || []).map(a =>
      [new Date(a.created_at).toISOString(), a.actor_role === 'ts_admin' ? 'Tecnologia Santos' : a.actor_name, a.actor_role === 'ts_admin' ? '' : a.actor_email,
        a.actor_role === 'ts_admin' ? 'support' : roleName(a.actor_role), actName(a), auditDetail(a)].map(q).join(',')));
    const a = el('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = 'mre-ai-audit-' + new Date().toISOString().slice(0, 10) + '.csv'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  // ── Wiring ───────────────────────────────────────────────────────────────
  const drop = $('drop'), file = $('file');
  drop.addEventListener('click', () => file.click());
  drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
  file.addEventListener('change', () => { addFiles(file.files); file.value = ''; });
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => addFiles(e.dataTransfer.files));
  $('job').addEventListener('input', () => {
    $('job-count').textContent = `${$('job').value.length} / ${MAX_JOB}`;
    // A different job text starts a new comparison (the interrupted one keeps what it has).
    if (pending && $('job').value.trim() !== pending.job) { pending = null; renderCvs(); renderCriteria(); }
  });
  $('cr-suggest').addEventListener('click', suggestCriteria);
  $('add-cvs').addEventListener('click', addToJob);
  $('export-csv').addEventListener('click', exportCsv);
  $('sec-report-btn').addEventListener('click', () => { const b = $('sec-report'); b.hidden = !b.hidden; renderSecReport(current); if (!b.hidden) b.scrollIntoView({ behavior: 'smooth' }); });
  $('crit-report-btn').addEventListener('click',() => { const b = $('crit-report'); b.hidden = !b.hidden; renderCritReport(current); if (!b.hidden) b.scrollIntoView({ behavior: 'smooth' }); });
  $('ret-sel').addEventListener('change', async () => {
    const d = Number($('ret-sel').value); $('ret-msg').textContent = '';
    try { const r = await api('POST', '/api/settings/retention', { days: d }); me.retention_days = r.retention_days; $('ret-msg').textContent = t('ret_saved');
      await loadHistory(); renderHistory(); }
    catch (err) { if (err.status === 401) return gate(); $('ret-msg').textContent = err.message; renderRetention(); }
  });
  $('q-all-btn').addEventListener('click', addQuestionToAll);
  $('q-all-text').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addQuestionToAll(); } });
  $('round-new').addEventListener('click', newJob);
  $('cr-add').addEventListener('click', () => {
    if (criteria.length >= MAX_CRITERIA) return;
    criteria.push({ name: '', required: false, weight: 2 }); renderCriteria();
    const inputs = $('cr-list').querySelectorAll('input:not([type])'); if (inputs.length) inputs[inputs.length - 1].focus();
  });
  $('run').addEventListener('click', run);
  $('jx-btn').addEventListener('click', analyzeJob);
  $('print').addEventListener('click', () => window.print());
  // Printed rankings include the interview questions.
  window.addEventListener('beforeprint', () => document.querySelectorAll('details.iq, details.crit-why').forEach(d => { d.open = true; }));
  $('signout').addEventListener('click', async () => { try { await api('POST', '/api/logout'); } catch (e) {} setSession(null); location.href = '../'; });
  // Job description from a file (same readers as the CVs; not anonymized: a job post is not personal data)
  const jobFile = $('job-file');
  $('job-upload').addEventListener('click', () => jobFile.click());
  jobFile.addEventListener('change', async () => {
    const f = jobFile.files[0]; jobFile.value = '';
    if (!f) return;
    const src = $('job-src'), btn = $('job-upload');
    btn.disabled = true; src.className = ''; src.textContent = t('cv_reading');
    try {
      if (f.size > 15 * 1024 * 1024) throw new Error('too big');
      let txt = (await extractText(f)).replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      if (txt.length < 50) throw new Error('empty');
      const cut = txt.length > MAX_JOB;
      $('job').value = txt.slice(0, MAX_JOB);
      $('job').dispatchEvent(new Event('input'));
      src.textContent = t('job_from')(f.name) + (cut ? ' ' + t('job_cut') : '');
      if (cut) src.className = 'warn';
    } catch (e) { src.className = 'bad'; src.textContent = t('job_err'); }
    finally { btn.disabled = false; }
  });

  // Delete account: explicit dialog with checkbox + typed word
  const dlg = $('del-dlg'), dChk = $('del-chk'), dWord = $('del-word'), dOk = $('del-ok');
  const dReady = () => { dOk.disabled = !(dChk.checked && dWord.value.trim().toUpperCase() === (dWord.dataset.word || t('del_word'))); };
  dChk.addEventListener('change', dReady); dWord.addEventListener('input', dReady);
  $('del-cancel').addEventListener('click', () => dlg.close());
  let delScope = 'user';
  $('delete').addEventListener('click', () => {
    dChk.checked = false; dWord.value = ''; $('del-msg').hidden = true; dChk.disabled = false; dWord.disabled = false;
    const others = me.team_others || 0;
    const li = (id, txt) => { $(id).textContent = txt || ''; $(id).hidden = !txt; };
    const D = DEL_UI[LANG];
    if (me.role === 'owner' && others > 0) {
      delScope = 'organization';
      $('del-lead').textContent = t('del_owner_team')(others) + ' ' + D.steps;
      li('del-li1', t('del_o1')(others + 1)); li('del-li2', t('del_o2')); li('del-li3', D.export); li('del-li4', D.paid);
    } else if (me.role === 'owner') {
      delScope = 'organization';
      $('del-lead').textContent = D.steps;
      li('del-li1', t('del_li1')); li('del-li2', t('del_li2')(past.length)); li('del-li3', D.export); li('del-li4', D.paid);
    } else {
      delScope = 'user';
      $('del-lead').textContent = t('del_lead_member');
      li('del-li1', t('del_m1')); li('del-li2', t('del_m2')); li('del-li3', t('del_m3')); li('del-li4', '');
    }
    const word = delScope === 'organization' && others > 0 ? t('del_word_org') : t('del_word');
    dWord.dataset.word = word;
    $('del-word-label').textContent = t('del_type')(word);
    dWord.placeholder = word;
    dOk.textContent = delScope === 'organization' ? D.ok : t('del_ok');
    dReady();
    if (dlg.showModal) dlg.showModal(); else if (confirm(t('confirm_delete'))) dOk.click();
    $('del-cancel').focus();
  });
  dOk.addEventListener('click', async () => {
    dOk.disabled = true;
    if (delScope === 'organization') {
      // The whole company: a confirmation link goes by e-mail; nothing is deleted yet.
      try {
        const r = await api('DELETE', '/api/me', { scope: delScope });
        showMsg($('del-msg'), 'ok', DEL_UI[LANG].sent(r.email, r.link_hours || 24, r.days || 7));
        dChk.disabled = true; dWord.disabled = true;
      } catch (err) {
        showMsg($('del-msg'), 'err', DEL_UI[LANG].err[err.code] || err.message);
        dReady();
      }
      return;
    }
    try {
      await api('DELETE', '/api/me', { scope: delScope });
      try { Object.keys(sessionStorage).filter(k => k.startsWith('mre_trial_names_')).forEach(k => sessionStorage.removeItem(k)); } catch (e) {}
      if (dlg.open) dlg.close();
      setSession(null); gate(t('deleted')); $('gate-title').textContent = t('deleted'); $('gate-btn').hidden = true;
    } catch (err) { showMsg($('del-msg'), 'err', err.message); dReady(); }
  });

  $('billing-portal').addEventListener('click', e => goToStripe('/api/billing/portal', {}, e.currentTarget));

  setupLangButtons(rerender);
  applyTexts();
  start();

})();
