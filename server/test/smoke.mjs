// Smoke test of the shared world server: run `npx wrangler dev --port 8788` with ADMIN_TOKEN in .dev.vars and a fresh
// state, then `ADMIN_TOKEN=… node test/smoke.mjs`. Checks admin auth, limits, pose checks, revert by address, compact.
// The voice relay checks need wrangler dev started with a test TURN key pointing at the fake Cloudflare this script
// runs on port 8797: --var TURN_KEY_ID:test-key --var TURN_API_TOKEN:test-token --var TURN_API_URL:http://127.0.0.1:8797
import { createServer } from 'node:http';
const BASE = process.env.SYNC_HTTP ?? 'http://localhost:8788';
const WS = BASE.replace(/^http/, 'ws') + '/ws';
const TOKEN = process.env.ADMIN_TOKEN ?? 'test-token-123';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function open(name, admin, room, bin, npc) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(room ? `${WS}?room=${room}` : WS);
    ws.binaryType = 'arraybuffer';
    const msgs = [];
    ws.onmessage = (e) => msgs.push(typeof e.data === 'string' ? JSON.parse(e.data) : { t: 'bin', bytes: new Uint8Array(e.data) });
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', name, dev: name, admin, ...(bin ? { bin: 1 } : {}), ...(npc ? { npc: 1 } : {}) })); resolve({ ws, msgs }); };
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
// the sender's clock goes through (the others time poses by it), a bad one does not
await sleep(100);
v.ws.send(JSON.stringify({ t: 'pose', x: 2, y: 2, z: 3, h: 0, s: 1, ts: 123456.7 }));
await sleep(300);
check('pose clock relayed', watcher.msgs.filter((m) => m.t === 'pose').pop()?.ts === 123457);
v.ws.send(JSON.stringify({ t: 'pose', x: 3, y: 2, z: 3, h: 0, s: 1, ts: -5 }));
await sleep(300);
check('bad pose clock dropped', watcher.msgs.filter((m) => m.t === 'pose').pop()?.ts === undefined);
// binary poses (client/src/posewire.ts): a binary game's pose reaches older games as JSON, binary games as bytes
{
  const bv = await open('binwalker', undefined, undefined, true), bw = await open('binwatch', undefined, undefined, true);
  await sleep(300);
  const b = new DataView(new ArrayBuffer(23));
  b.setUint8(0, 1); b.setUint32(1, 501, true); b.setFloat32(5, 10.5, true); b.setFloat32(9, 2, true); b.setFloat32(13, -4.25, true);
  b.setInt16(17, 15708, true); b.setUint16(19, 150, true); b.setUint16(21, 0, true);
  bv.ws.send(b.buffer);
  await sleep(300);
  const j = watcher.msgs.filter((m) => m.t === 'pose').pop();
  check('binary pose relayed as JSON', j && j.x === 10.5 && j.z === -4.25 && j.ts === 500 && Math.abs(j.h - 1.5708) < 1e-4 && j.s === 1.5, JSON.stringify(j));
  const got = bw.msgs.filter((m) => m.t === 'bin').pop();
  check('binary pose relayed as bytes', got && got.bytes[0] === 1 && got.bytes.length >= 23, got?.bytes?.length);
  bv.ws.send(new Uint8Array([1, 2, 3]).buffer);           // broken: ignored, the connection stays
  await sleep(200);
  check('broken binary pose ignored', bv.ws.readyState === 1);
  bv.ws.close(); bw.ws.close();
  await sleep(300);
}
// the submachine gun (combat.ts): the pose carries it, shots are checked at its rate and relayed with it
{
  const shots = () => watcher.msgs.filter((m) => m.t === 'shot').length;
  v.ws.send(JSON.stringify({ t: 'pose', x: 4, y: 2, z: 3, h: 0, s: 0, w: 'smg' }));
  await sleep(300);
  check('pose carries the submachine gun', watcher.msgs.filter((m) => m.t === 'pose').pop()?.w === 'smg');
  v.ws.send(JSON.stringify({ t: 'pose', x: 4, y: 2, z: 3, h: 0, s: 0, w: 'bazooka' }));
  await sleep(300);
  check('a made-up gun in a pose is the pistol', watcher.msgs.filter((m) => m.t === 'pose').pop()?.w === undefined);
  const n0 = shots();
  v.ws.send(JSON.stringify({ t: 'shot', o: [4, 3, 3], e: [4, 3, 13], w: 'smg' }));
  await sleep(100);
  v.ws.send(JSON.stringify({ t: 'shot', o: [4, 3, 3], e: [4, 3, 13], w: 'smg' }));   // 100 ms on: the burst's next round
  await sleep(300);
  check('burst shots relayed at the submachine gun rate', shots() - n0 === 2
    && watcher.msgs.filter((m) => m.t === 'shot').pop()?.w === 'smg', `shots=${shots() - n0}`);
  v.ws.send(JSON.stringify({ t: 'reload', w: 'smg' }));
  await sleep(300);
  check('reload relayed with its gun', watcher.msgs.filter((m) => m.t === 'reload').pop()?.w === 'smg');
}
// interest management: a moving player's poses reach the near players every time, the far ones about once a
// second; a pose at rest reaches everybody (a private island, so nobody else is around)
{
  const room = 'SMKTEST2';
  const near = await open('near', undefined, room), far = await open('far', undefined, room), mover = await open('mover', undefined, room);
  await sleep(300);
  near.ws.send(JSON.stringify({ t: 'pose', x: 100, y: 0, z: 0, h: 0, s: 0 }));
  far.ws.send(JSON.stringify({ t: 'pose', x: 2000, y: 0, z: 0, h: 0, s: 0 }));
  await sleep(300);
  const poses = (c) => c.msgs.filter((m) => m.t === 'pose' && m.x < 200).length;
  const n0 = poses(near), f0 = poses(far);
  for (let i = 0; i < 10; i++) { mover.ws.send(JSON.stringify({ t: 'pose', x: 110 + i * 0.3, y: 0, z: 0, h: 0, s: 4 })); await sleep(70); }
  await sleep(300);
  const n1 = poses(near) - n0, f1 = poses(far) - f0;
  check('near player gets every pose', n1 === 10, `near=${n1}`);
  check('far player gets few poses', f1 >= 1 && f1 <= 2, `far=${f1}`);
  mover.ws.send(JSON.stringify({ t: 'pose', x: 113.3, y: 0, z: 0, h: 0, s: 0 }));
  await sleep(300);
  check('pose at rest reaches the far player', poses(far) - f0 === f1 + 1);
  near.ws.close(); far.ws.close(); mover.ws.close();
  await sleep(300);
}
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

