# Shared world server

Cloudflare Worker with one Durable Object (`Island`, SQLite storage) that keeps the object edits of the whole
island and relays them to every connected player over WebSocket. Later it will carry the multiplayer too.

- `GET /ws` WebSocket (`hello`, `op` → `state`, `op`, `online`, `error`)
- `GET /state` current edits
- `GET /admin/log` history (who, when, what) · `POST /admin/revert?name=X` or `?since=<id>`
  drops those operations and rebuilds the map for everybody (anti-vandalism). Both need the header
  `Authorization: Bearer <ADMIN_TOKEN>`, e.g. `curl -H "Authorization: Bearer $ADMIN_TOKEN" https://…/admin/log`.

Limits against vandalism: per connection and per network address (operations a minute, removals of island objects
and new objects an hour, open connections), pose rate and size, message size. The log keeps a salted hash of the
address (set `IP_SALT` with `wrangler secret put IP_SALT`), so one source can be reverted with `?ip=<hash>`
(the hash is in `/admin/log`). `POST /admin/compact?days=30` folds older operations into a snapshot to keep the
log short (they can no longer be reverted one by one).

`test/smoke.mjs` checks these limits against a local server (`wrangler dev`, fresh state).

The game sends the admin key only to the server it was given for: open it once with `?admin=<key>` (with
`?sync=…` too for a server other than the built-in one).

The operations and their validation are shared with the game: `client/src/edits.ts`.

    npm install --legacy-peer-deps
    npx wrangler dev --port 8788          # local, with ADMIN_TOKEN in .dev.vars
    npx wrangler deploy                   # needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID
    npx wrangler secret put ADMIN_TOKEN

The game connects to `VITE_SYNC_URL` (set at build time, `vars.SYNC_URL` in the Pages workflow) or `?sync=wss://…`;
without it, edits stay on the device.
