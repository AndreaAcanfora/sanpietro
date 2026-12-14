# Shared world server

Cloudflare Worker with one Durable Object (`Island`, SQLite storage) that keeps the object edits of the whole
island and relays them to every connected player over WebSocket, with the players' positions, the chat and the
shoot-out (it keeps everybody's health).

- `GET /ws` WebSocket, the global island (`hello`, `op` → `state`, `op`, `online`, `error`; the full list is
  at the top of `src/index.ts`)
- `GET /ws?room=CODE` a private server: another Durable Object (`room:CODE`) with its own edits, left cars
  and boats and time of day, for whoever has the 8-letter code (the game's Nuovo server / Join, `client/src/rooms.ts`).
  There anybody may set the time (`{ t:'time' }`); on the global island only the admin. Accounts and
  profiles always live on the global island. A pose may carry an emote (`e` 1..5, `q` its sequence, stripped
  unless on foot and still) and `peace`; `{ t:'peace', on }` makes a player unable to shoot or be shot,
  checked on every shot.
- Shoot-out: the game sends `shot` (where from, where it stopped, who and which part it hit), `respawn`, `reload`;
  the server checks the shot (rate of fire, both alive, protection after birth, range), sends `shot`, `hp`, `kill`
  and `spawn` (one of the five birth places, away from the living players). Rules: `client/src/combat.ts`.
- `GET /state` current edits
- `POST /muse-inbox` messages for the Lisanna NPC the script cannot parse; `GET /muse-inbox/latest`
  returns counts only, so a watcher can poll every few seconds for free and wake Andrea's Muse only
  when a new message waits. `GET /admin/muse-inbox?since=&unreplied=1`, `POST /admin/muse-reply` and
  `POST /admin/muse-command` (admin token) let Andrea's Muse read, answer in game chat and command
  Lisanna/Valeria/Elena/Sara directly — `scripts/muse_inbox.mjs` or the MCP server
  `scripts/lisanna_mcp.mjs` (stdio, token from the environment or `~/.config/sanpietro/admin.env`),
  no paid API
- `GET /ice` the public STUN servers of the voice chat; the TURN relay goes only to connected players (below)
- `POST /auth/google`, `GET` / `PUT /profile`, `POST /auth/logout`: Google sign-in and the player's profile (below)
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

The operations and their validation are shared with the game: `client/src/edits.ts` (and `client/src/combat.ts`).

    npm install --legacy-peer-deps
    npx wrangler dev --port 8788          # local, with ADMIN_TOKEN in .dev.vars
    npx wrangler deploy                   # needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID
    npx wrangler secret put ADMIN_TOKEN

The game connects to `VITE_SYNC_URL` (set at build time, `vars.SYNC_URL` in the Pages workflow) or `?sync=wss://…`;
without it, edits stay on the device.

## Google sign-in (optional)

Players can sign in with Google on the start screen: their name and character are kept in their account and come
back on every device. The game gets an ID token from Google Identity Services; `POST /auth/google` checks it
(`src/google.ts`: Google's signature, audience = our client id, issuer, expiry) and answers with a session token for
that device. `GET` / `PUT /profile` read and save `{ name, character }`; `POST /auth/logout` ends the session.
The server keeps only the account's stable id (`g:<sub>`), the name and the character (table `accounts`), and a
hash of each session token (table `sessions`, ended after 180 days unused, 20 devices per account). No e-mail, no
real name, no Google access token. Limits: 20 sign-ins an hour per network address, 60 profile changes an hour per
account.

To turn it on:

1. In the Google Cloud console create an OAuth client ID of type *Web application* (the console first asks for the
   app's name and consent screen, audience *External*). *Authorized JavaScript origins*: the game's address
   (e.g. `https://<user>.github.io`) and, for development, `http://localhost:5173`.
2. The client id (`….apps.googleusercontent.com`; it is not a secret, but keep it out of the repository with the
   rest of the deployment settings):
   - server: `npx wrangler secret put GOOGLE_CLIENT_ID` (several ids, comma separated, are accepted);
   - game: repository variable `GOOGLE_CLIENT_ID` (Settings → Secrets and variables → Actions → Variables), passed
     to the build as `VITE_GOOGLE_CLIENT_ID` by the Pages workflow; locally `VITE_GOOGLE_CLIENT_ID=… npx vite`.

Without the client id (or without a game server) the start screen has no Google button and the profile stays in
the browser. Local tests without Google: `GOOGLE_CERTS_URL` (in `.dev.vars` or `--var`) points the server to test
keys instead of Google's.

## Voice relay (TURN, needed between phones)

Voice chat is WebRTC between the players, signalled over the WebSocket (`{ t:'rtc' }`). STUN alone
cannot connect two phones behind mobile-carrier NATs (the usual Android + iPhone on mobile data
case): the link never opens and nobody hears anybody. A TURN relay carries the audio when the
direct link is impossible. When the microphone is turned on the game asks for its ICE servers over
its WebSocket (`{ t:'ice' }`); with a Cloudflare Realtime TURN key configured, the server mints
short-lived relay credentials (4 hours; one set for everybody, renewed every hour,
`client/src/ice.ts`) and returns them with the STUN servers, **only to players connected to the
island** (after `hello`), at most once every 10 s per connection and 60 times an hour per address.
`GET /ice` is public and answers STUN only: credentials on a public URL would let anybody relay
their own traffic through the key, and Cloudflare bills the relay beyond 1,000 GB a month
($0.05/GB; a voice uses about 15 MB an hour). The key itself never reaches the browser.

To turn it on:

1. In the Cloudflare dashboard, **Realtime → TURN** (formerly Calls), create a TURN key. It gives a
   key id and an API token.
2. `npx wrangler secret put TURN_KEY_ID` and `npx wrangler secret put TURN_API_TOKEN`, then
   `npx wrangler deploy`.
3. Check it as a player: open the game, turn the microphone on, and in the browser's network panel
   (WS messages) the `{ t:'ice' }` answer lists `turn:`/`turns:` urls with a username and credential,
   not only `stun:`. `curl https://<server>/ice` lists STUN only, by design.

`test/smoke.mjs` checks all this against `wrangler dev` with a test key and a fake Cloudflare (see its header).

Without the key `/ice` answers plain STUN and voice keeps working only where a direct link does
(same Wi-Fi, most home connections).