// cars: a pose in a car is cleaned; a car left is kept for everybody, at most one every 1.5 s per connection
await sleep(200);
const inCar = { id: 'gar1', k: 'utilitaria', col: '#B8BCBF', x: 3329, y: 2.1, z: -682.9, yaw: 1.57, st: 7, t: 3, w: 0.2, sw: 0.1, v: 9, rpm: 2400, l: 99, br: 6, sd: 1, junk: 'x' };
v.ws.send(JSON.stringify({ t: 'pose', x: 3329, y: 3.8, z: -682.9, h: 0, s: 0, car: inCar }));
await sleep(300);
let cp = watcher.msgs.filter((m) => m.t === 'pose').pop();
check('pose in a car cleaned', cp?.car?.id === 'gar1' && cp.car.col === '#b8bcbf' && cp.car.l === 3 && cp.car.br === 2 && cp.car.sd === 1 && !('junk' in cp.car), JSON.stringify(cp?.car));
await sleep(100);
v.ws.send(JSON.stringify({ t: 'pose', x: 3329, y: 3.8, z: -682.9, h: 0, s: 0, car: { ...inCar, id: 'GAR 1' } }));
await sleep(300);
cp = watcher.msgs.filter((m) => m.t === 'pose').pop();
check('bad car in a pose dropped', cp && !cp.car, JSON.stringify(cp?.car));
v.ws.send(JSON.stringify({ t: 'car', id: 'gar1', x: 3300.5, y: 2, z: -690.25, yaw: 1.2, g: 2, extra: 1 }));
v.ws.send(JSON.stringify({ t: 'car', id: 'gar2', x: 3301, y: 2, z: -690, yaw: 1 }));
v.ws.send(JSON.stringify({ t: 'car', id: 'bad id', x: 3301, y: 2, z: -690, yaw: 1 }));
await sleep(400);
const leftMsgs = watcher.msgs.filter((m) => m.t === 'car');
check('car left relayed, cleaned, throttled', leftMsgs.length === 1 && leftMsgs[0].id === 'gar1' && leftMsgs[0].x === 3300.5 && leftMsgs[0].g === 2 && !('extra' in leftMsgs[0]), JSON.stringify(leftMsgs));
const late = await open('late');
await sleep(400);
const carsMsg = late.msgs.find((m) => m.t === 'cars');
check('cars left sent on connect', carsMsg?.list?.some((c) => c.id === 'gar1' && c.z === -690.25), JSON.stringify(carsMsg));
late.ws.close();
await sleep(200);

// car explosion: relayed once, the blast hurts who is near, a repeat does not blast again
watcher.ws.send(JSON.stringify({ t: 'pose', x: 3305, y: 2, z: -690.25, h: 0, s: 0 }));
await sleep(200);
v.ws.send(JSON.stringify({ t: 'boom', id: 'gar1', x: 3300.5, y: 2, z: -690.25 }));
await sleep(400);
const booms = watcher.msgs.filter((m) => m.t === 'boom');
const blastHp = watcher.msgs.filter((m) => m.t === 'hp' && m.by === 'boom');
check('boom relayed and blast hurts near player', booms.length === 1 && blastHp.length === 1 && blastHp[0].hp < 60, JSON.stringify({ booms, blastHp }));
await sleep(1100);
v.ws.send(JSON.stringify({ t: 'boom', id: 'gar1', x: 3300.5, y: 2, z: -690.25 }));
await sleep(400);
check('boom not repeated for the same car', watcher.msgs.filter((m) => m.t === 'boom').length === 1);

// run over: the driver's car hits the watcher at 30 km/h, thrown and hurt; peaceful is protected
{
  const watcherId = watcher.msgs.find((m) => m.t === 'welcome')?.id;
  v.ws.send(JSON.stringify({ t: 'pose', x: 3303, y: 3.8, z: -690.25, h: 1.57, s: 0, car: { ...inCar, x: 3303, z: -690.25 } }));
  await sleep(300);
  const hpBefore = watcher.msgs.filter((m) => m.t === 'hp').length;
  v.ws.send(JSON.stringify({ t: 'runover', hit: watcherId, vx: 5.5, vz: 0 }));
  await sleep(400);
  const ros = watcher.msgs.filter((m) => m.t === 'runover');
  const roHp = watcher.msgs.filter((m) => m.t === 'hp' && m.part === 'car');
  check('runover relayed and hurts by speed', ros.length === 1 && roHp.length === 1 && roHp[0].hp > 0 && roHp[0].hp < 33, JSON.stringify({ ros, roHp }));
  v.ws.send(JSON.stringify({ t: 'runover', hit: watcherId, vx: 5.5, vz: 0 }));
  await sleep(400);
  check('runover repeat throttled', watcher.msgs.filter((m) => m.t === 'runover').length === 1);
  watcher.ws.send(JSON.stringify({ t: 'peace', on: true }));
  await sleep(700);
  v.ws.send(JSON.stringify({ t: 'runover', hit: watcherId, vx: 14, vz: 0 }));
  await sleep(400);
  check('runover peaceful protected', watcher.msgs.filter((m) => m.t === 'runover').length === 1
    && watcher.msgs.filter((m) => m.t === 'hp' && m.part === 'car').length === 1);
  watcher.ws.send(JSON.stringify({ t: 'peace', on: false }));
  await sleep(200);
}

