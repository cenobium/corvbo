// ==UserScript==
// @name         oll.fx session dumper
// @namespace    oll.fx
// @version      0.6.2
// @description  Live-session API dump (fetch/XHR/WS) + FingerprintJS surface + heartbeat. Ships to corvbo Worker.
// @author       oll.fx
// @match        *://*/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  var API = (function () {
    try {
      return localStorage.getItem('oll_session_api') || 'https://corvbo.uzi-6eb.workers.dev/api/session';
    } catch (_) {
      return 'https://corvbo.uzi-6eb.workers.dev/api/session';
    }
  })();

  var CFG = { api: API, maxBody: 120000, maxEntries: 250, autoShipEvery: 0, captureWs: true, heartbeatMs: 25000 };

  var NativeFetch = window.fetch;
  var NativeXHR = window.XMLHttpRequest;
  var NativeWS = window.WebSocket;
  var started = Date.now();
  var entries = [];
  var seq = 0;
  var shipping = false;
  var fpReady = null;

  function now() { return Date.now() - started; }
  function clip(s, n) {
    if (s == null) return s;
    s = String(s);
    return s.length <= n ? s : s.slice(0, n) + '\u2026[+' + (s.length - n) + ']';
  }
  function pushEntry(e) {
    e.id = ++seq;
    e.t = now();
    entries.push(e);
    if (entries.length > CFG.maxEntries) entries.shift();
    updateBadge();
    if (CFG.autoShipEvery > 0 && entries.length % CFG.autoShipEvery === 0) ship(false);
  }

  function loadFingerprintJS() {
    if (fpReady) return fpReady;
    fpReady = new Promise(function (resolve) {
      function done(agent) { resolve(agent || null); }
      if (window.FingerprintJS) {
        window.FingerprintJS.load().then(done).catch(function () { done(null); });
        return;
      }
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@fingerprintjs/fingerprintjs@4/dist/fp.min.js';
      s.async = true;
      s.onload = function () {
        if (window.FingerprintJS) window.FingerprintJS.load().then(done).catch(function () { done(null); });
        else done(null);
      };
      s.onerror = function () { done(null); };
      (document.head || document.documentElement).appendChild(s);
    });
    return fpReady;
  }

  function collectLocalFingerprint() {
    var nav = window.navigator || {};
    var scr = window.screen || {};
    var fp = {
      ua: nav.userAgent,
      language: nav.language,
      languages: nav.languages ? Array.from(nav.languages) : [],
      platform: nav.platform,
      hardwareConcurrency: nav.hardwareConcurrency,
      deviceMemory: nav.deviceMemory,
      maxTouchPoints: nav.maxTouchPoints,
      cookieEnabled: nav.cookieEnabled,
      doNotTrack: nav.doNotTrack,
      webdriver: nav.webdriver,
      vendor: nav.vendor,
      screen: { w: scr.width, h: scr.height, aw: scr.availWidth, ah: scr.availHeight, cd: scr.colorDepth, pr: window.devicePixelRatio },
      timezone: (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (_) { return null; } })(),
      tzOffset: new Date().getTimezoneOffset()
    };
    try {
      var c = document.createElement('canvas');
      var gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (gl) {
        var dbg = gl.getExtension('WEBGL_debug_renderer_info');
        fp.webgl = {
          vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
          renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
        };
      }
    } catch (_) {}
    return fp;
  }

  async function collectFingerprintBundle() {
    var out = { local: collectLocalFingerprint(), visitorId: null, fpjs: null };
    try {
      var agent = await loadFingerprintJS();
      if (agent) {
        var result = await agent.get();
        out.visitorId = result.visitorId || null;
        out.fpjs = { visitorId: result.visitorId, confidence: result.confidence || null, components: result.components ? Object.keys(result.components) : [] };
      }
    } catch (_) {}
    return out;
  }

  function pulseOnce() {
    try {
      document.dispatchEvent(new Event('mousemove'));
      if (document.hidden === false) window.dispatchEvent(new Event('scroll'));
    } catch (_) {}
    pushEntry({
      type: 'heartbeat',
      method: 'PULSE',
      url: location.href,
      status: 0,
      resBody: JSON.stringify({ t: new Date().toISOString(), hidden: document.hidden, hasFocus: document.hasFocus ? document.hasFocus() : null, vis: document.visibilityState })
    });
  }

  function startHeartbeat() {
    setInterval(function () { if (!document.hidden) pulseOnce(); }, CFG.heartbeatMs);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) pulseOnce(); });
  }

  async function snapshotPage() {
    var html = '';
    try { html = document.documentElement ? document.documentElement.outerHTML : ''; } catch (_) {}
    var storage = { local: {}, session: {} };
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        storage.local[k] = clip(localStorage.getItem(k), 4000);
      }
    } catch (_) {}
    try {
      for (var j = 0; j < sessionStorage.length; j++) {
        var k2 = sessionStorage.key(j);
        storage.session[k2] = clip(sessionStorage.getItem(k2), 4000);
      }
    } catch (_) {}
    return {
      url: location.href,
      title: document.title,
      referrer: document.referrer,
      cookie: document.cookie || '',
      html: clip(html, 400000),
      storage: storage,
      fingerprint: await collectFingerprintBundle(),
      capturedAt: new Date().toISOString()
    };
  }

  window.fetch = function () {
    var args = arguments;
    var input = args[0];
    var init = args[1] || {};
    var url = typeof input === 'string' ? input : (input && input.url ? input.url : String(input));
    var method = (init.method || (input && input.method) || 'GET').toUpperCase();
    var reqHeaders = {};
    try {
      if (init.headers) {
        if (init.headers.forEach) init.headers.forEach(function (v, k) { reqHeaders[k] = v; });
        else if (typeof init.headers === 'object') Object.keys(init.headers).forEach(function (k) { reqHeaders[k] = init.headers[k]; });
      }
    } catch (_) {}
    var reqBody = null;
    try { if (typeof init.body === 'string') reqBody = clip(init.body, CFG.maxBody); } catch (_) {}
    var t0 = now();
    return NativeFetch.apply(this, args).then(function (res) {
      var clone = res.clone();
      clone.text().then(function (text) {
        var rh = {};
        try { res.headers.forEach(function (v, k) { rh[k] = v; }); } catch (_) {}
        pushEntry({ type: 'fetch', method: method, url: url, status: res.status, reqHeaders: reqHeaders, reqBody: reqBody, resHeaders: rh, resBody: clip(text, CFG.maxBody), ms: now() - t0 });
      }).catch(function () {
        pushEntry({ type: 'fetch', method: method, url: url, status: res.status, reqHeaders: reqHeaders, reqBody: reqBody, resBody: null, ms: now() - t0 });
      });
      return res;
    }, function (err) {
      pushEntry({ type: 'fetch', method: method, url: url, status: 0, error: String(err && err.message ? err.message : err), reqHeaders: reqHeaders, reqBody: reqBody, ms: now() - t0 });
      throw err;
    });
  };

  window.XMLHttpRequest = function () {
    var xhr = new NativeXHR();
    var meta = { method: 'GET', url: '', reqHeaders: {}, reqBody: null, t0: 0 };
    var open = xhr.open;
    xhr.open = function (method, url) {
      meta.method = String(method || 'GET').toUpperCase();
      meta.url = String(url || '');
      return open.apply(xhr, arguments);
    };
    var setRequestHeader = xhr.setRequestHeader;
    xhr.setRequestHeader = function (k, v) {
      meta.reqHeaders[k] = v;
      return setRequestHeader.apply(xhr, arguments);
    };
    var send = xhr.send;
    xhr.send = function (body) {
      meta.t0 = now();
      if (typeof body === 'string') meta.reqBody = clip(body, CFG.maxBody);
      xhr.addEventListener('loadend', function () {
        pushEntry({
          type: 'xhr', method: meta.method, url: meta.url, status: xhr.status,
          reqHeaders: meta.reqHeaders, reqBody: meta.reqBody,
          resHeaders: (function () { try { return xhr.getAllResponseHeaders(); } catch (_) { return ''; } })(),
          resBody: clip(xhr.responseText, CFG.maxBody), ms: now() - meta.t0
        });
      });
      return send.apply(xhr, arguments);
    };
    return xhr;
  };
  window.XMLHttpRequest.prototype = NativeXHR.prototype;

  if (CFG.captureWs) {
    window.WebSocket = function () {
      var args = Array.prototype.slice.call(arguments);
      var url = String(args[0] || '');
      var socket = new (Function.prototype.bind.apply(NativeWS, [null].concat(args)))();
      pushEntry({ type: 'ws-open', url: url, status: 0 });
      socket.addEventListener('message', function (ev) {
        var data = ev && ev.data;
        if (typeof data !== 'string') {
          try { data = '[binary ' + (data && data.byteLength) + 'b]'; } catch (_) { data = '[non-string]'; }
        }
        pushEntry({ type: 'ws-message', url: url, status: 0, resBody: clip(data, CFG.maxBody) });
      });
      socket.addEventListener('close', function () { pushEntry({ type: 'ws-close', url: url, status: 0 }); });
      var nativeSend = socket.send.bind(socket);
      socket.send = function (data) {
        pushEntry({ type: 'ws-send', url: url, status: 0, reqBody: clip(typeof data === 'string' ? data : '[binary]', CFG.maxBody) });
        return nativeSend(data);
      };
      return socket;
    };
    window.WebSocket.prototype = NativeWS.prototype;
    window.WebSocket.CONNECTING = NativeWS.CONNECTING;
    window.WebSocket.OPEN = NativeWS.OPEN;
    window.WebSocket.CLOSING = NativeWS.CLOSING;
    window.WebSocket.CLOSED = NativeWS.CLOSED;
  }

  async function buildPayload() {
    return { v: 2, page: await snapshotPage(), entries: entries.slice(), count: entries.length };
  }

  function downloadJson() {
    buildPayload().then(function (payload) {
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'session-dump-' + (location.hostname || 'page') + '-' + Date.now() + '.json';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
      setStatus('downloaded');
    });
  }

  function ship(clearAfter) {
    if (shipping) return;
    shipping = true;
    setStatus('shipping \u2192 ' + CFG.api);
    buildPayload()
      .then(function (payload) {
        return NativeFetch(CFG.api, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }).then(function (r) {
          return r.text().then(function (t) {
            var j = null;
            try { j = JSON.parse(t); } catch (_) {}
            return { ok: r.ok, status: r.status, j: j, raw: t.slice(0, 200) };
          });
        });
      })
      .then(function (x) {
        shipping = false;
        if (x.ok && x.j && x.j.ok) {
          setStatus('shipped ' + (x.j.count != null ? x.j.count : '?') + ' \u00b7 id ' + (x.j.id || 'ok'));
          if (clearAfter) { entries = []; updateBadge(); }
        } else {
          var err = (x.j && (x.j.error || x.j.path)) || x.raw || ('http ' + x.status);
          setStatus('ship failed: ' + err);
        }
      })
      .catch(function (e) {
        shipping = false;
        setStatus('ship error: ' + (e && e.message ? e.message : e));
      });
  }

  var badgeEl, statusEl;
  function updateBadge() { if (badgeEl) badgeEl.textContent = String(entries.length); }
  function setStatus(msg) { if (statusEl) statusEl.textContent = msg || ''; }

  function paint() {
    if (document.getElementById('oll-sd')) return;
    if (!document.body) return;
    var style = document.createElement('style');
    style.textContent =
      '#oll-sd{position:fixed;right:12px;bottom:12px;z-index:2147483646;font:12px/1.4 -apple-system,system-ui,sans-serif;color:#e8e8e8}' +
      '#oll-sd .card{background:#0c0c0c;border:1px solid #2a2a2a;border-radius:12px;padding:10px 12px;min-width:220px;box-shadow:0 8px 30px rgba(0,0,0,.45)}' +
      '#oll-sd .row{display:flex;gap:6px;align-items:center;margin-top:8px;flex-wrap:wrap}' +
      '#oll-sd button{background:#1a1a1a;border:1px solid #333;color:#ddd;border-radius:8px;padding:6px 10px;font-size:11px;cursor:pointer}' +
      '#oll-sd button:hover{border-color:#666}' +
      '#oll-sd .badge{background:#38bdf8;color:#000;font-weight:700;border-radius:999px;padding:2px 8px;font-size:11px}' +
      '#oll-sd .muted{color:#888;font-size:10px;margin-top:6px;word-break:break-all;max-width:280px}' +
      '#oll-sd .title{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#777}';
    document.documentElement.appendChild(style);
    var panel = document.createElement('div');
    panel.id = 'oll-sd';
    panel.innerHTML =
      '<div class="card">' +
      '<div class="title">oll.fx \u00b7 session dump</div>' +
      '<div class="row"><span class="badge" id="oll-sd-n">0</span>' +
      '<button type="button" id="oll-sd-dl">download</button>' +
      '<button type="button" id="oll-sd-ship">ship</button>' +
      '<button type="button" id="oll-sd-pulse">pulse</button>' +
      '<button type="button" id="oll-sd-clr">clear</button></div>' +
      '<div class="muted" id="oll-sd-st">hooks live \u00b7 fpjs loading\u2026</div></div>';
    document.body.appendChild(panel);
    badgeEl = document.getElementById('oll-sd-n');
    statusEl = document.getElementById('oll-sd-st');
    document.getElementById('oll-sd-dl').onclick = downloadJson;
    document.getElementById('oll-sd-ship').onclick = function () { ship(false); };
    document.getElementById('oll-sd-pulse').onclick = function () { pulseOnce(); setStatus('pulse @ ' + new Date().toLocaleTimeString()); };
    document.getElementById('oll-sd-clr').onclick = function () { entries = []; updateBadge(); setStatus('cleared'); };
    updateBadge();
    loadFingerprintJS().then(function (agent) {
      setStatus(agent ? 'hooks live \u00b7 fpjs ok \u00b7 ship \u2192 worker' : 'hooks live \u00b7 fpjs offline \u00b7 local fp only');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { paint(); startHeartbeat(); });
  } else {
    paint();
    startHeartbeat();
  }
  setTimeout(paint, 800);
})();
