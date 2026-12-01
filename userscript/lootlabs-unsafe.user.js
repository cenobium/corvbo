// ==UserScript==
// @name         oll.fx lootlabs unsafe-window
// @namespace    oll.fx
// @version      0.4.0
// @description  Passive WS snipe for LootLabs. Stay/iOS + desktop. Own API only as optional fallback.
// @author       oll.fx
// @match        *://loot-link.com/*
// @match        *://*.loot-link.com/*
// @match        *://loot-links.com/*
// @match        *://lootdest.com/*
// @match        *://lootdest.org/*
// @match        *://lootdest.info/*
// @match        *://lootlinks.co/*
// @match        *://lootlinks.com/*
// @match        *://lootlabs.gg/*
// @match        *://links.lootlabs.gg/*
// @match        *://loot-labs.com/*
// @match        *://lootlink.org/*
// @match        *://lootboost.net/*
// @match        *://fast-links.org/*
// @match        *://ultra-links.net/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // Optional: localStorage.oll_api = 'https://corvbo.uzi-6eb.workers.dev/api/bypass'
  // Passive path does not need the Worker.

  var NativeWS = window.WebSocket;
  var NativeFetch = window.fetch;
  var done = false;
  var originalTitle = document.title || 'LootLabs';

  function jump(url) {
    if (done || !url) return;
    done = true;
    try {
      document.title = 'SNIPED';
      setStatus('SNIPED', String(url).slice(0, 80));
    } catch (_) {}
    try {
      location.replace(url);
    } catch (_) {
      location.href = url;
    }
  }

  function xorDecrypt(b64) {
    try {
      var raw = atob(String(b64 || '').trim());
      var key = raw.substring(0, 5);
      var content = raw.substring(5);
      var out = '';
      for (var i = 0; i < content.length; i++) {
        out += String.fromCharCode(content.charCodeAt(i) ^ key.charCodeAt(i % key.length));
      }
      return out.indexOf('http') !== -1 ? out : null;
    } catch (_) {
      return null;
    }
  }

  // kill task popups
  window.open = function () {
    return {
      closed: false,
      close: function () {},
      focus: function () {},
      blur: function () {},
      postMessage: function () {},
      location: { href: '', replace: function () {}, assign: function () {} }
    };
  };

  // passive WebSocket snipe — page opens socket, we listen
  window.WebSocket = function () {
    var args = Array.prototype.slice.call(arguments);
    var socket = new (Function.prototype.bind.apply(NativeWS, [null].concat(args)))();
    socket.addEventListener('message', function (event) {
      var data = event && event.data;
      if (typeof data !== 'string') return;
      if (data.indexOf('r:') === -1) return;
      var payload = data.replace(/^[\s\S]*?r:/, '');
      var dest = xorDecrypt(payload);
      if (dest) jump(dest);
    });
    return socket;
  };
  window.WebSocket.prototype = NativeWS.prototype;
  window.WebSocket.CONNECTING = NativeWS.CONNECTING;
  window.WebSocket.OPEN = NativeWS.OPEN;
  window.WebSocket.CLOSING = NativeWS.CLOSING;
  window.WebSocket.CLOSED = NativeWS.CLOSED;

  // fetch snipe
  window.fetch = function () {
    var args = arguments;
    return NativeFetch.apply(this, args).then(function (response) {
      try {
        response
          .clone()
          .json()
          .then(function (data) {
            if (!data || typeof data !== 'object') return;
            var keys = ['destination', 'dest', 'url', 'link', 'final_url', 'redirect'];
            for (var i = 0; i < keys.length; i++) {
              var v = data[keys[i]];
              if (typeof v === 'string' && /^https?:\/\//i.test(v)) jump(v);
            }
          })
          .catch(function () {});
      } catch (_) {}
      return response;
    });
  };

  function paint() {
    if (document.getElementById('oll-ll')) return;
    var style = document.createElement('style');
    style.textContent =
      '#oll-ll{position:fixed;inset:0;z-index:2147483647;background:#050505;color:#f3f3f3;' +
      'display:flex;align-items:center;justify-content:center;font-family:-apple-system,system-ui,sans-serif}' +
      '.oll-box{width:min(420px,92vw);text-align:center;padding:28px;border:1px solid #282828;border-radius:14px;background:#090909}' +
      '.oll-h{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#919191;margin-bottom:10px}' +
      '.oll-t{font-size:18px;font-weight:650;margin:0 0 8px}' +
      '.oll-m{font-size:13px;color:#919191;margin:0;word-break:break-all}' +
      '.oll-x{margin-top:22px;border:1px solid #282828;background:0;color:#666;padding:8px 14px;font-size:11px;cursor:pointer;border-radius:8px}';
    document.documentElement.appendChild(style);
    var o = document.createElement('div');
    o.id = 'oll-ll';
    o.innerHTML =
      '<div class="oll-box">' +
      '<div class="oll-h">oll.fx · stay / ios</div>' +
      '<p class="oll-t" id="oll-t">listening</p>' +
      '<p class="oll-m" id="oll-m">waiting for socket r: payload…</p>' +
      '<button class="oll-x" id="oll-x">dismiss</button></div>';
    (document.body || document.documentElement).appendChild(o);
    document.getElementById('oll-x').onclick = function () {
      o.remove();
      document.title = originalTitle;
    };
  }

  function setStatus(title, msg) {
    var t = document.getElementById('oll-t');
    var m = document.getElementById('oll-m');
    if (t) t.textContent = title || t.textContent;
    if (m && msg != null) m.textContent = msg;
  }

  function clickTasks() {
    var nodes = document.querySelectorAll(
      '.task, [class*="task"], button, a[href="#"], [role="button"]'
    );
    var clicked = 0;
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var text = (el.textContent || '').toLowerCase();
      var cls = (el.className && String(el.className)) || '';
      if (
        cls.indexOf('task') !== -1 ||
        text.indexOf('continue') !== -1 ||
        text.indexOf('start') !== -1 ||
        text.indexOf('unlock') !== -1 ||
        text.indexOf('verify') !== -1 ||
        text.indexOf('human') !== -1
      ) {
        try {
          el.click();
          clicked++;
        } catch (_) {}
      }
    }
    if (clicked) setStatus('tasks', 'clicked ' + clicked + ' — waiting on socket…');
  }

  var obs = new MutationObserver(function () {
    if (done) return;
    paint();
    clickTasks();
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });

  function boot() {
    if (location.href.indexOf('/s') === -1) return;
    paint();
    setStatus('listening', 'page opens socket — we snipe r:');
    clickTasks();
    var n = 0;
    var iv = setInterval(function () {
      if (done || ++n > 40) return clearInterval(iv);
      clickTasks();
    }, 800);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