// boats: a boat left is kept for everybody, at most one every 1.5 s per connection
v.ws.send(JSON.stringify({ t: 'boat', id: 'gozzo-3', x: 3520.25, z: -760.5, yaw: -1.9, extra: 1 }));
v.ws.send(JSON.stringify({ t: 'boat', id: 'vela-11', x: 3500, z: -700, yaw: 1 }));
v.ws.send(JSON.stringify({ t: 'boat', id: 'Bad id', x: 3500, z: -700, yaw: 1 }));
await sleep(400);
const boatMsgs = watcher.msgs.filter((m) => m.t === 'boat');
check('boat left relayed, cleaned, throttled', boatMsgs.length === 1 && boatMsgs[0].id === 'gozzo-3' && boatMsgs[0].x === 3520.25 && !('extra' in boatMsgs[0]), JSON.stringify(boatMsgs));
const late2 = await open('late2');
await sleep(400);
const boatsMsg = late2.msgs.find((m) => m.t === 'boats');
check('boats left sent on connect', boatsMsg?.list?.length === 1 && boatsMsg.list[0].id === 'gozzo-3' && boatsMsg.list[0].z === -760.5, JSON.stringify(boatsMsg));

// breakable street furniture (#342): a knocked-over lamp is kept for everybody,
// a late joiner finds it down, and it cannot be restored before its time
v.ws.send(JSON.stringify({ t: 'fallen', key: 'lamp:100.0,200.0', kind: 'lamp', x: 100, z: 200, dx: 0.6, dz: 0.8, at: 1, extra: 1 }));
await sleep(300);
const fallenMsgs = watcher.msgs.filter((m) => m.t === 'fallen');
check('fallen lamp relayed, cleaned, server-stamped', fallenMsgs.length === 1 && fallenMsgs[0].key === 'lamp:100.0,200.0'
  && fallenMsgs[0].at > Date.now() - 5000 && !('extra' in fallenMsgs[0]), JSON.stringify(fallenMsgs));
const late3 = await open('late3');
await sleep(300);
const fallenList = late3.msgs.find((m) => m.t === 'fallen-list');
check('fallen list sent on connect', fallenList?.list?.length === 1 && fallenList.list[0].kind === 'lamp', JSON.stringify(fallenList));
v.ws.send(JSON.stringify({ t: 'restored', key: 'lamp:100.0,200.0' }));
await sleep(300);
check('early restore refused', !watcher.msgs.some((m) => m.t === 'restored'));
v.ws.send(JSON.stringify({ t: 'fallen', key: 'x', kind: 'wall', x: 0, z: 0, dx: 1, dz: 0 }));
await sleep(300);
check('junk fallen refused', watcher.msgs.filter((m) => m.t === 'fallen').length === 1);

late2.ws.close();
await sleep(200);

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

// terrain brush (issue #337): a paint stroke is stored, broadcast and in the state; unpaint takes it back
adm.ws.send(JSON.stringify({ t: 'op', op: { k: 'paint', s: { id: 'paint:smoke1', mat: 'sand', r: 6, f: 0.8, pts: [2591, 4316, 2600, 4310] } } }));
await sleep(300);
check('paint stroke broadcast', watcher.msgs.some((m) => m.t === 'op' && m.op.k === 'paint' && m.op.s.id === 'paint:smoke1'));
st = await (await fetch(`${BASE}/state`)).json();
check('paint stroke persisted in state', st.paint?.some((x) => x.id === 'paint:smoke1' && x.mat === 'sand'), JSON.stringify(st.paint?.length));
adm.ws.send(JSON.stringify({ t: 'op', op: { k: 'paint', s: { id: 'paint:bad', mat: 'lava', r: 6, f: 0.8, pts: [0, 0] } } }));
await sleep(300);
st = await (await fetch(`${BASE}/state`)).json();
check('malformed stroke refused', !st.paint?.some((x) => x.id === 'paint:bad'));
adm.ws.send(JSON.stringify({ t: 'op', op: { k: 'unpaint', id: 'paint:smoke1' } }));
await sleep(300);
st = await (await fetch(`${BASE}/state`)).json();
check('unpaint removes the stroke', !st.paint?.some((x) => x.id === 'paint:smoke1'));

// passengers: at most four people in a car (driver + 3), the server assigns the seats (car/seats.ts)
adm.ws.close(); v2.ws.close(); await sleep(200);
v.ws.send(JSON.stringify({ t: 'pose', x: 3329, y: 3.8, z: -682.9, h: 0, s: 0, car: { ...inCar, v: 0 } }));
await sleep(200);
const riders = [];
for (let i = 0; i < 4; i++) {
  const r = await open(`rider${i}`); riders.push(r); await sleep(150);
  r.ws.send(JSON.stringify({ t: 'pose', x: 3331, y: 2.1, z: -682.9, h: 0, s: 0 }));
  await sleep(100);
  r.ws.send(JSON.stringify({ t: 'seat', car: 'gar1' }));
  await sleep(200);
}
const acks = riders.map((r) => r.msgs.filter((m) => m.t === 'seat').pop());
check('three passengers seated, the fifth person refused full',
  acks.slice(0, 3).every((a, i) => a?.ok && a.seat === i + 1) && acks[3]?.ok === false && acks[3]?.why === 'full', JSON.stringify(acks));
