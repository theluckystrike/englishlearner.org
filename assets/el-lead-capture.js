(function () {
  if (window.__elLeadCaptureInit) return;
  window.__elLeadCaptureInit = 1;
  var ENDPOINT = 'https://fleet-lead-capture.lipmichal.workers.dev/api/capture';

  function detectCefrLevel() {
    var activePill = document.querySelector('[data-cefr-pick][aria-pressed="true"]');
    if (activePill && activePill.getAttribute('data-cefr-pick')) {
      return activePill.getAttribute('data-cefr-pick');
    }
    var resultEl = document.querySelector('#result-level, .result-level, [data-cefr-result]');
    if (resultEl && resultEl.textContent) {
      var m = resultEl.textContent.match(/\b(A1|A2|B1|B2|C1|C2)\b/);
      if (m) return m[1];
    }
    return '';
  }

  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    if (!form || !form.matches || !form.matches('form[data-el-lead-form]')) return;
    ev.preventDefault();

    var card = form.closest('[data-el-lead-capture]');
    if (!card) return;
    if (form.elements.hp && form.elements.hp.value) return;

    var emailInput = form.elements.email;
    var statusEl = card.querySelector('.el-lc-status');
    var submitBtn = form.querySelector('button[type="submit"]');
    var email = (emailInput && emailInput.value || '').trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      if (statusEl) {
        statusEl.textContent = 'Enter a valid email address to get your plan.';
        statusEl.className = 'el-lc-status is-err';
      }
      if (emailInput) emailInput.focus();
      return;
    }

    if (form.dataset.busy === '1') return;
    form.dataset.busy = '1';
    if (submitBtn) submitBtn.disabled = true;
    if (statusEl) {
      statusEl.textContent = 'Sending your study plan...';
      statusEl.className = 'el-lc-status';
    }

    var source = card.getAttribute('data-source') || 'el-cefr-study-plan';
    var pageSlug = card.getAttribute('data-slug') || 'homepage';
    var topic = card.getAttribute('data-topic') || 'English level and grammar';
    var level = detectCefrLevel();
    var summary = level
      ? ('CEFR ' + level + ' score summary and 7-day study plan (' + topic + ')')
      : ('CEFR score summary and 7-day study plan (' + topic + ')');

    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email,
        site: 'englishlearner.org',
        source: source,
        slug: pageSlug,
        summary: summary,
        payload: {
          cefr_level: level || 'unspecified',
          topic: topic,
          page_slug: pageSlug,
          page: window.location.pathname
        },
        hp: ''
      })
    })
      .then(function (resp) {
        return resp.json().catch(function () { return {}; }).then(function (data) {
          return resp.ok && data && data.ok;
        });
      })
      .then(function (ok) {
        delete form.dataset.busy;
        if (submitBtn) submitBtn.disabled = false;
        if (!ok) {
          if (statusEl) {
            statusEl.textContent = 'We could not send your email right now. Try again in a minute.';
            statusEl.className = 'el-lc-status is-err';
          }
          return;
        }
        if (emailInput) emailInput.value = '';
        if (statusEl) {
          statusEl.textContent = 'Sent. Check your inbox for your CEFR summary and 7-day study plan.';
          statusEl.className = 'el-lc-status is-ok';
        }
      })
      .catch(function () {
        delete form.dataset.busy;
        if (submitBtn) submitBtn.disabled = false;
        if (statusEl) {
          statusEl.textContent = 'Network error. Try again in a minute.';
          statusEl.className = 'el-lc-status is-err';
        }
      });
  });
})();
