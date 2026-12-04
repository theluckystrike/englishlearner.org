(function () {
  'use strict';

  var LISTING_SITE_DOMAIN = 'englishlearner.org';
  var LISTING_ENDPOINT = 'https://fleet-lead-capture.lipmichal.workers.dev/api/submit-listing';
  var SUPPORT_EMAIL = 'support@zovo.one';

  var STRIPE_LISTING_URL = 'https://buy.stripe.com/14AbJ20g2a3S2BD8QR43T2c';
  var STRIPE_FEATURED_URL = 'https://buy.stripe.com/aFaeVe0g2focccdgjj43T2d';
  var STRIPE_SPOTLIGHT_URL = 'https://buy.stripe.com/28E5kE8My3Fugst6IJ43T2e';

  function mailtoUrl(subject, body) {
    return 'mailto:' + SUPPORT_EMAIL +
      '?subject=' + encodeURIComponent(subject) +
      '&body=' + encodeURIComponent(body);
  }

  var TIER_CONFIG = {
    listing: {
      label: 'Standard listing ($15 once)',
      stripeUrl: STRIPE_LISTING_URL,
      fallback: mailtoUrl(
        '[English Learner Listing - Standard $15] Payment link request',
        'Hi English Learner team,\n\nI would like to purchase a $15 one-time Standard listing.\n\nProgram or tool name:\nWebsite URL:\nCategory:\n\nPlease send the Stripe payment link.'
      )
    },
    featured: {
      label: 'Featured category slot ($49/mo)',
      stripeUrl: STRIPE_FEATURED_URL,
      fallback: mailtoUrl(
        '[English Learner Listing - Featured $49/mo] Slot request',
        'Hi English Learner team,\n\nI would like to reserve a $49/mo Featured category slot.\n\nProgram or tool name:\nWebsite URL:\nPreferred category:\n\nPlease send the Stripe payment link.'
      )
    },
    spotlight: {
      label: 'Spotlight hub placement ($149/mo)',
      stripeUrl: STRIPE_SPOTLIGHT_URL,
      fallback: mailtoUrl(
        '[English Learner Listing - Spotlight $149/mo] Slot request',
        'Hi English Learner team,\n\nI would like to claim a $149/mo Spotlight hub placement.\n\nProgram or tool name:\nWebsite URL:\nCategory:\n\nPlease send the Stripe payment link.'
      )
    }
  };

  function resolveTierUrl(tierId) {
    var cfg = TIER_CONFIG[tierId] || TIER_CONFIG.listing;
    if (cfg.stripeUrl && cfg.stripeUrl.indexOf('https://') === 0) {
      return cfg.stripeUrl;
    }
    return cfg.fallback;
  }

  var linkEls = document.querySelectorAll('[data-el-tier-link]');
  for (var k = 0; k < linkEls.length; k++) {
    var tid = linkEls[k].getAttribute('data-el-tier-link');
    linkEls[k].setAttribute('href', resolveTierUrl(tid));
  }

  var form = document.getElementById('el-listing-form');
  if (!form) { return; }

  var submitBtn = document.getElementById('el-submit-btn');
  var errorEl = document.getElementById('el-form-error');
  var confirmBox = document.getElementById('el-confirm-box');
  var confirmDetails = document.getElementById('el-confirm-details');
  var confirmPayLink = document.getElementById('el-confirm-pay-link');
  var confirmPayNote = document.getElementById('el-confirm-pay-note');
  var resetBtn = document.getElementById('el-reset-btn');
  var tierSelect = document.getElementById('el-tier');

  var pickBtns = document.querySelectorAll('[data-pick-tier]');
  for (var i = 0; i < pickBtns.length; i++) {
    pickBtns[i].addEventListener('click', function () {
      var picked = this.getAttribute('data-pick-tier');
      if (picked && tierSelect) {
        tierSelect.value = picked;
      }
      var target = document.getElementById('submit');
      if (target && target.scrollIntoView) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      var nameInput = document.getElementById('el-business-name');
      if (nameInput) { nameInput.focus(); }
    });
  }

  function showError(msg) {
    if (!errorEl) { return; }
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }

  function clearError() {
    if (!errorEl) { return; }
    errorEl.textContent = '';
    errorEl.hidden = true;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderConfirmation(payload) {
    var cfg = TIER_CONFIG[payload.tier] || TIER_CONFIG.listing;
    if (confirmDetails) {
      confirmDetails.innerHTML =
        '<p><span>School or tool</span> ' + escapeHtml(payload.business_name) + '</p>' +
        '<p><span>Website</span> ' + escapeHtml(payload.url) + '</p>' +
        '<p><span>Category</span> ' + escapeHtml(payload.category) + '</p>' +
        '<p><span>Tier</span> ' + escapeHtml(cfg.label) + '</p>' +
        '<p><span>Reply email</span> ' + escapeHtml(payload.email) + '</p>' +
        (payload.stripe_ref ? '<p><span>Stripe reference</span> ' + escapeHtml(payload.stripe_ref) + '</p>' : '');
    }
    if (confirmPayLink) {
      confirmPayLink.setAttribute('href', resolveTierUrl(payload.tier));
      confirmPayLink.textContent = payload.stripe_ref
        ? 'Open tier payment link'
        : 'Complete payment (' + cfg.label + ')';
    }
    if (confirmPayNote) {
      confirmPayNote.textContent = payload.stripe_ref
        ? 'We noted your Stripe reference and will verify it against your order.'
        : 'If you have not completed payment yet, use the button below so we can match your listing and publish it quickly.';
    }
    form.hidden = true;
    if (confirmBox) { confirmBox.hidden = false; }
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    clearError();

    var fd = new FormData(form);
    var payload = {
      site: LISTING_SITE_DOMAIN,
      business_name: String(fd.get('business_name') || '').trim(),
      url: String(fd.get('url') || '').trim(),
      email: String(fd.get('email') || '').trim(),
      category: String(fd.get('category') || '').trim(),
      tier: String(fd.get('tier') || 'listing').trim(),
      stripe_ref: String(fd.get('stripe_ref') || '').trim(),
      summary: String(fd.get('summary') || '').trim(),
      description: String(fd.get('description') || '').trim(),
      hp: String(fd.get('hp') || '').trim()
    };

    if (payload.hp) {
      renderConfirmation(payload);
      return;
    }
    if (!payload.business_name) {
      showError('Please enter your school, tutoring service, or tool name.');
      return;
    }
    if (!/^https:\/\/[^\s]+\.[^\s]+$/i.test(payload.url)) {
      showError('Please enter a valid live website URL starting with https://.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
      showError('Please enter a valid email address.');
      return;
    }
    if (!payload.category) {
      showError('Please select a category.');
      return;
    }
    if (!payload.summary || payload.summary.length > 200) {
      showError('Please add a one-line summary under 200 characters.');
      return;
    }
    if (!payload.description || payload.description.length > 1000) {
      showError('Please add a short overview under 1,000 characters.');
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending submission...';
    }

    fetch(LISTING_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok || !data.ok) {
            throw new Error(data.error || 'Could not submit right now.');
          }
          renderConfirmation(payload);
        });
      })
      .catch(function () {
        showError('We could not reach the submission service. You can email your details directly to ' + SUPPORT_EMAIL + '.');
      })
      .finally(function () {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Submit resource for review';
        }
      });
  });

  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      form.reset();
      clearError();
      form.hidden = false;
      if (confirmBox) { confirmBox.hidden = true; }
    });
  }
})();
