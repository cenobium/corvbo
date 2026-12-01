# corvbo bypass contract

## Client → Worker

```
POST /api/bypass
Content-Type: application/json
Authorization: Bearer <API_KEY>   # if set

{
  "url": "https://lootlabs…/s?…",
  "ref": "…",
  "ua": "…",
  "p": {                          # optional, from page scrape
    "TID": "…",
    "KEY": "…",
    "CDN_DOMAIN": "…",
    "TIER_ID": "…",
    "OFFER": "0",
    "SHOW_UNLOCKER": true
  }
}
```

## Worker → Client

```json
{ "ok": true, "destination": "https://…", "path": "http" }
```

```json
{ "ok": false, "error": "need_browser_resolver" | "unauthorized" | "…" }
```

## Paths

1. **Client userscript** — preferred. Hooks WS/fetch, runs TC + socket in-page, jumps on `r:` XOR. Only contacts Worker on miss.
2. **Worker pure-HTTP** — TC + postbacks when `p` is supplied. No live WS inside Workers; returns null → browser path.
3. **BROWSER_RESOLVER_URL** — your headed Chromium service (patchright / CF Browser Rendering) finishes Turnstile + socket + Luarmor postback.

## Userscript config

```js
GM_setValue('oll_api', 'https://YOUR_SUBDOMAIN.workers.dev/api/bypass');
```

Or edit `const API = …` at the top of `lootlabs-unsafe.user.js`.
