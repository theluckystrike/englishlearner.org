/* englishlearner.org: Google Analytics 4 and AdSense loader with one consent gate.
   Rules:
   - Load Google code only on englishlearner.org and www.englishlearner.org.
   - Analytics (GA4 G-GHQNNECRRP) loads on every page. Ads never load on pages marked <html data-no-ads>.
   - EEA, UK and Switzerland: load nothing until Accept. A visitor is in this region if EITHER
     the device time zone is European (or unknown or generic, such as UTC) OR the IP country is
     in REGION. The IP country comes from the Cloudflare trace (loc=) of recipetool.net, a site of
     the same operator: GitHub Pages has no /cdn-cgi/trace. The request sends no cookies and no
     referrer. A failed lookup, a timeout (TRACE_MS), XX or T1 count as the region.
   - A European time zone shows the banner at once, with no lookup. Other time zones wait for
     the lookup at most TRACE_MS before Google code loads or the banner shows.
   - Other regions: load on page load, unless the visitor declined before.
   - QA: ?el_loc=DE (a REGION code) forces the banner. It can never skip the banner.
   - "Privacy choices" in the footer reopens the banner in every region.
   - Google signals and ad personalisation for analytics stay off (set in GA4 admin).
   Page code can call window.elTrack('event_name', {param: 'value'}) at any time. */
