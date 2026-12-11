// ─── SANTOSBOT · video introduction of the AI avatar ─────────────────────────
// Shared by the home page widget (index.html) and the MRE·AI page (mre-ai/santosbot.js).
// Self-contained so it works with the MRE·AI page's CSP: no inline scripts, styles injected,
// addEventListener only. Videos live in /media (media-src 'self' on the MRE·AI page).
//
// Behaviour
// - When the chat opens for the first time on a page, a video bubble is added above the welcome text.
// - First visit (no "sb_intro_seen" in localStorage): it plays right away, with sound. The click that
//   opened the chat lets the browser start audio; if the browser refuses anyway, the poster stays with
//   the controls so the person presses play.
// - Later visits, or "reduce motion" set in the system: the bubble shows the poster and waits for play.
// - "Pular" hides the bubble; closing the chat pauses the video (SantosBotIntro.pause()).
// - Captions are burned in (pt/es: translation; en: the English speech). The aria-label carries the text.
// - Language switch after the chat opened (SantosBotIntro.setLang): texts follow the new language, and
//   the video is swapped to that language's file (restarted if it was playing) unless it already ended.
(function () {
  'use strict';

  const SEEN_KEY = 'sb_intro_seen';
  const BASE = '/media/santosbot-intro-';
  const POSTER = '/media/santosbot-intro-poster.jpg';

  const TXT = {
    en: {
      note: 'AI avatar · the conversation continues here by text',
      skip: 'Skip', label: 'Video: AI avatar introduction',
      transcript: "Hi! I'm Ronaldo's AI avatar, from Tecnologia Santos. We help companies with cloud, artificial intelligence and hiring talent. Tell me, what brings you here today?",
    },
    pt: {
      note: 'Avatar de IA · a conversa continua aqui por texto',
      skip: 'Pular', label: 'Vídeo: apresentação do avatar de IA',
      transcript: 'Olá! Sou o avatar de IA do Ronaldo, da Tecnologia Santos. Ajudamos empresas com cloud, inteligência artificial e contratação de talentos. Conte-me, o que traz você aqui hoje?',
    },
    es: {
      note: 'Avatar de IA · la conversación sigue aquí por texto',
      skip: 'Saltar', label: 'Video: presentación del avatar de IA',
      transcript: '¡Hola! Soy el avatar de IA de Ronaldo, de Tecnologia Santos. Ayudamos a empresas con cloud, inteligencia artificial y contratación de talento. Cuéntame, ¿qué te trae por aquí hoy?',
    },
  };

  const css = `
.sbi{align-self:stretch;background:#0f172a;border-radius:12px;overflow:hidden;border:1px solid #1e293b;flex-shrink:0}
.sbi video{display:block;width:100%;aspect-ratio:1/1;object-fit:cover;background:#0f172a}
.sbi-bar{display:flex;align-items:center;gap:8px;padding:7px 10px;color:#cbd5e1;font-size:12px;line-height:1.35}
.sbi-bar span{flex:1}
.sbi-skip{background:none;border:1px solid #475569;color:#e2e8f0;border-radius:6px;padding:3px 9px;font-size:12px;cursor:pointer;font-family:inherit}
.sbi-skip:hover{border-color:#94a3b8;color:#fff}`;

  let current = null, parts = null;

  function seen() { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch (e) { return false; } }
  function markSeen() { try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) { /* private mode */ } }

  function addStyles() {
    if (document.getElementById('sbi-style')) return;
    const s = document.createElement('style');
    s.id = 'sbi-style';
    s.textContent = css;
    document.head.appendChild(s);
  }

  // Must be called from the click that opens the chat (same call stack), so audio is allowed.
  function show(container, lang) {
    if (!container || current) return;
    const l = TXT[lang] ? lang : 'en';
    const t = TXT[l];
    addStyles();

    const box = document.createElement('div');
    box.className = 'sbi';
    const v = document.createElement('video');
    v.src = BASE + l + '.mp4';
    v.poster = POSTER;
    v.controls = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.preload = 'auto';
    v.setAttribute('aria-label', t.label + '. ' + t.transcript);
    v.title = t.transcript;

    const bar = document.createElement('div');
    bar.className = 'sbi-bar';
    const note = document.createElement('span');
    note.textContent = t.note;
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'sbi-skip';
    skip.textContent = t.skip;
    skip.addEventListener('click', () => { v.pause(); markSeen(); box.remove(); });
    bar.append(note, skip);
    box.append(v, bar);
    container.insertBefore(box, container.firstChild);
    current = v;
    parts = { box, note, skip, lang: l };

    // The widget scrolls to its newest message right after this call (the welcome text);
    // bring the video back into view on the next frame.
    const toTop = () => { container.scrollTop = 0; };
    requestAnimationFrame(toTop);
    v.addEventListener('loadedmetadata', toTop, { once: true });

    v.addEventListener('play', markSeen);
    // When it ends, show the welcome text below it.
    v.addEventListener('ended', () => { container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' }); });

    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!seen() && !reduce) {
      const p = v.play();
      if (p && p.catch) p.catch(() => { /* blocked: poster and controls stay for a manual play */ });
    }
  }

  function pause() { if (current && !current.paused) current.pause(); }

  function setLang(lang) {
    if (!current || !parts || !parts.box.isConnected) return;
    const l = TXT[lang] ? lang : 'en';
    if (l === parts.lang) return;
    const t = TXT[l];
    parts.note.textContent = t.note;
    parts.skip.textContent = t.skip;
    current.setAttribute('aria-label', t.label + '. ' + t.transcript);
    current.title = t.transcript;
    // Swap the video to the new language unless it already finished; if it was playing, restart it
    // in the new language (the language switch is a click, so the browser allows audio).
    if (!current.ended) {
      const wasPlaying = !current.paused;
      current.src = BASE + l + '.mp4';
      if (wasPlaying) { const p = current.play(); if (p && p.catch) p.catch(() => {}); }
    }
    parts.lang = l;
  }

  window.SantosBotIntro = { show, pause, setLang };
})();
