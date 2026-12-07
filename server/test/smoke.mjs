// Smoke test of the shared world server: run `npx wrangler dev --port 8788` with ADMIN_TOKEN in .dev.vars and a fresh
// state, then `ADMIN_TOKEN=… node test/smoke.mjs`. Checks admin auth, limits, pose checks, revert by address, compact.
const BASE = process.env.SYNC_HTTP ?? 'http://localhost:8788';
const WS = BASE.replace(/^http/, 'ws') + '/ws';
const TOKEN = process.env.ADMIN_TOKEN ?? 'test-token-123';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function open(name, admin) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS);
    const msgs = [];
    ws.onmessage = (e) => msgs.push(JSON.parse(e.data));
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', name, dev: name, admin })); resolve({ ws, msgs }); };
    ws.onerror = () => reject(new Error('ws error'));
  });
}

// admin routes: header works, query token no longer does
let r = await fetch(`${BASE}/admin/log?token=${TOKEN}`);
check('admin via ?token= refused', r.status === 403, r.status);
r = await fetch(`${BASE}/admin/log`, { headers: { Authorization: `Bearer ${TOKEN}` } });
check('admin via Bearer header', r.status === 200, r.status);
r = await fetch(`${BASE}/admin/log`, { headers: { Authorization: 'Bearer wrong' } });
check('wrong token refused', r.status === 403, r.status);

// admin over websocket
const adm = await open('boss', TOKEN);
await sleep(300);
check('admin hello accepted', adm.msgs.some((m) => m.t === 'admin'));

// per-address removal limit (40/hour): a vandal removing island objects
const v = await open('vandal');
await sleep(200);
for (let i = 0; i < 45; i++) v.ws.send(JSON.stringify({ t: 'op', op: { k: 'remove', key: `lamp:${i}` } }));
await sleep(800);
let st = await (await fetch(`${BASE}/state`)).json();
check('removals capped per address', st.removed.length === 40, `removed=${st.removed.length}`);
check('per-connection limit told', v.msgs.some((m) => m.t === 'error' && /Troppe modifiche/.test(m.msg)));

// a second connection from the same address does not reset the address limits
const v2 = await open('vandal2');
await sleep(200);
v2.ws.send(JSON.stringify({ t: 'op', op: { k: 'remove', key: 'lamp:99' } }));
await sleep(400);
st = await (await fetch(`${BASE}/state`)).json();
check('new connection, same address: still capped', !st.removed.includes('lamp:99') && v2.msgs.some((m) => m.t === 'error' && /eliminato molti/.test(m.msg)));

// pose: oversized carry is dropped to known fields, bad numbers ignored, flood throttled
const watcher = await open('watcher');
await sleep(200);
v.ws.send(JSON.stringify({ t: 'pose', x: 1, y: 2, z: 3, h: 0, s: 1, carry: { x: 1, y: 1, z: 1, yaw: 0, asset: 'bitta', junk: 'x'.repeat(5000) } }));
await sleep(300);
const pose = watcher.msgs.filter((m) => m.t === 'pose').pop();
check('carry cleaned', pose && pose.carry && pose.carry.asset === 'bitta' && !('junk' in pose.carry), JSON.stringify(pose?.carry));
const before = watcher.msgs.filter((m) => m.t === 'pose').length;
for (let i = 0; i < 50; i++) v.ws.send(JSON.stringify({ t: 'pose', x: i, y: 2, z: 3, h: 0, s: 1 }));
await sleep(500);
const got = watcher.msgs.filter((m) => m.t === 'pose').length - before;
check('pose flood throttled', got < 10, `relayed=${got} of 50`);
v.ws.send(JSON.stringify({ t: 'pose', x: 1e9, y: 2, z: 3, h: 0, s: 1 }));
await sleep(300);
check('out-of-range pose ignored', !watcher.msgs.some((m) => m.t === 'pose' && m.x === 1e9));

// oversized message ignored
v.ws.send(JSON.stringify({ t: 'chat', text: 'y'.repeat(40000) }));
await sleep(300);
check('oversized message ignored', !watcher.msgs.some((m) => m.t === 'chat'));

// connection cap per address (6): we already hold 4
const extra = [];
for (let i = 0; i < 4; i++) { try { extra.push(await open(`x${i}`)); } catch { extra.push(null); } }
await sleep(300);
check('connections capped per address', extra.filter(Boolean).length <= 2, `opened=${extra.filter(Boolean).length} of 4`);
for (const e of extra) e?.ws.close();

// revert by address hash
const log = await (await fetch(`${BASE}/admin/log?limit=5`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json();
check('log has address hash', log.length && typeof log[0].ip === 'string' && log[0].ip.length === 12, log[0]?.ip);
r = await fetch(`${BASE}/admin/revert?ip=${log[0].ip}`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` } });
st = await (await fetch(`${BASE}/state`)).json();
check('revert by address', r.status === 200 && st.removed.length === 0, `removed=${st.removed.length}`);

// compact: admin adds, fold everything older than 1 day (nothing) and check the map is unchanged
adm.ws.send(JSON.stringify({ t: 'op', op: { k: 'add', a: { id: 'new:t1', asset: 'bitta', x: 1, y: 0, z: 1, yaw: 0 } } }));
await sleep(300);
r = await fetch(`${BASE}/admin/compact?days=1`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` } });
const c = await r.json();
st = await (await fetch(`${BASE}/state`)).json();
check('compact keeps the map', r.status === 200 && st.added.some((a) => a.id === 'new:t1'), JSON.stringify(c));
r = await fetch(`${BASE}/admin/compact?days=0`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` } });
check('compact needs days >= 1', r.status === 400);

for (const c of [adm, v, v2, watcher]) c.ws.close();
console.log(results.join('\n'));
process.exit(results.some((x) => x.startsWith('FAIL')) ? 1 : 0);