(function () {
  'use strict';

  var PUB = 'ca-pub-2241192243363112';
  /* ADS_APPROVED: false while AdSense shows the site as "Getting ready". Then no space is reserved and an
     unfilled box collapses at any position, so a reviewer never sees an empty ad box. The ad code and the
     adsbygoogle push still run. Set to true when AdSense says "Ready", and also ADS_APPROVED=true in the inline head script. */
  var ADS_APPROVED = false;
  var GA_ID = 'G-GHQNNECRRP';
  var KEY = 'el_consent_v2';
  var OLD_KEY = 'el_ads_consent';
  var EXTRA_ZONES = [
    'Atlantic/Reykjavik', 'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores',
    'Atlantic/Faroe', 'Atlantic/Jan_Mayen', 'Arctic/Longyearbyen', 'Asia/Nicosia',
    'Asia/Famagusta', 'Africa/Ceuta', 'America/Cayenne', 'America/Guadeloupe',
    'America/Martinique', 'America/Marigot', 'America/St_Barthelemy', 'Indian/Reunion',
    'Indian/Mayotte', 'GB', 'GB-Eire', 'Eire', 'Poland', 'Portugal', 'Iceland',
    'CET', 'EET', 'WET', 'MET', 'UTC', 'GMT', 'UCT', 'Universal', 'Zulu'
  ];

  var TRACE = 'https://recipetool.net/cdn-cgi/trace';
  var TRACE_MS = 800;
  /* EEA + UK + CH, and EU regions with their own country code (same list as recipetool.net). */
  var REGION = ('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE ' +
    'IS LI NO GB CH AX GF GP MQ RE YT MF').split(' ');
  var consentRegion = null; /* null until decided for this page view, then true or false */

  var host = location.hostname;
  var isProduction = host === 'englishlearner.org' || host === 'www.englishlearner.org';
  var noAds = document.documentElement.hasAttribute('data-no-ads');
  var adsLoaded = false;
  var gaLoaded = false;

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;

  /* Test traffic (2026-11-06). A page opened with ?traffic_type=internal sends every GA4 hit with traffic_type=internal,
     so the GA4 internal traffic filter can drop it. ?el_internal=1 (below) still turns GA4 off completely. */
  var TEST = /[?&]traffic_type=internal(&|#|$)/.test(location.search);
  try { if (TEST) { window.sessionStorage.setItem('el_test', '1'); } TEST = TEST || window.sessionStorage.getItem('el_test') === '1'; } catch (e) {}

  /* Events queue in dataLayer. They are sent only if GA4 loads.
     Fast clicks (2026-11-06). A click can open the next page before gtag.js has loaded, and the event is lost.
     So each event is also held in sessionStorage until gtag.js loads. The next page sends what is still held, with handoff=1.
     Every cta_click gets a cta_id. Old calls that pass cta and src get cta_id = cta_src. */
  var HKEY = 'el_hold_v1';
  function held() { try { return JSON.parse(window.sessionStorage.getItem(HKEY) || '[]') || []; } catch (e) { return []; } }
  function hold(list) { try { if (list.length) { window.sessionStorage.setItem(HKEY, JSON.stringify(list.slice(-10))); } else { window.sessionStorage.removeItem(HKEY); } } catch (e) {} }
  window.elTrack = function (name, params) {
    try {
      var p = {}, k;
      params = params || {};
      for (k in params) { if (Object.prototype.hasOwnProperty.call(params, k)) { p[k] = params[k]; } }
      if (name === 'cta_click' && !p.cta_id && p.cta) { p.cta_id = String(p.cta) + (p.src ? '_' + p.src : ''); }
      /* sprint-20261117-c-navclick: cta_click counts only clicks that open a checkout (shop /buy/, Stripe, Pro buy).
         Links to lessons, the level test, the sales page or the sample are sent as nav_click (same params). */
      if (name === 'cta_click' && !/^(fye_(?!page|sample|questions)|buy_|sa_pro_buy|el_cefr)/.test(String(p.cta_id || ''))) { name = 'nav_click'; }
      p.transport_type = 'beacon';
      if (TEST) { p.traffic_type = 'internal'; }
      window.gtag('event', name, p);
      if (!window.google_tag_data && name !== 'view_item') { var q = held(); q.push([name, p]); hold(q); }
    } catch (e) { /* never break the page */ }
  };

  function readChoice() {
    try {
      var v = window.localStorage.getItem(KEY);
      if (v) { return v; }
      /* A decline from the old ads-only notice still counts. */
      return window.localStorage.getItem(OLD_KEY) === 'denied' ? 'denied' : null;
    } catch (e) { return null; }
  }

  function saveChoice(value) {
    try { window.localStorage.setItem(KEY, value); } catch (e) { /* storage blocked */ }
  }

  function timeZone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; }
  }

  function zoneNeedsConsent() {
    var zone = timeZone();
    if (!zone) { return true; }
    if (zone.indexOf('Europe/') === 0 || zone.indexOf('Etc/') === 0) { return true; }
    return EXTRA_ZONES.indexOf(zone) !== -1;
  }

  function countryNeedsConsent(cc) {
    return !cc || cc === 'XX' || cc === 'T1' || REGION.indexOf(cc) !== -1;
  }

  /* Calls done(country) once: a 2-letter code, or null on error, timeout or no answer. */
  function lookupCountry(done) {
    var finished = false;
    var ctl = window.AbortController ? new AbortController() : null;
    var timer = null;
    function finish(cc) {
      if (finished) { return; }
      finished = true;
      if (timer) { clearTimeout(timer); }
      done(cc);
    }
    var qa = /[?&]el_loc=([A-Za-z]{2})/.exec(location.search);
    if (qa && REGION.indexOf(qa[1].toUpperCase()) !== -1) { finish(qa[1].toUpperCase()); return; }
    if (!window.fetch) { finish(null); return; }
    timer = setTimeout(function () {
      if (ctl) { try { ctl.abort(); } catch (e) { /* ignore */ } }
      finish(null);
    }, TRACE_MS);
    try {
      window.fetch(TRACE, {
        credentials: 'omit', cache: 'no-store', mode: 'cors', referrerPolicy: 'no-referrer',
        signal: ctl ? ctl.signal : undefined
      })
        .then(function (r) { return r && r.ok ? r.text() : ''; })
        .then(function (t) {
          var m = /^loc=([A-Z0-9]{2})\s*$/m.exec(t || '');
          finish(m ? m[1] : null);
        }, function () { finish(null); });
    } catch (e) { finish(null); }
  }

  /* done(true) = ask first (banner). True if the time zone OR the IP country is in the region. */
  function decideRegion(done) {
    if (zoneNeedsConsent()) { consentRegion = true; done(true); return; }
    lookupCountry(function (cc) {
      consentRegion = countryNeedsConsent(cc);
      done(consentRegion);
    });
  }

  function needsConsent() {
    return consentRegion === null ? zoneNeedsConsent() : consentRegion;
  }

  /* Code loads only after Accept, or by default outside the consent regions, so the state is granted. */
  /* Keep only utm_* and gclid in page_location, so no other query data reaches GA4. */
  function cleanLocation() {
    var keep = [];
    var q = location.search.replace(/^\?/, '').split('&');
    for (var i = 0; i < q.length; i++) {
      var k = q[i].split('=')[0];
      if (/^utm_/.test(k) || k === 'gclid') { keep.push(q[i]); }
    }
    return location.origin + location.pathname + (keep.length ? '?' + keep.join('&') : '');
  }

  function loadAnalytics() {
    if (gaLoaded || !isProduction) { return; }
    gaLoaded = true;
    gtag('consent', 'default', {
      analytics_storage: 'granted',
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted'
    });
    gtag('js', new Date());
    var cfg = {
      page_location: cleanLocation(),
      allow_google_signals: false,
      consent_region: needsConsent() ? 'eea' : 'other'
    };
    if (TEST) { cfg.traffic_type = 'internal'; }
    gtag('config', GA_ID, cfg);
    /* Send the events that the last page held (a fast click), then clear the hold when gtag.js has loaded. */
    var prev = held();
    hold([]);
    for (var j = 0; j < prev.length; j++) {
      if (prev[j] && typeof prev[j][0] === 'string' && prev[j][1]) { prev[j][1].handoff = '1'; gtag('event', prev[j][0], prev[j][1]); }
    }
    /* After config: an event queued before config is not sent. */
    if (location.pathname === '/fix-your-english/') {
      gtag('event', 'view_item', { currency: 'USD', value: 6.99, items: [FYE_ITEM] });
    }
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    s.onload = function () { setTimeout(function () { hold([]); }, 1500); };
    document.head.appendChild(s);
  }

  /* No ads on legal, contact, support, sales or checkout pages, even if the page markup forgets data-no-ads. */
  var NO_AD_PATH = /^\/(privacy|terms|legal|contact|support|services|checkout|fix-your-english|thank)/;

  /* The inline <head> script adds html.ads-likely (reserves the top ad space before first paint)
     when the time-zone rule says ads will probably load. When the real gate says no, drop it. */
  function dropReserve() {
    var h = document.documentElement;
    h.className = h.className.replace(/\s*\bads-likely\b/g, '');
  }

  function loadAds() {
    if (!ADS_APPROVED) { dropReserve(); }
    if (adsLoaded || !isProduction || noAds || NO_AD_PATH.test(location.pathname)) { dropReserve(); return; }
    adsLoaded = true;
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + PUB;
    s.crossOrigin = 'anonymous';
    document.head.appendChild(s);
    renderSlots();
  }

  /* Manual display units. The page has empty <div class="ad-slot" data-ad-pos="top|mid|end" hidden>
     boxes. This is the one place for the unit IDs (one per position). Units show only when
     loadAds() runs, so the consent gate above also controls them. */
  var SLOTS = { top: '5693152633', mid: '1902081438', end: '1255214171' };

  function hideSlot(box) {
    box.className = box.className.replace(/\s*\bad-on\b/g, '');
    box.hidden = true;
    box.style.setProperty('display', 'none', 'important');
  }

  function renderSlots() {
    var boxes = document.querySelectorAll('.ad-slot[data-ad-pos]');
    var lastBottom = null;
    /* Density: 1 unit when the main content is shorter than about 2 screens, and reserved
       ad space at most 30% of the main content height. */
    var main = document.querySelector('main') || document.body;
    var mainH = main.getBoundingClientRect().height;
    var maxUnits = mainH < 2 * window.innerHeight ? 1 : 3;
    var used = 0, adH = 0;
    for (var i = 0; i < boxes.length; i++) {
      var box = boxes[i];
      var id = SLOTS[box.getAttribute('data-ad-pos')];
      if (!id || box.getAttribute('data-ad-done')) { continue; }
      if (used >= maxUnits) { box.parentNode.removeChild(box); continue; }
      /* The box is visible with its reserved height BEFORE adsbygoogle.push (Amendment A rule 1). */
      box.hidden = false;
      /* Not approved: no reserved height, no label and no margin until Google fills the box. */
      box.className += ADS_APPROVED ? ' ad-on' : ' ad-wait';
      var r = box.getBoundingClientRect();
      /* Keep at least one screen between two units, and ads at most 30% of the content. */
      if ((lastBottom !== null && r.top - lastBottom < window.innerHeight) ||
          (used > 0 && (adH + r.height) > 0.3 * mainH)) {
        box.parentNode.removeChild(box);
        continue;
      }
      lastBottom = r.bottom;
      used++;
      adH += r.height;
      box.setAttribute('data-ad-done', '1');
      box.setAttribute('data-ad-client', PUB);
      box.setAttribute('data-ad-slot-id', id);
      var ins = document.createElement('ins');
      ins.className = 'adsbygoogle';
      ins.style.display = 'block';
      ins.setAttribute('data-ad-client', PUB);
      ins.setAttribute('data-ad-slot', id);
      ins.setAttribute('data-ad-format', 'auto');
      ins.setAttribute('data-full-width-responsive', 'true');
      box.appendChild(ins);
      watchUnfilled(box, ins);
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) { /* never break the page */ }
    }
  }

  /* Reserved height: 330 px for the top unit on phones, else 280 px (same as site.css). */
  function reserve(box) {
    var wide = window.matchMedia && window.matchMedia('(min-width:768px)').matches;
    return (!wide && box.getAttribute('data-ad-pos') === 'top' ? 330 : 280) + 'px';
  }

  /* Google sets data-ad-status="unfilled" when it has no ad, and writes min-height:0 !important
     on the box. A box below the screen collapses. A box on the screen keeps its reserved space
     (set again with !important), so the page does not jump. Filled and unfill-optimized keep the box. */
  function watchUnfilled(box, ins) {
    if (typeof MutationObserver !== 'function') { return; }
    var mo = new MutationObserver(function () {
      var st = ins.getAttribute('data-ad-status');
      if (!ADS_APPROVED && st && st !== 'unfilled') { box.className = box.className.replace(/\s*\bad-wait\b/g, ''); return; }
      if (st !== 'unfilled') { return; }
      if (ADS_APPROVED && box.getBoundingClientRect().top < window.innerHeight) {
        if (box.style.getPropertyValue('min-height') !== reserve(box)) {
          box.style.setProperty('min-height', reserve(box), 'important');
        }
        return;
      }
      mo.disconnect();
      hideSlot(box);
    });
    mo.observe(box, { attributes: true, attributeFilter: ['style'] });
    mo.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
  }

  function loadAll() {
    loadAnalytics();
    loadAds();
  }

  function closeBanner() {
    var old = document.getElementById('el-consent');
    if (old && old.parentNode) { old.parentNode.removeChild(old); }
  }

  function showBanner() {
    closeBanner();
    var box = document.createElement('div');
    box.id = 'el-consent';
    box.className = 'el-consent';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Privacy choice');

    var text = document.createElement('p');
    text.appendChild(document.createTextNode(
      'The lessons and tools are free. The site uses Google Analytics to count visits and Google AdSense to show ads. ' +
      'If you accept, Google may use cookies. ' +
      'If you decline, no Google code is loaded. '));
    var link = document.createElement('a');
    link.href = '/privacy/';
    link.textContent = 'Read the privacy policy';
    text.appendChild(link);

    var btns = document.createElement('div');
    btns.className = 'el-btns';
    var yes = document.createElement('button');
    yes.type = 'button';
    yes.textContent = 'Accept';
    var no = document.createElement('button');
    no.type = 'button';
    no.textContent = 'Decline';

    yes.addEventListener('click', function () {
      saveChoice('granted');
      closeBanner();
      loadAll();
    });
    no.addEventListener('click', function () {
      var hadCode = adsLoaded || gaLoaded;
      saveChoice('denied');
      closeBanner();
      if (hadCode) { location.reload(); }
    });

    btns.appendChild(yes);
    btns.appendChild(no);
    box.appendChild(text);
    box.appendChild(btns);
    document.body.appendChild(box);
  }

  function wireChoiceLinks() {
    var links = document.querySelectorAll('[data-el-privacy-choices]');
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener('click', function (ev) {
        ev.preventDefault();
        showBanner();
      });
    }
  }

  /* Generic engagement: the first button press inside <main> on a page = tool_use. */
  function wireToolUse() {
    var main = document.querySelector('main');
    if (!main) { return; }
    var sent = false;
    main.addEventListener('click', function (ev) {
      if (sent) { return; }
      var t = ev.target;
      while (t && t !== main && t.tagName !== 'BUTTON') { t = t.parentNode; }
      if (!t || t === main) { return; }
      sent = true;
      window.elTrack('tool_use', { tool_path: location.pathname });
    }, true);
  }

  /* Support (tip) cards: count clicks and show the result card only after a result. */
  function wireSupport() {
    var cards = document.querySelectorAll('[data-support-cta][data-reveal-for]');
    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        var target = document.getElementById(card.getAttribute('data-reveal-for'));
        var when = card.getAttribute('data-reveal-when');
        if (!target || !when || typeof MutationObserver !== 'function') { return; }
        function update() {
          if (!target.hidden && target.querySelector(when)) {
            if (typeof window.sctShown === "function") window.sctShown();
          } else { card.hidden = true; }
        }
        new MutationObserver(update).observe(target, { childList: true, attributes: true, attributeFilter: ['hidden', 'class'] });
        update();
      })(cards[i]);
    }
  }

  /* Workbook & CEFR Report funnel for GA4 ecommerce: view_item on the sales page (sent in loadAnalytics), begin_checkout on a buy click.
     The shop sends the purchase server-side. When GA4 is loaded (consent given or not needed), the buy
     link carries the GA client and session ids so that purchase joins this visitor's session. */
  var FYE_ITEM = { item_id: 'fye-v1', item_name: 'Fix Your English workbook', price: 6.99, quantity: 1 };
  var CEFR_ITEM = { item_id: 'el_cefr_report', item_name: 'CEFR Level Report + 4-Week English Study Plan', price: 4.99, quantity: 1 };
  var CN_ZONES = ['Asia/Shanghai', 'Asia/Urumqi', 'Asia/Chongqing', 'Asia/Chungking', 'Asia/Harbin', 'Asia/Kashgar', 'PRC'];
  var CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

  function isChinese() {
    var tz = timeZone();
    if (CN_ZONES.indexOf(tz) >= 0) { return true; }
    try {
      var langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || '']);
      return /^zh(\b|-|_|$)/i.test(String(langs[0] || ''));
    } catch (e) { return false; }
  }
  window.elIsChinese = isChinese;

  function wireGlobalOffers() {
    var zh = isChinese();
    if (zh) {
      var zhOnly = document.querySelectorAll('[data-el-zh-only]');
      for (var i = 0; i < zhOnly.length; i++) { zhOnly[i].hidden = false; }
      var strips = document.querySelectorAll('[data-el-global-strip][data-el-zh-swap="1"]');
      for (var j = 0; j < strips.length; j++) {
        var box = strips[j];
        var slug = box.getAttribute('data-el-global-strip') || 'page';
        var src = 'top-' + slug;
        box.setAttribute('data-s2-product', 'fye-v1');
        box.setAttribute('data-s2-price', '6.99');
        box.setAttribute('data-s2-name', 'Fix Your English workbook');
        box.innerHTML = '<p class="fye-kicker">Workbook for Chinese speakers <span class="fye-zhk" lang="zh-Hans">中文母语者英语纠错练习册</span></p>'
          + '<p>Fix Your English：60 个中文母语者常犯的英语错误 + 中文解析 + 240 道 A2–C1 练习题与答案 + 30 天学习计划（PDF + 手机阅读版）。</p>'
          + '<p class="el-trust-line">One-time $6.99 · Instant PDF download · 7-day refund · Secure Stripe checkout (shown as BeLikeNative / AUTOM8 LLC, our parent company).</p>'
          + '<div class="fye-actions"><a id="cta-fye_' + src + '" data-checkout="fix-your-english" class="btn btn-primary" href="https://shop.englishlearner.org/buy/fix-your-english?src=' + encodeURIComponent(src) + '" onclick="window.elTrack &amp;&amp; window.elTrack(\'cta_click\',{cta_id:\'fye_' + src + '\',cta:\'fye\',src:\'' + src + '\',placement:\'top\'})">Get the workbook · US$6.99</a>'
          + '<a class="fye-more" href="/fix-your-english/" onclick="window.elTrack &amp;&amp; window.elTrack(\'cta_click\',{cta_id:\'fye_page_' + src + '\',cta:\'fye_page\',src:\'' + src + '\'})">See what is inside</a></div>';
      }
    }
    var groups = document.querySelectorAll('[data-el-cefr-pills]');
    if (!groups.length) { return; }
    var saved = 'B1';
    try {
      var p = String(window.localStorage.getItem('el_cefr_pick') || '').trim().toUpperCase();
      if (CEFR_LEVELS.indexOf(p) >= 0) { saved = p; }
    } catch (e) {}
    function applyPick(lv) {
      for (var g = 0; g < groups.length; g++) {
        var btns = groups[g].querySelectorAll('[data-cefr-pick]');
        for (var b = 0; b < btns.length; b++) {
          btns[b].setAttribute('aria-pressed', btns[b].getAttribute('data-cefr-pick') === lv ? 'true' : 'false');
        }
        var host = groups[g].closest('[data-el-cefr-box]');
        var cta = host ? host.querySelector('[data-el-cefr-btn]') : null;
        if (cta && !cta.getAttribute('data-cefr-locked')) {
          var tpl = cta.getAttribute('data-cefr-cta-tpl');
          cta.textContent = tpl ? tpl.replace('{LV}', lv) : ('Get my ' + lv + ' CEFR report ($4.99)');
        }
      }
    }
    applyPick(saved);
    for (var g2 = 0; g2 < groups.length; g2++) {
      groups[g2].addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-cefr-pick]') : null;
        if (!btn) { return; }
        var lv = String(btn.getAttribute('data-cefr-pick') || '').toUpperCase();
        if (CEFR_LEVELS.indexOf(lv) < 0) { return; }
        try { window.localStorage.setItem('el_cefr_pick', lv); } catch (e) {}
        applyPick(lv);
      });
    }
    /* Sprint 9 Wave 2: 3-Question Instant CEFR Level Check on home hero */
    var mc = document.querySelector('[data-el-mini-check]');
    if (mc) {
      var ans = {};
      var badge = mc.querySelector('[data-mc-badge]');
      var resBox = mc.querySelector('[data-mc-result]');
      var resTxt = mc.querySelector('[data-mc-result-text]');
      var notes = {
        A2: 'Elementary, build core tenses & everyday patterns.',
        B1: 'Intermediate, fix tense, article & preposition gaps.',
        B2: 'Upper-intermediate, sharpen conditionals & clauses.',
        C1: 'Advanced, polish nuance, inversion & formal style.'
      };
      mc.addEventListener('click', function (ev) {
        var rst = ev.target && ev.target.closest ? ev.target.closest('[data-mc-reset]') : null;
        if (rst) {
          ans = {};
          var allBtns = mc.querySelectorAll('[data-mc-q]');
          for (var r = 0; r < allBtns.length; r++) { allBtns[r].setAttribute('aria-pressed', 'false'); }
          if (badge) { badge.textContent = '0/3'; badge.classList.remove('is-done'); }
          if (resBox) { resBox.hidden = true; }
          return;
        }
        var opt = ev.target && ev.target.closest ? ev.target.closest('[data-mc-q]') : null;
        if (!opt) { return; }
        var q = opt.getAttribute('data-mc-q');
        var sibs = mc.querySelectorAll('[data-mc-q="' + q + '"]');
        for (var s = 0; s < sibs.length; s++) { sibs[s].setAttribute('aria-pressed', sibs[s] === opt ? 'true' : 'false'); }
        ans[q] = opt.getAttribute('data-mc-ok') === '1' ? 1 : 0;
        var count = Object.keys(ans).length;
        if (count < 3) {
          if (badge) { badge.textContent = count + '/3'; }
          return;
        }
        var score = (ans['1'] || 0) + (ans['2'] || 0) + (ans['3'] || 0);
        var rec = score === 0 ? 'A2' : (score === 1 ? 'B1' : (score === 2 ? 'B2' : 'C1'));
        try { window.localStorage.setItem('el_cefr_pick', rec); } catch (e) {}
        applyPick(rec);
        if (badge) { badge.textContent = 'Estimated: ' + rec; badge.classList.add('is-done'); }
        if (resTxt) { resTxt.innerHTML = '<b>Recommended: ' + rec + '</b> (' + score + '/3). ' + notes[rec]; }
        if (resBox) { resBox.hidden = false; }
        if (window.elTrack) { window.elTrack('mini_level_check_complete', { level: rec, score: score }); }
      });
    }
  }

  function gaIds() {
    var c = document.cookie;
    var cid = (c.match(/(?:^|; )_ga=GA\d\.\d\.(\d+\.\d+)/) || [])[1] || '';
    var sess = (c.match(/(?:^|; )_ga_GHQNNECRRP=([^;]+)/) || [])[1] || '';
    var sid = (sess.match(/^GS2\.\d\.s(\d+)/) || sess.match(/^GS1\.\d\.(\d+)/) || [])[1] || '';
    return { cid: cid, sid: sid };
  }

  /* Submit the buy link as a form POST. The shop opens Stripe only for a POST with go=1 from our pages. */
  function postBuy(href) {
    var u;
    try { u = new URL(href); } catch (err) { return false; }
    if (!document.body || typeof u.searchParams === 'undefined') { return false; }
    var f = document.createElement('form');
    f.method = 'post';
    f.action = u.origin + u.pathname;
    f.style.display = 'none';
    /* js (sprint-20261117-c-js): the shop accepts a POST from englishlearner.org only with this field set by script (lane B gate). */
    var v = { src: u.searchParams.get('src') || 'direct', cid: u.searchParams.get('cid') || '', gsid: u.searchParams.get('gsid') || '', go: '1', js: String(Date.now()) };
    for (var k in v) {
      if (!v[k]) { continue; }
      var i = document.createElement('input');
      i.type = 'hidden'; i.name = k; i.value = v[k];
      f.appendChild(i);
    }
    document.body.appendChild(f);
    f.submit();
    return true;
  }

  function wireCheckout() {
    /* One page-wide guard against a double click or a second buy button. The pageshow reset lets a visitor who
       comes back with the Back button (page restored from the back/forward cache) click again. */
    var buyGone = false;
    window.addEventListener('pageshow', function () { buyGone = false; });
    document.addEventListener('click', function (e) {
      var gated = e.target && e.target.closest ? e.target.closest('a[data-el-gated-checkout="1"][data-checkout^="https://buy.stripe.com/"]') : null;
      if (gated) {
        if (e.isTrusted !== true) { return; }
        e.preventDefault();
        var checkoutUrl = gated.getAttribute('data-checkout') || '';
        if (checkoutUrl.indexOf('https://buy.stripe.com/') !== 0) { return; }
        var gcref = (checkoutUrl.match(/[?&]client_reference_id=([^&#]+)/) || [])[1] || '';
        var gcta = (gated.id || '').replace(/^cta-/, '') || 'el_cefr_report';
        var gplace = gated.getAttribute('data-el-placement') || 'strip';
        window.elTrack('cta_click', { cta_id: gcta, product: 'el_cefr_report', price: 4.99, placement: gplace });
        window.elTrack('begin_checkout', { product: 'el_cefr_report', price: 4.99, currency: 'USD', value: 4.99, items: [CEFR_ITEM], src: gcref, cta_id: gcta });
        window.location.href = checkoutUrl;
        return;
      }
      var cefr = e.target && e.target.closest ? e.target.closest('a[href^="https://buy.stripe.com/5kQ4gA6Eq3Fu0tv6IJ43S3U"]') : null;
      if (cefr) {
        var cref = (cefr.href.match(/[?&]client_reference_id=([^&#]+)/) || [])[1] || '';
        window.elTrack('begin_checkout', { product: 'el_cefr_report', price: 4.99, currency: 'USD', value: 4.99, items: [CEFR_ITEM], src: cref, cta_id: (cefr.id || '').replace(/^cta-/, '') || 'el_cefr_report' });
        return;
      }
      var a = e.target && e.target.closest ? e.target.closest('a[href^="https://shop.englishlearner.org/buy/"]') : null;
      if (!a) { return; }
      var plainClick = e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) && a.target !== '_blank';
      if (buyGone && plainClick) { e.preventDefault(); return; }
      var src = (a.href.match(/[?&]src=([^&#]+)/) || [])[1] || 'direct';
      window.elTrack('begin_checkout', { product: 'Fix Your English workbook', price: 6.99, currency: 'USD', value: 6.99, items: [FYE_ITEM], src: src, cta_id: (a.id || '').replace(/^cta-/, '') || ('fye_' + src) });
      function addIds() {
        if (!gaLoaded) { return; }
        if (/[?&]cid=/.test(a.href)) { return; }
        var ids = gaIds();
        if (ids.cid) { a.href += (a.href.indexOf('?') < 0 ? '?' : '&') + 'cid=' + ids.cid + (ids.sid ? '&gsid=' + ids.sid : ''); }
      }
      /* Fast click (2026-11-06). The shop is another site, so a held event cannot be sent later. When GA4 is on but
         gtag.js has not loaded yet, wait for it (at most 1.5 s), give it 300 ms to send, then open the shop. */
      if (!plainClick) { addIds(); return; }
      /* G10-L5 (2026-11-10). A plain click sends a form POST straight to the shop, so the buyer lands on Stripe
         in one step. A GET of the buy link (bots, link checkers, new tab) gets a plain page and creates no session. */
      e.preventDefault();
      var start = Date.now();
      buyGone = true;
      function go() { addIds(); if (!postBuy(a.href)) { window.location.href = a.href; } }
      if (!gaLoaded || window.google_tag_data) { go(); return; }
      (function wait() {
        if (window.google_tag_data) { setTimeout(go, 300); return; }
        if (Date.now() - start > 1500) { go(); return; }
        setTimeout(wait, 50);
      })();
    }, true);
  }

  /* Sprint 3 (2026-11-16, data-cro sprint-20261116-notready): "Not ready? Email me this link" next to the buy button.
     Sends the address to fleet-leads (opt-in, one link email and one reminder). Honeypot hp stops simple bots. */
  function wireNotReady() {
    document.addEventListener('submit', function (e) {
      var f = e.target;
      if (!f || !f.classList || !f.classList.contains('s3-notready')) { return; }
      e.preventDefault();
      var hp = f.querySelector('input[name="hp"]');
      if (hp && hp.value) { return; }
      var em = f.querySelector('input[name="email"]');
      var msg = f.querySelector('.s3-nr-msg');
      var email = em ? String(em.value || '').trim() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { if (msg) { msg.textContent = 'Please enter a valid email address.'; } return; }
      var offer = f.getAttribute('data-offer') || 'englishlearner-notready';
      var price = f.getAttribute('data-price') || '6.99';
      var btn = f.querySelector('button');
      if (btn) { btn.disabled = true; }
      fetch('https://fleet-leads.lipmichal.workers.dev/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, offer_id: offer, page: location.href, price: price, hp: '' }) })
        .then(function (r) { return r.ok ? r.json().catch(function () { return {}; }) : Promise.reject(r.status); })
        .then(function () {
          if (msg) { msg.textContent = 'Saved. We will send updates when available.'; }
          if (typeof window.gtag === 'function' && window.elTrack) {
            window.elTrack('generate_lead', { site: 'englishlearner.org', offer_id: offer, price: parseFloat(price), currency: 'USD' });
          }
        })
        .catch(function () { if (msg) { msg.textContent = 'Sorry, that did not work. Please try again.'; } if (btn) { btn.disabled = false; } });
    });
  }

  /* Internal traffic opt-out. Open any page once with ?el_internal=1 (or =0 to undo). */
  function isInternal() {
    try {
      var m = location.search.match(/[?&]el_internal=([01])/);
      if (m) { window.localStorage.setItem('el_internal', m[1]); }
      return window.localStorage.getItem('el_internal') === '1';
    } catch (e) { return false; }
  }

  /* Sprint 10: Lightweight auto-expiring 1-line dismissible Zovo Black Friday $79 bar (UTC window only). */
  function wireBfcmBar() {
    var now = Date.now();
    var startTs = Date.parse('2026-11-27T00:00:00Z');
    var endTs = Date.parse('2026-12-02T00:00:00Z');
    if (isNaN(now) || now < startTs || now >= endTs) { return; }
    var dKey = 'el_bfcm_2026_dismissed';
    try { if (window.localStorage.getItem(dKey) === '1') { return; } } catch (e) {}
    if (!document.body || document.getElementById('el-bfcm-bar')) { return; }
    var bar = document.createElement('div');
    bar.id = 'el-bfcm-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Zovo Black Friday offer');
    bar.style.cssText = 'background:#111827;color:#f9fafb;font-size:13px;line-height:1.4;padding:7px 12px;display:flex;align-items:center;justify-content:center;gap:10px;text-align:center;position:relative;z-index:50;border-bottom:1px solid rgba(255,255,255,.12);';
    bar.innerHTML = '<span>Black Friday, Zovo Pro Lifetime (15 Chrome extensions, incl. BeLikeNative), $79 once (ends Dec 1). '
      + '<a href="https://zovo.one/pricing?utm_source=englishlearner&amp;utm_medium=bfcm_bar" target="_blank" rel="noopener" style="color:#fde68a;font-weight:700;text-decoration:underline;white-space:nowrap;" onclick="window.elTrack &amp;&amp; window.elTrack(\'zovo_bfcm_click\',{site:\'englishlearner.org\',placement:\'bfcm_bar\'})">Claim $79 deal &rarr;</a></span>'
      + '<button type="button" aria-label="Dismiss Black Friday notice" style="background:transparent;border:0;color:#d1d5db;cursor:pointer;font-size:16px;line-height:1;padding:2px 6px;margin-left:4px;">&times;</button>';
    var closeBtn = bar.querySelector('button');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        try { window.localStorage.setItem(dKey, '1'); } catch (e) {}
        if (bar.parentNode) { bar.parentNode.removeChild(bar); }
      });
    }
    document.body.insertBefore(bar, document.body.firstChild);
  }

  function start() {
    wireBfcmBar();
    wireChoiceLinks();
    wireToolUse();
    wireSupport();
    wireCheckout();
    wireGlobalOffers();
    wireNotReady();
    if (!isProduction || isInternal()) { dropReserve(); return; }
    var choice = readChoice();
    if (choice === 'denied') { dropReserve(); return; }
    if (choice === 'granted') { loadAll(); return; }
    decideRegion(function (ask) {
      if (ask) { dropReserve(); showBanner(); } else { loadAll(); }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
