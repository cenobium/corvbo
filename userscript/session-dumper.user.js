// ==UserScript==
// @name         oll.fx session dumper
// @namespace    oll.fx
// @version      0.6.0
// @description  Capture page + APIs using YOUR live session (cookies/login). Hooks fetch/XHR/WS. Optional POST to corvbo Worker.
// @author       oll.fx
// @match        *://*/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  var CFG = {
    api: (function () {
      try {
        return localStorage.getItem('oll_session_api') || 'https://corvbo.uzi-6eb.workers.dev/api/session';
      } catch (_) {
        return 'https://corvbo.uzi-6eb.workers.dev/api/session';
      }
    })(),
    maxBody: 120000,
    maxEntries: 200,
    autoShipEvery: 0,
    captureWs: true
  };

  var NativeFetch = window.fetch;
  var NativeXHR = window.XMLHttpRequest;
  var NativeWS = window.WebSocket;
  var started = Date.now();
  var entries = [];
  var seq = 0;
  var shipping = false;

  function now() { return Date.now() - started; }
  function clip(s, n) {
    if (s == null) return s;
    s = String(s);
    if (s.length <= n) return s;
    return s.slice(0, n) + '\u2026[+' + (s.length - n) + ']';
  }
  function pushEntry(e) {
    e.id = ++seq;
    e.t = now();
    entries.push(e);
    if (entries.length > CFG.maxEntries) entries.shift();
    updateBadge();
    if (CFG.autoShipEvery > 0 && entries.length % CFG.autoShipEvery === 0) ship(false);
  }

  function collectFingerprint() {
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

  function snapshotPage() {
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
      fingerprint: collectFingerprint(),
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
          type: 'xhr',
          method: meta.method,
          url: meta.url,
          status: xhr.status,
          reqHeaders: meta.reqHeaders,
          reqBody: meta.reqBody,
          resHeaders: (function () { try { return xhr.getAllResponseHeaders(); } catch (_) { return ''; } })(),
          resBody: clip(xhr.responseText, CFG.maxBody),
          ms: now() - meta.t0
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
      socket.addEventListener('close', function () {
        pushEntry({ type: 'ws-close', url: url, status: 0 });
      });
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

  function buildPayload() {
    return { v: 1, page: snapshotPage(), entries: entries.slice(), count: entries.length };
  }

  function downloadJson() {
    var payload = buildPayload();
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'session-dump-' + (location.hostname || 'page') + '-' + Date.now() + '.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  function ship(clearAfter) {
    if (shipping) return;
    shipping = true;
    setStatus('shipping\u2026');
    var payload = buildPayload();
    NativeFetch(CFG.api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        shipping = false;
        if (x.ok && x.j && x.j.ok) {
          setStatus('shipped ' + payload.count + ' \u00b7 id ' + (x.j.id || 'ok'));
          if (clearAfter) { entries = []; updateBadge(); }
        } else {
          setStatus('ship failed: ' + (x.j && x.j.error ? x.j.error : 'http'));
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
      '#oll-sd .card{background:#0c0c0c;border:1px solid #2a2a2a;border-radius:12px;padding:10px 12px;min-width:200px;box-shadow:0 8px 30px rgba(0,0,0,.45)}' +
      '#oll-sd .row{display:flex;gap:6px;align-items:center;margin-top:8px;flex-wrap:wrap}' +
      '#oll-sd button{background:#1a1a1a;border:1px solid #333;color:#ddd;border-radius:8px;padding:6px 10px;font-size:11px;cursor:pointer}' +
      '#oll-sd button:hover{border-color:#666}' +
      '#oll-sd .badge{background:#38bdf8;color:#000;font-weight:700;border-radius:999px;padding:2px 8px;font-size:11px}' +
      '#oll-sd .muted{color:#888;font-size:10px;margin-top:6px;word-break:break-all}' +
      '#oll-sd .title{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#777}';
    document.documentElement.appendChild(style);
    var panel = document.createElement('div');
    panel.id = 'oll-sd';
    panel.innerHTML =
      '<div class="card">' +
      '<div class="title">oll.fx \u00b7 session dump</div>' +
      '<div class="row"><span class="badge" id="oll-sd-n">0</span>' +
      '<button type="button" id="oll-sd-dl">download json</button>' +
      '<button type="button" id="oll-sd-ship">ship api</button>' +
      '<button type="button" id="oll-sd-clr">clear</button></div>' +
      '<div class="muted" id="oll-sd-st">hooks live \u00b7 same origin session</div>' +
      '</div>';
    document.body.appendChild(panel);
    badgeEl = document.getElementById('oll-sd-n');
    statusEl = document.getElementById('oll-sd-st');
    document.getElementById('oll-sd-dl').onclick = function () { downloadJson(); setStatus('downloaded'); };
    document.getElementById('oll-sd-ship').onclick = function () { ship(false); };
    document.getElementById('oll-sd-clr').onclick = function () { entries = []; updateBadge(); setStatus('cleared'); };
    updateBadge();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paint);
  else paint();
  setTimeout(paint, 800);
})();
