// node --test scripts/npc_monitor.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityOf, analyze, objectiveOf, pathMapSvg, toCsv } from './npc_monitor_lib.mjs';

const row = (t, id, x, z, extra = {}) => {
  const s = { t, id, name: id, x, z, y: 0, heading: 0, speed: 0, mode: 'wander', hp: 100, dead: false, ...extra };
  s.activity = activityOf(s); s.objective = objectiveOf(s);
  return s;
};

test('activity naming: bar phases, vehicle, dead/down win over mode', () => {
  assert.equal(activityOf({ mode: 'bar', barPhase: 'sit', speed: 0 }), 'bar-sit');
  assert.equal(activityOf({ mode: 'bar', barPhase: 'go', speed: 3 }), 'bar-go');
  assert.equal(activityOf({ mode: 'trip', vehicle: 'car', tripPhase: 'ride', speed: 7 }), 'drive-car');
  assert.equal(activityOf({ mode: 'trip', vehicle: 'boat', tripPhase: 'board', speed: 3 }), 'board-boat');
  assert.equal(activityOf({ mode: 'wander', speed: 2.2 }), 'stroll');
  assert.equal(activityOf({ mode: 'wander', speed: 0 }), 'pause');
  assert.equal(activityOf({ mode: 'stop', speed: 0 }), 'talk/idle');
  assert.equal(activityOf({ mode: 'hunt', speed: 5, dead: true }), 'dead');
  assert.equal(activityOf({ mode: 'wander', speed: 0, knock: true }), 'down');
  assert.equal(activityOf({ mode: 'wander', speed: 0, emote: 'wave' }), 'emote-wave');
});

test('analyze: distance, activity share, teleport and stuck detection', () => {
  const rows = [];
  for (let i = 0; i <= 10; i++) rows.push(row(i * 2, 'lisanna', i * 4, 0, { speed: 2 })); // 40 m stroll
  rows.push(row(22, 'lisanna', 500, 0, { speed: 2 }));                                    // teleport
  for (let i = 0; i < 8; i++) rows.push(row(24 + i * 2, 'sara', 10, 10, { speed: 2, mode: 'goto', target: { x: 90, z: 10 } })); // stuck
  const r = analyze(rows);
  assert.ok(r.npcs.lisanna.distanceM >= 40);
  assert.ok(r.npcs.lisanna.activity.stroll.pct > 50);
  assert.ok(r.anomalies.some((a) => a.kind === 'teleport' && a.id === 'lisanna'));
  assert.ok(r.anomalies.some((a) => a.kind === 'stuck' && a.id === 'sara'));
});

test('bar reconstruction: complete outing vs interrupted before sit', () => {
  const rows = [];
  // lisanna: go -> settle -> sit -> stand -> wander (complete, cipollina chair 0)
  const seq = [['go', 3360, -641], ['go', 3345, -641], ['settle', 3342.4, -640.2],
    ['sit', 3342.09, -640.41], ['sit', 3342.09, -640.41], ['stand', 3342.4, -640.2]];
  seq.forEach(([phase, x, z], i) => rows.push(row(i * 2, 'lisanna', x, z,
    { mode: 'bar', bar: 'cipollina', barPhase: phase, barSeat: 0, barPartner: 'sara', speed: phase === 'go' ? 3 : 0 })));
  rows.push(row(12, 'lisanna', 3345, -640, { speed: 2 }));
  // sara: go, never arrives, interrupted back to wander 12 m from her chair
  for (let i = 0; i < 6; i++) rows.push(row(i * 2, 'sara', 3355 - i, -645,
    { mode: 'bar', bar: 'cipollina', barPhase: 'go', barSeat: 1, barPartner: 'lisanna', speed: 3 }));
  rows.push(row(12, 'sara', 3350, -645, { speed: 2 }));
  const r = analyze(rows);
  assert.equal(r.bar.total, 2);
  assert.equal(r.bar.complete, 1);
  const bad = r.bar.outings.find((o) => o.id === 'sara');
  assert.equal(bad.complete, false);
  assert.match(bad.endedBy, /interrupted/);
  assert.ok(bad.minChairDist > 5);
  const good = r.bar.outings.find((o) => o.id === 'lisanna');
  assert.deepEqual(good.phases, ['go', 'settle', 'sit', 'stand']);
  assert.equal(good.minChairDist, 0);
});

test('csv + svg map render', () => {
  const rows = [row(0, 'elena', 3400, -630, { speed: 2 }), row(2, 'elena', 3404, -628, { speed: 2 })];
  assert.match(toCsv(rows), /^t,iso,id,name,x,y,z/);
  const svg = pathMapSvg(rows);
  assert.match(svg, /<svg/); assert.match(svg, /BAR cipollina/); assert.match(svg, /elena/);
});