check('passengers told to everybody', watcher.msgs.filter((m) => m.t === 'seats').pop()?.list?.length === 3);
// a passenger's pose carries the seat the server gave, not one the client claims
riders[0].ws.send(JSON.stringify({ t: 'pose', x: 3329, y: 3.8, z: -682.9, h: 0, s: 0, ride: { id: 'hack', seat: 3 } }));
await sleep(300);
check('ride in a pose is the server\'s', watcher.msgs.filter((m) => m.t === 'pose' && m.ride).pop()?.ride?.seat === 1);
// getting out frees the seat; a moving car takes nobody
riders[0].ws.send(JSON.stringify({ t: 'seat', car: null }));
await sleep(200);
v.ws.send(JSON.stringify({ t: 'pose', x: 3329, y: 3.8, z: -682.9, h: 0, s: 0, car: { ...inCar, v: 8 } }));
await sleep(200);
riders[3].ws.send(JSON.stringify({ t: 'seat', car: 'gar1' }));
await sleep(200);
check('moving car refused', riders[3].msgs.filter((m) => m.t === 'seat').pop()?.why === 'moving');
// nor while the driver is still sliding over from the passenger seat (#116, step 11: seat 1 is theirs then)
v.ws.send(JSON.stringify({ t: 'pose', x: 3329, y: 3.8, z: -682.9, h: 0, s: 0, car: { ...inCar, st: 11, v: 0 } }));
await sleep(200);
riders[3].ws.send(JSON.stringify({ t: 'seat', car: 'gar1' }));
await sleep(200);
check('boarding refused while driver slides over', riders[3].msgs.filter((m) => m.t === 'seat').pop()?.why === 'no-driver');
for (const r of riders) r.ws.close();
await sleep(300);
check('disconnect frees the seats', watcher.msgs.filter((m) => m.t === 'seats').pop()?.list?.length === 0);

// two-up on a scooter: one passenger behind the rider (seat 1), the third person refused full
v.ws.send(JSON.stringify({ t: 'pose', x: 3329, y: 3.8, z: -682.9, h: 0, s: 0, car: { ...inCar, id: 'scoot1', k: 'scooter', v: 0 } }));
await sleep(200);
const pillion = [];
for (let i = 0; i < 2; i++) {
  const r = await open(`pillion${i}`); pillion.push(r); await sleep(150);
  r.ws.send(JSON.stringify({ t: 'pose', x: 3330, y: 2.1, z: -682.9, h: 0, s: 0 }));
  await sleep(100);
  r.ws.send(JSON.stringify({ t: 'seat', car: 'scoot1' }));
  await sleep(200);
}
const packs = pillion.map((r) => r.msgs.filter((m) => m.t === 'seat').pop());
check('scooter two-up: one passenger seated, the third person refused full',
  packs[0]?.ok && packs[0].seat === 1 && packs[1]?.ok === false && packs[1]?.why === 'full', JSON.stringify(packs));
check('scooter passenger told to everybody',
  watcher.msgs.filter((m) => m.t === 'seats' && m.car === 'scoot1').pop()?.list?.length === 1);
pillion[0].ws.close();
await sleep(300);
check('scooter passenger disconnect frees the saddle',
  watcher.msgs.filter((m) => m.t === 'seats' && m.car === 'scoot1').pop()?.list?.length === 0);
pillion[1].ws.close();
await sleep(200);

// mission companions (#313): the server arbitrates one owner per companion
const ma = await open('mission-a'); await sleep(200);
const mb = await open('mission-b'); await sleep(200);
ma.ws.send(JSON.stringify({ t: 'mission-npc', npc: 'lisanna', act: 'reserve', mission: 'volo' }));
await sleep(250);
mb.ws.send(JSON.stringify({ t: 'mission-npc', npc: 'lisanna', act: 'reserve', mission: 'pacco' }));
await sleep(250);
const mGrant = ma.msgs.filter((m) => m.t === 'mission-npc' && m.act === 'granted').pop();
const mDeny = mb.msgs.filter((m) => m.t === 'mission-npc' && m.act === 'denied').pop();
check('mission companion granted to the first, denied to the second', !!mGrant && !!mDeny,
  JSON.stringify([mGrant, mDeny]));
check('the grant is broadcast so everybody sees her come',
  watcher.msgs.some((m) => m.t === 'mission-npc' && m.act === 'granted' && m.npc === 'lisanna'));
mb.ws.send(JSON.stringify({ t: 'mission-npc', npc: 'sara', act: 'reserve', mission: 'pacco' }));
await sleep(250);
check('another companion can be reserved meanwhile',
  mb.msgs.some((m) => m.t === 'mission-npc' && m.act === 'granted' && m.npc === 'sara'));
ma.ws.send(JSON.stringify({ t: 'mission-npc', npc: 'lisanna', act: 'release', mission: 'volo' }));
await sleep(250);
check('release is broadcast', watcher.msgs.some((m) => m.t === 'mission-npc' && m.act === 'released' && m.npc === 'lisanna'));
mb.ws.close(); await sleep(300);
check('disconnect frees the mission companion',
  watcher.msgs.some((m) => m.t === 'mission-npc' && m.act === 'released' && m.npc === 'sara'));
ma.ws.close(); await sleep(200);

