/* ==========================================================================
   Ukrainian HAM (Cambridge, UK) - In-Site Visual Editor Mode
   Password-protected via quiet footer button (salted SHA-256 verification).
   Keeps the exact same site design while enabling clean inline editing ONLY
   on changeable content bits across all 13 bilingual pages (26 HTML routes).
   Features: <= 3-click daily workflows, side-by-side UA | EN editing,
   auto-compressed photo uploads (<=1600px, <=250KB, EXIF stripped),
   1-click Undo & Revision History, ContentFirewall, Charity Guardrail,
   Contact Enquiries inbox, interactive 60-second Help, and 1-click JSON export.
   ========================================================================== */

(function () {
  'use strict';

  var AUTH_SALT = 'ukrham-editor-v2:';
  var AUTH_HASH = '97e11a86bcfd1318a5d32ce0573c1b47477d534a6b9f40576fe596d28845144b';
  var SESSION_KEY = 'ukrham_editor_unlocked';
  var GUARDRAIL_KEY = 'ukrham_editor_guardrail_unlocked';
  var UI_LANG_KEY = 'ukrham_editor_ui_lang';
  var HAS_EDITS_KEY = 'ukrham_cms_has_edits';
  var DB_NAME = 'ukrham_cms_v1';
  var DB_STORE = 'kv';

  var mainEl = null;
  var pageKey = 'home';
  var siteLang = 'en';
  var rootRel = '../';
  var dataVer = '1';

  var editorActive = false;
  var guardrailUnlocked = false;
  var uiLang = 'uk';
  var dirtyForm = false;
  var wrongAttempts = 0;
  var lockUntil = 0;

  var baseData = null; // { en, uk }
  var storeState = null; // { en, uk, photos: {}, revisions: [], enquiries: [], updatedAt }
  var uiRoot = null;
  var barEl = null;
  var toastEl = null;
  var toastTimer = null;
  var activeBackdrop = null;

  // --------------------------------------------------------------------------
  // Minimal Pure-JS SHA-256 Fallback (works on HTTPS, localhost, and file://)
  // --------------------------------------------------------------------------
  function sha256Fallback(ascii) {
    function rightRotate(v, amount) {
      return (v >>> amount) | (v << (32 - amount));
    }
    var mathPow = Math.pow;
    var maxWord = mathPow(2, 32);
    var result = '';
    var words = [];
    var asciiBitLength = ascii.length * 8;
    var hash = [];
    var k = [];
    var primeCounter = 0;
    var isComposite = {};
    for (var candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (var i = 0; i < 313; i += candidate) {
          isComposite[i] = candidate;
        }
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (var idx = 0; idx < ascii.length; idx++) {
      var code = ascii.charCodeAt(idx);
      words[idx >> 2] |= code << (((3 - idx) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (var j = 0; j < words.length; ) {
      var w = words.slice(j, (j += 16));
      var oldHash = hash.slice(0);
      hash = hash.slice(0, 8);
      for (var t = 0; t < 64; t++) {
        var w15 = w[t - 15];
        var w2 = w[t - 2];
        var a = hash[0];
        var e = hash[4];
        var temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[t] +
          (w[t] =
            t < 16
              ? w[t]
              : (w[t - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[t - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        var temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (var c = 0; c < 8; c++) {
        hash[c] = (hash[c] + oldHash[c]) | 0;
      }
    }
    for (var hIdx = 0; hIdx < 8; hIdx++) {
      for (var s = 3; s + 1; s--) {
        var b = (hash[hIdx] >> (s * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  function sha256Hex(str) {
    if (window.crypto && window.crypto.subtle && typeof TextEncoder !== 'undefined') {
      var bytes = new TextEncoder().encode(str);
      return window.crypto.subtle.digest('SHA-256', bytes).then(function (buf) {
        return Array.prototype.map
          .call(new Uint8Array(buf), function (x) {
            return ('00' + x.toString(16)).slice(-2);
          })
          .join('');
      });
    }
    return Promise.resolve(sha256Fallback(unescape(encodeURIComponent(str))));
  }

  // --------------------------------------------------------------------------
  // IndexedDB Persistence Layer (Handles Compressed Photos + Bilingual JSON)
  // --------------------------------------------------------------------------
  function openDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      var req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function (ev) {
        var db = ev.target.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        reject(req.error || new Error('DB open failed'));
      };
    });
  }

  function dbGet(key) {
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction(DB_STORE, 'readonly');
          var req = tx.objectStore(DB_STORE).get(key);
          req.onsuccess = function () {
            resolve(req.result || null);
          };
          req.onerror = function () {
            reject(req.error);
          };
        });
      })
      .catch(function () {
        return null;
      });
  }

  function dbSet(key, val) {
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx = db.transaction(DB_STORE, 'readwrite');
          tx.objectStore(DB_STORE).put(val, key);
          tx.oncomplete = function () {
            resolve(true);
          };
          tx.onerror = function () {
            reject(tx.error);
          };
        });
      })
      .catch(function () {
        return false;
      });
  }

  function dbClearAll() {
    return openDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          var tx = db.transaction(DB_STORE, 'readwrite');
          tx.objectStore(DB_STORE).clear();
          tx.oncomplete = function () {
            resolve(true);
          };
          tx.onerror = function () {
            resolve(false);
          };
        });
      })
      .catch(function () {
        return false;
      });
  }

  // --------------------------------------------------------------------------
  // Bilingual UI Dictionary (UK & EN, zero em/en-dashes, warm plain language)
  // --------------------------------------------------------------------------
  var STRINGS = {
    uk: {
      mode_badge: 'Режим редагування',
      nav_overview: 'Огляд',
      nav_add_event: '+ Подія',
      nav_projects: 'Проєкти і Дайджест',
      nav_pages: 'Сторінки і фото',
      nav_enquiries: 'Заявки',
      btn_help: '? Довідка',
      btn_exit: 'Вийти',
      login_title: 'Вхід у режим редагування',
      login_lead: 'Введіть пароль, щоб редагувати події, проєкти, фото та тексти прямо на сторінках сайту.',
      login_placeholder: 'Пароль доступу',
      login_submit: 'Увійти',
      login_cancel: 'Скасувати',
      login_err: 'Невірний пароль. Спробуйте ще раз.',
      login_rate: 'Забагато спроб. Зачекайте 30 секунд і спробуйте знову.',
      btn_save: 'Зберегти зміни',
      btn_publish_event: 'Опублікувати подію',
      btn_cancel: 'Скасувати',
      btn_close: 'Закрити',
      btn_undo: 'Скасувати цю зміну (Відкат)',
      btn_copy_ua: 'Скопіювати з UA',
      btn_edit: 'Редагувати',
      btn_edit_text: 'Редагувати текст (UA | EN)',
      btn_replace_photo: 'Замінити фото',
      btn_add_project: '+ Додати проєкт',
      btn_add_event: '+ Додати подію',
      btn_add_person: '+ Додати учасника',
      btn_add_milestone: '+ Додати віху',
      btn_add_rubric: '+ Додати рубрику',
      btn_add_stage: '+ Додати етап',
      btn_add_role: '+ Додати роль',
      btn_add_faq: '+ Додати питання',
      btn_archive: 'В архів',
      btn_restore: 'У майбутні',
      btn_home_on: 'На головній ✓',
      btn_home_off: 'На головну',
      btn_hide: 'Приховати',
      btn_show: 'Показати',
      btn_delete: 'Видалити',
      confirm_delete: 'Видалити назавжди? Порада: краще натиснути «Приховати» або «В архів».',
      saved_toast: 'Зміни збережено для UA та EN.',
      undo_toast: 'Попередню версію відновлено.',
      guardrail_locked: 'Захищено (Charity Guardrail): розблокувати для правок',
      guardrail_confirm: 'Цей блок містить юридичні або благодійні дані (Donate, Governance, Рада опікунів, Контакти). Розблокувати редагування на цю сесію?',
      guardrail_unlocked_msg: 'Редагування захищених благодійних розділів розблоковано на цю сесію.',
      en_missing_warn: 'Англійську версію ще не заповнено. Можна зберегти або натиснути «Скопіювати з UA».',
      unsaved_confirm: 'У вас є незбережені зміни. Закрити без збереження?',
      overview_title: 'Швидкі дії редактора',
      overview_lead: 'Редагуйте будь-який блок прямо на сторінці або скористайтеся швидкими кнопками нижче. Будь-яку помилку можна скасувати в 1 клік.',
      stat_upcoming: 'Майбутніх подій',
      stat_projects: 'Активних проєктів',
      stat_enquiries: 'Нових заявок',
      stat_revisions: 'Збережених версій',
      qa_event_t: '+ Додати подію',
      qa_event_d: 'Нова зустріч, концерт чи курс за 60 секунд',
      qa_photo_t: 'Замінити фото',
      qa_photo_d: 'Сітка всіх фото цієї сторінки (автостиснення)',
      qa_page_t: 'Редагувати цю сторінку',
      qa_page_d: 'Тексти UA і EN пліч-о-пліч на одному екрані',
      qa_proj_t: 'Проєкти / Історія / Дайджест',
      qa_proj_d: '16 проєктів, Наша історія, Дайджест і «Білий Птах»',
      qa_enq_t: 'Нові заявки',
      qa_enq_d: 'Повідомлення з форми контактів на сайті',
      tools_title: 'Історія версій та резервна копія',
      btn_revisions: 'Історія змін і відкат',
      btn_export: 'Зберегти JSON-бекап',
      btn_import: 'Завантажити JSON-бекап',
      btn_reset: 'Скинути до початкового сайту',
      reset_confirm: 'Скинути всі локальні правки і повернути початкову опубліковану версію сайту?',
      export_done: 'Резервну копію JSON завантажено.',
      import_done: 'Резервну копію JSON застосовано до сайту.',
      import_err: 'Невірний формат файлу JSON.',
      enq_all: 'Усі',
      enq_new: 'Нові',
      enq_progress: 'В роботі',
      enq_closed: 'Закриті',
      enq_mark_done: 'Опрацьовано',
      enq_mark_prog: 'В роботу',
      enq_empty: 'За обраним фільтром заявок поки немає. Коли відвідувач надішле форму на сторінці «Контакти», заявка з\'явиться тут.',
      help_title: 'Довідка за 60 секунд',
      help_search: 'Пошук (наприклад: фото, подія, відкат, архів, бекап)...',
      tip_photo: 'Можна завантажувати великі фото з телефону (8-12 МБ): браузер автоматично стисне їх до <=1600px та <=250 КБ і оновить на UA та EN.',
      tip_ics: 'Дата автоматично створює робочу кнопку «Додати в календар (.ics)» і посилання Google Calendar.',
      fw_cohesion: 'Заблоковано правилом Charity Commission: замініть заборонене формулювання на "community development".',
      fw_opsec: 'Заблоковано правилом приватності: не публікуйте особистий телефон, домашній індекс або банківський код. Використовуйте лише ukrhamcentre@gmail.com і Cambridge, United Kingdom.',
      help_guides: [
        {
          title: 'Як додати нову подію за 60 секунд (3 кліки)',
          steps: [
            'Натисніть «+ Подія» у верхній панелі редактора або «+ Додати подію» на сторінці Подій.',
            'Заповніть 5 простих полів: Назва (UA/EN), Дата і час, Місце (UA/EN), Короткий опис (UA/EN) і за бажанням фото.',
            'Натисніть «Опублікувати подію». Кнопка календаря (.ics) та обидві мовні версії оновляться миттєво.'
          ]
        },
        {
          title: 'Як перенести минулу подію в архів (2 кліки)',
          steps: [
            'Відкрийте сторінку «Події» на сайті з увімкненим режимом редагування.',
            'Під потрібною карткою натисніть кнопку «В архів». Подія переїде до нижнього блоку без видалення.'
          ]
        },
        {
          title: 'Як замінити будь-яке фото з телефону чи ПК',
          steps: [
            'Натисніть кнопку «Замінити фото» прямо на потрібній світлині (або відкрийте «Сторінки і фото» у верхній панелі).',
            'Оберіть файл JPEG/PNG/WebP. Система сама зменшить фото до <=1600px і <=250 КБ без метаданих та оновить UA і EN версії.'
          ]
        },
        {
          title: 'Як скасувати помилкову зміну в 1 клік',
          steps: [
            'Після кожного збереження внизу з\'являється зелена смуга з кнопкою «Скасувати цю зміну (Відкат)».',
            'Також у меню «Огляд -> Історія змін і відкат» зберігається до 40 попередніх версій сайту.'
          ]
        },
        {
          title: 'Як передати зміни розробнику або на інший пристрій',
          steps: [
            'Усі правки миттєво зберігаються у вашому браузері для обох мов (EN та UA).',
            'Щоб опублікувати їх для всіх відвідувачів світу або перенести на інший ПК, відкрийте «Огляд -> Зберегти JSON-бекап» і передайте файл адміністратору.'
          ]
        }
      ]
    },
    en: {
      mode_badge: 'Editor Mode',
      nav_overview: 'Overview',
      nav_add_event: '+ Event',
      nav_projects: 'Projects & Digest',
      nav_pages: 'Pages & Photos',
      nav_enquiries: 'Enquiries',
      btn_help: '? Help',
      btn_exit: 'Exit',
      login_title: 'Unlock Site Editor Mode',
      login_lead: 'Enter the admin password to edit events, projects, photographs, and copy right on the site.',
      login_placeholder: 'Admin password',
      login_submit: 'Unlock Editor',
      login_cancel: 'Cancel',
      login_err: 'Incorrect password. Please try again.',
      login_rate: 'Too many attempts. Please wait 30 seconds and try again.',
      btn_save: 'Save changes',
      btn_publish_event: 'Publish Event',
      btn_cancel: 'Cancel',
      btn_close: 'Close',
      btn_undo: 'Undo this change',
      btn_copy_ua: 'Copy from UA',
      btn_edit: 'Edit',
      btn_edit_text: 'Edit text (UA | EN)',
      btn_replace_photo: 'Replace photo',
      btn_add_project: '+ Add Project',
      btn_add_event: '+ Add Event',
      btn_add_person: '+ Add Person',
      btn_add_milestone: '+ Add Milestone',
      btn_add_rubric: '+ Add Rubric',
      btn_add_stage: '+ Add Stage',
      btn_add_role: '+ Add Role',
      btn_add_faq: '+ Add FAQ',
      btn_archive: 'Archive',
      btn_restore: 'Restore',
      btn_home_on: 'On Home ✓',
      btn_home_off: 'Show on Home',
      btn_hide: 'Hide',
      btn_show: 'Show',
      btn_delete: 'Delete',
      confirm_delete: 'Permanently delete this item? Tip: using Hide or Archive is safer.',
      saved_toast: 'Changes saved on EN & UA.',
      undo_toast: 'Previous version restored.',
      guardrail_locked: 'Protected (Charity Guardrail): unlock to edit',
      guardrail_confirm: 'This section contains protected charity or legal wording (Donate, Governance, Trustees, Contact details). Unlock editing for this session?',
      guardrail_unlocked_msg: 'Protected charity sections unlocked for this session.',
      en_missing_warn: 'English text is still empty. You can still save or click "Copy from UA".',
      unsaved_confirm: 'You have unsaved changes. Close without saving?',
      overview_title: 'Editor Quick Actions',
      overview_lead: 'Click any highlighted block right on the website, or pick a quick action below. Every change can be undone in 1 click.',
      stat_upcoming: 'Upcoming events',
      stat_projects: 'Active projects',
      stat_enquiries: 'New enquiries',
      stat_revisions: 'Saved snapshots',
      qa_event_t: '+ Add Event',
      qa_event_d: 'Publish a gathering, concert, or class in 60 seconds',
      qa_photo_t: 'Replace Photo',
      qa_photo_d: 'Visual grid of every photo on this page (auto-compressed)',
      qa_page_t: 'Edit This Page',
      qa_page_d: 'Edit UA and EN copy side by side on one screen',
      qa_proj_t: 'Projects / History / Digest',
      qa_proj_d: '16 projects, Our History, Digest, and White Bird',
      qa_enq_t: 'New Enquiries',
      qa_enq_d: 'Messages submitted from the Contact form',
      tools_title: 'Revision History & Backup',
      btn_revisions: 'Revision History & Undo',
      btn_export: 'Export JSON Backup',
      btn_import: 'Import JSON Backup',
      btn_reset: 'Reset to Original Site',
      reset_confirm: 'Discard all local edits and restore the original published website?',
      export_done: 'JSON backup downloaded.',
      import_done: 'JSON backup imported and applied.',
      import_err: 'Invalid JSON backup file.',
      enq_all: 'All',
      enq_new: 'New',
      enq_progress: 'In Progress',
      enq_closed: 'Closed',
      enq_mark_done: 'Mark Handled',
      enq_mark_prog: 'In Progress',
      enq_empty: 'No enquiries match this filter yet. Messages submitted on the Contact page will appear here.',
      help_title: '60-Second Editor Help',
      help_search: 'Search help (e.g. photo, event, undo, archive, backup)...',
      tip_photo: 'Upload phone photos directly (8-12 MB): automatically resized to <=1600px and <=250 KB with EXIF stripped across both EN and UA.',
      tip_ics: 'Automatically powers the "Add to Calendar (.ics)" button and Google Calendar link.',
      fw_cohesion: 'Blocked by UK Charity Commission rule: replace forbidden wording with "community development".',
      fw_opsec: 'Blocked by privacy guard: do not publish personal phone numbers, residential postcodes, or bank sort codes. Use only ukrhamcentre@gmail.com and Cambridge, United Kingdom.',
      help_guides: [
        {
          title: 'How to add an event in 60 seconds (3 clicks)',
          steps: [
            'Click "+ Event" in the top Editor Bar or "+ Add Event" on the Events page.',
            'Fill in 5 simple fields: Title (UA/EN), Date & Time, Venue (UA/EN), Short Summary (UA/EN), and an optional photo.',
            'Click "Publish Event". The .ics calendar download button and both EN & UA pages update immediately.'
          ]
        },
        {
          title: 'How to archive a past event (2 clicks)',
          steps: [
            'Visit the Events page with Editor Mode enabled.',
            'Click "Archive" under the finished event card. It moves cleanly to the Archive section without deleting.'
          ]
        },
        {
          title: 'How to replace any photo from phone or desktop',
          steps: [
            'Click "Replace photo" right on any photo (or open "Pages & Photos" in the top bar).',
            'Choose a JPEG/PNG/WebP image. It is compressed automatically to <=1600px and <=250 KB and updated on both EN and UA.'
          ]
        },
        {
          title: 'How to undo a mistake in 1 click',
          steps: [
            'Right after every save, a green bar appears at the bottom with an "Undo this change" button.',
            'You can also restore any of the last 40 snapshots from Overview -> Revision History & Undo.'
          ]
        },
        {
          title: 'How to share or back up edits across devices',
          steps: [
            'All changes save immediately in your browser across both EN and UA pages.',
            'To back up or send updates to publish globally for all visitors, open Overview -> Export JSON Backup.'
          ]
        }
      ]
    }
  };

  function tr(key) {
    var dict = STRINGS[uiLang] || STRINGS.uk;
    return dict[key] !== undefined ? dict[key] : key;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function slugify(str, fallback) {
    var s = String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return (s || fallback || 'item').slice(0, 64);
  }

  // --------------------------------------------------------------------------
  // ContentFirewall (Auto-cleans dashes, blocks Charity Commission & OPSEC leaks)
  // --------------------------------------------------------------------------
  var FORBIDDEN_COHESION_RE = new RegExp('(comm' + 'unity|soc' + 'ial)\\s+cohe' + 'sion', 'i');
  var FORBIDDEN_OPSEC_RE = /\+44\s*\(?0?\)?\s*7\d{3}\s*\d{6}|\b07\d{3}\s*\d{6}\b|\bCB1\s*7[A-Z]{2}\b|\b\d{2}-\d{2}-\d{2}\b|\bghp_[A-Za-z0-9]{10,}/i;

  function sanitizeTree(node) {
    if (typeof node === 'string') {
      return node.replace(/[\u2014\u2013]/g, '-');
    }
    if (Array.isArray(node)) {
      return node.map(sanitizeTree);
    }
    if (node && typeof node === 'object') {
      var out = {};
      Object.keys(node).forEach(function (k) {
        out[k] = sanitizeTree(node[k]);
      });
      return out;
    }
    return node;
  }

  function validateContent(enObj, ukObj) {
    var blob = JSON.stringify(enObj) + '\n' + JSON.stringify(ukObj);
    if (FORBIDDEN_COHESION_RE.test(blob)) {
      return tr('fw_cohesion');
    }
    if (FORBIDDEN_OPSEC_RE.test(blob)) {
      return tr('fw_opsec');
    }
    return null;
  }

  // --------------------------------------------------------------------------
  // Client-Side Photo Optimizer (<= 1600px, <= 250 KB, EXIF stripped, no SVG)
  // --------------------------------------------------------------------------
  function optimizeImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        reject(new Error('No file selected.'));
        return;
      }
      var allowed = ['image/jpeg', 'image/png', 'image/webp'];
      if (allowed.indexOf(file.type) === -1) {
        reject(new Error('Only JPEG, PNG, or WebP photos are allowed (SVG is blocked for security).'));
        return;
      }
      if (file.size > 18 * 1024 * 1024) {
        reject(new Error('Please choose a photo under 18 MB.'));
        return;
      }
      var reader = new FileReader();
      reader.onerror = function () {
        reject(new Error('Could not read the selected photo.'));
      };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () {
          reject(new Error('Could not decode this image file.'));
        };
        img.onload = function () {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          var maxDim = 1600;
          if (Math.max(w, h) > maxDim) {
            var scale = maxDim / Math.max(w, h);
            w = Math.max(1, Math.round(w * scale));
            h = Math.max(1, Math.round(h * scale));
          }
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);

          var qualities = [0.86, 0.78, 0.7, 0.62, 0.54, 0.46];
          var dataUrl = '';
          for (var i = 0; i < qualities.length; i++) {
            dataUrl = canvas.toDataURL('image/jpeg', qualities[i]);
            var approxBytes = Math.round((dataUrl.length - 23) * 0.75);
            if (approxBytes <= 250 * 1024) {
              break;
            }
          }
          var finalKb = Math.round(((dataUrl.length - 23) * 0.75) / 1024);
          resolve({ dataUrl: dataUrl, width: w, height: h, sizeKb: finalKb });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // --------------------------------------------------------------------------
  // State Loading, Saving & 1-Click Undo Revisions
  // --------------------------------------------------------------------------
  function fetchBaseData() {
    if (baseData) return Promise.resolve(baseData);
    var v = encodeURIComponent(dataVer);
    return Promise.all([
      fetch(rootRel + 'assets/data/en.json?v=' + v).then(function (r) {
        return r.json();
      }),
      fetch(rootRel + 'assets/data/uk.json?v=' + v).then(function (r) {
        return r.json();
      })
    ]).then(function (pair) {
      baseData = { en: pair[0], uk: pair[1] };
      return baseData;
    });
  }

  function ensureStateLoaded() {
    if (storeState) return Promise.resolve(storeState);
    return Promise.all([fetchBaseData(), dbGet('cms_state')]).then(function (res) {
      var seed = res[0];
      var saved = res[1];
      if (saved && saved.en && saved.uk) {
        storeState = saved;
        storeState.photos = storeState.photos || {};
        storeState.revisions = storeState.revisions || [];
        storeState.enquiries = storeState.enquiries || [];
      } else {
        storeState = {
          en: deepClone(seed.en),
          uk: deepClone(seed.uk),
          photos: {},
          revisions: [],
          enquiries: [],
          updatedAt: new Date().toISOString()
        };
      }
      return storeState;
    });
  }

  function resolveImageSrc(filename) {
    if (!filename) return rootRel + 'assets/images/proj-concerts.jpg';
    if (storeState && storeState.photos && storeState.photos[filename]) {
      return storeState.photos[filename];
    }
    if (String(filename).indexOf('data:') === 0) return filename;
    return rootRel + 'assets/images/' + filename;
  }

  function commitChange(mutatorFn, summaryUk, summaryEn) {
    var nextEn = deepClone(storeState.en);
    var nextUk = deepClone(storeState.uk);
    var nextPhotos = deepClone(storeState.photos || {});

    mutatorFn(nextEn, nextUk, nextPhotos);

    nextEn = sanitizeTree(nextEn);
    nextUk = sanitizeTree(nextUk);
    var err = validateContent(nextEn, nextUk);
    if (err) {
      return Promise.resolve({ ok: false, error: err });
    }

    var revId = Date.now();
    var rev = {
      id: revId,
      createdAt: new Date().toISOString(),
      summaryUk: summaryUk,
      summaryEn: summaryEn,
      en: deepClone(storeState.en),
      uk: deepClone(storeState.uk),
      photos: deepClone(storeState.photos || {})
    };
    var nextRevs = [rev].concat(storeState.revisions || []).slice(0, 40);

    storeState.en = nextEn;
    storeState.uk = nextUk;
    storeState.photos = nextPhotos;
    storeState.revisions = nextRevs;
    storeState.updatedAt = new Date().toISOString();

    try {
      localStorage.setItem(HAS_EDITS_KEY, '1');
    } catch (e) {}

    return dbSet('cms_state', storeState).then(function () {
      renderCurrentPage();
      if (editorActive) {
        updateTopBarCounts();
        showUndoToast(tr('saved_toast'), revId);
      }
      return { ok: true, revId: revId };
    });
  }

  function restoreRevision(revId) {
    var revs = storeState.revisions || [];
    var target = null;
    for (var i = 0; i < revs.length; i++) {
      if (revs[i].id === revId) {
        target = revs[i];
        break;
      }
    }
    if (!target) return Promise.resolve(false);

    var snapshotBeforeUndo = {
      id: Date.now(),
      createdAt: new Date().toISOString(),
      summaryUk: 'Стан перед відкатом',
      summaryEn: 'State before undo',
      en: deepClone(storeState.en),
      uk: deepClone(storeState.uk),
      photos: deepClone(storeState.photos || {})
    };

    storeState.en = deepClone(target.en);
    storeState.uk = deepClone(target.uk);
    storeState.photos = deepClone(target.photos || {});
    storeState.revisions = [snapshotBeforeUndo].concat(revs).slice(0, 40);
    storeState.updatedAt = new Date().toISOString();

    return dbSet('cms_state', storeState).then(function () {
      renderCurrentPage();
      if (editorActive) {
        updateTopBarCounts();
        showUndoToast(tr('undo_toast'), null);
      }
      return true;
    });
  }

  // --------------------------------------------------------------------------
  // Live Page Rendering (Exact Same CSS & Layout + Optional Inline Edit Chips)
  // --------------------------------------------------------------------------
  function gcalUrl(ev) {
    return (
      'https://calendar.google.com/calendar/render?action=TEMPLATE' +
      '&text=' + encodeURIComponent(ev.title || '') +
      '&dates=' + encodeURIComponent((ev.icsStart || '') + '/' + (ev.icsEnd || '')) +
      '&location=' + encodeURIComponent(ev.venue || '') +
      '&details=' + encodeURIComponent(ev.summary || '')
    );
  }

  function chipBtn(label, attrs, cls) {
    return '<button type="button" class="ham-ed-chip ' + (cls || '') + '" ' + attrs + '>' + esc(label) + '</button>';
  }

  function guardrailBar(sectionLabel) {
    if (!editorActive) return '';
    if (guardrailUnlocked) return '';
    return (
      '<div class="ham-ed-toolbar">' +
      chipBtn('🔒 ' + tr('guardrail_locked') + (sectionLabel ? ' (' + sectionLabel + ')' : ''), 'data-ed-act="unlock-guardrail"', 'ham-ed-chip--lock') +
      '</div>'
    );
  }

  function renderCurrentPage() {
    if (!storeState || !mainEl) return;
    var d = siteLang === 'uk' ? storeState.uk : storeState.en;

    if (pageKey === 'home') renderHome(d);
    else if (pageKey === 'projects') renderProjects(d);
    else if (pageKey === 'events') renderEvents(d);
    else if (pageKey === 'programmes') renderProgrammes(d);
    else if (pageKey === 'about') renderAbout(d);
    else if (pageKey === 'team') renderTeam(d);
    else if (pageKey === 'history') renderHistory(d);
    else if (pageKey === 'digest') renderDigest(d);
    else if (pageKey === 'white-bird') renderWhiteBird(d);
    else if (pageKey === 'volunteer') renderVolunteer(d);
    else if (pageKey === 'donate') renderDonate(d);
    else if (pageKey === 'governance') renderGovernance(d);
    else if (pageKey === 'contact') renderContact(d);

    applyPhotoOverridesToAnyRemainingImages();
  }

  function applyPhotoOverridesToAnyRemainingImages() {
    if (!storeState || !storeState.photos) return;
    var photos = storeState.photos;
    document.querySelectorAll('img').forEach(function (img) {
      var raw = img.getAttribute('data-ham-img') || img.getAttribute('src') || '';
      var clean = raw.split('?')[0];
      var parts = clean.split('/');
      var file = parts[parts.length - 1];
      if (file && photos[file]) {
        img.setAttribute('data-ham-img', file);
        img.src = photos[file];
      }
    });
  }

  function renderHome(d) {
    var hm = d.home;
    var heroCopy = mainEl.querySelector('[data-ham-region="home-hero-copy"]');
    if (heroCopy) {
      var bar = editorActive
        ? '<div class="ham-ed-toolbar">' + chipBtn('✎ ' + tr('btn_edit_text'), 'data-ed-act="edit-page" data-page="home"', 'ham-ed-chip--primary') + '</div>'
        : '';
      heroCopy.setAttribute('data-ham-editable', editorActive ? '1' : '');
      if (!editorActive) heroCopy.removeAttribute('data-ham-editable');
      heroCopy.innerHTML =
        bar +
        '<div class="eyebrow">' + esc(hm.heroEyebrow) + '</div>' +
        '<h1>' + esc(hm.heroTitle) + '</h1>' +
        '<p class="hero__lead">' + esc(hm.heroLead) + '</p>' +
        '<div class="hero__actions">' +
        '<a class="btn btn--crimson" href="./' + esc(hm.heroPrimary.path) + '">' + esc(hm.heroPrimary.label) + '</a>' +
        '<a class="btn btn--outline hero__secondary-desktop" href="./' + esc(hm.heroSecondary.path) + '">' + esc(hm.heroSecondary.label) + '</a>' +
        '<a class="btn btn--outline-light hero__secondary-mobile" href="./' + esc(hm.heroSecondary.path) + '">' + esc(hm.heroSecondary.label) + '</a>' +
        '</div>';
    }

    var heroMedia = mainEl.querySelector('[data-ham-region="home-hero-media"]');
    if (heroMedia) {
      var pBtn = editorActive
        ? chipBtn('📷 ' + tr('btn_replace_photo'), 'data-ed-act="replace-photo" data-file="hero-cambridge-flag.jpg"', 'ham-ed-chip--photo ham-ed-chip--primary')
        : '';
      heroMedia.innerHTML =
        pBtn +
        '<img data-ham-img="hero-cambridge-flag.jpg" src="' + esc(resolveImageSrc('hero-cambridge-flag.jpg')) + '" alt="' + esc(hm.heroPhotoAlt) + '" width="1080" height="1080" fetchpriority="high">';
    }

    var pathways = mainEl.querySelector('[data-ham-region="home-pathways"]');
    if (pathways) {
      var pwCards = (hm.welcomeCards || [])
        .map(function (c) {
          return (
            '<article class="pathway-col"><h3>' + esc(c.title) + '</h3><p>' + esc(c.text) + '</p>' +
            '<a class="inline-link" href="./' + esc(c.path) + '">' + esc(c.linkLabel) + '</a></article>'
          );
        })
        .join('');
      pathways.innerHTML =
        '<div class="container">' +
        (editorActive ? '<div class="ham-ed-toolbar">' + chipBtn('✎ ' + tr('btn_edit_text'), 'data-ed-act="edit-page" data-page="home"') + '</div>' : '') +
        '<div class="band-head"><div class="band-head__copy"><h2>' + esc(hm.welcomeTitle) + '</h2><p class="band-head__lead">' + esc(hm.welcomeLead) + '</p></div></div>' +
        '<div class="pathways-grid">' + pwCards + '</div></div>';
    }

    var actsSec = mainEl.querySelector('[data-ham-region="home-activities"]');
    if (actsSec) {
      var actsHtml = (d.activities || [])
        .map(function (a, i) {
          if (a.hidden && !editorActive) return '';
          var tools = editorActive
            ? '<div class="ham-ed-toolbar--card">' +
              chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-activity" data-idx="' + i + '"') +
              chipBtn('📷 ' + tr('btn_replace_photo'), 'data-ed-act="replace-photo" data-file="' + esc(a.image) + '"') +
              '</div>'
            : '';
          return (
            '<article class="editorial-card' + (a.hidden ? ' ham-ed-hidden-card' : '') + '"' + (editorActive ? ' data-ham-editable="1"' : '') + '>' +
            '<div class="editorial-card__media"><img data-ham-img="' + esc(a.image) + '" src="' + esc(resolveImageSrc(a.image)) + '" alt="' + esc(a.imageAlt) + '" width="1200" height="750" loading="lazy"></div>' +
            '<div class="editorial-card__body"><h3>' + esc(a.title) + '</h3><p>' + esc(a.short) + '</p>' +
            '<div class="editorial-card__footer"><a class="inline-link" href="./programmes/#' + esc(a.id) + '">' + esc(hm.activityCardLinkLabel) + '</a></div></div>' +
            tools + '</article>'
          );
        })
        .join('');
      actsSec.innerHTML =
        '<div class="container"><div class="band-head"><div class="band-head__copy"><h2>' + esc(hm.activitiesTitle) + '</h2><p class="band-head__lead">' + esc(hm.activitiesLead) + '</p></div>' +
        '<a class="btn btn--outline btn--sm" href="./programmes/">' + esc(hm.activitiesAllLabel) + '</a></div>' +
        '<div class="grid-3">' + actsHtml + '</div></div>';
    }

    var projSec = mainEl.querySelector('[data-ham-region="home-projects"]');
    if (projSec) {
      var visible = (d.projects || []).filter(function (p) {
        return !p.hidden;
      });
      var fids = hm.featuredProjectIds || ['coffeehouse', 'children-of-heroes', 'concerts', 'charity-aid'];
      var featured = [];
      fids.forEach(function (fid) {
        for (var k = 0; k < visible.length; k++) {
          if (visible[k].id === fid) {
            featured.push(visible[k]);
            break;
          }
        }
      });
      if (!featured.length) featured = visible.slice(0, 4);
      var projHtml = featured
        .map(function (p) {
          var idx = (d.projects || []).indexOf(p);
          var tools = editorActive
            ? '<div class="ham-ed-toolbar--card">' +
              chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-project" data-idx="' + idx + '"') +
              chipBtn('📷 ' + tr('btn_replace_photo'), 'data-ed-act="replace-photo" data-file="' + esc(p.image) + '"') +
              '</div>'
            : '';
          return (
            '<article class="editorial-card editorial-card--dark editorial-card--horiz"' + (editorActive ? ' data-ham-editable="1"' : '') + '>' +
            '<div class="editorial-card__media"><img data-ham-img="' + esc(p.image) + '" src="' + esc(resolveImageSrc(p.image)) + '" alt="' + esc(p.imageAlt) + '" width="1200" height="750" loading="lazy"></div>' +
            '<div class="editorial-card__body"><div class="editorial-card__meta">' + esc(p.period || '') + '</div><h3>' + esc(p.title) + '</h3><p>' + esc(p.summary) + '</p></div>' +
            tools + '</article>'
          );
        })
        .join('');
      projSec.innerHTML =
        '<div class="container">' +
        (editorActive
          ? '<div class="ham-ed-toolbar">' +
            chipBtn(tr('btn_add_project'), 'data-ed-act="add-project"', 'ham-ed-chip--primary') +
            chipBtn(tr('nav_projects'), 'data-ed-act="open-drawer" data-drawer="projects"') +
            '</div>'
          : '') +
        '<div class="band-head"><div class="band-head__copy"><h2>' + esc(hm.projectsTitle) + '</h2><p class="band-head__lead">' + esc(hm.projectsLead) + '</p></div>' +
        '<a class="btn btn--outline-light btn--sm" href="./projects/">' + esc(hm.projectsAllLabel) + '</a></div>' +
        '<div class="grid-2">' + projHtml + '</div></div>';
    }

    var spotSec = mainEl.querySelector('[data-ham-region="home-spotlights"]');
    if (spotSec) {
      var spotHtml = (hm.spotlights || [])
        .map(function (s) {
          var tools = editorActive
            ? '<div class="ham-ed-toolbar--card">' +
              chipBtn('📷 ' + tr('btn_replace_photo'), 'data-ed-act="replace-photo" data-file="' + esc(s.image) + '"') +
              '</div>'
            : '';
          return (
            '<article class="editorial-card"' + (editorActive ? ' data-ham-editable="1"' : '') + '>' +
            '<div class="editorial-card__media"><img data-ham-img="' + esc(s.image) + '" src="' + esc(resolveImageSrc(s.image)) + '" alt="' + esc(s.imageAlt) + '" width="1200" height="750" loading="lazy"></div>' +
            '<div class="editorial-card__body"><h3>' + esc(s.title) + '</h3><p>' + esc(s.text) + '</p>' +
            '<div class="editorial-card__footer"><a class="inline-link" href="./' + esc(s.path) + '">' + esc(s.linkLabel) + '</a></div></div>' +
            tools + '</article>'
          );
        })
        .join('');

      // Also include any Upcoming events toggled "Show on Home"
      var homeEvents = ((d.eventsPage && d.eventsPage.events) || [])
        .map(function (ev, idx) {
          if (ev.hidden || !ev.showOnHome || ev.section === 'archive') return '';
          var tools = editorActive
            ? '<div class="ham-ed-toolbar--card">' +
              chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-event" data-idx="' + idx + '"') +
              chipBtn(tr('btn_home_on'), 'data-ed-act="event-op" data-op="toggle_home" data-idx="' + idx + '"') +
              '</div>'
            : '';
          return (
            '<article class="editorial-card"' + (editorActive ? ' data-ham-editable="1"' : '') + '>' +
            '<div class="editorial-card__media"><img data-ham-img="' + esc(ev.image) + '" src="' + esc(resolveImageSrc(ev.image)) + '" alt="' + esc(ev.imageAlt) + '" width="1200" height="750" loading="lazy"></div>' +
            '<div class="editorial-card__body"><div class="editorial-card__meta">' + esc(ev.dateLabel || '') + '</div><h3>' + esc(ev.title) + '</h3><p>' + esc(ev.summary) + '</p>' +
            '<div class="editorial-card__footer"><a class="inline-link" href="./events/#' + esc(ev.slug) + '">' + esc(hm.heroSecondary.label) + '</a></div></div>' +
            tools + '</article>'
          );
        })
        .join('');

      spotSec.innerHTML =
        '<div class="container">' +
        (editorActive ? '<div class="ham-ed-toolbar">' + chipBtn(tr('btn_add_event'), 'data-ed-act="add-event"', 'ham-ed-chip--primary') + '</div>' : '') +
        '<div class="band-head"><div class="band-head__copy"><h2>' + esc(hm.spotlightTitle) + '</h2><p class="band-head__lead">' + esc(hm.spotlightLead) + '</p></div></div>' +
        '<div class="grid-2">' + spotHtml + homeEvents + '</div></div>';
    }
  }

  function renderPageHero(d, title, lead, breadcrumb, locked, extraHtml) {
    var hero = mainEl.querySelector('[data-ham-region="page-hero"]');
    if (!hero) return;
    var bar = '';
    if (editorActive) {
      bar = locked && !guardrailUnlocked
        ? guardrailBar(breadcrumb)
        : '<div class="ham-ed-toolbar">' + chipBtn('✎ ' + tr('btn_edit_text'), 'data-ed-act="edit-page" data-page="' + esc(pageKey) + '"', 'ham-ed-chip--primary') + '</div>';
    }
    hero.innerHTML =
      '<div class="container">' +
      bar +
      '<nav aria-label="' + esc(d.a11y.breadcrumb) + '"><ol class="breadcrumbs">' +
      '<li><a href="../">' + esc(d.breadcrumbsHome) + '</a></li><li aria-hidden="true">/</li><li aria-current="page">' + esc(breadcrumb) + '</li>' +
      '</ol></nav>' +
      '<h1>' + esc(title) + '</h1>' +
      '<p class="band-head__lead">' + esc(lead) + '</p>' +
      (extraHtml || '') +
      '</div>';
  }

  function renderProjects(d) {
    var pp = d.projectsPage;
    renderPageHero(d, pp.title, pp.lead, pp.breadcrumb, false);

    var sec = mainEl.querySelector('[data-ham-region="projects-grid"]');
    if (!sec) return;
    var cards = (d.projects || [])
      .map(function (p, i) {
        if (p.hidden && !editorActive) return '';
        var periodHtml = p.period && String(p.period).trim() ? '<div class="editorial-card__meta">' + esc(p.period) + '</div>' : '';
        var tools = editorActive
          ? '<div class="ham-ed-toolbar--card">' +
            (p.hidden ? '<span class="ham-ed-status-tag">' + esc(tr('btn_hide')) + '</span>' : '') +
            chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-project" data-idx="' + i + '"', 'ham-ed-chip--primary') +
            chipBtn('📷', 'data-ed-act="replace-photo" data-file="' + esc(p.image) + '" title="' + esc(tr('btn_replace_photo')) + '"') +
            chipBtn('↑', 'data-ed-act="list-op" data-col="projects" data-op="up" data-idx="' + i + '"') +
            chipBtn('↓', 'data-ed-act="list-op" data-col="projects" data-op="down" data-idx="' + i + '"') +
            chipBtn(p.hidden ? tr('btn_show') : tr('btn_hide'), 'data-ed-act="list-op" data-col="projects" data-op="toggle_hide" data-idx="' + i + '"') +
            chipBtn(tr('btn_delete'), 'data-ed-act="list-op" data-col="projects" data-op="delete" data-idx="' + i + '"', 'ham-ed-chip--danger') +
            '</div>'
          : '';
        return (
          '<article class="editorial-card' + (p.hidden ? ' ham-ed-hidden-card' : '') + '" id="' + esc(p.id) + '"' + (editorActive ? ' data-ham-editable="1"' : '') + '>' +
          '<div class="editorial-card__media"><img data-ham-img="' + esc(p.image) + '" src="' + esc(resolveImageSrc(p.image)) + '" alt="' + esc(p.imageAlt) + '" width="1200" height="750" loading="lazy"></div>' +
          '<div class="editorial-card__body">' + periodHtml + '<h3>' + esc(p.title) + '</h3><p>' + esc(p.summary) + '</p></div>' +
          tools + '</article>'
        );
      })
      .join('');

    var topTools = editorActive
      ? '<div class="ham-ed-toolbar">' + chipBtn(tr('btn_add_project'), 'data-ed-act="add-project"', 'ham-ed-chip--primary') + '</div>'
      : '';
    sec.innerHTML = '<div class="container">' + topTools + '<div class="grid-3">' + cards + '</div></div>';
  }

  function renderEvents(d) {
    var ep = d.eventsPage;
    renderPageHero(d, ep.title, ep.lead, ep.breadcrumb, false);

    function buildCard(ev, idx, isArchive) {
      if (ev.hidden && !editorActive) return '';
      var actions = '';
      if (!isArchive && ev.icsStart) {
        actions =
          '<div class="editorial-card__footer"><div class="btn-group">' +
          '<button type="button" class="btn btn--ink btn--sm" data-ics-download' +
          ' data-slug="' + esc(ev.slug) + '"' +
          ' data-title="' + esc(ev.title) + '"' +
          ' data-start="' + esc(ev.icsStart) + '"' +
          ' data-end="' + esc(ev.icsEnd || ev.icsStart) + '"' +
          ' data-location="' + esc(ev.venue) + '"' +
          ' data-description="' + esc(ev.summary) + '">' + esc(ep.icsBtn) + '</button>' +
          '<a class="btn btn--outline btn--sm" href="' + esc(gcalUrl(ev)) + '" target="_blank" rel="noopener noreferrer">' + esc(ep.gcalBtn) + '</a>' +
          '<a class="inline-link" href="../contact/">' + esc(ep.inquireBtn) + '</a>' +
          '</div></div>';
      }
      var tools = '';
      if (editorActive) {
        tools =
          '<div class="ham-ed-toolbar--card">' +
          (ev.hidden ? '<span class="ham-ed-status-tag">' + esc(tr('btn_hide')) + '</span>' : '') +
          chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-event" data-idx="' + idx + '"', 'ham-ed-chip--primary') +
          chipBtn('📷', 'data-ed-act="replace-photo" data-file="' + esc(ev.image) + '" title="' + esc(tr('btn_replace_photo')) + '"') +
          chipBtn('↑', 'data-ed-act="event-op" data-op="up" data-idx="' + idx + '"') +
          chipBtn('↓', 'data-ed-act="event-op" data-op="down" data-idx="' + idx + '"') +
          (!isArchive
            ? chipBtn(ev.showOnHome ? tr('btn_home_on') : tr('btn_home_off'), 'data-ed-act="event-op" data-op="toggle_home" data-idx="' + idx + '"') +
              chipBtn(tr('btn_archive'), 'data-ed-act="event-op" data-op="archive" data-idx="' + idx + '"')
            : chipBtn(tr('btn_restore'), 'data-ed-act="event-op" data-op="unarchive" data-idx="' + idx + '"')) +
          chipBtn(ev.hidden ? tr('btn_show') : tr('btn_hide'), 'data-ed-act="event-op" data-op="toggle_hide" data-idx="' + idx + '"') +
          chipBtn(tr('btn_delete'), 'data-ed-act="event-op" data-op="delete" data-idx="' + idx + '"', 'ham-ed-chip--danger') +
          '</div>';
      }
      return (
        '<article class="editorial-card' + (ev.hidden ? ' ham-ed-hidden-card' : '') + '" id="' + esc(ev.slug) + '"' + (editorActive ? ' data-ham-editable="1"' : '') + '>' +
        '<div class="editorial-card__media"><img data-ham-img="' + esc(ev.image) + '" src="' + esc(resolveImageSrc(ev.image)) + '" alt="' + esc(ev.imageAlt) + '" width="1200" height="750" loading="lazy"></div>' +
        '<div class="editorial-card__body"><div class="editorial-card__meta">' + esc(ev.dateLabel) + '</div>' +
        '<h3>' + esc(ev.title) + '</h3><p><strong>' + esc(ev.venue) + '</strong></p><p>' + esc(ev.summary) + '</p>' + actions + '</div>' +
        tools + '</article>'
      );
    }

    var upHtml = '';
    var arHtml = '';
    (ep.events || []).forEach(function (ev, i) {
      if (ev.section === 'archive') arHtml += buildCard(ev, i, true);
      else upHtml += buildCard(ev, i, false);
    });

    var upSec = mainEl.querySelector('[data-ham-region="events-upcoming"]');
    if (upSec) {
      upSec.innerHTML =
        '<div class="container">' +
        '<div class="callout" id="venues"><div class="callout__body"><h2>' + esc(ep.venueNoticeTitle) + '</h2><p>' + esc(ep.venueNoticeBody) + '</p></div></div>' +
        '<div class="band-head band-head--spaced"><div class="band-head__copy"><h2>' + esc(ep.upcomingTitle) + '</h2></div>' +
        (editorActive ? chipBtn(tr('btn_add_event'), 'data-ed-act="add-event"', 'ham-ed-chip--primary') : '') +
        '</div><div class="grid-2">' + upHtml + '</div></div>';
    }

    var arSec = mainEl.querySelector('[data-ham-region="events-archive"]');
    if (arSec) {
      arSec.innerHTML =
        '<div class="container"><div class="band-head"><div class="band-head__copy"><h2>' + esc(ep.archiveTitle) + '</h2></div></div>' +
        '<div class="grid-2">' + arHtml + '</div></div>';
    }
  }

  function renderProgrammes(d) {
    var pr = d.programmes;
    renderPageHero(d, pr.title, pr.lead, pr.breadcrumb, false);

    var wrap = mainEl.querySelector('[data-ham-region="programmes-list"]');
    if (wrap) {
      var visIndex = 0;
      wrap.innerHTML = (d.activities || [])
        .map(function (a, i) {
          if (a.hidden && !editorActive) return '';
          var surface = visIndex % 2 === 0 ? 'band--white' : 'band--dark';
          var reverse = visIndex % 2 === 1 ? ' split-spread--reverse' : '';
          visIndex++;
          var bullets = (a.bullets || [])
            .map(function (b) {
              return '<li>' + esc(b) + '</li>';
            })
            .join('');
          var tools = editorActive
            ? '<div class="ham-ed-toolbar">' +
              chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-activity" data-idx="' + i + '"', 'ham-ed-chip--primary') +
              chipBtn('📷 ' + tr('btn_replace_photo'), 'data-ed-act="replace-photo" data-file="' + esc(a.image) + '"') +
              chipBtn('↑', 'data-ed-act="list-op" data-col="activities" data-op="up" data-idx="' + i + '"') +
              chipBtn('↓', 'data-ed-act="list-op" data-col="activities" data-op="down" data-idx="' + i + '"') +
              chipBtn(a.hidden ? tr('btn_show') : tr('btn_hide'), 'data-ed-act="list-op" data-col="activities" data-op="toggle_hide" data-idx="' + i + '"') +
              '</div>'
            : '';
          return (
            '<section class="band ' + surface + (a.hidden ? ' ham-ed-hidden-card' : '') + '" id="' + esc(a.id) + '">' +
            '<div class="container">' + tools + '<div class="split-spread' + reverse + '">' +
            '<div class="split-spread__media"><img data-ham-img="' + esc(a.image) + '" src="' + esc(resolveImageSrc(a.image)) + '" alt="' + esc(a.imageAlt) + '" width="1200" height="750" loading="lazy"></div>' +
            '<div class="split-spread__copy"><h2>' + esc(a.title) + '</h2><p>' + esc(a.body) + '</p><ul>' + bullets + '</ul></div>' +
            '</div></div></section>'
          );
        })
        .join('');
    }
  }

  function renderAbout(d) {
    var ab = d.about;
    renderPageHero(d, ab.title, ab.lead, ab.breadcrumb, false);

    var who = mainEl.querySelector('[data-ham-region="about-who"]');
    if (who) {
      var ps = (ab.whoBody || [])
        .map(function (p) {
          return '<p>' + esc(p) + '</p>';
        })
        .join('');
      var lis = (ab.whoBenefits || [])
        .map(function (b) {
          return '<li>' + esc(b) + '</li>';
        })
        .join('');
      who.innerHTML =
        '<div class="container">' +
        (editorActive ? '<div class="ham-ed-toolbar">' + chipBtn('✎ ' + tr('btn_edit_text'), 'data-ed-act="edit-page" data-page="about"', 'ham-ed-chip--primary') + '</div>' : '') +
        '<div class="grid-2-wide"><div><h2>' + esc(ab.whoTitle) + '</h2>' + ps +
        '<div id="mission" class="anchor-block"><h2>' + esc(ab.missionTitle) + '</h2><p>' + esc(ab.missionBody) + '</p></div></div>' +
        '<aside class="accent-panel" id="who-benefits"><h2>' + esc(ab.whoBenefitsTitle) + '</h2><ul>' + lis + '</ul>' +
        '<div class="editorial-card__footer"><a class="btn btn--crimson btn--sm" href="../programmes/">' + esc(ab.whoBenefitsCta) + '</a></div></aside></div></div>';
    }

    var gal = mainEl.querySelector('[data-ham-region="about-gallery"]');
    if (gal) {
      gal.innerHTML =
        '<div class="container">' +
        (editorActive
          ? '<div class="ham-ed-toolbar">' +
            chipBtn('📷 ' + tr('btn_replace_photo'), 'data-ed-act="replace-photo" data-file="community-vyshyvankas.jpg"', 'ham-ed-chip--primary') +
            chipBtn('✎ ' + tr('btn_edit_text'), 'data-ed-act="edit-page" data-page="about"') +
            '</div>'
          : '') +
        '<div class="band-head"><div class="band-head__copy"><h2>' + esc(ab.galleryTitle) + '</h2></div></div>' +
        '<figure class="gallery-figure"><img data-ham-img="community-vyshyvankas.jpg" src="' + esc(resolveImageSrc('community-vyshyvankas.jpg')) + '" alt="' + esc(ab.galleryAlt) + '" width="1400" height="497" loading="lazy">' +
        '<figcaption>' + esc(ab.galleryCaption) + '</figcaption></figure></div>';
    }
  }

  function renderTeam(d) {
    var tm = d.team;
    renderPageHero(d, tm.title, tm.lead, tm.breadcrumb, false);

    function teamCardsHtml(people, group, dark, editable) {
      var cls = dark ? 'team-card team-card--dark' : 'team-card';
      return (people || [])
        .map(function (p, i) {
          if (p.hidden && !editorActive) return '';
          var photo = p.image
            ? '<div class="team-card__photo"><img data-ham-img="' + esc(p.image) + '" src="' + esc(resolveImageSrc(p.image)) + '" alt="' + esc(p.imageAlt || p.name) + '" width="400" height="400" loading="lazy"></div>'
            : '';
          var creds = p.credentials ? '<p class="team-card__creds">' + esc(p.credentials) + '</p>' : '';
          var tools = editable
            ? '<div class="ham-ed-toolbar--card">' +
              chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-team" data-group="' + group + '" data-idx="' + i + '"', 'ham-ed-chip--primary') +
              chipBtn('↑', 'data-ed-act="list-op" data-col="' + group + '" data-op="up" data-idx="' + i + '"') +
              chipBtn('↓', 'data-ed-act="list-op" data-col="' + group + '" data-op="down" data-idx="' + i + '"') +
              chipBtn(p.hidden ? tr('btn_show') : tr('btn_hide'), 'data-ed-act="list-op" data-col="' + group + '" data-op="toggle_hide" data-idx="' + i + '"') +
              chipBtn(tr('btn_delete'), 'data-ed-act="list-op" data-col="' + group + '" data-op="delete" data-idx="' + i + '"', 'ham-ed-chip--danger') +
              '</div>'
            : '';
          return (
            '<article class="' + cls + (p.hidden ? ' ham-ed-hidden-card' : '') + '"' + (editable ? ' data-ham-editable="1"' : '') + '>' +
            photo + '<div class="team-card__body"><h3>' + esc(p.name) + '</h3><p class="team-card__role">' + esc(p.role) + '</p>' + creds + '</div>' +
            tools + '</article>'
          );
        })
        .join('');
    }

    var trSec = mainEl.querySelector('[data-ham-region="team-trustees"]');
    if (trSec) {
      var canEditTr = editorActive && guardrailUnlocked;
      trSec.innerHTML =
        '<div class="container">' +
        (editorActive && !guardrailUnlocked
          ? guardrailBar(tm.trusteesTitle)
          : canEditTr
            ? '<div class="ham-ed-toolbar">' + chipBtn(tr('btn_add_person') + ' (Trustees)', 'data-ed-act="add-team" data-group="trustees"', 'ham-ed-chip--primary') + '</div>'
            : '') +
        '<div class="band-head"><div class="band-head__copy"><h2>' + esc(tm.trusteesTitle) + '</h2><p class="band-head__lead">' + esc(tm.trusteesLead) + '</p></div></div>' +
        '<div class="grid-3">' + teamCardsHtml(tm.trustees, 'trustees', false, canEditTr) + '</div></div>';
    }

    var kpSec = mainEl.querySelector('[data-ham-region="team-key-people"]');
    if (kpSec) {
      kpSec.innerHTML =
        '<div class="container">' +
        (editorActive ? '<div class="ham-ed-toolbar">' + chipBtn(tr('btn_add_person'), 'data-ed-act="add-team" data-group="keyPeople"', 'ham-ed-chip--primary') + '</div>' : '') +
        '<div class="band-head"><div class="band-head__copy"><h2>' + esc(tm.keyPeopleTitle) + '</h2><p class="band-head__lead">' + esc(tm.keyPeopleLead) + '</p></div></div>' +
        '<div class="grid-3">' + teamCardsHtml(tm.keyPeople, 'keyPeople', true, editorActive) + '</div></div>';
    }
  }

  function renderHistory(d) {
    var hs = d.history;
    var hero = mainEl.querySelector('[data-ham-region="page-hero"]');
    if (hero) {
      var bar = editorActive
        ? '<div class="ham-ed-toolbar">' +
          chipBtn('✎ ' + tr('btn_edit_text'), 'data-ed-act="edit-page" data-page="history"', 'ham-ed-chip--primary') +
          (hs.coverImage ? chipBtn('📷 ' + tr('btn_replace_photo'), 'data-ed-act="replace-photo" data-file="' + esc(hs.coverImage) + '"') : '') +
          '</div>'
        : '';
      var coverHtml = hs.coverImage
        ? '<figure class="page-hero__media"><img data-ham-img="' + esc(hs.coverImage) + '" src="' + esc(resolveImageSrc(hs.coverImage)) + '" alt="' + esc(hs.coverAlt || '') + '" width="611" height="365" fetchpriority="high"></figure>'
        : '';
      hero.innerHTML =
        '<div class="container">' + bar + '<div class="page-hero__split"><div class="page-hero__copy">' +
        '<nav aria-label="' + esc(d.a11y.breadcrumb) + '"><ol class="breadcrumbs"><li><a href="../">' + esc(d.breadcrumbsHome) + '</a></li><li aria-hidden="true">/</li><li aria-current="page">' + esc(hs.breadcrumb) + '</li></ol></nav>' +
        '<h1>' + esc(hs.title) + '</h1><p class="band-head__lead">' + esc(hs.lead) + '</p></div>' + coverHtml + '</div></div>';
    }

    var msSec = mainEl.querySelector('[data-ham-region="history-milestones"]');
    if (msSec) {
      var labels = hs.metaLabels || { date: 'Date', venue: 'Location', attendance: 'Reach' };
      var visCount = 0;
      var entriesHtml = (hs.entries || [])
        .map(function (entry, i) {
          if (entry.hidden && !editorActive) return '';
          visCount++;
          var layoutCls = entry.mediaLayout ? ' history-media--' + esc(entry.mediaLayout) : '';
          var mediaHtml = (entry.media || [])
            .map(function (m) {
              var cap = m.caption ? '<figcaption>' + esc(m.caption) + '</figcaption>' : '';
              if (m.type === 'video') {
                return (
                  '<figure class="history-figure history-figure--video"><div class="history-video-frame">' +
                  '<video class="history-video" controls playsinline preload="metadata" poster="' + esc(resolveImageSrc(m.poster)) + '" width="' + esc(m.width || 832) + '" height="' + esc(m.height || 464) + '">' +
                  '<source src="' + rootRel + 'assets/videos/' + esc(m.src) + '" type="video/mp4"></video></div>' + cap + '</figure>'
                );
              }
              return (
                '<figure class="history-figure history-figure--image"><div class="history-image-frame">' +
                '<img data-ham-img="' + esc(m.src) + '" src="' + esc(resolveImageSrc(m.src)) + '" alt="' + esc(m.alt || entry.title) + '" width="' + esc(m.width || 1200) + '" height="' + esc(m.height || 750) + '" loading="lazy"></div>' + cap + '</figure>'
              );
            })
            .join('');
          var tools = editorActive
            ? '<div class="ham-ed-toolbar">' +
              chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-history" data-idx="' + i + '"', 'ham-ed-chip--primary') +
              chipBtn('↑', 'data-ed-act="list-op" data-col="history" data-op="up" data-idx="' + i + '"') +
              chipBtn('↓', 'data-ed-act="list-op" data-col="history" data-op="down" data-idx="' + i + '"') +
              chipBtn(entry.hidden ? tr('btn_show') : tr('btn_hide'), 'data-ed-act="list-op" data-col="history" data-op="toggle_hide" data-idx="' + i + '"') +
              chipBtn(tr('btn_delete'), 'data-ed-act="list-op" data-col="history" data-op="delete" data-idx="' + i + '"', 'ham-ed-chip--danger') +
              '</div>'
            : '';
          return (
            '<article class="history-entry' + (entry.hidden ? ' ham-ed-hidden-card' : '') + '" id="' + esc(entry.id) + '"' + (editorActive ? ' data-ham-editable="1"' : '') + '>' +
            tools +
            '<div class="history-entry__head"><span class="history-entry__index" aria-hidden="true">' + pad2(visCount) + '</span>' +
            '<div class="history-entry__title-wrap"><h3>' + esc(entry.title) + '</h3>' +
            '<dl class="history-meta">' +
            '<div class="history-meta__item"><dt>' + esc(labels.date) + '</dt><dd>' + esc(entry.date) + '</dd></div>' +
            '<div class="history-meta__item"><dt>' + esc(labels.venue) + '</dt><dd>' + esc(entry.venue) + '</dd></div>' +
            '<div class="history-meta__item"><dt>' + esc(labels.attendance) + '</dt><dd>' + esc(entry.attendance) + '</dd></div>' +
            '</dl></div></div>' +
            '<p class="history-entry__summary">' + esc(entry.summary) + '</p>' +
            (mediaHtml ? '<div class="history-media' + layoutCls + '">' + mediaHtml + '</div>' : '') +
            '</article>'
          );
        })
        .join('');

      msSec.innerHTML =
        '<div class="container"><div class="band-head"><div class="band-head__copy"><h2>' + esc(hs.entriesTitle) + '</h2><p class="band-head__lead">' + esc(hs.entriesLead) + '</p></div>' +
        (editorActive ? chipBtn(tr('btn_add_milestone'), 'data-ed-act="add-history"', 'ham-ed-chip--primary') : '') +
        '</div><div class="history-list">' + entriesHtml + '</div></div>';
    }
  }

  function renderDigest(d) {
    var dg = d.digest;
    renderPageHero(d, dg.title, dg.lead, dg.breadcrumb, false, '<div class="masthead-bar"><strong>' + esc(dg.editorsLabel) + ':</strong> ' + esc(dg.editorsText) + '</div>');

    var wel = mainEl.querySelector('[data-ham-region="digest-welcome"]');
    if (wel) {
      var ps = (dg.welcomeBody || []).map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('');
      wel.innerHTML =
        '<div class="container">' +
        (editorActive ? '<div class="ham-ed-toolbar">' + chipBtn('📷 ' + tr('btn_replace_photo'), 'data-ed-act="replace-photo" data-file="digest-infoham.jpg"', 'ham-ed-chip--primary') + '</div>' : '') +
        '<div class="split-spread split-spread--reverse"><div class="split-spread__copy"><h2>' + esc(dg.welcomeTitle) + '</h2>' + ps + '</div>' +
        '<div class="split-spread__media"><img data-ham-img="digest-infoham.jpg" src="' + esc(resolveImageSrc('digest-infoham.jpg')) + '" alt="' + esc(dg.imageAlt) + '" width="1200" height="750" loading="lazy"></div></div></div>';
    }

    var rub = mainEl.querySelector('[data-ham-region="digest-rubrics"]');
    if (rub) {
      var cards = (dg.rubrics || [])
        .map(function (r, i) {
          if (r.hidden && !editorActive) return '';
          var tools = editorActive
            ? '<div class="ham-ed-toolbar--card">' +
              chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-simple" data-col="digest" data-idx="' + i + '"', 'ham-ed-chip--primary') +
              chipBtn('↑', 'data-ed-act="list-op" data-col="digest" data-op="up" data-idx="' + i + '"') +
              chipBtn('↓', 'data-ed-act="list-op" data-col="digest" data-op="down" data-idx="' + i + '"') +
              chipBtn(r.hidden ? tr('btn_show') : tr('btn_hide'), 'data-ed-act="list-op" data-col="digest" data-op="toggle_hide" data-idx="' + i + '"') +
              chipBtn(tr('btn_delete'), 'data-ed-act="list-op" data-col="digest" data-op="delete" data-idx="' + i + '"', 'ham-ed-chip--danger') +
              '</div>'
            : '';
          return (
            '<article class="editorial-card editorial-card--dark' + (r.hidden ? ' ham-ed-hidden-card' : '') + '"' + (editorActive ? ' data-ham-editable="1"' : '') + '>' +
            '<div class="editorial-card__body"><h3>' + esc(r.title) + '</h3><p>' + esc(r.text) + '</p></div>' + tools + '</article>'
          );
        })
        .join('');
      rub.innerHTML =
        '<div class="container"><div class="band-head"><div class="band-head__copy"><h2>' + esc(dg.rubricsTitle) + '</h2></div>' +
        (editorActive ? chipBtn(tr('btn_add_rubric'), 'data-ed-act="add-simple" data-col="digest"', 'ham-ed-chip--primary') : '') +
        '</div><div class="grid-3">' + cards + '</div></div>';
    }
  }

  function renderWhiteBird(d) {
    var wb = d.whiteBird;
    renderPageHero(d, wb.title, wb.lead, wb.breadcrumb, false);

    var ov = mainEl.querySelector('[data-ham-region="white-bird-overview"]');
    if (ov) {
      var ps = (wb.overviewBody || []).map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('');
      ov.innerHTML =
        '<div class="container">' +
        (editorActive ? '<div class="ham-ed-toolbar">' + chipBtn('📷 ' + tr('btn_replace_photo'), 'data-ed-act="replace-photo" data-file="proj-white-bird.jpg"', 'ham-ed-chip--primary') + '</div>' : '') +
        '<div class="split-spread split-spread--reverse"><div class="split-spread__copy"><h2>' + esc(wb.overviewTitle) + '</h2>' + ps + '</div>' +
        '<div class="split-spread__media"><img data-ham-img="proj-white-bird.jpg" src="' + esc(resolveImageSrc('proj-white-bird.jpg')) + '" alt="' + esc(wb.imageAlt) + '" width="1200" height="750" loading="lazy"></div></div></div>';
    }

    var pil = mainEl.querySelector('[data-ham-region="white-bird-pillars"]');
    if (pil) {
      var num = 0;
      var rows = (wb.pillars || [])
        .map(function (c, i) {
          if (c.hidden && !editorActive) return '';
          num++;
          var tools = editorActive
            ? '<div class="ham-ed-toolbar">' +
              chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-simple" data-col="white_bird" data-idx="' + i + '"') +
              chipBtn('↑', 'data-ed-act="list-op" data-col="white_bird" data-op="up" data-idx="' + i + '"') +
              chipBtn('↓', 'data-ed-act="list-op" data-col="white_bird" data-op="down" data-idx="' + i + '"') +
              chipBtn(c.hidden ? tr('btn_show') : tr('btn_hide'), 'data-ed-act="list-op" data-col="white_bird" data-op="toggle_hide" data-idx="' + i + '"') +
              '</div>'
            : '';
          return (
            '<div class="ledger-row' + (c.hidden ? ' ham-ed-hidden-card' : '') + '">' +
            '<span class="ledger-row__index">' + pad2(num) + '</span>' +
            '<h3 class="ledger-row__title">' + esc(c.title) + '</h3>' +
            '<div class="ledger-row__desc"><p>' + esc(c.text) + '</p>' + tools + '</div></div>'
          );
        })
        .join('');
      pil.innerHTML =
        '<div class="container"><div class="band-head"><div class="band-head__copy"><h2>' + esc(wb.pillarsTitle) + '</h2></div>' +
        (editorActive ? chipBtn(tr('btn_add_stage'), 'data-ed-act="add-simple" data-col="white_bird"', 'ham-ed-chip--primary') : '') +
        '</div><div class="ledger">' + rows + '</div></div>';
    }
  }

  function renderVolunteer(d) {
    var vl = d.volunteer;
    renderPageHero(d, vl.title, vl.lead, vl.breadcrumb, false);

    var rSec = mainEl.querySelector('[data-ham-region="volunteer-roles"]');
    if (rSec) {
      var rolesHtml = (vl.roles || [])
        .map(function (r, i) {
          if (r.hidden && !editorActive) return '';
          var tools = editorActive
            ? '<div class="ham-ed-toolbar">' +
              chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-role" data-idx="' + i + '"') +
              chipBtn(r.hidden ? tr('btn_show') : tr('btn_hide'), 'data-ed-act="list-op" data-col="volunteer_roles" data-op="toggle_hide" data-idx="' + i + '"') +
              '</div>'
            : '';
          return (
            '<article class="accent-panel' + (r.hidden ? ' ham-ed-hidden-card' : '') + '"' + (editorActive ? ' data-ham-editable="1"' : '') + '>' +
            '<div class="editorial-card__meta">' + esc(r.hours) + '</div><h3>' + esc(r.title) + '</h3><p>' + esc(r.text) + '</p>' + tools + '</article>'
          );
        })
        .join('');
      rSec.innerHTML =
        '<div class="container"><div class="band-head"><div class="band-head__copy"><h2>' + esc(vl.rolesTitle) + '</h2><p class="band-head__lead">' + esc(vl.rolesLead) + '</p></div>' +
        (editorActive ? chipBtn(tr('btn_add_role'), 'data-ed-act="add-role"', 'ham-ed-chip--primary') : '') +
        '</div><div class="grid-3">' + rolesHtml + '</div></div>';
    }

    var sup = mainEl.querySelector('[data-ham-region="volunteer-support"]');
    if (sup) {
      sup.innerHTML =
        '<div class="container">' +
        (editorActive ? '<div class="ham-ed-toolbar">' + chipBtn('📷 ' + tr('btn_replace_photo'), 'data-ed-act="replace-photo" data-file="act-volunteers-hall.jpg"', 'ham-ed-chip--primary') + '</div>' : '') +
        '<div class="split-spread split-spread--reverse"><div class="split-spread__copy"><h2>' + esc(vl.supportBoxTitle) + '</h2><p>' + esc(vl.supportBoxText) + '</p>' +
        '<div class="btn-group"><a class="btn btn--crimson btn--sm" href="../contact/">' + esc(vl.supportBoxCta) + '</a></div></div>' +
        '<div class="split-spread__media"><img data-ham-img="act-volunteers-hall.jpg" src="' + esc(resolveImageSrc('act-volunteers-hall.jpg')) + '" alt="' + esc(vl.heroImageAlt) + '" width="1200" height="750" loading="lazy"></div></div></div>';
    }

    var faqSec = mainEl.querySelector('[data-ham-region="volunteer-faq"]');
    if (faqSec) {
      var faqsHtml = (vl.faqs || [])
        .map(function (f, i) {
          if (f.hidden && !editorActive) return '';
          var tools = editorActive
            ? '<div class="ham-ed-toolbar">' +
              chipBtn('✎ ' + tr('btn_edit'), 'data-ed-act="edit-faq" data-idx="' + i + '"') +
              chipBtn(f.hidden ? tr('btn_show') : tr('btn_hide'), 'data-ed-act="list-op" data-col="volunteer_faqs" data-op="toggle_hide" data-idx="' + i + '"') +
              '</div>'
            : '';
          return (
            '<details class="faq-item"' + (i === 0 ? ' open' : '') + '><summary>' + esc(f.q) + '</summary>' +
            '<div class="faq-item__body"><p>' + esc(f.a) + '</p>' + tools + '</div></details>'
          );
        })
        .join('');
      faqSec.innerHTML =
        '<div class="container container--narrow"><div class="band-head"><div class="band-head__copy"><h2>' + esc(vl.faqTitle) + '</h2></div>' +
        (editorActive ? chipBtn(tr('btn_add_faq'), 'data-ed-act="add-faq"', 'ham-ed-chip--primary') : '') +
        '</div><div class="faq-list">' + faqsHtml + '</div></div>';
    }
  }

  function renderDonate(d) {
    var dn = d.donate;
    renderPageHero(d, dn.title, dn.lead, dn.breadcrumb, true);

    var mem = mainEl.querySelector('[data-ham-region="donate-membership"]');
    if (mem) {
      var steps = (dn.membershipSteps || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
      mem.innerHTML =
        '<div class="container">' +
        (editorActive && guardrailUnlocked
          ? '<div class="ham-ed-toolbar">' +
            chipBtn('✎ ' + tr('btn_edit_text'), 'data-ed-act="edit-page" data-page="donate"', 'ham-ed-chip--primary') +
            chipBtn('📷 ' + tr('btn_replace_photo'), 'data-ed-act="replace-photo" data-file="donate-membership.jpg"') +
            '</div>'
          : '') +
        '<div class="split-spread split-spread--reverse"><div class="split-spread__copy"><h2>' + esc(dn.membershipTitle) + '</h2><p>' + esc(dn.membershipBody) + '</p><ul>' + steps + '</ul>' +
        '<div class="btn-group"><a class="btn btn--crimson" href="../contact/">' + esc(dn.membershipBtn) + '</a></div></div>' +
        '<div class="split-spread__media"><img data-ham-img="donate-membership.jpg" src="' + esc(resolveImageSrc('donate-membership.jpg')) + '" alt="' + esc(dn.membershipPhotoAlt) + '" width="1200" height="750" loading="lazy"></div></div></div>';
    }

    var give = mainEl.querySelector('[data-ham-region="donate-give"]');
    if (give) {
      give.innerHTML =
        '<div class="container"><div class="callout"><div class="callout__body"><h2>' + esc(dn.howToGiveTitle) + '</h2><p>' + esc(dn.howToGiveBody) + '</p></div>' +
        '<div class="callout__actions"><div class="btn-group"><a class="btn btn--crimson btn--sm" href="../contact/">' + esc(dn.howToGivePrimaryCta) + '</a>' +
        '<a class="btn btn--outline btn--sm" href="mailto:' + esc(d.email) + '">' + esc(d.email) + '</a></div></div></div></div>';
    }
  }

  function renderGovernance(d) {
    var gv = d.governance;
    renderPageHero(d, gv.title, gv.lead, gv.breadcrumb, true);

    var st = mainEl.querySelector('[data-ham-region="governance-status"]');
    if (st) {
      var notices = (gv.legalNotices || [])
        .map(function (n) {
          return '<article class="accent-panel"><h3>' + esc(n.title) + '</h3><p>' + esc(n.text) + '</p></article>';
        })
        .join('');
      st.innerHTML =
        '<div class="container"><div class="callout"><div class="callout__body"><h2>' + esc(gv.statusTitle) + '</h2><p>' + esc(gv.statusText) + '</p></div></div>' +
        '<div class="grid-3">' + notices + '</div></div>';
    }

    var pb = mainEl.querySelector('[data-ham-region="governance-benefit"]');
    if (pb) {
      pb.innerHTML =
        '<div class="container container--narrow"><div class="band-head"><div class="band-head__copy">' +
        '<h2>' + esc(gv.publicBenefitTitle) + '</h2><p class="band-head__lead">' + esc(gv.publicBenefitBody) + '</p></div></div>' +
        '<div class="btn-group"><a class="btn btn--crimson btn--sm" href="../projects/">' + esc(gv.publicBenefitPrimaryCta) + '</a>' +
        '<a class="btn btn--outline btn--sm" href="../contact/">' + esc(gv.publicBenefitSecondaryCta) + '</a></div></div>';
    }
  }

  function renderContact(d) {
    var ct = d.contact;
    renderPageHero(d, ct.title, ct.lead, ct.breadcrumb, true);
  }

  // --------------------------------------------------------------------------
  // Page Registry & Editable Fields (Side-by-Side UA | EN)
  // --------------------------------------------------------------------------
  var PAGE_REGISTRY = [
    { key: 'home', uk: 'Головна', en: 'Home', path: '', locked: false, photos: ['hero-cambridge-flag.jpg', 'digest-infoham.jpg', 'proj-white-bird.jpg'] },
    { key: 'about', uk: 'Про нас', en: 'About', path: 'about/', locked: false, photos: ['community-vyshyvankas.jpg'] },
    { key: 'team', uk: 'Наша команда', en: 'Our Team', path: 'team/', locked: false, photos: [] },
    { key: 'history', uk: 'Наша історія', en: 'Our History', path: 'history/', locked: false, photos: ['history-banner.jpg', 'history-london-vyshyvanka-2023.jpg', 'history-edutainment-certificate-2024.jpg'] },
    { key: 'programmes', uk: '6 основних напрямків', en: 'Our Work', path: 'programmes/', locked: false, photos: ['act-integration.jpg', 'act-volunteers-hall.jpg', 'heritage-rushnyk.jpg', 'proj-mandrivka-inperson.jpg', 'act-festivals-women.jpg', 'act-seniors-it.jpg'] },
    { key: 'projects', uk: 'Проєкти (16)', en: 'Projects (16)', path: 'projects/', locked: false, photos: ['proj-coffeehouse.jpg', 'proj-white-bird.jpg', 'proj-mandrivka-3day.jpg', 'proj-mandrivka-inperson.jpg', 'proj-cinema-uccd.jpg', 'act-seniors-it.jpg', 'proj-digital-art.jpg', 'proj-children-heroes.jpg', 'act-children-art.jpg', 'proj-youth-dance.jpg', 'proj-fine-art.jpg', 'proj-festivals-fairs.jpg', 'proj-concerts.jpg', 'proj-seniors-rhythmic.jpg', 'proj-legal-support.jpg', 'proj-charity-aid.jpg'] },
    { key: 'events', uk: 'Події та архів', en: 'Events & Archive', path: 'events/', locked: false, photos: ['proj-coffeehouse.jpg', 'proj-mandrivka-inperson.jpg', 'proj-white-bird.jpg', 'proj-concerts.jpg', 'proj-mandrivka-3day.jpg', 'act-seniors-it.jpg'] },
    { key: 'digest', uk: 'Дайджест громади', en: 'Community Digest', path: 'digest/', locked: false, photos: ['digest-infoham.jpg'] },
    { key: 'white-bird', uk: 'Білий Птах', en: 'White Bird', path: 'white-bird/', locked: false, photos: ['proj-white-bird.jpg'] },
    { key: 'volunteer', uk: 'Волонтерство', en: 'Volunteer', path: 'volunteer/', locked: false, photos: ['act-volunteers-hall.jpg'] },
    { key: 'donate', uk: 'Підтримка і фонди', en: 'Donate & Membership', path: 'donate/', locked: true, photos: ['donate-membership.jpg'] },
    { key: 'governance', uk: 'Управління і Конституція', en: 'Governance', path: 'governance/', locked: true, photos: [] },
    { key: 'contact', uk: 'Контакти', en: 'Contact', path: 'contact/', locked: true, photos: [] }
  ];

  function getPageFields(key) {
    var map = {
      home: [
        { p: ['home', 'heroEyebrow'], uk: 'Надзаголовок головної', en: 'Hero eyebrow', t: 'text' },
        { p: ['home', 'heroTitle'], uk: 'Головний заголовок (H1)', en: 'Hero headline (H1)', t: 'text' },
        { p: ['home', 'heroLead'], uk: 'Вступний абзац', en: 'Hero introduction', t: 'textarea' },
        { p: ['home', 'welcomeTitle'], uk: 'Заголовок маршрутів', en: 'Pathways heading', t: 'text' },
        { p: ['home', 'welcomeLead'], uk: 'Опис маршрутів', en: 'Pathways intro', t: 'textarea' },
        { p: ['home', 'activitiesTitle'], uk: 'Заголовок 6 напрямків', en: 'Activities heading', t: 'text' },
        { p: ['home', 'projectsTitle'], uk: 'Заголовок проєктів', en: 'Projects heading', t: 'text' },
        { p: ['home', 'spotlightTitle'], uk: 'Заголовок публікацій', en: 'Publications heading', t: 'text' }
      ],
      about: [
        { p: ['about', 'title'], uk: 'Заголовок сторінки', en: 'Page title', t: 'text' },
        { p: ['about', 'lead'], uk: 'Підзаголовок', en: 'Page lead', t: 'textarea' },
        { p: ['about', 'whoTitle'], uk: 'Заголовок «Хто ми»', en: 'Who We Are title', t: 'text' },
        { p: ['about', 'missionTitle'], uk: 'Заголовок місії', en: 'Mission title', t: 'text' },
        { p: ['about', 'missionBody'], uk: 'Текст місії', en: 'Mission body', t: 'textarea' },
        { p: ['about', 'galleryCaption'], uk: 'Підпис під фото громади', en: 'Community photo caption', t: 'textarea' }
      ],
      team: [
        { p: ['team', 'title'], uk: 'Заголовок сторінки', en: 'Page title', t: 'text' },
        { p: ['team', 'lead'], uk: 'Вступний опис команди', en: 'Team intro', t: 'textarea' },
        { p: ['team', 'trusteesTitle'], uk: 'Заголовок опікунів', en: 'Trustees heading', t: 'text' },
        { p: ['team', 'keyPeopleTitle'], uk: 'Заголовок ключових учасників', en: 'Key People heading', t: 'text' }
      ],
      history: [
        { p: ['history', 'title'], uk: 'Заголовок сторінки', en: 'Page title', t: 'text' },
        { p: ['history', 'lead'], uk: 'Опис архіву історії', en: 'History intro', t: 'textarea' },
        { p: ['history', 'entriesTitle'], uk: 'Заголовок хронології', en: 'Milestones heading', t: 'text' },
        { p: ['history', 'archiveNoteBody'], uk: 'Примітка про наповнення', en: 'Ongoing archive note', t: 'textarea' }
      ],
      programmes: [
        { p: ['programmes', 'title'], uk: 'Заголовок сторінки', en: 'Page title', t: 'text' },
        { p: ['programmes', 'lead'], uk: 'Вступний текст', en: 'Page lead', t: 'textarea' },
        { p: ['programmes', 'transitionTitle'], uk: 'Заголовок заклику внизу', en: 'Bottom CTA heading', t: 'text' },
        { p: ['programmes', 'transitionBody'], uk: 'Текст заклику внизу', en: 'Bottom CTA body', t: 'textarea' }
      ],
      projects: [
        { p: ['projectsPage', 'title'], uk: 'Заголовок сторінки', en: 'Page title', t: 'text' },
        { p: ['projectsPage', 'lead'], uk: 'Вступний опис', en: 'Page lead', t: 'textarea' }
      ],
      events: [
        { p: ['eventsPage', 'title'], uk: 'Заголовок афіші', en: 'Events title', t: 'text' },
        { p: ['eventsPage', 'lead'], uk: 'Опис афіші', en: 'Events lead', t: 'textarea' },
        { p: ['eventsPage', 'venueNoticeTitle'], uk: 'Заголовок примітки про локації', en: 'Venue notice title', t: 'text' },
        { p: ['eventsPage', 'venueNoticeBody'], uk: 'Текст примітки про локації', en: 'Venue notice text', t: 'textarea' }
      ],
      digest: [
        { p: ['digest', 'title'], uk: 'Заголовок Дайджесту', en: 'Digest title', t: 'text' },
        { p: ['digest', 'lead'], uk: 'Опис Дайджесту', en: 'Digest lead', t: 'textarea' },
        { p: ['digest', 'editorsText'], uk: 'Склад редакції', en: 'Editorial team', t: 'text' },
        { p: ['digest', 'volunteerBody'], uk: 'Заклик до авторів', en: 'Call for contributors', t: 'textarea' }
      ],
      'white-bird': [
        { p: ['whiteBird', 'title'], uk: 'Заголовок сторінки', en: 'Page title', t: 'text' },
        { p: ['whiteBird', 'lead'], uk: 'Вступний опис', en: 'Page lead', t: 'textarea' },
        { p: ['whiteBird', 'ctaTitle'], uk: 'Заголовок подання творів', en: 'Submission CTA title', t: 'text' },
        { p: ['whiteBird', 'ctaText'], uk: 'Інструкція подання творів', en: 'Submission CTA text', t: 'textarea' }
      ],
      volunteer: [
        { p: ['volunteer', 'title'], uk: 'Заголовок сторінки', en: 'Page title', t: 'text' },
        { p: ['volunteer', 'lead'], uk: 'Вступний текст', en: 'Page lead', t: 'textarea' },
        { p: ['volunteer', 'supportBoxTitle'], uk: 'Заголовок підтримки волонтерів', en: 'Volunteer support title', t: 'text' },
        { p: ['volunteer', 'supportBoxText'], uk: 'Текст підтримки волонтерів', en: 'Volunteer support text', t: 'textarea' }
      ],
      donate: [
        { p: ['donate', 'title'], uk: 'Заголовок сторінки', en: 'Page title', t: 'text' },
        { p: ['donate', 'lead'], uk: 'Вступний опис', en: 'Page lead', t: 'textarea' },
        { p: ['donate', 'membershipBody'], uk: 'Опис членства', en: 'Membership body', t: 'textarea' },
        { p: ['donate', 'howToGiveBody'], uk: 'Інструкція внесків і банківська назва', en: 'How to give & bank notice', t: 'textarea' }
      ],
      governance: [
        { p: ['governance', 'title'], uk: 'Заголовок сторінки', en: 'Page title', t: 'text' },
        { p: ['governance', 'lead'], uk: 'Вступний опис', en: 'Page lead', t: 'textarea' },
        { p: ['governance', 'statusText'], uk: 'Статус реєстрації Charity Commission', en: 'Charity Commission status', t: 'textarea' },
        { p: ['governance', 'publicBenefitBody'], uk: 'Заява Public Benefit', en: 'Public Benefit statement', t: 'textarea' }
      ],
      contact: [
        { p: ['contact', 'title'], uk: 'Заголовок контактів', en: 'Contact title', t: 'text' },
        { p: ['contact', 'lead'], uk: 'Вступний текст', en: 'Contact lead', t: 'textarea' }
      ]
    };
    return map[key] || [];
  }

  function getNested(obj, path) {
    var cur = obj;
    for (var i = 0; i < path.length; i++) {
      if (!cur || typeof cur !== 'object') return '';
      cur = cur[path[i]];
    }
    return typeof cur === 'string' ? cur : '';
  }

  function setNested(obj, path, val) {
    var cur = obj;
    for (var i = 0; i < path.length - 1; i++) {
      if (!cur[path[i]] || typeof cur[path[i]] !== 'object') cur[path[i]] = {};
      cur = cur[path[i]];
    }
    cur[path[path.length - 1]] = val;
  }

  // --------------------------------------------------------------------------
  // UI Chrome: Top Editor Bar, Password Modal, Drawers, 1-Click Undo Toast
  // --------------------------------------------------------------------------
  function ensureUiRoot() {
    if (uiRoot) return uiRoot;
    uiRoot = document.createElement('div');
    uiRoot.id = 'ham-editor-root';
    document.body.appendChild(uiRoot);
    return uiRoot;
  }

  function syncTopBarHeight() {
    if (!barEl) return;
    var h = barEl.offsetHeight || 58;
    document.documentElement.style.setProperty('--ham-ed-bar-h', h + 'px');
  }

  function countNewEnquiries() {
    if (!storeState || !storeState.enquiries) return 0;
    return storeState.enquiries.filter(function (e) {
      return e.status === 'new';
    }).length;
  }

  function mountEditorBar() {
    ensureUiRoot();
    if (barEl) barEl.remove();
    barEl = document.createElement('div');
    barEl.className = 'ham-ed-bar';
    barEl.setAttribute('role', 'region');
    barEl.setAttribute('aria-label', tr('mode_badge'));

    var newEnq = countNewEnquiries();
    var otherUi = uiLang === 'uk' ? 'en' : 'uk';

    barEl.innerHTML =
      '<div class="ham-ed-bar__inner">' +
      '<div class="ham-ed-bar__left">' +
      '<span class="ham-ed-badge"><span class="ham-ed-badge__dot" aria-hidden="true"></span>' + esc(tr('mode_badge')) + '</span>' +
      '<nav class="ham-ed-nav" aria-label="Editor navigation">' +
      '<button type="button" class="ham-ed-btn" data-ed-act="open-drawer" data-drawer="overview">' + esc(tr('nav_overview')) + '</button>' +
      '<button type="button" class="ham-ed-btn ham-ed-btn--primary" data-ed-act="add-event">' + esc(tr('nav_add_event')) + '</button>' +
      '<button type="button" class="ham-ed-btn" data-ed-act="open-drawer" data-drawer="projects">' + esc(tr('nav_projects')) + '</button>' +
      '<button type="button" class="ham-ed-btn" data-ed-act="open-drawer" data-drawer="pages">' + esc(tr('nav_pages')) + '</button>' +
      '<button type="button" class="ham-ed-btn" data-ed-act="open-drawer" data-drawer="enquiries">' + esc(tr('nav_enquiries')) +
      (newEnq > 0 ? ' <span class="ham-ed-count" data-ed-enq-count>' + newEnq + '</span>' : '') + '</button>' +
      '</nav></div>' +
      '<div class="ham-ed-bar__right">' +
      '<button type="button" class="ham-ed-btn" data-ed-act="open-drawer" data-drawer="help">' + esc(tr('btn_help')) + '</button>' +
      '<button type="button" class="ham-ed-btn" data-ed-act="switch-ui-lang">' + (otherUi === 'en' ? 'EN' : 'UA') + '</button>' +
      '<button type="button" class="ham-ed-btn" data-ed-act="exit-editor">' + esc(tr('btn_exit')) + '</button>' +
      '</div></div>';

    uiRoot.appendChild(barEl);
    syncTopBarHeight();
  }

  function updateTopBarCounts() {
    if (!barEl) return;
    mountEditorBar();
  }

  function showUndoToast(message, revId) {
    ensureUiRoot();
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'ham-ed-toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      uiRoot.appendChild(toastEl);
    }
    if (toastTimer) clearTimeout(toastTimer);
    toastEl.hidden = false;
    toastEl.innerHTML =
      '<span>' + esc(message) + '</span>' +
      '<div class="ham-ed-toast__actions">' +
      (revId ? '<button type="button" class="ham-ed-btn ham-ed-btn--sm" data-ed-act="undo-rev" data-rev="' + revId + '">' + esc(tr('btn_undo')) + '</button>' : '') +
      '<button type="button" class="ham-ed-btn ham-ed-btn--sm" data-ed-act="dismiss-toast">✕</button>' +
      '</div>';
    toastTimer = setTimeout(function () {
      if (toastEl) toastEl.hidden = true;
    }, 12000);
  }

  function closeActiveModal(force) {
    if (!activeBackdrop) return;
    if (!force && dirtyForm && !window.confirm(tr('unsaved_confirm'))) {
      return;
    }
    dirtyForm = false;
    activeBackdrop.remove();
    activeBackdrop = null;
  }

  function openModalBox(title, bodyHtml, onMount) {
    closeActiveModal(true);
    ensureUiRoot();
    var bd = document.createElement('div');
    bd.className = 'ham-ed-backdrop';
    bd.innerHTML =
      '<div class="ham-ed-modal" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<h2 style="margin:0 0 0.5rem;font-size:1.25rem;color:#102033;font-family:var(--font-sans,Inter,sans-serif);">' + esc(title) + '</h2>' +
      bodyHtml + '</div>';
    bd.addEventListener('click', function (ev) {
      if (ev.target === bd) closeActiveModal(false);
    });
    uiRoot.appendChild(bd);
    activeBackdrop = bd;
    if (onMount) onMount(bd);
  }

  function openDrawer(title, bodyHtml, footHtml, onMount) {
    closeActiveModal(true);
    ensureUiRoot();
    var bd = document.createElement('div');
    bd.className = 'ham-ed-backdrop ham-ed-backdrop--drawer';
    bd.innerHTML =
      '<div class="ham-ed-drawer" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
      '<div class="ham-ed-drawer__head"><h2>' + esc(title) + '</h2>' +
      '<button type="button" class="ham-ed-btn ham-ed-btn--sm" data-ed-act="close-modal">' + esc(tr('btn_close')) + '</button></div>' +
      '<div class="ham-ed-drawer__body">' + bodyHtml + '</div>' +
      (footHtml ? '<div class="ham-ed-drawer__foot">' + footHtml + '</div>' : '') +
      '</div>';
    bd.addEventListener('click', function (ev) {
      if (ev.target === bd) closeActiveModal(false);
    });
    uiRoot.appendChild(bd);
    activeBackdrop = bd;

    bd.querySelectorAll('form').forEach(function (f) {
      f.addEventListener('input', function () {
        dirtyForm = true;
      });
      f.addEventListener('change', function () {
        dirtyForm = true;
      });
    });

    if (onMount) onMount(bd);
  }

  // --------------------------------------------------------------------------
  // Password Gate Modal (Salted SHA-256 Verification)
  // --------------------------------------------------------------------------
  function openPasswordModal() {
    var html =
      '<p class="ham-ed-hint" style="margin-bottom:1rem;">' + esc(tr('login_lead')) + '</p>' +
      '<div id="ham-pw-err" class="ham-ed-alert ham-ed-alert--err" hidden></div>' +
      '<form id="ham-pw-form">' +
      '<div class="ham-ed-field"><label for="ham-pw-input">' + esc(tr('login_placeholder')) + '</label>' +
      '<input id="ham-pw-input" name="password" type="password" autocomplete="current-password" required></div>' +
      '<div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.75rem;">' +
      '<button type="submit" class="ham-ed-btn ham-ed-btn--primary ham-ed-btn--lg" style="flex:1;">' + esc(tr('login_submit')) + '</button>' +
      '<button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="close-modal">' + esc(tr('login_cancel')) + '</button>' +
      '</div></form>';

    openModalBox(tr('login_title'), html, function (bd) {
      var input = bd.querySelector('#ham-pw-input');
      var errBox = bd.querySelector('#ham-pw-err');
      var form = bd.querySelector('#ham-pw-form');
      if (input) input.focus();

      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (Date.now() < lockUntil) {
          errBox.textContent = tr('login_rate');
          errBox.hidden = false;
          return;
        }
        var pw = String(input.value || '');
        sha256Hex(AUTH_SALT + pw).then(function (digest) {
          if (digest === AUTH_HASH) {
            wrongAttempts = 0;
            try {
              sessionStorage.setItem(SESSION_KEY, '1');
            } catch (e) {}
            closeActiveModal(true);
            activateEditorMode();
          } else {
            wrongAttempts++;
            if (wrongAttempts >= 5) {
              lockUntil = Date.now() + 30000;
              wrongAttempts = 0;
              errBox.textContent = tr('login_rate');
            } else {
              errBox.textContent = tr('login_err');
            }
            errBox.hidden = false;
            input.value = '';
            input.focus();
          }
        });
      });
    });
  }

  function activateEditorMode() {
    ensureStateLoaded().then(function () {
      editorActive = true;
      document.documentElement.classList.add('ham-editor-on');
      mountEditorBar();
      renderCurrentPage();
    });
  }

  function deactivateEditorMode() {
    closeActiveModal(true);
    editorActive = false;
    document.documentElement.classList.remove('ham-editor-on');
    document.documentElement.style.removeProperty('--ham-ed-bar-h');
    if (barEl) {
      barEl.remove();
      barEl = null;
    }
    if (toastEl) toastEl.hidden = true;
    try {
      sessionStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(GUARDRAIL_KEY);
    } catch (e) {}
    guardrailUnlocked = false;
    renderCurrentPage();
  }

  // --------------------------------------------------------------------------
  // Drawer 1: Overview (5 Big Quick Actions, Live Counters, Revisions, Backup)
  // --------------------------------------------------------------------------
  function openOverviewDrawer() {
    var upcoming = ((storeState.en.eventsPage && storeState.en.eventsPage.events) || []).filter(function (e) {
      return !e.hidden && e.section !== 'archive';
    }).length;
    var activeProj = (storeState.en.projects || []).filter(function (p) {
      return !p.hidden;
    }).length;
    var newEnq = countNewEnquiries();
    var revCount = (storeState.revisions || []).length;

    var body =
      '<p class="ham-ed-hint" style="margin-bottom:1rem;">' + esc(tr('overview_lead')) + '</p>' +
      '<div class="ham-ed-stats">' +
      '<div class="ham-ed-stat"><span class="ham-ed-stat__num">' + upcoming + '</span><span class="ham-ed-stat__lbl">' + esc(tr('stat_upcoming')) + '</span></div>' +
      '<div class="ham-ed-stat"><span class="ham-ed-stat__num">' + activeProj + '</span><span class="ham-ed-stat__lbl">' + esc(tr('stat_projects')) + '</span></div>' +
      '<div class="ham-ed-stat"><span class="ham-ed-stat__num">' + newEnq + '</span><span class="ham-ed-stat__lbl">' + esc(tr('stat_enquiries')) + '</span></div>' +
      '<div class="ham-ed-stat"><span class="ham-ed-stat__num">' + revCount + '</span><span class="ham-ed-stat__lbl">' + esc(tr('stat_revisions')) + '</span></div>' +
      '</div>' +
      '<div class="ham-ed-quick-grid">' +
      '<button type="button" class="ham-ed-quick-tile ham-ed-quick-tile--primary" data-ed-act="add-event"><span class="ham-ed-quick-tile__title">' + esc(tr('qa_event_t')) + '</span><span class="ham-ed-quick-tile__desc">' + esc(tr('qa_event_d')) + '</span></button>' +
      '<button type="button" class="ham-ed-quick-tile" data-ed-act="open-drawer" data-drawer="pages" data-focus="photos"><span class="ham-ed-quick-tile__title">' + esc(tr('qa_photo_t')) + '</span><span class="ham-ed-quick-tile__desc">' + esc(tr('qa_photo_d')) + '</span></button>' +
      '<button type="button" class="ham-ed-quick-tile" data-ed-act="open-drawer" data-drawer="pages"><span class="ham-ed-quick-tile__title">' + esc(tr('qa_page_t')) + '</span><span class="ham-ed-quick-tile__desc">' + esc(tr('qa_page_d')) + '</span></button>' +
      '<button type="button" class="ham-ed-quick-tile" data-ed-act="open-drawer" data-drawer="projects"><span class="ham-ed-quick-tile__title">' + esc(tr('qa_proj_t')) + '</span><span class="ham-ed-quick-tile__desc">' + esc(tr('qa_proj_d')) + '</span></button>' +
      '<button type="button" class="ham-ed-quick-tile" data-ed-act="open-drawer" data-drawer="enquiries"><span class="ham-ed-quick-tile__title">' + esc(tr('qa_enq_t')) + ' (' + newEnq + ')</span><span class="ham-ed-quick-tile__desc">' + esc(tr('qa_enq_d')) + '</span></button>' +
      '</div>' +
      '<h3 style="margin:1.1rem 0 0.65rem;font-size:15px;color:#102033;font-family:var(--font-sans,Inter,sans-serif);">' + esc(tr('tools_title')) + '</h3>' +
      '<div style="display:flex;flex-wrap:wrap;gap:0.45rem;">' +
      '<button type="button" class="ham-ed-btn" data-ed-act="open-drawer" data-drawer="revisions">' + esc(tr('btn_revisions')) + ' (' + revCount + ')</button>' +
      '<button type="button" class="ham-ed-btn" data-ed-act="export-json">' + esc(tr('btn_export')) + '</button>' +
      '<label class="ham-ed-btn" style="cursor:pointer;">' + esc(tr('btn_import')) + '<input type="file" accept="application/json" data-ed-import hidden></label>' +
      '<button type="button" class="ham-ed-btn ham-ed-btn--danger" data-ed-act="reset-site">' + esc(tr('btn_reset')) + '</button>' +
      '</div>';

    openDrawer(tr('overview_title'), body, '', function (bd) {
      var imp = bd.querySelector('[data-ed-import]');
      if (imp) {
        imp.addEventListener('change', function () {
          var f = imp.files && imp.files[0];
          if (!f) return;
          var r = new FileReader();
          r.onload = function () {
            try {
              var parsed = JSON.parse(String(r.result || ''));
              if (!parsed.en || !parsed.uk) throw new Error('bad');
              var err = validateContent(parsed.en, parsed.uk);
              if (err) {
                window.alert(err);
                return;
              }
              storeState.en = sanitizeTree(parsed.en);
              storeState.uk = sanitizeTree(parsed.uk);
              storeState.photos = parsed.photos || {};
              storeState.enquiries = parsed.enquiries || storeState.enquiries || [];
              localStorage.setItem(HAS_EDITS_KEY, '1');
              dbSet('cms_state', storeState).then(function () {
                closeActiveModal(true);
                renderCurrentPage();
                showUndoToast(tr('import_done'), null);
              });
            } catch (e) {
              window.alert(tr('import_err'));
            }
          };
          r.readAsText(f);
        });
      }
    });
  }

  // --------------------------------------------------------------------------
  // Drawer 2: 3-Click Add / Edit Event (Auto .ics + Google Calendar + Photo)
  // --------------------------------------------------------------------------
  function openEventForm(editIdx) {
    var isEdit = typeof editIdx === 'number' && editIdx >= 0;
    var evEn = isEdit ? storeState.en.eventsPage.events[editIdx] : null;
    var evUk = isEdit ? storeState.uk.eventsPage.events[editIdx] : null;
    var dtDefault = evEn && evEn.startIso ? String(evEn.startIso).slice(0, 16) : '';
    var dtEndDefault = evEn && evEn.endIso ? String(evEn.endIso).slice(0, 16) : '';

    var body =
      '<div id="ham-form-err" class="ham-ed-alert ham-ed-alert--err" hidden></div>' +
      '<form id="ham-event-form">' +
      '<div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="ev_tuk">Назва події (UA)</label><input id="ev_tuk" name="title_uk" type="text" required value="' + esc(evUk ? evUk.title : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="ev_ten">Event title (EN) <button type="button" class="ham-ed-btn ham-ed-btn--sm" data-copy-from="ev_tuk" data-copy-to="ev_ten">' + esc(tr('btn_copy_ua')) + '</button></label><input id="ev_ten" name="title_en" type="text" value="' + esc(evEn ? evEn.title : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="ev_start">Date &amp; time <span class="ham-ed-tip" title="' + esc(tr('tip_ics')) + '">?</span></label><input id="ev_start" name="start_dt" type="datetime-local" value="' + esc(dtDefault) + '"></div>' +
      '<div class="ham-ed-field"><label for="ev_end">End time (optional)</label><input id="ev_end" name="end_dt" type="datetime-local" value="' + esc(dtEndDefault) + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="ev_vuk">Місце проведення (UA)</label><input id="ev_vuk" name="venue_uk" type="text" placeholder="Cambridge Central Library" value="' + esc(evUk ? evUk.venue : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="ev_ven">Venue (EN) <button type="button" class="ham-ed-btn ham-ed-btn--sm" data-copy-from="ev_vuk" data-copy-to="ev_ven">' + esc(tr('btn_copy_ua')) + '</button></label><input id="ev_ven" name="venue_en" type="text" placeholder="Cambridge Central Library" value="' + esc(evEn ? evEn.venue : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="ev_suk">Короткий опис (UA)</label><textarea id="ev_suk" name="summary_uk" required>' + esc(evUk ? evUk.summary : '') + '</textarea></div>' +
      '<div class="ham-ed-field"><label for="ev_sen">Short summary (EN) <button type="button" class="ham-ed-btn ham-ed-btn--sm" data-copy-from="ev_suk" data-copy-to="ev_sen">' + esc(tr('btn_copy_ua')) + '</button></label><textarea id="ev_sen" name="summary_en">' + esc(evEn ? evEn.summary : '') + '</textarea></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="ev_photo">Photo (optional) <span class="ham-ed-tip" title="' + esc(tr('tip_photo')) + '">?</span></label><input id="ev_photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp"><p id="ev_photo_info" class="ham-ed-hint"></p></div>' +
      '<div class="ham-ed-field" style="justify-content:center;"><label class="ham-ed-checkbox"><input type="checkbox" name="show_home" value="1"' + (evEn && evEn.showOnHome ? ' checked' : '') + '> ' + esc(tr('btn_home_off')) + '</label></div>' +
      '</div></form>';

    var foot =
      '<button type="submit" form="ham-event-form" class="ham-ed-btn ham-ed-btn--primary ham-ed-btn--lg">' + esc(isEdit ? tr('btn_save') : tr('btn_publish_event')) + '</button>' +
      '<button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="close-modal">' + esc(tr('btn_cancel')) + '</button>';

    openDrawer(isEdit ? tr('btn_edit') : tr('btn_add_event'), body, foot, function (bd) {
      var form = bd.querySelector('#ham-event-form');
      var errBox = bd.querySelector('#ham-form-err');
      var photoInput = bd.querySelector('#ev_photo');
      var photoInfo = bd.querySelector('#ev_photo_info');
      var optimizedPhoto = null;

      photoInput.addEventListener('change', function () {
        var f = photoInput.files && photoInput.files[0];
        if (!f) return;
        optimizeImageFile(f)
          .then(function (opt) {
            optimizedPhoto = opt;
            photoInfo.textContent = 'OK: ' + opt.width + 'x' + opt.height + 'px (' + opt.sizeKb + ' KB)';
          })
          .catch(function (e) {
            errBox.textContent = e.message;
            errBox.hidden = false;
          });
      });

      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var fd = new FormData(form);
        var tUk = String(fd.get('title_uk') || '').trim();
        var tEn = String(fd.get('title_en') || '').trim() || tUk;
        if (!tUk) tUk = tEn;
        var vUk = String(fd.get('venue_uk') || '').trim() || 'Кембридж, Велика Британія';
        var vEn = String(fd.get('venue_en') || '').trim() || 'Cambridge, United Kingdom';
        var sUk = String(fd.get('summary_uk') || '').trim();
        var sEn = String(fd.get('summary_en') || '').trim() || sUk;
        if (!sUk) sUk = sEn;
        var showHome = fd.get('show_home') === '1';

        var dtStartVal = String(fd.get('start_dt') || '').trim();
        var dtEndVal = String(fd.get('end_dt') || '').trim();
        var startDate = dtStartVal ? new Date(dtStartVal) : new Date(Date.now() + 14 * 86400000);
        if (isNaN(startDate.getTime())) startDate = new Date(Date.now() + 14 * 86400000);
        var endDate = dtEndVal ? new Date(dtEndVal) : new Date(startDate.getTime() + 7200000);
        if (isNaN(endDate.getTime())) endDate = new Date(startDate.getTime() + 7200000);

        function toIcs(dObj) {
          return dObj.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
        }
        var dateLabelEn = startDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
        var dateLabelUk = startDate.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
        var slug = isEdit ? evEn.slug : slugify(tEn, 'event') + '-' + startDate.toISOString().slice(0, 10).replace(/-/g, '');
        var imgFile = isEdit ? evEn.image : 'proj-concerts.jpg';

        commitChange(
          function (en, uk, photos) {
            if (optimizedPhoto) {
              imgFile = 'event-' + slug + '.jpg';
              photos[imgFile] = optimizedPhoto.dataUrl;
            }
            var objEn = {
              slug: slug,
              section: isEdit ? evEn.section : 'upcoming',
              showOnHome: showHome,
              title: tEn,
              dateLabel: isEdit && !dtStartVal ? evEn.dateLabel : dateLabelEn,
              venue: vEn,
              image: imgFile,
              imageAlt: tEn + ' - Ukrainian HAM Cambridge',
              startIso: startDate.toISOString(),
              endIso: endDate.toISOString(),
              icsStart: toIcs(startDate),
              icsEnd: toIcs(endDate),
              summary: sEn
            };
            var objUk = {
              slug: slug,
              section: isEdit ? evUk.section : 'upcoming',
              showOnHome: showHome,
              title: tUk,
              dateLabel: isEdit && !dtStartVal ? evUk.dateLabel : dateLabelUk,
              venue: vUk,
              image: imgFile,
              imageAlt: tUk + ' - Ukrainian HAM Кембридж',
              startIso: startDate.toISOString(),
              endIso: endDate.toISOString(),
              icsStart: toIcs(startDate),
              icsEnd: toIcs(endDate),
              summary: sUk
            };
            if (isEdit) {
              en.eventsPage.events[editIdx] = objEn;
              uk.eventsPage.events[editIdx] = objUk;
            } else {
              en.eventsPage.events.unshift(objEn);
              uk.eventsPage.events.unshift(objUk);
            }
          },
          (isEdit ? 'Оновлено подію: ' : 'Додано подію: ') + tUk,
          (isEdit ? 'Updated event: ' : 'Added event: ') + tEn
        ).then(function (res) {
          if (!res.ok) {
            errBox.textContent = res.error;
            errBox.hidden = false;
            return;
          }
          dirtyForm = false;
          closeActiveModal(true);
        });
      });
    });
  }

  // --------------------------------------------------------------------------
  // Drawer 3: Projects / History / Digest / White Bird Manager + Item Forms
  // --------------------------------------------------------------------------
  function openProjectForm(editIdx) {
    var isEdit = typeof editIdx === 'number' && editIdx >= 0;
    var pEn = isEdit ? storeState.en.projects[editIdx] : null;
    var pUk = isEdit ? storeState.uk.projects[editIdx] : null;

    var body =
      '<div id="ham-form-err" class="ham-ed-alert ham-ed-alert--err" hidden></div>' +
      '<form id="ham-proj-form">' +
      '<div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="pr_tuk">Назва проєкту (UA)</label><input id="pr_tuk" name="title_uk" type="text" required value="' + esc(pUk ? pUk.title : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="pr_ten">Project title (EN) <button type="button" class="ham-ed-btn ham-ed-btn--sm" data-copy-from="pr_tuk" data-copy-to="pr_ten">' + esc(tr('btn_copy_ua')) + '</button></label><input id="pr_ten" name="title_en" type="text" value="' + esc(pEn ? pEn.title : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="pr_puk">Період / місце (UA)</label><input id="pr_puk" name="period_uk" type="text" placeholder="2026 - дотепер" value="' + esc(pUk ? pUk.period || '' : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="pr_pen">Period / place (EN)</label><input id="pr_pen" name="period_en" type="text" placeholder="2026 - present" value="' + esc(pEn ? pEn.period || '' : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="pr_suk">Короткий опис (UA)</label><textarea id="pr_suk" name="summary_uk" required>' + esc(pUk ? pUk.summary : '') + '</textarea></div>' +
      '<div class="ham-ed-field"><label for="pr_sen">Short summary (EN) <button type="button" class="ham-ed-btn ham-ed-btn--sm" data-copy-from="pr_suk" data-copy-to="pr_sen">' + esc(tr('btn_copy_ua')) + '</button></label><textarea id="pr_sen" name="summary_en">' + esc(pEn ? pEn.summary : '') + '</textarea></div>' +
      '</div><div class="ham-ed-field"><label for="pr_photo">Photo (optional) <span class="ham-ed-tip" title="' + esc(tr('tip_photo')) + '">?</span></label><input id="pr_photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp"><p id="pr_photo_info" class="ham-ed-hint"></p></div>' +
      '</form>';

    var foot =
      '<button type="submit" form="ham-proj-form" class="ham-ed-btn ham-ed-btn--primary ham-ed-btn--lg">' + esc(tr('btn_save')) + '</button>' +
      '<button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="close-modal">' + esc(tr('btn_cancel')) + '</button>';

    openDrawer(isEdit ? tr('btn_edit') : tr('btn_add_project'), body, foot, function (bd) {
      var form = bd.querySelector('#ham-proj-form');
      var errBox = bd.querySelector('#ham-form-err');
      var photoInput = bd.querySelector('#pr_photo');
      var photoInfo = bd.querySelector('#pr_photo_info');
      var optimized = null;

      photoInput.addEventListener('change', function () {
        var f = photoInput.files && photoInput.files[0];
        if (!f) return;
        optimizeImageFile(f)
          .then(function (opt) {
            optimized = opt;
            photoInfo.textContent = 'OK: ' + opt.width + 'x' + opt.height + 'px (' + opt.sizeKb + ' KB)';
          })
          .catch(function (e) {
            errBox.textContent = e.message;
            errBox.hidden = false;
          });
      });

      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var fd = new FormData(form);
        var tUk = String(fd.get('title_uk') || '').trim();
        var tEn = String(fd.get('title_en') || '').trim() || tUk;
        var pUkV = String(fd.get('period_uk') || '').trim();
        var pEnV = String(fd.get('period_en') || '').trim() || pUkV;
        var sUk = String(fd.get('summary_uk') || '').trim();
        var sEn = String(fd.get('summary_en') || '').trim() || sUk;
        var id = isEdit ? pEn.id : slugify(tEn, 'project');
        var img = isEdit ? pEn.image : 'proj-fine-art.jpg';

        commitChange(
          function (en, uk, photos) {
            if (optimized) {
              img = isEdit ? pEn.image : 'proj-' + id + '-' + Date.now() + '.jpg';
              photos[img] = optimized.dataUrl;
            }
            var oEn = { id: id, title: tEn, period: pEnV, category: 'community-development', image: img, imageAlt: tEn + ' - Ukrainian HAM Cambridge', summary: sEn, hidden: isEdit ? !!pEn.hidden : false };
            var oUk = { id: id, title: tUk, period: pUkV, category: 'community-development', image: img, imageAlt: tUk + ' - Ukrainian HAM Кембридж', summary: sUk, hidden: isEdit ? !!pUk.hidden : false };
            if (isEdit) {
              en.projects[editIdx] = oEn;
              uk.projects[editIdx] = oUk;
            } else {
              en.projects.push(oEn);
              uk.projects.push(oUk);
            }
          },
          (isEdit ? 'Оновлено проєкт: ' : 'Додано проєкт: ') + tUk,
          (isEdit ? 'Updated project: ' : 'Added project: ') + tEn
        ).then(function (res) {
          if (!res.ok) {
            errBox.textContent = res.error;
            errBox.hidden = false;
            return;
          }
          dirtyForm = false;
          closeActiveModal(true);
        });
      });
    });
  }

  function openProjectsHubDrawer(activeTab) {
    var tab = activeTab || 'projects';
    var tabs = [
      { k: 'projects', l: uiLang === 'uk' ? '16 Проєктів' : '16 Projects' },
      { k: 'history', l: uiLang === 'uk' ? 'Наша історія' : 'Our History' },
      { k: 'digest', l: uiLang === 'uk' ? 'Дайджест' : 'Digest' },
      { k: 'white_bird', l: uiLang === 'uk' ? 'Білий Птах' : 'White Bird' }
    ];

    var listEn = tab === 'projects' ? storeState.en.projects : tab === 'history' ? storeState.en.history.entries : tab === 'digest' ? storeState.en.digest.rubrics : storeState.en.whiteBird.pillars;
    var listUk = tab === 'projects' ? storeState.uk.projects : tab === 'history' ? storeState.uk.history.entries : tab === 'digest' ? storeState.uk.digest.rubrics : storeState.uk.whiteBird.pillars;
    var addBtn =
      tab === 'projects'
        ? '<button type="button" class="ham-ed-btn ham-ed-btn--primary" data-ed-act="add-project">' + esc(tr('btn_add_project')) + '</button>'
        : tab === 'history'
          ? '<button type="button" class="ham-ed-btn ham-ed-btn--primary" data-ed-act="add-history">' + esc(tr('btn_add_milestone')) + '</button>'
          : '<button type="button" class="ham-ed-btn ham-ed-btn--primary" data-ed-act="add-simple" data-col="' + tab + '">' + esc(tab === 'digest' ? tr('btn_add_rubric') : tr('btn_add_stage')) + '</button>';

    var rowsHtml = (listEn || [])
      .map(function (itemEn, i) {
        var itemUk = (listUk && listUk[i]) || itemEn;
        var title = uiLang === 'en' ? itemEn.title : itemUk.title;
        var thumb = itemEn.image ? '<img class="ham-ed-row__thumb" src="' + esc(resolveImageSrc(itemEn.image)) + '" alt="">' : '';
        var editAttr =
          tab === 'projects'
            ? 'data-ed-act="edit-project" data-idx="' + i + '"'
            : tab === 'history'
              ? 'data-ed-act="edit-history" data-idx="' + i + '"'
              : 'data-ed-act="edit-simple" data-col="' + tab + '" data-idx="' + i + '"';
        return (
          '<div class="ham-ed-row' + (itemEn.hidden ? ' ham-ed-hidden-card' : '') + '"><div class="ham-ed-row__main">' +
          thumb +
          '<div><p class="ham-ed-row__title">' + (i + 1) + '. ' + esc(title) + '</p>' +
          '<p class="ham-ed-row__meta"><span class="ham-ed-pill ham-ed-pill--ok">UA ✓</span> <span class="ham-ed-pill ham-ed-pill--ok">EN ✓</span></p></div></div>' +
          '<div class="ham-ed-row__actions">' +
          '<button type="button" class="ham-ed-btn ham-ed-btn--sm" ' + editAttr + '>' + esc(tr('btn_edit')) + '</button>' +
          '<button type="button" class="ham-ed-btn ham-ed-btn--sm" data-ed-act="list-op" data-col="' + tab + '" data-op="up" data-idx="' + i + '" data-reopen-hub="' + tab + '">↑</button>' +
          '<button type="button" class="ham-ed-btn ham-ed-btn--sm" data-ed-act="list-op" data-col="' + tab + '" data-op="down" data-idx="' + i + '" data-reopen-hub="' + tab + '">↓</button>' +
          '<button type="button" class="ham-ed-btn ham-ed-btn--sm" data-ed-act="list-op" data-col="' + tab + '" data-op="toggle_hide" data-idx="' + i + '" data-reopen-hub="' + tab + '">' + esc(itemEn.hidden ? tr('btn_show') : tr('btn_hide')) + '</button>' +
          '</div></div>'
        );
      })
      .join('');

    var tabsHtml = tabs
      .map(function (tb) {
        return '<button type="button" class="ham-ed-tab' + (tb.k === tab ? ' is-active' : '') + '" data-ed-act="open-drawer" data-drawer="projects" data-tab="' + tb.k + '">' + esc(tb.l) + '</button>';
      })
      .join('');

    var body =
      '<div class="ham-ed-tabs">' + tabsHtml + '</div>' +
      '<div style="margin-bottom:0.85rem;">' + addBtn + '</div>' +
      '<div class="ham-ed-rows">' + rowsHtml + '</div>';

    openDrawer(tr('nav_projects'), body, '');
  }

  // --------------------------------------------------------------------------
  // Drawer 4: Pages & Photos (Side-by-Side UA | EN + 1-Click Photo Grid)
  // --------------------------------------------------------------------------
  function openPagesDrawer(targetPageKey, focusSection) {
    var key = targetPageKey || pageKey;
    var meta = PAGE_REGISTRY[0];
    for (var i = 0; i < PAGE_REGISTRY.length; i++) {
      if (PAGE_REGISTRY[i].key === key) {
        meta = PAGE_REGISTRY[i];
        break;
      }
    }

    var tabsHtml = PAGE_REGISTRY.map(function (p) {
      var lbl = (uiLang === 'en' ? p.en : p.uk) + (p.locked ? ' 🔒' : '');
      return '<button type="button" class="ham-ed-tab' + (p.key === key ? ' is-active' : '') + '" data-ed-act="open-drawer" data-drawer="pages" data-page="' + p.key + '">' + esc(lbl) + '</button>';
    }).join('');

    var lockedBlock = meta.locked && !guardrailUnlocked;
    var formHtml = '';
    if (lockedBlock) {
      formHtml =
        '<div class="ham-ed-alert ham-ed-alert--warn">' + esc(tr('guardrail_confirm')) + '</div>' +
        '<button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="unlock-guardrail" data-reopen-page="' + key + '">🔒 ' + esc(tr('guardrail_locked')) + '</button>';
    } else {
      var fields = getPageFields(key);
      var pairs = fields
        .map(function (f, idx) {
          var vUk = getNested(storeState.uk, f.p);
          var vEn = getNested(storeState.en, f.p);
          var lbl = uiLang === 'en' ? f.en : f.uk;
          var enPill = vEn.trim() ? '<span class="ham-ed-pill ham-ed-pill--ok">EN ✓</span>' : '<span class="ham-ed-pill ham-ed-pill--warn">EN !</span>';
          var ctrlUk =
            f.t === 'textarea'
              ? '<textarea id="pf_uk_' + idx + '" name="uk_' + idx + '">' + esc(vUk) + '</textarea>'
              : '<input id="pf_uk_' + idx + '" name="uk_' + idx + '" type="text" value="' + esc(vUk) + '">';
          var ctrlEn =
            f.t === 'textarea'
              ? '<textarea id="pf_en_' + idx + '" name="en_' + idx + '">' + esc(vEn) + '</textarea>'
              : '<input id="pf_en_' + idx + '" name="en_' + idx + '" type="text" value="' + esc(vEn) + '">';
          return (
            '<div class="ham-ed-pair"><div class="ham-ed-pair__head"><span class="ham-ed-pair__title">' + esc(lbl) + '</span>' +
            '<div style="display:flex;gap:0.35rem;align-items:center;"><span class="ham-ed-pill ham-ed-pill--ok">UA ✓</span>' + enPill +
            '<button type="button" class="ham-ed-btn ham-ed-btn--sm" data-copy-from="pf_uk_' + idx + '" data-copy-to="pf_en_' + idx + '">' + esc(tr('btn_copy_ua')) + '</button></div></div>' +
            '<div class="ham-ed-grid-2"><div class="ham-ed-field"><label for="pf_uk_' + idx + '">Українська (UA)</label>' + ctrlUk + '</div>' +
            '<div class="ham-ed-field"><label for="pf_en_' + idx + '">English (EN)</label>' + ctrlEn + '</div></div></div>'
          );
        })
        .join('');

      formHtml = '<div id="ham-form-err" class="ham-ed-alert ham-ed-alert--err" hidden></div><form id="ham-page-form">' + pairs + '</form>';
    }

    var photoHtml = '';
    if (meta.photos && meta.photos.length) {
      var tiles = meta.photos
        .map(function (file) {
          return (
            '<div class="ham-ed-photo-tile"><img src="' + esc(resolveImageSrc(file)) + '" alt="">' +
            '<div class="ham-ed-photo-tile__body"><p class="ham-ed-photo-tile__name">' + esc(file) + '</p>' +
            '<button type="button" class="ham-ed-btn ham-ed-btn--sm ham-ed-btn--primary" style="width:100%;" data-ed-act="replace-photo" data-file="' + esc(file) + '">📷 ' + esc(tr('btn_replace_photo')) + '</button>' +
            '</div></div>'
          );
        })
        .join('');
      photoHtml =
        '<section id="ham-drawer-photos" style="margin-top:1.5rem;padding-top:1.25rem;border-top:1px solid #E2E8F0;">' +
        '<h3 style="margin:0 0 0.25rem;font-size:15.5px;color:#102033;font-family:var(--font-sans,Inter,sans-serif);">📷 ' + esc(tr('qa_photo_t')) + '</h3>' +
        '<p class="ham-ed-hint">' + esc(tr('tip_photo')) + '</p>' +
        '<div class="ham-ed-photo-grid">' + tiles + '</div></section>';
    }

    var body = '<div class="ham-ed-tabs">' + tabsHtml + '</div>' + formHtml + photoHtml;
    var foot = lockedBlock
      ? ''
      : '<button type="submit" form="ham-page-form" class="ham-ed-btn ham-ed-btn--primary ham-ed-btn--lg">' + esc(tr('btn_save')) + '</button>' +
        '<button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="close-modal">' + esc(tr('btn_cancel')) + '</button>';

    openDrawer(tr('nav_pages') + ': ' + (uiLang === 'en' ? meta.en : meta.uk), body, foot, function (bd) {
      if (focusSection === 'photos') {
        var ph = bd.querySelector('#ham-drawer-photos');
        if (ph) ph.scrollIntoView({ behavior: 'smooth' });
      }
      var form = bd.querySelector('#ham-page-form');
      var errBox = bd.querySelector('#ham-form-err');
      if (!form) return;
      var fields = getPageFields(key);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var fd = new FormData(form);
        commitChange(
          function (en, uk) {
            fields.forEach(function (f, idx) {
              var vUk = String(fd.get('uk_' + idx) || '').trim();
              var vEn = String(fd.get('en_' + idx) || '').trim();
              if (vUk) setNested(uk, f.p, vUk);
              if (vEn) setNested(en, f.p, vEn);
            });
          },
          'Оновлено сторінку: ' + meta.uk,
          'Updated page: ' + meta.en
        ).then(function (res) {
          if (!res.ok) {
            errBox.textContent = res.error;
            errBox.hidden = false;
            return;
          }
          dirtyForm = false;
          closeActiveModal(true);
        });
      });
    });
  }

  // --------------------------------------------------------------------------
  // Specialized Compact Forms: Photo Replace, Activity, Team, History, Simple, Role, FAQ
  // --------------------------------------------------------------------------
  function openReplacePhotoModal(filename) {
    var body =
      '<div id="ham-form-err" class="ham-ed-alert ham-ed-alert--err" hidden></div>' +
      '<div style="margin-bottom:0.85rem;"><img id="ham-ph-prev" src="' + esc(resolveImageSrc(filename)) + '" alt="" style="width:100%;max-height:220px;object-fit:cover;border-radius:6px;border:1px solid #E2E8F0;"></div>' +
      '<p class="ham-ed-hint" style="margin-bottom:0.85rem;">' + esc(tr('tip_photo')) + '</p>' +
      '<form id="ham-photo-form">' +
      '<div class="ham-ed-field"><label for="ph_file">' + esc(filename) + '</label><input id="ph_file" type="file" accept="image/jpeg,image/png,image/webp" required><p id="ph_info" class="ham-ed-hint"></p></div>' +
      '<div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="ph_alt_uk">Опис фото (UA, необов\'язково)</label><input id="ph_alt_uk" name="alt_uk" type="text"></div>' +
      '<div class="ham-ed-field"><label for="ph_alt_en">Photo alt text (EN, optional)</label><input id="ph_alt_en" name="alt_en" type="text"></div>' +
      '</div></form>';

    var foot =
      '<button type="submit" form="ham-photo-form" class="ham-ed-btn ham-ed-btn--primary ham-ed-btn--lg">' + esc(tr('btn_save')) + '</button>' +
      '<button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="close-modal">' + esc(tr('btn_cancel')) + '</button>';

    openDrawer('📷 ' + tr('btn_replace_photo'), body, foot, function (bd) {
      var input = bd.querySelector('#ph_file');
      var prev = bd.querySelector('#ham-ph-prev');
      var info = bd.querySelector('#ph_info');
      var errBox = bd.querySelector('#ham-form-err');
      var form = bd.querySelector('#ham-photo-form');
      var optimized = null;

      input.addEventListener('change', function () {
        var f = input.files && input.files[0];
        if (!f) return;
        optimizeImageFile(f)
          .then(function (opt) {
            optimized = opt;
            prev.src = opt.dataUrl;
            info.textContent = 'OK: ' + opt.width + 'x' + opt.height + 'px (' + opt.sizeKb + ' KB)';
            errBox.hidden = true;
          })
          .catch(function (e) {
            errBox.textContent = e.message;
            errBox.hidden = false;
          });
      });

      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (!optimized) {
          errBox.textContent = 'Please select a photo first.';
          errBox.hidden = false;
          return;
        }
        var fd = new FormData(form);
        var altUk = String(fd.get('alt_uk') || '').trim();
        var altEn = String(fd.get('alt_en') || '').trim();

        commitChange(
          function (en, uk, photos) {
            photos[filename] = optimized.dataUrl;
            function applyAlt(root, val) {
              if (!val) return;
              if (filename === 'hero-cambridge-flag.jpg') root.home.heroPhotoAlt = val;
              if (filename === 'community-vyshyvankas.jpg') root.about.galleryAlt = val;
              if (filename === 'history-banner.jpg') root.history.coverAlt = val;
              if (filename === 'digest-infoham.jpg') root.digest.imageAlt = val;
              if (filename === 'proj-white-bird.jpg') root.whiteBird.imageAlt = val;
              if (filename === 'act-volunteers-hall.jpg') root.volunteer.heroImageAlt = val;
              if (filename === 'donate-membership.jpg') root.donate.membershipPhotoAlt = val;
              ['activities', 'projects'].forEach(function (col) {
                (root[col] || []).forEach(function (it) {
                  if (it.image === filename) it.imageAlt = val;
                });
              });
              ((root.eventsPage && root.eventsPage.events) || []).forEach(function (it) {
                if (it.image === filename) it.imageAlt = val;
              });
            }
            applyAlt(uk, altUk);
            applyAlt(en, altEn);
          },
          'Замінено фото: ' + filename,
          'Replaced photo: ' + filename
        ).then(function (res) {
          if (!res.ok) {
            errBox.textContent = res.error;
            errBox.hidden = false;
            return;
          }
          dirtyForm = false;
          closeActiveModal(true);
        });
      });
    });
  }

  function openActivityForm(idx) {
    var aEn = storeState.en.activities[idx];
    var aUk = storeState.uk.activities[idx];
    if (!aEn || !aUk) return;
    var body =
      '<div id="ham-form-err" class="ham-ed-alert ham-ed-alert--err" hidden></div>' +
      '<form id="ham-act-form">' +
      '<div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="a_tuk">Назва напрямку (UA)</label><input id="a_tuk" name="t_uk" type="text" required value="' + esc(aUk.title) + '"></div>' +
      '<div class="ham-ed-field"><label for="a_ten">Activity title (EN)</label><input id="a_ten" name="t_en" type="text" required value="' + esc(aEn.title) + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="a_suk">Коротко для головної (UA)</label><textarea id="a_suk" name="s_uk">' + esc(aUk.short) + '</textarea></div>' +
      '<div class="ham-ed-field"><label for="a_sen">Home card summary (EN)</label><textarea id="a_sen" name="s_en">' + esc(aEn.short) + '</textarea></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="a_buk">Повний опис (UA)</label><textarea id="a_buk" name="b_uk">' + esc(aUk.body) + '</textarea></div>' +
      '<div class="ham-ed-field"><label for="a_ben">Full description (EN)</label><textarea id="a_ben" name="b_en">' + esc(aEn.body) + '</textarea></div>' +
      '</div></form>';
    var foot =
      '<button type="submit" form="ham-act-form" class="ham-ed-btn ham-ed-btn--primary ham-ed-btn--lg">' + esc(tr('btn_save')) + '</button>' +
      '<button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="close-modal">' + esc(tr('btn_cancel')) + '</button>';

    openDrawer(tr('btn_edit'), body, foot, function (bd) {
      var form = bd.querySelector('#ham-act-form');
      var errBox = bd.querySelector('#ham-form-err');
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var fd = new FormData(form);
        commitChange(
          function (en, uk) {
            uk.activities[idx].title = String(fd.get('t_uk') || '').trim();
            en.activities[idx].title = String(fd.get('t_en') || '').trim();
            uk.activities[idx].short = String(fd.get('s_uk') || '').trim();
            en.activities[idx].short = String(fd.get('s_en') || '').trim();
            uk.activities[idx].body = String(fd.get('b_uk') || '').trim();
            en.activities[idx].body = String(fd.get('b_en') || '').trim();
          },
          'Оновлено напрямок: ' + aUk.title,
          'Updated activity: ' + aEn.title
        ).then(function (res) {
          if (!res.ok) { errBox.textContent = res.error; errBox.hidden = false; return; }
          dirtyForm = false;
          closeActiveModal(true);
        });
      });
    });
  }

  function openTeamForm(group, editIdx) {
    var isEdit = typeof editIdx === 'number' && editIdx >= 0;
    var pEn = isEdit ? storeState.en.team[group][editIdx] : null;
    var pUk = isEdit ? storeState.uk.team[group][editIdx] : null;

    var body =
      '<div id="ham-form-err" class="ham-ed-alert ham-ed-alert--err" hidden></div>' +
      '<form id="ham-team-form">' +
      '<div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="tm_nuk">Ім\'я (UA)</label><input id="tm_nuk" name="n_uk" type="text" required value="' + esc(pUk ? pUk.name : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="tm_nen">Name (EN) <button type="button" class="ham-ed-btn ham-ed-btn--sm" data-copy-from="tm_nuk" data-copy-to="tm_nen">' + esc(tr('btn_copy_ua')) + '</button></label><input id="tm_nen" name="n_en" type="text" required value="' + esc(pEn ? pEn.name : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="tm_ruk">Роль (UA)</label><input id="tm_ruk" name="r_uk" type="text" required value="' + esc(pUk ? pUk.role : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="tm_ren">Role (EN)</label><input id="tm_ren" name="r_en" type="text" required value="' + esc(pEn ? pEn.role : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="tm_cuk">Фах / регалії (UA, необов\'язково)</label><input id="tm_cuk" name="c_uk" type="text" value="' + esc(pUk && pUk.credentials ? pUk.credentials : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="tm_cen">Credentials (EN, optional)</label><input id="tm_cen" name="c_en" type="text" value="' + esc(pEn && pEn.credentials ? pEn.credentials : '') + '"></div>' +
      '</div><div class="ham-ed-field"><label for="tm_ph">Portrait photo (optional)</label><input id="tm_ph" type="file" accept="image/jpeg,image/png,image/webp"><p id="tm_ph_info" class="ham-ed-hint"></p></div>' +
      '</form>';
    var foot =
      '<button type="submit" form="ham-team-form" class="ham-ed-btn ham-ed-btn--primary ham-ed-btn--lg">' + esc(tr('btn_save')) + '</button>' +
      '<button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="close-modal">' + esc(tr('btn_cancel')) + '</button>';

    openDrawer(isEdit ? tr('btn_edit') : tr('btn_add_person'), body, foot, function (bd) {
      var form = bd.querySelector('#ham-team-form');
      var errBox = bd.querySelector('#ham-form-err');
      var phInput = bd.querySelector('#tm_ph');
      var phInfo = bd.querySelector('#tm_ph_info');
      var optImg = null;

      phInput.addEventListener('change', function () {
        var f = phInput.files && phInput.files[0];
        if (!f) return;
        optimizeImageFile(f).then(function (opt) {
          optImg = opt;
          phInfo.textContent = 'OK: ' + opt.width + 'x' + opt.height + 'px (' + opt.sizeKb + ' KB)';
        }).catch(function (e) {
          errBox.textContent = e.message;
          errBox.hidden = false;
        });
      });

      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var fd = new FormData(form);
        var nUk = String(fd.get('n_uk') || '').trim();
        var nEn = String(fd.get('n_en') || '').trim() || nUk;
        var rUk = String(fd.get('r_uk') || '').trim();
        var rEn = String(fd.get('r_en') || '').trim() || rUk;
        var cUk = String(fd.get('c_uk') || '').trim();
        var cEn = String(fd.get('c_en') || '').trim();

        commitChange(
          function (en, uk, photos) {
            var img = isEdit ? pEn.image : '';
            if (optImg) {
              img = 'team-' + slugify(nEn, 'person') + '-' + Date.now() + '.jpg';
              photos[img] = optImg.dataUrl;
            }
            var oEn = { name: nEn, role: rEn };
            var oUk = { name: nUk, role: rUk };
            if (cEn) oEn.credentials = cEn;
            if (cUk) oUk.credentials = cUk;
            if (img) { oEn.image = img; oUk.image = img; }
            if (isEdit) {
              en.team[group][editIdx] = oEn;
              uk.team[group][editIdx] = oUk;
            } else {
              en.team[group].push(oEn);
              uk.team[group].push(oUk);
            }
          },
          (isEdit ? 'Оновлено учасника: ' : 'Додано учасника: ') + nUk,
          (isEdit ? 'Updated team member: ' : 'Added team member: ') + nEn
        ).then(function (res) {
          if (!res.ok) { errBox.textContent = res.error; errBox.hidden = false; return; }
          dirtyForm = false;
          closeActiveModal(true);
        });
      });
    });
  }

  function openHistoryForm(editIdx) {
    var isEdit = typeof editIdx === 'number' && editIdx >= 0;
    var hEn = isEdit ? storeState.en.history.entries[editIdx] : null;
    var hUk = isEdit ? storeState.uk.history.entries[editIdx] : null;

    var body =
      '<div id="ham-form-err" class="ham-ed-alert ham-ed-alert--err" hidden></div>' +
      '<form id="ham-hist-form">' +
      '<div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="h_tuk">Назва події / віхи (UA)</label><input id="h_tuk" name="t_uk" type="text" required value="' + esc(hUk ? hUk.title : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="h_ten">Milestone title (EN)</label><input id="h_ten" name="t_en" type="text" required value="' + esc(hEn ? hEn.title : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="h_duk">Дата (UA)</label><input id="h_duk" name="d_uk" type="text" value="' + esc(hUk ? hUk.date : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="h_den">Date (EN)</label><input id="h_den" name="d_en" type="text" value="' + esc(hEn ? hEn.date : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="h_vuk">Місце (UA)</label><input id="h_vuk" name="v_uk" type="text" value="' + esc(hUk ? hUk.venue : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="h_ven">Location (EN)</label><input id="h_ven" name="v_en" type="text" value="' + esc(hEn ? hEn.venue : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="h_auk">Учасники / охоплення (UA)</label><input id="h_auk" name="a_uk" type="text" value="' + esc(hUk ? hUk.attendance : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="h_aen">Participants / reach (EN)</label><input id="h_aen" name="a_en" type="text" value="' + esc(hEn ? hEn.attendance : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="h_suk">Опис (UA)</label><textarea id="h_suk" name="s_uk" required>' + esc(hUk ? hUk.summary : '') + '</textarea></div>' +
      '<div class="ham-ed-field"><label for="h_sen">Summary (EN)</label><textarea id="h_sen" name="s_en" required>' + esc(hEn ? hEn.summary : '') + '</textarea></div>' +
      '</div><div class="ham-ed-field"><label for="h_ph">Add / attach photo (optional)</label><input id="h_ph" type="file" accept="image/jpeg,image/png,image/webp"><p id="h_ph_info" class="ham-ed-hint"></p></div>' +
      '</form>';
    var foot =
      '<button type="submit" form="ham-hist-form" class="ham-ed-btn ham-ed-btn--primary ham-ed-btn--lg">' + esc(tr('btn_save')) + '</button>' +
      '<button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="close-modal">' + esc(tr('btn_cancel')) + '</button>';

    openDrawer(isEdit ? tr('btn_edit') : tr('btn_add_milestone'), body, foot, function (bd) {
      var form = bd.querySelector('#ham-hist-form');
      var errBox = bd.querySelector('#ham-form-err');
      var phInput = bd.querySelector('#h_ph');
      var phInfo = bd.querySelector('#h_ph_info');
      var optImg = null;
      phInput.addEventListener('change', function () {
        var f = phInput.files && phInput.files[0];
        if (!f) return;
        optimizeImageFile(f).then(function (opt) {
          optImg = opt;
          phInfo.textContent = 'OK: ' + opt.width + 'x' + opt.height + 'px (' + opt.sizeKb + ' KB)';
        }).catch(function (e) {
          errBox.textContent = e.message;
          errBox.hidden = false;
        });
      });

      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var fd = new FormData(form);
        var tUk = String(fd.get('t_uk') || '').trim();
        var tEn = String(fd.get('t_en') || '').trim() || tUk;
        commitChange(
          function (en, uk, photos) {
            var id = isEdit ? hEn.id : slugify(tEn, 'milestone');
            var mEn = isEdit ? deepClone(hEn.media || []) : [];
            var mUk = isEdit ? deepClone(hUk.media || []) : [];
            if (optImg) {
              var fname = 'history-' + id + '-' + Date.now() + '.jpg';
              photos[fname] = optImg.dataUrl;
              mEn.push({ type: 'image', src: fname, width: optImg.width, height: optImg.height, alt: tEn, caption: tEn });
              mUk.push({ type: 'image', src: fname, width: optImg.width, height: optImg.height, alt: tUk, caption: tUk });
            }
            var oEn = { id: id, title: tEn, date: String(fd.get('d_en') || ''), venue: String(fd.get('v_en') || ''), attendance: String(fd.get('a_en') || ''), summary: String(fd.get('s_en') || ''), mediaLayout: isEdit ? hEn.mediaLayout : 'document-single', media: mEn };
            var oUk = { id: id, title: tUk, date: String(fd.get('d_uk') || ''), venue: String(fd.get('v_uk') || ''), attendance: String(fd.get('a_uk') || ''), summary: String(fd.get('s_uk') || ''), mediaLayout: isEdit ? hUk.mediaLayout : 'document-single', media: mUk };
            if (isEdit) { en.history.entries[editIdx] = oEn; uk.history.entries[editIdx] = oUk; }
            else { en.history.entries.push(oEn); uk.history.entries.push(oUk); }
          },
          (isEdit ? 'Оновлено віху: ' : 'Додано віху: ') + tUk,
          (isEdit ? 'Updated milestone: ' : 'Added milestone: ') + tEn
        ).then(function (res) {
          if (!res.ok) { errBox.textContent = res.error; errBox.hidden = false; return; }
          dirtyForm = false;
          closeActiveModal(true);
        });
      });
    });
  }

  function openSimpleCardForm(col, editIdx) {
    var isEdit = typeof editIdx === 'number' && editIdx >= 0;
    var listEn = col === 'digest' ? storeState.en.digest.rubrics : storeState.en.whiteBird.pillars;
    var listUk = col === 'digest' ? storeState.uk.digest.rubrics : storeState.uk.whiteBird.pillars;
    var iEn = isEdit ? listEn[editIdx] : null;
    var iUk = isEdit ? listUk[editIdx] : null;

    var body =
      '<div id="ham-form-err" class="ham-ed-alert ham-ed-alert--err" hidden></div>' +
      '<form id="ham-simp-form">' +
      '<div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="sm_tuk">Заголовок (UA)</label><input id="sm_tuk" name="t_uk" type="text" required value="' + esc(iUk ? iUk.title : '') + '"></div>' +
      '<div class="ham-ed-field"><label for="sm_ten">Title (EN)</label><input id="sm_ten" name="t_en" type="text" required value="' + esc(iEn ? iEn.title : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label for="sm_xuk">Опис (UA)</label><textarea id="sm_xuk" name="x_uk" required>' + esc(iUk ? iUk.text : '') + '</textarea></div>' +
      '<div class="ham-ed-field"><label for="sm_xen">Description (EN)</label><textarea id="sm_xen" name="x_en" required>' + esc(iEn ? iEn.text : '') + '</textarea></div>' +
      '</div></form>';
    var foot =
      '<button type="submit" form="ham-simp-form" class="ham-ed-btn ham-ed-btn--primary ham-ed-btn--lg">' + esc(tr('btn_save')) + '</button>' +
      '<button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="close-modal">' + esc(tr('btn_cancel')) + '</button>';

    openDrawer(isEdit ? tr('btn_edit') : col === 'digest' ? tr('btn_add_rubric') : tr('btn_add_stage'), body, foot, function (bd) {
      var form = bd.querySelector('#ham-simp-form');
      var errBox = bd.querySelector('#ham-form-err');
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var fd = new FormData(form);
        var oEn = { title: String(fd.get('t_en') || '').trim(), text: String(fd.get('x_en') || '').trim() };
        var oUk = { title: String(fd.get('t_uk') || '').trim(), text: String(fd.get('x_uk') || '').trim() };
        commitChange(
          function (en, uk) {
            var tEn = col === 'digest' ? en.digest.rubrics : en.whiteBird.pillars;
            var tUk = col === 'digest' ? uk.digest.rubrics : uk.whiteBird.pillars;
            if (isEdit) { tEn[editIdx] = oEn; tUk[editIdx] = oUk; }
            else { tEn.push(oEn); tUk.push(oUk); }
          },
          'Оновлено: ' + oUk.title,
          'Updated: ' + oEn.title
        ).then(function (res) {
          if (!res.ok) { errBox.textContent = res.error; errBox.hidden = false; return; }
          dirtyForm = false;
          closeActiveModal(true);
        });
      });
    });
  }

  function openRoleForm(editIdx) {
    var isEdit = typeof editIdx === 'number' && editIdx >= 0;
    var rEn = isEdit ? storeState.en.volunteer.roles[editIdx] : null;
    var rUk = isEdit ? storeState.uk.volunteer.roles[editIdx] : null;
    var body =
      '<div id="ham-form-err" class="ham-ed-alert ham-ed-alert--err" hidden></div>' +
      '<form id="ham-role-form">' +
      '<div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label>Назва ролі (UA)</label><input name="t_uk" type="text" required value="' + esc(rUk ? rUk.title : '') + '"></div>' +
      '<div class="ham-ed-field"><label>Role title (EN)</label><input name="t_en" type="text" required value="' + esc(rEn ? rEn.title : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label>Години (UA)</label><input name="h_uk" type="text" value="' + esc(rUk ? rUk.hours : '2-4 год/міс') + '"></div>' +
      '<div class="ham-ed-field"><label>Hours (EN)</label><input name="h_en" type="text" value="' + esc(rEn ? rEn.hours : '2-4 hrs/month') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label>Опис (UA)</label><textarea name="x_uk" required>' + esc(rUk ? rUk.text : '') + '</textarea></div>' +
      '<div class="ham-ed-field"><label>Description (EN)</label><textarea name="x_en" required>' + esc(rEn ? rEn.text : '') + '</textarea></div>' +
      '</div></form>';
    var foot = '<button type="submit" form="ham-role-form" class="ham-ed-btn ham-ed-btn--primary ham-ed-btn--lg">' + esc(tr('btn_save')) + '</button><button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="close-modal">' + esc(tr('btn_cancel')) + '</button>';
    openDrawer(isEdit ? tr('btn_edit') : tr('btn_add_role'), body, foot, function (bd) {
      var form = bd.querySelector('#ham-role-form');
      var errBox = bd.querySelector('#ham-form-err');
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var fd = new FormData(form);
        var oEn = { title: String(fd.get('t_en') || '').trim(), hours: String(fd.get('h_en') || '').trim(), text: String(fd.get('x_en') || '').trim() };
        var oUk = { title: String(fd.get('t_uk') || '').trim(), hours: String(fd.get('h_uk') || '').trim(), text: String(fd.get('x_uk') || '').trim() };
        commitChange(function (en, uk) {
          if (isEdit) { en.volunteer.roles[editIdx] = oEn; uk.volunteer.roles[editIdx] = oUk; }
          else { en.volunteer.roles.push(oEn); uk.volunteer.roles.push(oUk); }
        }, 'Оновлено роль волонтера', 'Updated volunteer role').then(function (res) {
          if (!res.ok) { errBox.textContent = res.error; errBox.hidden = false; return; }
          dirtyForm = false;
          closeActiveModal(true);
        });
      });
    });
  }

  function openFaqForm(editIdx) {
    var isEdit = typeof editIdx === 'number' && editIdx >= 0;
    var fEn = isEdit ? storeState.en.volunteer.faqs[editIdx] : null;
    var fUk = isEdit ? storeState.uk.volunteer.faqs[editIdx] : null;
    var body =
      '<div id="ham-form-err" class="ham-ed-alert ham-ed-alert--err" hidden></div>' +
      '<form id="ham-faq-form">' +
      '<div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label>Питання (UA)</label><input name="q_uk" type="text" required value="' + esc(fUk ? fUk.q : '') + '"></div>' +
      '<div class="ham-ed-field"><label>Question (EN)</label><input name="q_en" type="text" required value="' + esc(fEn ? fEn.q : '') + '"></div>' +
      '</div><div class="ham-ed-grid-2">' +
      '<div class="ham-ed-field"><label>Відповідь (UA)</label><textarea name="a_uk" required>' + esc(fUk ? fUk.a : '') + '</textarea></div>' +
      '<div class="ham-ed-field"><label>Answer (EN)</label><textarea name="a_en" required>' + esc(fEn ? fEn.a : '') + '</textarea></div>' +
      '</div></form>';
    var foot = '<button type="submit" form="ham-faq-form" class="ham-ed-btn ham-ed-btn--primary ham-ed-btn--lg">' + esc(tr('btn_save')) + '</button><button type="button" class="ham-ed-btn ham-ed-btn--lg" data-ed-act="close-modal">' + esc(tr('btn_cancel')) + '</button>';
    openDrawer(isEdit ? tr('btn_edit') : tr('btn_add_faq'), body, foot, function (bd) {
      var form = bd.querySelector('#ham-faq-form');
      var errBox = bd.querySelector('#ham-form-err');
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var fd = new FormData(form);
        var oEn = { q: String(fd.get('q_en') || '').trim(), a: String(fd.get('a_en') || '').trim() };
        var oUk = { q: String(fd.get('q_uk') || '').trim(), a: String(fd.get('a_uk') || '').trim() };
        commitChange(function (en, uk) {
          if (isEdit) { en.volunteer.faqs[editIdx] = oEn; uk.volunteer.faqs[editIdx] = oUk; }
          else { en.volunteer.faqs.push(oEn); uk.volunteer.faqs.push(oUk); }
        }, 'Оновлено FAQ', 'Updated FAQ').then(function (res) {
          if (!res.ok) { errBox.textContent = res.error; errBox.hidden = false; return; }
          dirtyForm = false;
          closeActiveModal(true);
        });
      });
    });
  }

  // --------------------------------------------------------------------------
  // Drawer 5: Enquiries Inbox, Revisions History & Interactive 60s Help
  // --------------------------------------------------------------------------
  function openEnquiriesDrawer(filterStatus) {
    var st = filterStatus || 'all';
    var all = storeState.enquiries || [];
    var filtered = all.filter(function (e) {
      return st === 'all' || e.status === st;
    });

    var tabs = [
      { k: 'all', l: tr('enq_all') + ' (' + all.length + ')' },
      { k: 'new', l: tr('enq_new') + ' (' + all.filter(function (x) { return x.status === 'new'; }).length + ')' },
      { k: 'in_progress', l: tr('enq_progress') + ' (' + all.filter(function (x) { return x.status === 'in_progress'; }).length + ')' },
      { k: 'closed', l: tr('enq_closed') + ' (' + all.filter(function (x) { return x.status === 'closed'; }).length + ')' }
    ]
      .map(function (t) {
        return '<button type="button" class="ham-ed-tab' + (t.k === st ? ' is-active' : '') + '" data-ed-act="open-drawer" data-drawer="enquiries" data-status="' + t.k + '">' + esc(t.l) + '</button>';
      })
      .join('');

    var rows = filtered.length
      ? '<div class="ham-ed-rows">' +
        filtered
          .map(function (e) {
            return (
              '<div class="ham-ed-row"><div class="ham-ed-row__main"><div>' +
              '<p class="ham-ed-row__title">' + esc(e.full_name) + ' <span class="ham-ed-pill">' + esc(e.route_type) + '</span> <span class="ham-ed-pill">' + esc(e.status) + '</span></p>' +
              '<p class="ham-ed-row__meta"><a href="mailto:' + esc(e.email) + '">' + esc(e.email) + '</a> | ' + esc(String(e.createdAt || '').slice(0, 16).replace('T', ' ')) + '</p>' +
              '<p style="margin:0.35rem 0 0;font-size:14px;">' + esc(e.message) + '</p></div></div>' +
              '<div class="ham-ed-row__actions">' +
              (e.status !== 'in_progress' ? '<button type="button" class="ham-ed-btn ham-ed-btn--sm" data-ed-act="enq-status" data-id="' + e.id + '" data-st="in_progress" data-filter="' + st + '">' + esc(tr('enq_mark_prog')) + '</button>' : '') +
              (e.status !== 'closed' ? '<button type="button" class="ham-ed-btn ham-ed-btn--sm ham-ed-btn--primary" data-ed-act="enq-status" data-id="' + e.id + '" data-st="closed" data-filter="' + st + '">' + esc(tr('enq_mark_done')) + '</button>' : '') +
              '</div></div>'
            );
          })
          .join('') +
        '</div>'
      : '<p class="ham-ed-hint">' + esc(tr('enq_empty')) + '</p>';

    openDrawer(tr('nav_enquiries'), '<div class="ham-ed-tabs">' + tabs + '</div>' + rows, '');
  }

  function openRevisionsDrawer() {
    var revs = storeState.revisions || [];
    var rows = revs.length
      ? '<div class="ham-ed-rows">' +
        revs
          .map(function (r) {
            var sum = uiLang === 'en' ? r.summaryEn : r.summaryUk;
            return (
              '<div class="ham-ed-row"><div class="ham-ed-row__main"><div>' +
              '<p class="ham-ed-row__title">' + esc(sum) + '</p>' +
              '<p class="ham-ed-row__meta">' + esc(String(r.createdAt || '').slice(0, 19).replace('T', ' ')) + '</p></div></div>' +
              '<div class="ham-ed-row__actions"><button type="button" class="ham-ed-btn ham-ed-btn--sm" data-ed-act="undo-rev" data-rev="' + r.id + '">' + esc(tr('btn_undo')) + '</button></div></div>'
            );
          })
          .join('') +
        '</div>'
      : '<p class="ham-ed-hint">No previous snapshots yet.</p>';
    openDrawer(tr('btn_revisions'), rows, '');
  }

  function openHelpDrawer() {
    var guides = tr('help_guides') || [];
    var cards = guides
      .map(function (g) {
        var steps = (g.steps || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
        return '<article class="ham-ed-help-card" data-ham-help-card><h3>' + esc(g.title) + '</h3><ol>' + steps + '</ol></article>';
      })
      .join('');
    var body =
      '<div class="ham-ed-field"><input type="search" id="ham-help-search" placeholder="' + esc(tr('help_search')) + '"></div>' +
      cards;
    openDrawer(tr('help_title'), body, '', function (bd) {
      var s = bd.querySelector('#ham-help-search');
      var items = bd.querySelectorAll('[data-ham-help-card]');
      s.addEventListener('input', function () {
        var q = String(s.value || '').trim().toLowerCase();
        items.forEach(function (el) {
          el.hidden = q !== '' && (el.textContent || '').toLowerCase().indexOf(q) === -1;
        });
      });
    });
  }

  // --------------------------------------------------------------------------
  // List & Event Quick Mutations (Up / Down / Archive / Home / Hide / Delete)
  // --------------------------------------------------------------------------
  function swapArr(arr, idx, delta) {
    var target = idx + delta;
    if (!arr || idx < 0 || target < 0 || idx >= arr.length || target >= arr.length) return;
    var tmp = arr[idx];
    arr[idx] = arr[target];
    arr[target] = tmp;
  }

  function handleEventOp(idx, op) {
    if (op === 'delete' && !window.confirm(tr('confirm_delete'))) return;
    commitChange(
      function (en, uk) {
        var eList = en.eventsPage.events;
        var uList = uk.eventsPage.events;
        if (!eList[idx] || !uList[idx]) return;
        if (op === 'archive') {
          eList[idx].section = 'archive';
          uList[idx].section = 'archive';
          eList[idx].showOnHome = false;
          uList[idx].showOnHome = false;
        } else if (op === 'unarchive') {
          eList[idx].section = 'upcoming';
          uList[idx].section = 'upcoming';
        } else if (op === 'toggle_home') {
          var next = !eList[idx].showOnHome;
          eList[idx].showOnHome = next;
          uList[idx].showOnHome = next;
        } else if (op === 'toggle_hide') {
          var h = !eList[idx].hidden;
          eList[idx].hidden = h;
          uList[idx].hidden = h;
        } else if (op === 'up') {
          swapArr(eList, idx, -1);
          swapArr(uList, idx, -1);
        } else if (op === 'down') {
          swapArr(eList, idx, 1);
          swapArr(uList, idx, 1);
        } else if (op === 'delete') {
          eList.splice(idx, 1);
          uList.splice(idx, 1);
        }
      },
      'Оновлено список подій (' + op + ')',
      'Updated events list (' + op + ')'
    );
  }

  function handleListOp(col, idx, op, reopenHubTab) {
    if (op === 'delete' && !window.confirm(tr('confirm_delete'))) return;
    function getList(root) {
      if (col === 'projects') return root.projects;
      if (col === 'activities') return root.activities;
      if (col === 'history') return root.history.entries;
      if (col === 'digest') return root.digest.rubrics;
      if (col === 'white_bird') return root.whiteBird.pillars;
      if (col === 'trustees') return root.team.trustees;
      if (col === 'keyPeople') return root.team.keyPeople;
      if (col === 'volunteer_roles') return root.volunteer.roles;
      if (col === 'volunteer_faqs') return root.volunteer.faqs;
      return null;
    }
    commitChange(
      function (en, uk) {
        var lEn = getList(en);
        var lUk = getList(uk);
        if (!lEn || !lUk || !lEn[idx]) return;
        if (op === 'up') { swapArr(lEn, idx, -1); swapArr(lUk, idx, -1); }
        else if (op === 'down') { swapArr(lEn, idx, 1); swapArr(lUk, idx, 1); }
        else if (op === 'toggle_hide') { var h = !lEn[idx].hidden; lEn[idx].hidden = h; lUk[idx].hidden = h; }
        else if (op === 'delete') { lEn.splice(idx, 1); lUk.splice(idx, 1); }
      },
      'Оновлено розділ: ' + col,
      'Updated section: ' + col
    ).then(function () {
      if (reopenHubTab) openProjectsHubDrawer(reopenHubTab);
    });
  }

  // --------------------------------------------------------------------------
  // Global Event Delegation & Bootstrap
  // --------------------------------------------------------------------------
  function handleDelegatedClick(ev) {
    var copyBtn = ev.target.closest ? ev.target.closest('[data-copy-from]') : null;
    if (copyBtn) {
      var src = document.getElementById(copyBtn.getAttribute('data-copy-from'));
      var dst = document.getElementById(copyBtn.getAttribute('data-copy-to'));
      if (src && dst) {
        dst.value = src.value;
        dirtyForm = true;
        dst.focus();
      }
      return;
    }

    var trigger = ev.target.closest ? ev.target.closest('[data-admin-trigger]') : null;
    if (trigger) {
      ev.preventDefault();
      if (editorActive) {
        openOverviewDrawer();
      } else {
        openPasswordModal();
      }
      return;
    }

    var actBtn = ev.target.closest ? ev.target.closest('[data-ed-act]') : null;
    if (!actBtn) return;

    var act = actBtn.getAttribute('data-ed-act');
    if (act === 'close-modal') {
      closeActiveModal(false);
    } else if (act === 'dismiss-toast') {
      if (toastEl) toastEl.hidden = true;
    } else if (act === 'exit-editor') {
      deactivateEditorMode();
    } else if (act === 'switch-ui-lang') {
      uiLang = uiLang === 'uk' ? 'en' : 'uk';
      try { sessionStorage.setItem(UI_LANG_KEY, uiLang); } catch (e) {}
      mountEditorBar();
      renderCurrentPage();
    } else if (act === 'open-drawer') {
      var dName = actBtn.getAttribute('data-drawer');
      if (dName === 'overview') openOverviewDrawer();
      else if (dName === 'projects') openProjectsHubDrawer(actBtn.getAttribute('data-tab') || 'projects');
      else if (dName === 'pages') openPagesDrawer(actBtn.getAttribute('data-page') || pageKey, actBtn.getAttribute('data-focus') || '');
      else if (dName === 'enquiries') openEnquiriesDrawer(actBtn.getAttribute('data-status') || 'all');
      else if (dName === 'revisions') openRevisionsDrawer();
      else if (dName === 'help') openHelpDrawer();
    } else if (act === 'edit-page') {
      openPagesDrawer(actBtn.getAttribute('data-page') || pageKey);
    } else if (act === 'add-event') {
      openEventForm(-1);
    } else if (act === 'edit-event') {
      openEventForm(parseInt(actBtn.getAttribute('data-idx'), 10));
    } else if (act === 'event-op') {
      handleEventOp(parseInt(actBtn.getAttribute('data-idx'), 10), actBtn.getAttribute('data-op'));
    } else if (act === 'add-project') {
      openProjectForm(-1);
    } else if (act === 'edit-project') {
      openProjectForm(parseInt(actBtn.getAttribute('data-idx'), 10));
    } else if (act === 'edit-activity') {
      openActivityForm(parseInt(actBtn.getAttribute('data-idx'), 10));
    } else if (act === 'add-team') {
      openTeamForm(actBtn.getAttribute('data-group') || 'keyPeople', -1);
    } else if (act === 'edit-team') {
      openTeamForm(actBtn.getAttribute('data-group') || 'keyPeople', parseInt(actBtn.getAttribute('data-idx'), 10));
    } else if (act === 'add-history') {
      openHistoryForm(-1);
    } else if (act === 'edit-history') {
      openHistoryForm(parseInt(actBtn.getAttribute('data-idx'), 10));
    } else if (act === 'add-simple') {
      openSimpleCardForm(actBtn.getAttribute('data-col') || 'digest', -1);
    } else if (act === 'edit-simple') {
      openSimpleCardForm(actBtn.getAttribute('data-col') || 'digest', parseInt(actBtn.getAttribute('data-idx'), 10));
    } else if (act === 'add-role') {
      openRoleForm(-1);
    } else if (act === 'edit-role') {
      openRoleForm(parseInt(actBtn.getAttribute('data-idx'), 10));
    } else if (act === 'add-faq') {
      openFaqForm(-1);
    } else if (act === 'edit-faq') {
      openFaqForm(parseInt(actBtn.getAttribute('data-idx'), 10));
    } else if (act === 'list-op') {
      handleListOp(
        actBtn.getAttribute('data-col'),
        parseInt(actBtn.getAttribute('data-idx'), 10),
        actBtn.getAttribute('data-op'),
        actBtn.getAttribute('data-reopen-hub')
      );
    } else if (act === 'replace-photo') {
      openReplacePhotoModal(actBtn.getAttribute('data-file'));
    } else if (act === 'undo-rev') {
      var revId = parseInt(actBtn.getAttribute('data-rev'), 10);
      restoreRevision(revId).then(function () {
        closeActiveModal(true);
      });
    } else if (act === 'unlock-guardrail') {
      if (window.confirm(tr('guardrail_confirm'))) {
        guardrailUnlocked = true;
        try { sessionStorage.setItem(GUARDRAIL_KEY, '1'); } catch (e) {}
        renderCurrentPage();
        showUndoToast(tr('guardrail_unlocked_msg'), null);
        var rp = actBtn.getAttribute('data-reopen-page');
        if (rp) openPagesDrawer(rp);
      }
    } else if (act === 'enq-status') {
      var id = parseInt(actBtn.getAttribute('data-id'), 10);
      var nextSt = actBtn.getAttribute('data-st');
      var filter = actBtn.getAttribute('data-filter') || 'all';
      (storeState.enquiries || []).forEach(function (e) {
        if (e.id === id) e.status = nextSt;
      });
      dbSet('cms_state', storeState).then(function () {
        updateTopBarCounts();
        openEnquiriesDrawer(filter);
      });
    } else if (act === 'export-json') {
      var payload = {
        exportedAt: new Date().toISOString(),
        en: storeState.en,
        uk: storeState.uk,
        photos: storeState.photos || {},
        enquiries: storeState.enquiries || []
      };
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'ukrham-site-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      showUndoToast(tr('export_done'), null);
    } else if (act === 'reset-site') {
      if (!window.confirm(tr('reset_confirm'))) return;
      dbClearAll().then(function () {
        try { localStorage.removeItem(HAS_EDITS_KEY); } catch (e) {}
        window.location.reload();
      });
    }
  }

  function init() {
    mainEl = document.getElementById('main-content');
    if (!mainEl) return;
    pageKey = mainEl.getAttribute('data-ham-page') || 'home';
    siteLang = mainEl.getAttribute('data-ham-lang') || 'en';
    rootRel = mainEl.getAttribute('data-ham-root') || '../';
    dataVer = mainEl.getAttribute('data-data-ver') || '1';

    try {
      var savedLang = sessionStorage.getItem(UI_LANG_KEY);
      uiLang = savedLang === 'uk' || savedLang === 'en' ? savedLang : siteLang === 'uk' ? 'uk' : 'en';
      guardrailUnlocked = sessionStorage.getItem(GUARDRAIL_KEY) === '1';
    } catch (e) {
      uiLang = siteLang === 'uk' ? 'uk' : 'en';
    }

    document.addEventListener('click', handleDelegatedClick);
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && activeBackdrop) closeActiveModal(false);
    });
    window.addEventListener('resize', syncTopBarHeight);
    window.addEventListener('beforeunload', function (ev) {
      if (!dirtyForm) return;
      ev.preventDefault();
      ev.returnValue = '';
    });

    // Capture contact form submissions into the local Enquiries inbox
    window.addEventListener('ukrham:enquiry', function (ev) {
      var detail = ev.detail || {};
      ensureStateLoaded().then(function () {
        storeState.enquiries = storeState.enquiries || [];
        storeState.enquiries.unshift({
          id: Date.now(),
          route_type: detail.route_type || 'General',
          full_name: detail.full_name || '',
          email: detail.email || '',
          message: detail.message || '',
          lang: detail.lang || siteLang,
          status: 'new',
          createdAt: new Date().toISOString()
        });
        try { localStorage.setItem(HAS_EDITS_KEY, '1'); } catch (e) {}
        dbSet('cms_state', storeState).then(function () {
          if (editorActive) updateTopBarCounts();
        });
      });
    });

    var unlocked = false;
    var hasEdits = false;
    try {
      unlocked = sessionStorage.getItem(SESSION_KEY) === '1';
      hasEdits = localStorage.getItem(HAS_EDITS_KEY) === '1';
    } catch (e) {}

    if (unlocked) {
      activateEditorMode();
    } else if (hasEdits) {
      ensureStateLoaded().then(function () {
        renderCurrentPage();
      });
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
