/* ==========================================================================
   Ukrainian HAM (Cambridge, UK) - Core Interactive Module
   EN / UA Sliding-Thumb Switcher, Hover Mega-Menu with Background Blur,
   Interruptible Mobile Drawer, UTM Capture & Accessible UK GDPR Form
   ========================================================================== */

(function () {
  'use strict';

  var STORAGE_LANG = 'ham_lang';
  var STORAGE_UTM = 'ham_utm_attribution';

  function initLanguageSwitcher() {
    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var switchers = document.querySelectorAll('[data-lang-switch]');

    window.addEventListener('pageshow', function () {
      document.documentElement.classList.remove('is-switching-lang');
    });

    switchers.forEach(function (link) {
      link.addEventListener('click', function (ev) {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;

        var targetLang = link.getAttribute('data-lang-switch');
        try {
          if (targetLang) localStorage.setItem(STORAGE_LANG, targetLang);
        } catch (e) {}

        var rawHref = link.getAttribute('href') || '';
        var baseHref = rawHref.split('#')[0];
        var nextUrl = window.location.hash ? baseHref + window.location.hash : baseHref;

        if (reduceMotion) {
          if (window.location.hash) {
            ev.preventDefault();
            window.location.href = nextUrl;
          }
          return;
        }

        ev.preventDefault();
        if (targetLang) {
          link.setAttribute('data-active-lang', targetLang);
        }
        document.documentElement.classList.add('is-switching-lang');
        window.setTimeout(function () {
          window.location.href = nextUrl;
        }, 180);
      });
    });
  }

  function initHeaderMegaMenu() {
    var header = document.querySelector('[data-site-header]');
    var mega = document.getElementById('nav-mega');
    var backdrop = document.getElementById('nav-backdrop');
    if (!header || !mega || !backdrop) return;

    var triggers = header.querySelectorAll('[data-mega-trigger]');
    var panels = mega.querySelectorAll('[data-mega-panel]');
    if (!triggers.length || !panels.length) return;

    var desktopMq = window.matchMedia ? window.matchMedia('(min-width: 1240px)') : null;
    var activeKey = null;
    var closeTimer = null;
    var hidePanelTimer = null;

    function isDesktop() {
      return !desktopMq || desktopMq.matches;
    }

    function cancelTimers() {
      if (closeTimer) {
        window.clearTimeout(closeTimer);
        closeTimer = null;
      }
      if (hidePanelTimer) {
        window.clearTimeout(hidePanelTimer);
        hidePanelTimer = null;
      }
    }

    function openMenu(key) {
      if (!isDesktop() || !key) return;
      cancelTimers();
      activeKey = key;

      panels.forEach(function (panel) {
        panel.hidden = panel.getAttribute('data-mega-panel') !== key;
      });

      triggers.forEach(function (trigger) {
        var match = trigger.getAttribute('data-mega-trigger') === key;
        trigger.setAttribute('aria-expanded', match ? 'true' : 'false');
      });

      header.classList.add('is-mega-open');
      mega.setAttribute('aria-hidden', 'false');
      document.documentElement.classList.add('is-nav-blurred');
    }

    function performClose() {
      cancelTimers();
      activeKey = null;
      header.classList.remove('is-mega-open');
      mega.setAttribute('aria-hidden', 'true');
      document.documentElement.classList.remove('is-nav-blurred');

      triggers.forEach(function (trigger) {
        trigger.setAttribute('aria-expanded', 'false');
      });

      hidePanelTimer = window.setTimeout(function () {
        if (!activeKey) {
          panels.forEach(function (panel) {
            panel.hidden = true;
          });
        }
      }, 190);
    }

    function scheduleClose(immediate) {
      if (closeTimer) {
        window.clearTimeout(closeTimer);
        closeTimer = null;
      }
      if (immediate) {
        performClose();
      } else {
        closeTimer = window.setTimeout(performClose, 110);
      }
    }

    triggers.forEach(function (trigger) {
      var key = trigger.getAttribute('data-mega-trigger');
      trigger.addEventListener('mouseenter', function () {
        openMenu(key);
      });
      trigger.addEventListener('focus', function () {
        openMenu(key);
      });
    });

    mega.addEventListener('mouseenter', function () {
      if (closeTimer) {
        window.clearTimeout(closeTimer);
        closeTimer = null;
      }
    });

    header.addEventListener('mouseleave', function () {
      if (activeKey) {
        scheduleClose(false);
      }
    });

    header.addEventListener('focusout', function () {
      window.setTimeout(function () {
        if (activeKey && !header.contains(document.activeElement)) {
          scheduleClose(true);
        }
      }, 0);
    });

    backdrop.addEventListener('mouseenter', function () {
      if (activeKey) {
        scheduleClose(false);
      }
    });

    backdrop.addEventListener('click', function () {
      if (activeKey) {
        scheduleClose(true);
      }
    });

    mega.querySelectorAll('a').forEach(function (anchor) {
      anchor.addEventListener('click', function () {
        scheduleClose(true);
      });
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && activeKey) {
        scheduleClose(true);
      }
    });

    window.addEventListener('pageshow', function () {
      scheduleClose(true);
    });

    if (desktopMq) {
      var onBpChange = function (e) {
        if (!e.matches && activeKey) {
          scheduleClose(true);
        }
      };
      if (desktopMq.addEventListener) {
        desktopMq.addEventListener('change', onBpChange);
      } else if (desktopMq.addListener) {
        desktopMq.addListener(onBpChange);
      }
    }
  }

  function initMobileMenu() {
    var toggle = document.querySelector('[data-menu-toggle]');
    var drawer = document.getElementById('mobile-drawer');
    if (!toggle || !drawer) return;

    function setOpen(open, restoreFocus) {
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      drawer.classList.toggle('is-open', open);
      drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
      if ('inert' in drawer) {
        drawer.inert = !open;
      }
      if (!open && restoreFocus) {
        toggle.focus();
      }
    }

    setOpen(false, false);

    toggle.addEventListener('click', function () {
      var isOpen = drawer.classList.contains('is-open');
      setOpen(!isOpen, false);
    });

    drawer.querySelectorAll('a').forEach(function (anchor) {
      anchor.addEventListener('click', function () {
        setOpen(false, false);
      });
    });

    document.addEventListener('click', function (ev) {
      if (!drawer.classList.contains('is-open')) return;
      if (!drawer.contains(ev.target) && !toggle.contains(ev.target)) {
        setOpen(false, false);
      }
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && drawer.classList.contains('is-open')) {
        setOpen(false, true);
      }
    });

    if (window.matchMedia) {
      var desktopMq = window.matchMedia('(min-width: 1240px)');
      var onDesktopChange = function (e) {
        if (e.matches && drawer.classList.contains('is-open')) {
          setOpen(false, false);
        }
      };
      if (desktopMq.addEventListener) {
        desktopMq.addEventListener('change', onDesktopChange);
      } else if (desktopMq.addListener) {
        desktopMq.addListener(onDesktopChange);
      }
    }
  }

  function captureUtmAttribution() {
    try {
      var params = new URLSearchParams(window.location.search);
      var keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid'];
      var current = {};
      var found = false;
      keys.forEach(function (k) {
        var v = params.get(k);
        if (v) {
          current[k] = v;
          found = true;
        }
      });

      var existingRaw = sessionStorage.getItem(STORAGE_UTM);
      if (found || !existingRaw) {
        var record = {
          landing_page: window.location.pathname,
          referrer: document.referrer || '',
          params: current
        };
        sessionStorage.setItem(STORAGE_UTM, JSON.stringify(record));
      }

      var payload = sessionStorage.getItem(STORAGE_UTM) || '{}';
      document.querySelectorAll('input[name="utm_attribution"]').forEach(function (input) {
        input.value = payload;
      });
    } catch (e) {}
  }

  function showFeedback(el, type, text, focusEl) {
    if (!el) return;
    el.hidden = false;
    el.className = 'form-feedback form-feedback--' + type;
    el.textContent = text;
    if (focusEl && typeof focusEl.focus === 'function') {
      focusEl.focus();
    } else {
      el.focus();
    }
  }

  function openMailtoFallback(subjectPrefix, routeType, name, email, message, feedback, lang) {
    var subject = encodeURIComponent(subjectPrefix + ' [' + routeType + '] - ' + name);
    var bodyLines = [
      'Topic: ' + routeType,
      'Name: ' + name,
      'Reply email: ' + email,
      '',
      message
    ];
    var mailtoUrl = 'mailto:ukrhamcentre@gmail.com?subject=' + subject + '&body=' + encodeURIComponent(bodyLines.join('\n'));
    window.location.href = mailtoUrl;

    showFeedback(
      feedback,
      'success',
      lang === 'uk'
        ? 'Ваш поштовий клієнт відкрито із заповненим листом на ukrhamcentre@gmail.com. Якщо програма не відкрилася автоматично, напишіть нам напряму на ukrhamcentre@gmail.com.'
        : 'Your email app has been opened with a pre-filled message to ukrhamcentre@gmail.com. If it did not open automatically, please email ukrhamcentre@gmail.com directly.'
    );
  }

  function initForms() {
    var forms = document.querySelectorAll('[data-ham-form]');
    forms.forEach(function (form) {
      var feedback = form.querySelector('[data-form-feedback]');
      var endpoint = (form.getAttribute('data-form-endpoint') || '').trim();
      var jsField = form.querySelector('input[name="js_interacted"]');
      var tokenField = form.querySelector('input[name="form_token"]');
      var submitBtn = form.querySelector('button[type="submit"]');

      function markInteracted() {
        if (jsField) {
          jsField.value = '1';
        }
      }

      ['focusin', 'input', 'pointerdown', 'keydown'].forEach(function (evtName) {
        form.addEventListener(evtName, markInteracted, { once: true });
      });

      function fetchChallengeToken() {
        if (endpoint === '' || !tokenField) return;
        fetch(endpoint + '?challenge=1', {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store'
        })
          .then(function (res) {
            return res.ok ? res.json() : null;
          })
          .then(function (data) {
            if (data && data.ok && typeof data.token === 'string') {
              tokenField.value = data.token;
            }
          })
          .catch(function () {});
      }

      fetchChallengeToken();

      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var lang = document.documentElement.lang.indexOf('uk') === 0 ? 'uk' : 'en';

        var hp = form.querySelector('input[name="website_url"]');
        if (hp && hp.value.trim() !== '') {
          return;
        }

        if (!form.checkValidity()) {
          var firstInvalid = form.querySelector(':invalid');
          showFeedback(
            feedback,
            'error',
            lang === 'uk'
              ? 'Будь ласка, заповніть усі обов\'язкові поля, перевірте адресу електронної пошти та підтвердіть згоду UK GDPR.'
              : 'Please complete all required fields, enter a valid email address, and confirm UK GDPR consent before sending.',
            firstInvalid
          );
          if (typeof form.reportValidity === 'function') {
            form.reportValidity();
          }
          return;
        }

        markInteracted();
        var formData = new FormData(form);
        var subjectPrefix = form.getAttribute('data-subject-prefix') || 'Ukrainian HAM Inquiry';
        var routeType = String(formData.get('route_type') || 'General').trim();
        var name = String(formData.get('full_name') || '').trim();
        var email = String(formData.get('email') || '').trim();
        var message = String(formData.get('message') || '').trim();

        if (endpoint !== '') {
          if (submitBtn) submitBtn.disabled = true;
          fetch(endpoint, {
            method: 'POST',
            headers: { Accept: 'application/json' },
            body: formData
          })
            .then(function (res) {
              return res
                .json()
                .catch(function () {
                  return null;
                })
                .then(function (data) {
                  return { status: res.status, ok: res.ok, data: data };
                });
            })
            .then(function (result) {
              if (result.ok && result.data && result.data.ok) {
                showFeedback(
                  feedback,
                  'success',
                  result.data.message ||
                    (lang === 'uk'
                      ? 'Дякуємо! Ваше звернення надіслано команді Ukrainian HAM.'
                      : 'Thank you. Your message has been sent to the Ukrainian HAM team.')
                );
                form.reset();
                fetchChallengeToken();
                return;
              }
              if (result.status >= 400 && result.status < 500 && result.data && result.data.error) {
                showFeedback(feedback, 'error', result.data.error);
                if (result.data.code === 'expired' || result.data.code === 'invalid_token') {
                  fetchChallengeToken();
                }
                return;
              }
              openMailtoFallback(subjectPrefix, routeType, name, email, message, feedback, lang);
            })
            .catch(function () {
              openMailtoFallback(subjectPrefix, routeType, name, email, message, feedback, lang);
            })
            .finally(function () {
              if (submitBtn) submitBtn.disabled = false;
            });
        } else {
          openMailtoFallback(subjectPrefix, routeType, name, email, message, feedback, lang);
        }
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initLanguageSwitcher();
    initHeaderMegaMenu();
    initMobileMenu();
    captureUtmAttribution();
    initForms();
  });
})();
