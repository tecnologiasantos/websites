// MRE·AI: counts one visit to this page (POST /api/visit on the mre-ai-trial Worker).
// No cookie and no personal data: only page, language, utm_source/utm_campaign and the referring site's name.
(function () {
  try {
    var q = new URLSearchParams(location.search);
    var ref = '';
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) { ref = ''; }
    var lang = (q.get('lang') || document.documentElement.lang || navigator.language || '').slice(0, 2).toLowerCase();
    var body = JSON.stringify({ page: 'mre-ai', lang: lang, utm_source: q.get('utm_source') || '', utm_campaign: q.get('utm_campaign') || '', ref: ref });
    var url = 'https://mre-ai-trial.patient-hall-77b9.workers.dev/api/visit';
    if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }))) return;
    fetch(url, { method: 'POST', body: body, keepalive: true, mode: 'cors', headers: { 'content-type': 'text/plain' } }).catch(function () {});
  } catch (e) { /* never break the page */ }
})();