// shared NPCs (#338): one host per room, snapshots relayed, late join, handover
{
  const room = 'NPCHOST1';
  const h1 = await open('npc-host-1', undefined, room, false, true); await sleep(200);
  const h1id = h1.msgs.find((m) => m.t === 'welcome')?.id;
  check('first capable player is the NPC host', h1.msgs.some((m) => m.t === 'npc-host' && m.host === h1id), JSON.stringify(h1.msgs.filter((m) => m.t === 'npc-host')));
  const h2 = await open('npc-host-2', undefined, room, false, true); await sleep(200);
  const h2id = h2.msgs.find((m) => m.t === 'welcome')?.id;
  check('second player is told the same host', h2.msgs.some((m) => m.t === 'npc-host' && m.host === h1id));
  const snap = Array.from({ length: 11 }, (_, i) => [3400 + i, -630, 0, 1.4, 0, 100]);
  h2.ws.send(JSON.stringify({ t: 'npcs', list: snap })); await sleep(250);
  check('a non-host snapshot is dropped', !h1.msgs.some((m) => m.t === 'npcs'));
  h1.ws.send(JSON.stringify({ t: 'npcs', list: snap })); await sleep(250);
  check('host snapshot relayed to the room', h2.msgs.some((m) => m.t === 'npcs' && m.host === h1id && m.list?.length === 11));
  h1.ws.send(JSON.stringify({ t: 'npcs', list: [[1, 2]] })); await sleep(250);
  check('malformed snapshot dropped', h2.msgs.filter((m) => m.t === 'npcs').length === 1);
  h1.ws.send(JSON.stringify({ t: 'npc-say', npc: 'lisanna', text: 'Ciao a tutti' })); await sleep(250);
  check('host companion line relayed', h2.msgs.some((m) => m.t === 'npc-say' && m.text === 'Ciao a tutti'));
  const h3 = await open('npc-late', undefined, room, false, true); await sleep(250);
  check('late joiner gets host and last snapshot at once',
    h3.msgs.some((m) => m.t === 'npc-host' && m.host === h1id) && h3.msgs.some((m) => m.t === 'npcs' && m.list?.length === 11));
  h1.ws.close(); await sleep(400);
  check('host leaving hands over to the next capable player',
    h2.msgs.some((m) => m.t === 'npc-host' && m.host === h2id), JSON.stringify(h2.msgs.filter((m) => m.t === 'npc-host')));
  h2.ws.send(JSON.stringify({ t: 'npcs', list: snap })); await sleep(250);
  check('new host snapshots relay after handover', h3.msgs.some((m) => m.t === 'npcs' && m.host === h2id));
  check('room NPC state not heard on the global island', !watcher.msgs.some((m) => m.t === 'npcs'));
  h2.ws.send(JSON.stringify({ t: 'npc-resign' })); await sleep(300);
  const h3id = h3.msgs.find((m) => m.t === 'welcome')?.id;
  check('background host resigns and hands over', h3.msgs.some((m) => m.t === 'npc-host' && m.host === h3id));
  h2.ws.close(); h3.ws.close(); await sleep(200);
}

// private servers: their own island, anybody sets the time, emotes and peaceful travel in the pose
const roomCode = 'ABCD2345';
const ra = await open('room-a', undefined, roomCode);
const rb = await open('room-b', undefined, roomCode);
await sleep(300);
check('welcome names the private server', ra.msgs.find((m) => m.t === 'welcome')?.room === roomCode);
check('global welcome has no room', watcher.msgs.find((m) => m.t === 'welcome')?.room === null);
ra.ws.send(JSON.stringify({ t: 'pose', x: 10, y: 2, z: 10, h: 0, s: 0, e: 1, q: 3 }));
await sleep(300);
const rp = rb.msgs.filter((m) => m.t === 'pose').pop();
check('emote relayed in the room', rp?.e === 1 && rp?.q === 3, JSON.stringify(rp));
check('room pose not heard on the global island', !watcher.msgs.some((m) => m.t === 'pose' && m.x === 10 && m.e === 1));
await sleep(100);
ra.ws.send(JSON.stringify({ t: 'pose', x: 10, y: 2, z: 10, h: 0, s: 0, e: 99, q: 3 }));
await sleep(300);
check('invalid emote stripped', !('e' in (rb.msgs.filter((m) => m.t === 'pose').pop() ?? {})));
rb.ws.send(JSON.stringify({ t: 'time', mode: 'fixed', hours: 22 }));
await sleep(300);
check('anybody sets the time in a private server', ra.msgs.some((m) => m.t === 'time' && m.mode === 'fixed' && m.hours === 22));
check('private time does not leak to the global island', !watcher.msgs.some((m) => m.t === 'time' && m.hours === 22));
watcher.ws.send(JSON.stringify({ t: 'time', mode: 'fixed', hours: 5 }));
await sleep(300);
check('non-admin cannot set the global time', !v.msgs.some((m) => m.t === 'time' && m.hours === 5));
// peaceful: cannot be shot, cannot shoot
const rbId = rb.msgs.find((m) => m.t === 'welcome')?.id;
rb.ws.send(JSON.stringify({ t: 'pose', x: 12, y: 2, z: 10, h: 0, s: 0 }));
await sleep(100);
rb.ws.send(JSON.stringify({ t: 'peace', on: true }));
await sleep(300);
check('peaceful told to the room', rb.msgs.length >= 0 && ra.msgs.filter((m) => m.t === 'pose').pop()?.peace === true);
ra.ws.send(JSON.stringify({ t: 'shot', o: [10, 3.5, 10], e: [12, 3.5, 10], hit: rbId, part: 'body' }));
await sleep(300);
check('peaceful player takes no damage', !ra.msgs.some((m) => m.t === 'hp' && m.id === rbId));
const shotsBefore = ra.msgs.filter((m) => m.t === 'shot').length;
rb.ws.send(JSON.stringify({ t: 'shot', o: [12, 3.5, 10], e: [10, 3.5, 10] }));
await sleep(300);
check('peaceful player cannot shoot', ra.msgs.filter((m) => m.t === 'shot').length === shotsBefore);
ra.ws.close(); rb.ws.close();

