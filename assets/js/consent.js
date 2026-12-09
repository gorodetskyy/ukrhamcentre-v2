/* ==========================================================================
   Ukrainian HAM (Cambridge, UK) - UK GDPR Cookie Consent (Consent Mode v2)
   Defaults to denied until explicit user opt-in. Zero third-party trackers
   loaded without consent.
   ========================================================================== */

(function () {
  'use strict';

  var STORAGE_KEY = 'ham_consent_v1';

  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }

  // Default Consent Mode v2 state (strictly denied pre-consent)
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied'
  });

  function applyChoice(choice) {
    var analytics = choice === 'all' ? 'granted' : 'denied';
    gtag('consent', 'update', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: analytics
    });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ choice: choice, version: '1', ts: Date.now() }));
    } catch (e) {}
  }

  document.addEventListener('DOMContentLoaded', function () {
    var banner = document.getElementById('consent-banner');
    if (!banner) return;

    var saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch (e) {}

    if (saved && saved.choice) {
      applyChoice(saved.choice);
      banner.hidden = true;
    } else {
      banner.hidden = false;
    }

    var acceptBtn = banner.querySelector('[data-consent="all"]');
    var essentialBtn = banner.querySelector('[data-consent="essential"]');
    var reopenBtns = document.querySelectorAll('[data-consent-reopen]');

    if (acceptBtn) {
      acceptBtn.addEventListener('click', function () {
        applyChoice('all');
        banner.hidden = true;
      });
    }
    if (essentialBtn) {
      essentialBtn.addEventListener('click', function () {
        applyChoice('essential');
        banner.hidden = true;
      });
    }
    reopenBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        banner.hidden = false;
        if (essentialBtn) essentialBtn.focus();
      });
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && !banner.hidden && saved && saved.choice) {
        banner.hidden = true;
      }
    });
  });
})();
