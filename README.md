# corvbo

LootLabs unsafe-window userscript + Cloudflare Worker API.  
No third-party bypass backends. Client stays on the page; only our endpoint is contacted for resolve fallback.

```
corvbo/
  wrangler.toml                        # root — CF deploy from repo root
  package.json
  userscript/lootlabs-unsafe.user.js
  worker/src/index.ts
  docs/CONTRACT.md
```

## Quick

### Cloudflare (Workers — not Pages)

Connect the repo as a **Worker** (Workers & Pages → Create → **Worker** → Connect Git), **not** a static Pages site.

| Setting | Value |
|---|---|
| Root directory | `/` (repo root) |
| Build command | empty or `npm i` |
| Deploy command | `npx wrangler deploy` |

Root `wrangler.toml` points at `worker/src/index.ts`. That fixes the “Could not detect a directory containing static files” error (that message means wrangler ran without a worker entry).

Local:
```bash
npm i
npx wrangler deploy
npx wrangler secret put API_KEY                 # optional
npx wrangler secret put BROWSER_RESOLVER_URL    # optional headed pool
```

### Userscript

Install `userscript/lootlabs-unsafe.user.js`, then once:
```js
GM_setValue('oll_api', 'https://<name>.workers.dev/api/bypass')
```

Open a LootLabs `/s?` link. Client path runs first; Worker only on miss.

## Luarmor

Client already fires `postback_url` for task 41. Advanced checkpoints that bind IP + postback still need the headed resolver to complete the same origin session as the browser that will open the key.

## Repo

https://github.com/cenobium/corvbo