// voice relay: GET /ice is public and STUN only; the TURN credentials go to players on the island, over the WebSocket
const turnCalls = [];
const fakeCloudflare = createServer((req, res) => {
  turnCalls.push({ url: req.url, auth: req.headers.authorization });
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] },
    { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'fake-user', credential: 'fake-pass' }] }));
});
await new Promise((ok) => fakeCloudflare.listen(8797, '127.0.0.1', ok));
const relayIn = (list) => Array.isArray(list) && list.some((s) => [].concat(s.urls).some((u) => u.startsWith('turn')));
const iceHttp = await (await fetch(`${BASE}/ice`)).json();
check('GET /ice: STUN only', Array.isArray(iceHttp.iceServers) && iceHttp.iceServers.length > 0 && !relayIn(iceHttp.iceServers), JSON.stringify(iceHttp));
const stranger = await new Promise((resolve, reject) => {          // connected, never said hello
  const ws = new WebSocket(WS); const msgs = [];
  ws.onmessage = (e) => typeof e.data === 'string' && msgs.push(JSON.parse(e.data));
  ws.onopen = () => resolve({ ws, msgs }); ws.onerror = () => reject(new Error('ws error'));
});
stranger.ws.send(JSON.stringify({ t: 'ice' }));
watcher.ws.send(JSON.stringify({ t: 'ice' }));
await sleep(600);
const iceOf = (c) => c.msgs.filter((m) => m.t === 'ice').pop();
check('ice before hello: no relay', iceOf(stranger) && !relayIn(iceOf(stranger).iceServers), JSON.stringify(iceOf(stranger)));
check('ice for a player: the relay (start wrangler dev with the test TURN key)', relayIn(iceOf(watcher)?.iceServers)
  && turnCalls.length === 1 && turnCalls[0].auth === 'Bearer test-token' && turnCalls[0].url.includes('/v1/turn/keys/test-key/'),
  JSON.stringify({ ice: iceOf(watcher), calls: turnCalls }));
const other = await open('other');                                // another player
await sleep(300);
watcher.msgs.length = 0;
watcher.ws.send(JSON.stringify({ t: 'ice' }));                      // again at once: limited
other.ws.send(JSON.stringify({ t: 'ice' }));                        // the same credentials, not minted again
await sleep(500);
check('ice again within 10 s: no relay', iceOf(watcher) && !relayIn(iceOf(watcher).iceServers), JSON.stringify(iceOf(watcher)));
check('one set of credentials for everybody', relayIn(iceOf(other)?.iceServers) && turnCalls.length === 1, JSON.stringify({ calls: turnCalls.length, other: iceOf(other) }));
stranger.ws.close(); other.ws.close();
fakeCloudflare.close();

// races (client/src/racenet.ts): laps on the leaderboard, a record told to everybody, a group race started together
const racer = await open('racer'), mate = await open('mate');
await sleep(300);
racer.ws.send(JSON.stringify({ t: 'lap', race: 'giunco', time: 10 }));              // faster than the route allows
await sleep(300);
check('impossible lap refused', !racer.msgs.some((m) => m.t === 'boards'));
racer.ws.send(JSON.stringify({ t: 'lap', race: 'giunco', time: 200.04 }));
await sleep(400);
const board = racer.msgs.filter((m) => m.t === 'boards').pop();
check('lap kept, boards sent back', board?.boards?.giunco?.[0]?.name === 'racer' && board.boards.giunco[0].time === 200, JSON.stringify(board));
check('new record told to everybody', mate.msgs.some((m) => m.t === 'record' && m.race === 'giunco' && m.name === 'racer' && m.time === 200));
racer.ws.send(JSON.stringify({ t: 'lap', race: 'giunco', time: 150 }));             // again at once: limited
mate.ws.send(JSON.stringify({ t: 'boards' }));
await sleep(400);
const seen = mate.msgs.filter((m) => m.t === 'boards').pop();
check('a lap again within 15 s is ignored', seen?.boards?.giunco?.[0]?.time === 200, JSON.stringify(seen));
racer.ws.send(JSON.stringify({ t: 'rally', op: 'open', race: 'giunco' }));
await sleep(450);
const listed = mate.msgs.filter((m) => m.t === 'rally' && m.op === 'list').pop();
check('a group opened is listed to everybody', listed?.list?.length === 1 && listed.list[0].hostName === 'racer', JSON.stringify(listed));
mate.ws.send(JSON.stringify({ t: 'rally', op: 'join', id: listed?.list?.[0]?.id }));
await sleep(450);
const grp = racer.msgs.filter((m) => m.t === 'rally' && m.op === 'group').pop();
check('joined: the members told', grp?.rally?.members?.map((x) => x.name).join() === 'racer,mate', JSON.stringify(grp));
mate.ws.send(JSON.stringify({ t: 'rally', op: 'go' }));
await sleep(450);
check('only the host starts it', mate.msgs.some((m) => m.t === 'rally' && m.op === 'refused' && m.why === 'host'));
racer.ws.send(JSON.stringify({ t: 'rally', op: 'go' }));
await sleep(450);
const starts = [racer, mate].map((c) => c.msgs.find((m) => m.t === 'rally' && m.op === 'start'));
check('started together, each on its place of the grid', starts.every((m) => m && m.race === 'giunco' && m.at - m.now === 6000)
  && starts[0].at === starts[1].at && starts[0].grid === 0 && starts[1].grid === 1, JSON.stringify(starts));
