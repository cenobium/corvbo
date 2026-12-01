# corvbo

LootLabs unsafe-window userscript + Cloudflare Worker API.  
No third-party bypass backends. Client stays on the page; only our endpoint is contacted for resolve fallback.

```
corvbo/
  userscript/lootlabs-unsafe.user.js   # Tampermonkey / Violentmonkey
  worker/                              # CF Workers (wrangler)
  docs/CONTRACT.md
```

## Quick

1. Deploy worker  
   ```bash
   cd worker && npm i && npx wrangler deploy
   npx wrangler secret put API_KEY          # optional
   npx wrangler secret put BROWSER_RESOLVER_URL  # optional headed pool
   ```
2. Install userscript, set API host once:
   ```js
   GM_setValue('oll_api', 'https://<name>.workers.dev/api/bypass')
   ```
3. Open a LootLabs `/s?` link. Client path runs first; Worker only on miss.

## Luarmor

Client already fires `postback_url` for task 41. Advanced checkpoints that bind IP + postback still need the headed resolver to complete the same origin session as the browser that will open the key.

## Repo

https://github.com/cenobium/corvbo
