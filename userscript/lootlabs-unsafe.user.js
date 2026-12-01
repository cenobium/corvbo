// ==UserScript==
// @name         oll.fx lootlabs unsafe-window
// @namespace    oll.fx
// @version      0.3.1
// @description  Client snipe + single backend API. Stays in page; only contacts our endpoint.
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
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @connect      *
// ==/UserScript==

(function () {
  'use strict';

  // ── config ──────────────────────────────────────────────────────────
  // Set once. This is the ONLY host the script talks to for resolve.
  const API = GM_getValue('oll_api', 'https://YOUR_WORKER.workers.dev/api/bypass');
  const w = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const ORIG_WS = w.WebSocket;
  const ORIG_FETCH = w.fetch;

  let done = false;
  let allowTc = false;
  let activeWs = null;

  function jump(url) {
    if (done || !url) return;
    done = true;
    try { activeWs?.close(); } catch (_) {}
    document.title = 'SNIPED';
    setStatus('destination', String(url).slice(0, 72));
    location.replace(url);
  }

  function xor(b64) {
    try {
      const raw = atob(String(b64 || '').trim());
      const key = raw.slice(0, 5);
      const body = raw.slice(5);
      let out = '';
      for (let i = 0; i < body.length; i++)
        out += String.fromCharCode(body.charCodeAt(i) ^ key.charCodeAt(i % 5));
      return /^https?:\/\//i.test(out) ? out : null;
    } catch {
      return null;
    }
  }

  // ── stub page WS so only we open the real socket ───────────────────
  function stubWs() {
    return {
      readyState: 3,
      send() {},
      close() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return false; },
      onopen: null,
      onclose: null,
      onmessage: null,
      onerror: null
    };
  }

  w.WebSocket = new Proxy(ORIG_WS, {
    construct(T, args) {
      const u = String(args[0] || '');
      if (u.includes('/c?uid=')) return stubWs();
      return Reflect.construct(T, args);
    },
    apply(T, thisArg, args) {
      const u = String(args[0] || '');
      if (u.includes('/c?uid=')) return stubWs();
      return Reflect.apply(T, thisArg, args);
    }
  });

  // ── gate /tc until we fire it ──────────────────────────────────────
  w.fetch = async function (...args) {
    const [t, n = {}] = args;
    if (typeof t !== 'string' && !(t instanceof Request)) return ORIG_FETCH(...args);
    const url = t instanceof Request ? t.url : t;
    const method = (n.method || (t instanceof Request ? t.method : 'GET')).toUpperCase();
    if (method === 'POST' && String(url).endsWith('/tc')) {
      if (allowTc) return ORIG_FETCH(...args);
      return new Promise(() => {});
    }
    return ORIG_FETCH(...args);
  };

  // ── overlay ────────────────────────────────────────────────────────
  function paint() {
    if (document.getElementById('oll-ll')) return;
    const s = document.createElement('style');
    s.textContent = `
      #oll-ll{position:fixed;inset:0;z-index:2147483647;background:#050505;color:#f3f3f3;
        display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif}
      .box{width:min(420px,92vw);text-align:center;padding:28px;border:1px solid #282828;border-radius:14px;background:#090909}
      .h{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#919191;margin-bottom:10px}
      .t{font-size:18px;font-weight:650;margin:0 0 8px}
      .m{font-size:13px;color:#919191;margin:0;word-break:break-all}
      .x{margin-top:22px;border:1px solid #282828;background:0;color:#666;padding:8px 14px;font-size:11px;cursor:pointer;border-radius:8px}
    `;
    document.documentElement.appendChild(s);
    const o = document.createElement('div');
    o.id = 'oll-ll';
    o.innerHTML = `<div class="box">
      <div class="h">oll.fx · unsafe window</div>
      <p class="t" id="oll-t">preparing</p>
      <p class="m" id="oll-m">scraping page config…</p>
      <button class="x" id="oll-x">dismiss</button>
    </div>`;
    (document.body || document.documentElement).appendChild(o);
    document.getElementById('oll-x').onclick = () => o.remove();
  }

  function setStatus(title, msg) {
    const t = document.getElementById('oll-t');
    const m = document.getElementById('oll-m');
    if (t) t.textContent = title || t.textContent;
    if (m && msg != null) m.textContent = msg;
  }

  // ── scrape p ───────────────────────────────────────────────────────
  function scrapeP() {
    return new Promise(resolve => {
      let tries = 0;
      const iv = setInterval(() => {
        try {
          const s = document.createElement('script');
          s.textContent = `try{if(typeof p!=='undefined'&&p&&p.TID&&p.KEY){
            document.documentElement.setAttribute('data-oll-p',JSON.stringify({
              TID:p.TID,KEY:p.KEY,CDN_DOMAIN:p.CDN_DOMAIN,TIER_ID:p.TIER_ID,
              OFFER:p.OFFER,SHOW_UNLOCKER:p.SHOW_UNLOCKER
            }));
          }}catch(e){}`;
          document.documentElement.appendChild(s);
          s.remove();
          const attr = document.documentElement.getAttribute('data-oll-p');
          if (attr) {
            document.documentElement.removeAttribute('data-oll-p');
            clearInterval(iv);
            resolve(JSON.parse(attr));
            return;
          }
        } catch (_) {}
        if (++tries > 100) {
          clearInterval(iv);
          resolve(null);
        }
      }, 100);
    });
  }

  function askBackend(extra) {
    return new Promise(resolve => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: API,
        headers: { 'Content-Type': 'application/json' },
        data: JSON.stringify({
          url: location.href,
          ref: document.referrer || '',
          ua: navigator.userAgent,
          ...extra
        }),
        onload(r) {
          try {
            resolve(JSON.parse(r.responseText));
          } catch {
            resolve({ ok: false, error: 'parse' });
          }
        },
        onerror() {
          resolve({ ok: false, error: 'network' });
        }
      });
    });
  }

  // ── client path (same shape as reverse, no third-party resolvers) ──
  async function clientPath(p) {
    setStatus('cdn params', 'fetching…');
    let cdnData;
    try {
      const r = await ORIG_FETCH('//' + p.CDN_DOMAIN + '/?tid=' + p.TID + '&params_only=1');
      const t = await r.text();
      cdnData = JSON.parse('[' + t.slice(1, -2) + ']');
    } catch {
      return null;
    }
    const serverDomain = cdnData[9];
    const syncerDomain = cdnData[29];
    if (!serverDomain || !syncerDomain) return null;

    let cookieId;
    try {
      cookieId = localStorage.getItem('ll_cookie_id');
    } catch (_) {}
    if (!cookieId) {
      cookieId = String(Math.floor(Math.random() * 900000000) + 100000000);
      try {
        localStorage.setItem('ll_cookie_id', cookieId);
      } catch (_) {}
    }
    const sessionId = String(
      Math.floor(Math.random() * 9 + 1) +
        Array(16)
          .fill(0)
          .map(() => Math.floor(Math.random() * 10))
          .join('') +
        Math.floor(Math.random() * 10)
    );

    const tcBody = {
      tid: p.TID,
      bl: Array.from({ length: 53 }, (_, i) => i + 1).filter(n => n !== 41),
      session: sessionId,
      max_tasks: 1,
      design_id: 135,
      cur_url: location.href,
      doc_ref: document.referrer,
      tier_id: p.TIER_ID,
      num_of_tasks: '1',
      is_loot: true,
      rkey: p.KEY,
      cookie_id: cookieId,
      offer: p.OFFER || '0',
      ver: 'v1',
      test_unlocker_app: -1,
      allow_unlocker: true,
      show_unlocker: p.SHOW_UNLOCKER !== false,
      desktop_design: 0,
      unlocker_only: 0,
      additional_info: {}
    };
    const puid = new URLSearchParams(location.search).get('puid');
    if (puid) tcBody.puid = puid;

    setStatus('task config', 'posting /tc…');
    allowTc = true;
    let tcJson;
    try {
      const tcResp = await ORIG_FETCH('https://' + syncerDomain + '/tc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(tcBody)
      });
      tcJson = await tcResp.json();
    } catch {
      allowTc = false;
      return null;
    }
    allowTc = false;
    if (!Array.isArray(tcJson) || !tcJson.length) return null;

    tcJson = tcJson.filter(t => Number(t.task_id) === 41);
    if (!tcJson.length) return null;

    for (const task of tcJson) {
      if (!task.postback_url) continue;
      try {
        const u = new URL(task.postback_url, location.href);
        if (u.protocol === 'https:')
          ORIG_FETCH(u.href, {
            method: 'GET',
            mode: 'no-cors',
            credentials: 'omit',
            cache: 'no-store'
          }).catch(() => {});
      } catch (_) {}
    }

    const taskSessionId = tcJson[0].session_id || sessionId;
    const urids = tcJson.map(t => t.urid);
    const taskIds = tcJson.map(t => t.task_id);
    const x = parseInt(String(urids[0]).slice(-5), 10) % 3;
    const wsBase = x + '.' + serverDomain;

    for (const task of tcJson) {
      try {
        navigator.sendBeacon('https://' + wsBase + '/st?uid=' + task.urid + '&cat=' + task.task_id);
      } catch (_) {}
    }

    return new Promise(resolve => {
      const wsUrl =
        'wss://' +
        wsBase +
        '/c?uid=' +
        urids.join(',') +
        '&cat=' +
        taskIds.join(',') +
        '&key=' +
        p.KEY +
        '&session_id=' +
        taskSessionId +
        '&is_loot=1&tid=' +
        p.TID;

      setStatus('socket', 'waiting for r: payload…');
      const ws = new ORIG_WS(wsUrl);
      activeWs = ws;
      let settled = false;
      const fail = () => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      };
      const to = setTimeout(fail, 35000);

      ws.onmessage = ev => {
        const msg = typeof ev.data === 'string' ? ev.data : String(ev.data || '');
        if (msg.includes('r:')) {
          const dest = xor(msg.replace('r:', ''));
          if (dest) {
            settled = true;
            clearTimeout(to);
            try {
              ws.close();
            } catch (_) {}
            resolve(dest);
          }
        }
        if (msg === 'Refresh Page') fail();
      };
      ws.onerror = fail;
      ws.onclose = () => {
        if (!settled) fail();
      };
    });
  }

  async function boot() {
    if (!location.href.includes('/s?')) return;
    paint();
    setStatus('scraping', 'waiting for page config…');

    const p = await scrapeP();
    if (!p) {
      setStatus('fallback', 'no page config — asking our api…');
      const j = await askBackend({});
      if (j.ok && j.destination) return jump(j.destination);
      setStatus('failed', j.error || 'backend miss');
      return;
    }

    setStatus('client path', 'tc + socket…');
    const dest = await clientPath(p);
    if (dest) return jump(dest);

    setStatus('backend', 'client path miss — our api…');
    const j = await askBackend({ p });
    if (j.ok && j.destination) return jump(j.destination);
    setStatus('failed', j.error || 'no destination');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