mate.ws.send(JSON.stringify({ t: 'rally', op: 'cp', n: 1, at: 1 }));                 // before the start: not counted
await sleep(6200);
mate.ws.send(JSON.stringify({ t: 'rally', op: 'cp', n: 1, at: 5.5 }));
await sleep(450);
mate.ws.send(JSON.stringify({ t: 'rally', op: 'done', time: 30 }));                  // faster than the route allows
await sleep(450);
const cps = racer.msgs.filter((m) => m.t === 'rally' && m.op === 'cp');
check('a checkpoint passed goes to the group, after the start only', cps.length === 1 && cps[0].name === 'mate' && cps[0].n === 1 && cps[0].at === 5.5, JSON.stringify(cps));
check('an impossible finish is not passed on', !racer.msgs.some((m) => m.t === 'rally' && m.op === 'done'));
mate.ws.close();
await sleep(500);
const after = racer.msgs.filter((m) => m.t === 'rally' && m.op === 'group').pop();
check('a member gone: the group races on without them', after?.rally?.members?.map((x) => x.name).join() === 'racer', JSON.stringify(after));
racer.ws.close();

// Muse NPC inbox: a player message is stored, the admin reads and answers in chat
{
  r = await fetch(`${BASE}/muse-inbox`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Andrea', text: 'sistema questo muro', x: 3400, z: -690 }) });
  check('muse inbox accepts a message', r.status === 200, r.status);
  r = await fetch(`${BASE}/admin/muse-inbox`);
  check('muse inbox needs the admin token', r.status === 403, r.status);
  const rows = await (await fetch(`${BASE}/admin/muse-inbox`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json();
  check('muse inbox lists the message', rows.some((m) => m.text === 'sistema questo muro' && m.name === 'Andrea'), JSON.stringify(rows[0]));
  const id = rows.find((m) => m.text === 'sistema questo muro')?.id;
  r = await fetch(`${BASE}/admin/muse-reply`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, text: 'Lo sistemo io.', cmd: 'vai alla statua' }) });
  check('muse reply accepted', r.status === 200, r.status);
  await sleep(400);
  check('muse reply broadcast to players', watcher.msgs.some((m) => m.t === 'muse' && m.text === 'Lo sistemo io.'));
  const latest = await (await fetch(`${BASE}/muse-inbox/latest`)).json();
  check('muse latest is counts only, with online', latest.latest >= id && latest.unreplied === 0 && latest.online >= 1 && !('text' in latest), JSON.stringify(latest));
  const since = await (await fetch(`${BASE}/admin/muse-inbox?since=${id}&unreplied=1`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json();
  check('muse inbox since/unreplied filters', Array.isArray(since) && since.length === 0, JSON.stringify(since));
  r = await fetch(`${BASE}/admin/muse-command`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ npc: 'valeria', cmd: 'saluta', text: 'Ciao!' }) });
  check('muse command accepted', r.status === 200, r.status);
  await sleep(400);
  check('muse command broadcast for Valeria', watcher.msgs.some((m) => m.t === 'muse' && m.npc === 'valeria' && m.cmd === 'saluta'));
  watcher.ws.send(JSON.stringify({ t: 'pose', x: 3400, y: 1, z: -620, h: 0, s: 0 }));
  await sleep(300);
  watcher.ws.send(JSON.stringify({ t: 'npc-shot', npc: 'lisanna', o: [3410, 2.4, -620], e: [3400, 2.1, -620], part: 'body' }));
  await sleep(400);
  check('lisanna npc-shot hurts the commander', watcher.msgs.some((m) => m.t === 'hp' && m.by === 'lisanna' && m.hp < 100), JSON.stringify(watcher.msgs.filter((m) => m.t === 'hp').pop()));
  // her mitra retaliation (aggro.ts): the burst tick is relayed as a submachine-gun
  // shot from her, so the others hear automatic fire, and it still only hurts the sender
  await sleep(600);
  const hpBefore = watcher.msgs.filter((m) => m.t === 'hp').pop()?.hp;
  watcher.ws.send(JSON.stringify({ t: 'npc-shot', npc: 'sara', o: [3410, 2.4, -620], e: [3400, 2.1, -620], part: 'body', w: 'smg' }));
  await sleep(400);
  check('mitra npc-shot relayed as smg from the companion', v.msgs.some((m) => m.t === 'shot' && m.id === 'sara' && m.w === 'smg'),
    JSON.stringify(v.msgs.filter((m) => m.t === 'shot').pop()));
  check('mitra npc-shot hurts only the shooter she retaliates on',
    watcher.msgs.filter((m) => m.t === 'hp').pop()?.hp < hpBefore
    && !v.msgs.some((m) => m.t === 'hp' && m.by === 'sara' && m.id !== watcher.msgs.filter((x) => x.t === 'hp').pop()?.id));
}

