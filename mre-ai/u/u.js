// MRE·AI · page to stop the notices of a job (no account; the link carries the token after "#")
// POST /api/u { token } shows which job it is about; { token, confirm: true } stops the notices.
// Opening the link never unsubscribes anyone (e-mail link previews open it too): only the button does.
'use strict';
(function () {
  const $ = id => document.getElementById(id);
  const m = location.hash.match(/t=([A-Za-z0-9_-]{30,60})/);
  const token = m ? m[1] : '';
  let data = null;

  function render() {
    const lead = $('u-lead');
    if (!data) return;
    lead.textContent = data.job_title ? t('u_lead')(data.organization || '—', data.job_title) : t('u_lead_nojob')(data.organization || '—');
    $('u-confirm').hidden = !!data.unsubscribed;
    if (data.unsubscribed) showMsg($('u-msg'), 'ok', t('u_done'));
  }
  function gone(text) {
    $('u-lead').textContent = '';
    $('u-confirm').hidden = true;
    showMsg($('u-msg'), 'err', text || t('u_gone'));
  }
  async function load() {
    if (!token) return gone(t('u_gone'));
    try {
      data = await api('POST', '/api/u', { token });
      // The page follows the language of the notices unless the person chose one.
      let chosen = null; try { chosen = localStorage.getItem(TRIAL.LANG_KEY); } catch (e) {}
      if (!chosen && !new URLSearchParams(location.search).get('lang') && data.lang && T[data.lang] && data.lang !== LANG) { LANG = data.lang; applyTexts(); }
      render();
    } catch (err) { gone(err.code === 'link_not_found' ? t('u_gone') : err.message); }
  }
  $('u-confirm').addEventListener('click', async () => {
    const btn = $('u-confirm'); btn.disabled = true;
    try { data = await api('POST', '/api/u', { token, confirm: true }); render(); }
    catch (err) { showMsg($('u-msg'), 'err', err.message); }
    finally { btn.disabled = false; }
  });

  setupLangButtons(render);
  applyTexts();
  load();
})();
