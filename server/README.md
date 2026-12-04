# Shared world server

Cloudflare Worker with one Durable Object (`Island`, SQLite storage) that keeps the object edits of the whole
island and relays them to every connected player over WebSocket. Later it will carry the multiplayer too.

- `GET /ws` WebSocket (`hello`, `op` → `state`, `op`, `online`, `error`)
- `GET /state` current edits
- `GET /admin/log?token=…` history (who, when, what) · `POST /admin/revert?token=…&name=X` or `&since=<id>`
  drops those operations and rebuilds the map for everybody (anti-vandalism)

The operations and their validation are shared with the game: `client/src/edits.ts`.

    npm install --legacy-peer-deps
    npx wrangler dev --port 8788          # local, with ADMIN_TOKEN in .dev.vars
    npx wrangler deploy                   # needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID
    npx wrangler secret put ADMIN_TOKEN

The game connects to `VITE_SYNC_URL` (set at build time, `vars.SYNC_URL` in the Pages workflow) or `?sync=wss://…`;
without it, edits stay on the device.