// NPC telemetry (npclog.ts): one reporter per island, cleaned samples, admin export
{
  const sample = (id, x) => ({ id, name: id, x, y: 2, z: -650, heading: 0, speed: 1.4, activity: 'stroll',
    mode: 'wander', objective: 'wander:wp3', bar: null, barPhase: null, barSeat: 0, barPartner: null,
    vehicle: null, tripPhase: null, emote: null, hp: 100, dead: false, alt: 0, target: null, wp: 3 });
  const batch = [sample('lisanna', 3400), sample('valeria', 3402), sample('elena', 3404), sample('sara', 3406)];
  watcher.ws.send(JSON.stringify({ t: 'npc-log', samples: batch }));
  await sleep(400);
  r = await fetch(`${BASE}/admin/npc-samples`);
  check('npc samples need the admin token', r.status === 403, r.status);
  let text = await (await fetch(`${BASE}/admin/npc-samples`, { headers: { Authorization: `Bearer ${TOKEN}` } })).text();
  let rows = text.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  check('npc samples stored and exported as JSONL', rows.length === 4 && rows[0].id === 'lisanna' && rows[0].activity === 'stroll', text.slice(0, 200));
  // a second reporter in the same moment is dropped (one clean stream), and a
  // forged label is recomputed, never stored as sent
  v.ws.send(JSON.stringify({ t: 'npc-log', samples: [{ ...sample('lisanna', 9999), activity: 'forged' }] }));
  await sleep(400);
  text = await (await fetch(`${BASE}/admin/npc-samples`, { headers: { Authorization: `Bearer ${TOKEN}` } })).text();
  rows = text.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  check('second npc reporter dropped while the lease is held', rows.length === 4 && !text.includes('forged') && !text.includes('9999'), text.slice(0, 200));
  const since = await (await fetch(`${BASE}/admin/npc-samples?since=${rows[0].batch}`, { headers: { Authorization: `Bearer ${TOKEN}` } })).text();
  check('npc samples since filter', since.trim() === '', since.slice(0, 100));
}
// helicopter: a pilot who disconnects mid-flight sends it back to the helipad, not stuck in the sky;
// landed somewhere else, it stays parked there with no pilot
{
  const lastHeli = () => watcher.msgs.filter((m) => m.t === 'heli').pop();
  const pilot = await open('pilot');
  await sleep(200);
  pilot.ws.send(JSON.stringify({ t: 'heli', x: 3263.44, y: 39.32, z: -266.74, yaw: 4.899, pitch: 0, roll: 0, rotor: 1, landed: false, pilot: 'me' }));
  await sleep(400);
  check('helicopter airborne state relayed', lastHeli()?.landed === false && !!lastHeli()?.pilot, JSON.stringify(lastHeli()));
  pilot.ws.close();
  await sleep(600);
  const home = lastHeli();
  check('pilot gone mid-flight: helicopter back at the helipad',
    home?.x === 3796 && home?.y === 2.95 && home?.z === -835 && home?.landed === true && home?.rotor === 0 && home?.pilot === null,
    JSON.stringify(home));
  const late = await open('late');
  await sleep(400);
  const served = late.msgs.filter((m) => m.t === 'heli').pop();
  check('new connection is served the helicopter at the helipad', served?.x === 3796 && served?.landed === true && served?.pilot === null, JSON.stringify(served));
  late.ws.send(JSON.stringify({ t: 'heli', x: 100, y: 5.55, z: 200, yaw: 1.2, pitch: 0, roll: 0, rotor: 0, landed: true, pilot: 'me' }));
  await sleep(400);
  late.ws.close();
  await sleep(600);
  const parked = lastHeli();
  check('pilot gone landed: helicopter stays where it was parked', parked?.x === 100 && parked?.z === 200 && parked?.landed === true && parked?.pilot === null, JSON.stringify(parked));
}

// zombie co-op relay (client/src/zombies/coop.ts): one host per room, guest messages go to the host only
{
  const host = await open('hostess', undefined, 'hordetest'), guest = await open('guesty', undefined, 'hordetest'), other = await open('bystander', undefined, 'hordetest');
  await sleep(400);
  const last = (c, k) => c.msgs.filter((m) => m.t === 'horde' && m.k === k).pop();
  const id = (c) => c.msgs.find((m) => m.t === 'welcome')?.id;
  check('horde: nobody hosts at first', last(guest, 'host')?.host === null);
  host.ws.send(JSON.stringify({ t: 'horde', k: 'host' }));
  await sleep(300);
  check('horde: a claim is told to everybody', last(guest, 'host')?.host === id(host) && last(other, 'host')?.host === id(host));
  guest.ws.send(JSON.stringify({ t: 'horde', k: 'host' }));
  await sleep(300);
  check('horde: a second claim is refused', last(guest, 'host')?.host === id(host));
  guest.ws.send(JSON.stringify({ t: 'horde', k: 'snap', z: 'x' }));
  host.ws.send(JSON.stringify({ t: 'horde', k: 'hit', i: 3, dmg: 30 }));
  await sleep(300);
  check('horde: a guest cannot send host messages, nor the host guest ones', !last(host, 'snap') && !last(guest, 'hit'));
  guest.ws.send(JSON.stringify({ t: 'horde', k: 'hit', i: 3, dmg: 30 }));
  host.ws.send(JSON.stringify({ t: 'horde', k: 'snap', to: id(guest), z: 'AAAA', wave: 2 }));
  await sleep(300);
  check('horde: a guest hit reaches the host only', last(host, 'hit')?.i === 3 && last(host, 'hit')?.from === id(guest) && !last(other, 'hit'));
  check('horde: a snapshot addressed to a guest reaches only them', last(guest, 'snap')?.wave === 2 && !last(other, 'snap'));
  host.ws.close();
  await sleep(500);
  check('horde: the horde ends with its host', last(guest, 'host')?.host === null);
  for (const c of [guest, other]) c.ws.close();
}
for (const c of [adm, v, v2, watcher]) c.ws.close();
console.log(results.join('\n'));
process.exit(results.some((x) => x.startsWith('FAIL')) ? 1 : 0);
