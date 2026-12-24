// MRE·AI landing: Google Ads sign-up measurement, only after the visitor accepts (LGPD).
// Nothing from Google loads before "Accept". One conversion is sent when the sign-up form is accepted by the API.
// No name, e-mail, company or CV data is passed to Google (keep "enhanced conversions" OFF in Google Ads).
// Loaded only by mre-ai/index.html, never by the app (mre-ai/app/).
'use strict';
(function () {
  var TAG = 'AW-18146558558';
  var SIGNUP = TAG + '/psccCPztg6kcEN6E-sxD';
  // Own key: accepting here allows Google Ads only, so it must not switch on the home page's Meta Pixel / GTM.
  var KEY = 'ts_ads_consent';
  var HOME_KEY = 'ts_cookie_consent'; // home page choice, which already covers Google and advertising

  var TXT = {
    pt: {
      text: 'Usamos cookies do Google Ads para saber quais anúncios trazem cadastros, e só se você permitir. Seu nome, seu e-mail e os currículos não são enviados ao Google.',
      yes: 'Aceitar', no: 'Recusar', more: 'Política de Privacidade', prefs: 'Preferências de cookies', label: 'Aviso de cookies'
    },
    en: {
      text: 'We use Google Ads cookies to learn which ads bring sign-ups, and only if you allow it. Your name, your e-mail and the CVs are not sent to Google.',
      yes: 'Accept', no: 'Reject', more: 'Privacy Policy', prefs: 'Cookie settings', label: 'Cookie notice'
    },
    es: {
      text: 'Usamos cookies de Google Ads para saber qué anuncios traen registros, y solo si usted lo permite. Su nombre, su correo y los CVs no se envían a Google.',
      yes: 'Aceptar', no: 'Rechazar', more: 'Política de Privacidad', prefs: 'Preferencias de cookies', label: 'Aviso de cookies'
    }
  };

  var loaded = false, signedUp = false, sent = false, bar = null, prefs = null;

  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function valid(v) { return v === 'accepted' || v === 'rejected' ? v : null; }
  function choice() { return valid(read(KEY)) || valid(read(HOME_KEY)); }
  function txt() { return TXT[(document.documentElement.lang || 'en').slice(0, 2).toLowerCase()] || TXT.en; }

  function load() {
    if (loaded) return;
    loaded = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', {
      ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'denied', analytics_storage: 'denied'
    });
    window.gtag('js', new Date());
    window.gtag('config', TAG, { allow_enhanced_conversions: false, allow_ad_personalization_signals: false });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + TAG;
    document.head.appendChild(s);
  }

  function send() {
    if (!signedUp || sent || !loaded) return;
    sent = true;
    window.gtag('event', 'conversion', { send_to: SIGNUP, value: 1.0, currency: 'BRL' });
  }

  // Called by signup.js after the API accepts the form.
  window.mreAdsSignup = function () { signedUp = true; send(); };

  function dropCookies() {
    var host = location.hostname.replace(/^www\./, '');
    document.cookie.split(';').forEach(function (c) {
      var n = c.split('=')[0].trim();
      if (n.indexOf('_gcl') !== 0) return;
      ['', '; domain=' + host, '; domain=.' + host].forEach(function (d) {
        document.cookie = n + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + d;
      });
    });
  }

  function choose(v) {
    try { localStorage.setItem(KEY, v); } catch (e) {}
    bar.hidden = true;
    if (v === 'accepted') { load(); send(); return; }
    dropCookies();
    if (loaded) location.reload(); // the tag cannot be unloaded from an open page
  }

  function el(tag, cls, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }

  function build() {
    bar = el('div', 'ck-bar');
    bar.hidden = true;
    bar.setAttribute('role', 'region');
    var p = el('p', '', bar);
    bar._text = el('span', '', p);
    p.appendChild(document.createTextNode(' '));
    bar._more = el('a', '', p);
    bar._more.href = '../privacy-policy.html';
    var b = el('div', 'ck-btns', bar);
    bar._no = el('button', 'ck-no', b);
    bar._yes = el('button', 'ck-yes', b);
    bar._no.type = bar._yes.type = 'button';
    bar._no.addEventListener('click', function () { choose('rejected'); });
    bar._yes.addEventListener('click', function () { choose('accepted'); });
    document.body.appendChild(bar);

    var f = document.querySelector('footer');
    if (f) {
      f.appendChild(document.createTextNode(' · '));
      prefs = el('button', 'ck-prefs', f);
      prefs.type = 'button';
      prefs.addEventListener('click', function () { bar.hidden = false; bar._no.focus(); });
    }
  }

  function render() {
    var t = txt();
    bar.setAttribute('aria-label', t.label);
    bar._text.textContent = t.text;
    bar._more.textContent = t.more;
    bar._no.textContent = t.no;
    bar._yes.textContent = t.yes;
    if (prefs) prefs.textContent = t.prefs;
  }

  build();
  render();
  new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  var c = choice();
  if (c === 'accepted') load();
  else if (!c) bar.hidden = false;
})();
