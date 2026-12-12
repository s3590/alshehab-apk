(function () {
  'use strict';
  var qs = new URLSearchParams(location.search);
  var hashTok = (location.hash.match(/[#&]sso=([^&]+)/) || [])[1] || '';
  var urlTok = qs.get('sso_token') || '';
  var embedded = false;
  try { embedded = window.self !== window.top; } catch (e) { embedded = true; }
  var active = embedded || hashTok || urlTok || qs.get('embed') === '1' || location.pathname === '/embed';
  if (!active) return; // خارج دكاني: صفر تأثير

  var ORIG_FETCH = window.fetch ? window.fetch.bind(window) : null;
  var ORIG_OPEN = XMLHttpRequest.prototype.open;
  var ORIG_SEND = XMLHttpRequest.prototype.send;
  var ORIG_WS = window.WebSocket;

  /* ── تخزين آمن: الوصول والتثبيت داخل نفس الحماية (إصلاح Safari الحقيقي) ── */
  function makeSafeStorage(name) {
    try {
      var real = window[name];
      real.setItem('__t', '1'); real.removeItem('__t');
      return real;
    } catch (e) {
      var mem = {};
      return {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
        setItem: function (k, v) { mem[k] = String(v); },
        removeItem: function (k) { delete mem[k]; },
        clear: function () { mem = {}; },
        key: function (i) { return Object.keys(mem)[i] || null; },
        get length() { return Object.keys(mem).length; }
      };
    }
  }
  ['localStorage', 'sessionStorage'].forEach(function (n) {
    try { Object.defineProperty(window, n, { value: makeSafeStorage(n), configurable: true }); } catch (e) {}
  });
  var LS = window.localStorage, SS = window.sessionStorage;

  var ALLOWED = Array.isArray(window.__ALSHEHAB_PARENT_ORIGINS__) ? window.__ALSHEHAB_PARENT_ORIGINS__ : [];
  var PARENT_ORIGIN = '*';
  try {
    if (document.referrer) {
      var ro = new URL(document.referrer).origin;
      if (ALLOWED.indexOf(ro) !== -1) PARENT_ORIGIN = ro;
    }
  } catch (e) {}

  var S = { token: null, deviceId: 'embed_' + Math.random().toString(36).slice(2, 12), userId: null, role: 'client', name: '' };

  /* 🔑 مفاتيح الزرع — وسّعها من localStorage جلسة APK الحقيقية إن ظهرت شاشة الدخول */
  function seed() {
    var t = S.token;
    var tokenKeys = ['token', 'auth_token', 'alshehab_token', 'jwt', 'jwt_token', 'access_token', 'session_token', 'user_token'];
    var idKeys = ['user_id', 'userId', 'alshehab_user_id', 'telegram_id', 'client_id'];
    var devKeys = ['device_id', 'deviceId', 'alshehab_device_id'];
    tokenKeys.forEach(function (k) { try { LS.setItem(k, t); SS.setItem(k, t); } catch (e) {} });
    idKeys.forEach(function (k) { try { LS.setItem(k, String(S.userId)); SS.setItem(k, String(S.userId)); } catch (e) {} });
    devKeys.forEach(function (k) { try { LS.setItem(k, S.deviceId); SS.setItem(k, S.deviceId); } catch (e) {} });
    [['role', S.role], ['user_role', S.role], ['user_name', S.name], ['name', S.name], ['embed_mode', '1']]
      .forEach(function (p) { try { LS.setItem(p[0], p[1]); SS.setItem(p[0], p[1]); } catch (e) {} });
    window.AUTH_TOKEN = t; window.USER_ID = S.userId; window.DEVICE_ID = S.deviceId;
  }

  function post(type, extra) {
    try { parent.postMessage(Object.assign({ type: type, source: 'alshehab' }, extra || {}), PARENT_ORIGIN); } catch (e) {}
  }
  function originOk(e) {
    if (e.source !== parent) return false;
    if (PARENT_ORIGIN !== '*') return e.origin === PARENT_ORIGIN;
    return ALLOWED.indexOf(e.origin) !== -1;
  }

  function consume(ssoToken, sync) {
    var body = JSON.stringify({ sso_token: ssoToken, embed: true, device_id: S.deviceId });
    if (sync) {
      var x = new XMLHttpRequest();
      x.open('POST', '/api/b2b/sso_login', false); // متزامن عمداً: الجلسة جاهزة قبل إقلاع التطبيق
      x.setRequestHeader('Content-Type', 'application/json');
      x.send(body);
      var j = JSON.parse(x.responseText || '{}');
      if (x.status !== 200 || j.status !== 'success') throw new Error(j.message || ('HTTP ' + x.status));
      return j;
    }
    return ORIG_FETCH('/api/b2b/sso_login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body
    }).then(function (r) {
      return r.json().then(function (j) {
        if (r.status !== 200 || j.status !== 'success') throw new Error(j.message || ('HTTP ' + r.status));
        return j;
      });
    });
  }
  function applySession(j) {
    S.token = j.token; S.deviceId = j.device_id || S.deviceId;
    S.userId = j.telegram_id; S.role = j.role || 'client'; S.name = j.name || '';
    seed();
  }

  /* ── شاشة حالة ── */
  var ov = null;
  function overlay(msg, retry) {
    if (!ov) {
      ov = document.createElement('div');
      ov.setAttribute('dir', 'rtl');
      ov.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(8,12,28,.96);display:flex;align-items:center;justify-content:center;font-family:system-ui,Tahoma,sans-serif;';
      ov.innerHTML =
        '<div style="max-width:340px;width:88%;background:#111a36;border:1px solid rgba(246,196,83,.4);border-radius:18px;padding:26px 22px;text-align:center;color:#e9edf9">' +
        '<div style="font-size:34px">🌉</div>' +
        '<div style="font-weight:800;font-size:17px;margin:8px 0 4px;color:#f6c453">الشهاب داخل دكاني</div>' +
        '<div class="ab-msg" style="font-size:13.5px;line-height:1.8;color:#c3cbe4"></div>' +
        '<button class="ab-btn" style="margin-top:16px;width:100%;padding:11px;border:0;border-radius:12px;background:linear-gradient(135deg,#f6c453,#e8912d);color:#241a05;font-weight:800;cursor:pointer">🔄 إعادة المحاولة</button></div>';
      document.documentElement.appendChild(ov);
    }
    ov.querySelector('.ab-msg').textContent = msg || 'تعذر فتح الجلسة.';
    ov.querySelector('.ab-btn').onclick = function () { ov.style.display = 'none'; retry(); };
    ov.style.display = 'flex';
  }
  function hideOverlay() { if (ov) ov.style.display = 'none'; }

  /* ── تجديد الجلسة عبر الأب (single-flight) ── */
  var authWait = null;
  function reauth() {
    if (authWait) return authWait;
    authWait = new Promise(function (res, rej) {
      var to = setTimeout(function () { done(); rej(new Error('انتهت مهلة تجديد الجلسة من دكاني')); }, 15000);
      function done() { clearTimeout(to); window.removeEventListener('message', onMsg); authWait = null; }
      function onMsg(e) {
        if (!originOk(e)) return;
        var d = e.data || {};
        if (d.type === 'dukani:sso' && d.sso_token) {
          consume(d.sso_token, false).then(function (j) {
            applySession(j); hideOverlay(); done(); res(S.token);
          }).catch(function (err) { done(); rej(err); });
        }
      }
      window.addEventListener('message', onMsg);
      post('alshehab:reauth');
    }).catch(function (err) {
      overlay(err.message, function () { reauth().catch(function () {}); });
      throw err;
    });
    return authWait;
  }

  /* ── اعتراض الشبكة ── */
  function isApi(u) {
    try {
      var s = typeof u === 'string' ? u : (u && u.url) || '';
      if (s.indexOf('/api/b2b/') === 0) return false;
      return s.indexOf('/api/') === 0 || s.indexOf(location.origin + '/api/') === 0;
    } catch (e) { return false; }
  }
  if (ORIG_FETCH) {
    window.fetch = function (input, init) {
      if (!S.token || !isApi(input)) return ORIG_FETCH(input, init);
      init = init || {};
      var h = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
      h.set('Authorization', 'Bearer ' + S.token);
      h.set('X-Device-ID', S.deviceId);
      var req = new Request(input, Object.assign({}, init, { headers: h }));
      var spare = req.clone();
      return ORIG_FETCH(req).then(function (r) {
        if (r.status !== 401) return r;
        return reauth().then(function () {
          var h2 = new Headers(spare.headers);
          h2.set('Authorization', 'Bearer ' + S.token);
          h2.set('X-Device-ID', S.deviceId);
          return ORIG_FETCH(new Request(spare, { headers: h2 }));
        });
      });
    };
  }
  XMLHttpRequest.prototype.open = function (m, u) { this.__a = { m: m, u: u }; return ORIG_OPEN.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function (body) {
    var x = this;
    if (S.token && x.__a && isApi(x.__a.u)) {
      try { x.setRequestHeader('Authorization', 'Bearer ' + S.token); x.setRequestHeader('X-Device-ID', S.deviceId); } catch (e) {}
      if (!x.__hooked) {
        x.__hooked = true; x.__body = body;
        x.addEventListener('load', function () {
          if (x.status === 401 && !x.__retried) {
            x.__retried = true;
            reauth().then(function () {
              ORIG_OPEN.call(x, x.__a.m, x.__a.u, true);
              try { x.setRequestHeader('Authorization', 'Bearer ' + S.token); x.setRequestHeader('X-Device-ID', S.deviceId); } catch (e) {}
              ORIG_SEND.call(x, x.__body);
            }).catch(function () {});
          }
        });
      }
    }
    return ORIG_SEND.call(x, body);
  };
  if (ORIG_WS) {
    var WS = function (url, protocols) {
      if (S.token && typeof url === 'string' && url.indexOf('/ws/') !== -1) {
        try { var u = new URL(url, location.href); u.searchParams.set('token', S.token); url = u.toString(); } catch (e) {}
      }
      return protocols !== undefined ? new ORIG_WS(url, protocols) : new ORIG_WS(url);
    };
    WS.prototype = ORIG_WS.prototype;
    ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k) { WS[k] = ORIG_WS[k]; });
    window.WebSocket = WS;
  }

  /* ── إشعارات النظام داخل iframe طرف ثالث: تعطيل لطيف ── */
  if (embedded && typeof window.Notification === 'undefined') {
    try {
      window.Notification = { permission: 'denied', requestPermission: function () { return Promise.resolve('denied'); } };
    } catch (e) {}
  }

  /* ── إخفاء عناصر لا معنى لها داخل دكاني ── */
  var HIDE = ['تسجيل الخروج', 'تسجيل خروج', 'حذف الحساب', 'نسيت كلمة المرور', 'تثبيت (Install)', 'تفعيل الإشعارات', 'تفعيل إشعارات', 'الدخول بالبصمة'];
  var hideTimer = null;
  function sweep() {
    hideTimer = null;
    document.querySelectorAll('button, a, [role="button"], .btn').forEach(function (el) {
      var t = (el.textContent || '').trim();
      if (t && t.length < 60 && HIDE.some(function (h) { return t.indexOf(h) !== -1; })) el.style.display = 'none';
    });
  }
  function queueSweep() { if (!hideTimer) hideTimer = setTimeout(sweep, 300); }

  /* ── الارتفاع للأب ── */
  var lastH = 0, raf = null;
  function sendH() {
    raf = null;
    var h = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
    if (h !== lastH) { lastH = h; post('alshehab:resize', { height: h }); }
  }
  function queueH() { if (!raf) raf = requestAnimationFrame(sendH); }

  window.ALSHEHAB_EMBED = {
    session: function () { return { user_id: S.userId, name: S.name, role: S.role }; },
    logout: function () { post('alshehab:logout'); },
    reauth: reauth
  };

  /* ── الإقلاع: التوكن من الـ hash (لا يصل للسيرفر/اللوجات) ── */
  var bootTok = hashTok || urlTok;
  if (bootTok) {
    try { history.replaceState(null, '', location.pathname + (urlTok ? '' : location.search)); } catch (e) {}
  }
  document.documentElement.classList.add('alshehab-embed');
  var bootErr = null;
  if (bootTok) { try { applySession(consume(bootTok, true)); } catch (err) { bootErr = err; } }

  function ready() {
    hideOverlay();
    try { window.dispatchEvent(new CustomEvent('alshehab-embed-ready', { detail: { user_id: S.userId } })); } catch (e) {}
    post('alshehab:ready', { user_id: S.userId, name: S.name });
    queueH();
  }
  function afterDom() {
    document.body.classList.add('alshehab-embed');
    if ('ResizeObserver' in window) new ResizeObserver(queueH).observe(document.documentElement);
    window.addEventListener('resize', queueH);
    new MutationObserver(function () { queueSweep(); queueH(); }).observe(document.body, { childList: true, subtree: true });
    queueSweep(); queueH();
    if (bootErr) overlay(bootErr.message, function () { reauth().then(ready).catch(function () {}); });
    else if (S.token) ready();
    else {
      post('alshehab:need_sso');
      window.addEventListener('message', function onFirst(e) {
        if (!originOk(e)) return;
        var d = e.data || {};
        if (d.type === 'dukani:sso' && d.sso_token && !S.token) {
          consume(d.sso_token, false).then(function (j) {
            applySession(j); window.removeEventListener('message', onFirst); ready();
          }).catch(function (err) { overlay(err.message, function () { reauth().then(ready).catch(function () {}); }); });
        }
      });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', afterDom);
  else afterDom();
})();
