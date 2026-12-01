/**
 * Cloudflare Worker — LootLabs / Luarmor bypass API
 * POST /api/bypass  { url, ref?, ua?, p? } → { ok, destination } | { ok:false, error }
 *
 * Pure HTTP path first (TC + postback + decode when possible).
 * For hard Turnstile / advanced Luarmor sessions, wire an external headed browser
 * pool (Browser Rendering API or your own patchright service) via BROWSER_RESOLVER_URL.
 */

export interface Env {
  /** Optional shared secret: Authorization: Bearer <token> or X-API-Key */
  API_KEY?: string;
  /** Optional external resolver that runs headed Chromium and returns {ok,destination} */
  BROWSER_RESOLVER_URL?: string;
  /** CORS origin allowlist, comma-separated. * = allow all */
  CORS_ORIGINS?: string;
}

type ScrapeP = {
  TID: string;
  KEY: string;
  CDN_DOMAIN: string;
  TIER_ID?: string | number;
  OFFER?: string;
  SHOW_UNLOCKER?: boolean;
};

type BypassBody = {
  url: string;
  ref?: string;
  ua?: string;
  p?: ScrapeP;
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
  'Access-Control-Max-Age': '86400'
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS, ...extra }
  });
}

function xorDecrypt(b64: string): string | null {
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

async function fetchCdnParams(cdnDomain: string, tid: string) {
  const r = await fetch(`https://${cdnDomain}/?tid=${encodeURIComponent(tid)}&params_only=1`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
  });
  if (!r.ok) throw new Error(`cdn ${r.status}`);
  const t = await r.text();
  return JSON.parse('[' + t.slice(1, -2) + ']') as unknown[];
}

function buildSessionId() {
  return (
    String(Math.floor(Math.random() * 9 + 1)) +
    Array(16)
      .fill(0)
      .map(() => Math.floor(Math.random() * 10))
      .join('') +
    String(Math.floor(Math.random() * 10))
  );
}

async function postTc(
  syncerDomain: string,
  p: ScrapeP,
  pageUrl: string,
  ref: string,
  cookieId: string,
  sessionId: string
) {
  const body = {
    tid: p.TID,
    bl: Array.from({ length: 53 }, (_, i) => i + 1).filter(n => n !== 41),
    session: sessionId,
    max_tasks: 1,
    design_id: 135,
    cur_url: pageUrl,
    doc_ref: ref || '',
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

  const r = await fetch(`https://${syncerDomain}/tc`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Origin: new URL(pageUrl).origin,
      Referer: pageUrl
    },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error(`tc ${r.status}`);
  return (await r.json()) as Array<Record<string, unknown>>;
}

async function firePostbacks(tasks: Array<Record<string, unknown>>, pageUrl: string) {
  await Promise.all(
    tasks.map(async task => {
      const pb = task.postback_url;
      if (typeof pb !== 'string' || !pb) return;
      try {
        const u = new URL(pb, pageUrl);
        if (u.protocol !== 'https:') return;
        await fetch(u.href, {
          method: 'GET',
          headers: { 'User-Agent': 'Mozilla/5.0' },
          redirect: 'follow'
        }).catch(() => {});
      } catch {
        /* ignore */
      }
    })
  );
}

/**
 * Lightweight pure-HTTP attempt. Many links still yield task_id 41 + postback
 * without a live browser. When this returns null, caller may hit BROWSER_RESOLVER.
 */
async function pureHttpResolve(pageUrl: string, ref: string, p: ScrapeP): Promise<string | null> {
  const cdn = await fetchCdnParams(p.CDN_DOMAIN, p.TID);
  const serverDomain = String(cdn[9] || '');
  const syncerDomain = String(cdn[29] || '');
  if (!serverDomain || !syncerDomain) return null;

  const cookieId = String(Math.floor(Math.random() * 900000000) + 100000000);
  const sessionId = buildSessionId();
  let tasks = await postTc(syncerDomain, p, pageUrl, ref, cookieId, sessionId);
  if (!Array.isArray(tasks) || !tasks.length) return null;

  tasks = tasks.filter(t => Number(t.task_id) === 41);
  if (!tasks.length) return null;

  await firePostbacks(tasks, pageUrl);

  // Some deployments embed destination in task metadata after postback.
  for (const task of tasks) {
    for (const key of ['destination', 'dest', 'url', 'final_url', 'redirect']) {
      const v = task[key];
      if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v;
    }
  }

  // No live WS in Workers without Durable Objects / external service.
  // Return null so browser resolver can finish the socket step.
  return null;
}

async function browserResolve(env: Env, body: BypassBody): Promise<Response> {
  if (!env.BROWSER_RESOLVER_URL) {
    return json({ ok: false, error: 'need_browser_resolver', hint: 'set BROWSER_RESOLVER_URL or ensure client path succeeds' }, 503);
  }
  const r = await fetch(env.BROWSER_RESOLVER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const text = await r.text();
  try {
    return json(JSON.parse(text), r.status);
  } catch {
    return json({ ok: false, error: 'resolver_bad_json', raw: text.slice(0, 200) }, 502);
  }
}

function authorized(req: Request, env: Env): boolean {
  if (!env.API_KEY) return true;
  const auth = req.headers.get('Authorization') || '';
  const key = req.headers.get('X-API-Key') || '';
  if (auth === `Bearer ${env.API_KEY}`) return true;
  if (key === env.API_KEY) return true;
  return false;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    const url = new URL(req.url);
    if (url.pathname === '/health') return json({ ok: true, service: 'corvbo-bypass' });

    if (url.pathname !== '/api/bypass' || req.method !== 'POST') {
      return json({ ok: false, error: 'not_found' }, 404);
    }

    if (!authorized(req, env)) return json({ ok: false, error: 'unauthorized' }, 401);

    let body: BypassBody;
    try {
      body = (await req.json()) as BypassBody;
    } catch {
      return json({ ok: false, error: 'invalid_json' }, 400);
    }

    if (!body?.url || typeof body.url !== 'string') {
      return json({ ok: false, error: 'url_required' }, 400);
    }

    // Prefer client-scraped p; without it only browser path can scrape live page.
    if (body.p?.TID && body.p?.KEY && body.p?.CDN_DOMAIN) {
      try {
        const dest = await pureHttpResolve(body.url, body.ref || '', body.p);
        if (dest) return json({ ok: true, destination: dest, path: 'http' });
      } catch (e) {
        // fall through to browser
        console.log('pureHttp miss', String(e));
      }
    }

    return browserResolve(env, body);
  }
};
