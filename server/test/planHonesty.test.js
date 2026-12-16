// What the grade and the numbers may say: a missing room, a room without a window or a hall that eats the floor is never an A, and storage is counted only where nothing else stands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ROOM, dormerRect, itemRects, roofHeight, sanitizeRoom } from '../../shared/engine.js';
import { PRESETS } from '../../shared/presets.js';
import { parseBriefText } from '../../shared/briefText.js';
import { HALL_SHARE, daylightOf, generatePlans, planRoom } from '../../shared/plans.js';
import { furnishPlan } from '../../shared/furnish.js';
import { gradeWord, watchPlan } from '../../shared/watcher.js';
import { neufertSpace } from '../../shared/creativeSolutions.js';
import { CATALOG } from '../../shared/catalog.js';

const ASK = 'Two bedrooms, a study and a bathroom next to the main bedroom.';
const roofs = [['start', DEFAULT_ROOM], ...PRESETS.filter((p) => p.id !== 'shallow').map((p) => [p.id, p.room])].map(([id, r]) => [id, sanitizeRoom(r)]);
const plansOf = (room, text = ASK) => generatePlans(room, parseBriefText(text).brief, { keep: 3 });
const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

test('a new window stands free, under enough roof, and is in the room the furniture uses', () => {
  let seen = 0;
  for (const [, room] of roofs) for (const plan of plansOf(room)) {
    const there = planRoom(room, plan);
    for (const [id, d] of Object.entries(plan.daylight || {})) {
      if (d.by !== 'new-gable') continue;
      seen += 1; const y = d.wall === 'N' ? 0.4 : room.depth - 0.4;
      for (const x of [d.pos - d.width / 2, d.pos + d.width / 2]) assert.ok(roofHeight(room, x, y) >= 2.05, `${id}: the roof is ${roofHeight(room, x, y).toFixed(2)} m over the new window`);
      assert.ok(there.windows.some((w) => w.wall === d.wall && Math.abs(w.pos - d.pos) < 0.02), `${id}: the window is told but not built`);
      assert.ok(there.windows.filter((w) => w.wall === d.wall).every((w) => Math.abs(w.pos - d.pos) < 0.02 || Math.abs(w.pos - d.pos) >= (w.width + d.width) / 2), `${id}: two windows in one place`);
    }
  }
  assert.ok(seen > 0, 'no plan needed a new window: the test looks at nothing');
});

test('an outer wall alone is not daylight', () => {
  const room = { ...sanitizeRoom(DEFAULT_ROOM), windows: [], dormers: [] };
  assert.notEqual(daylightOf(room, [0, 0, 4, 4]).by, 'window');
  assert.equal(daylightOf(room, [2, 3, 6, 6]).by, 'none');
  const d = sanitizeRoom(DEFAULT_ROOM); for (const q of d.dormers) assert.equal(daylightOf({ ...d, windows: [] }, dormerRect(d, q)).by, 'dormer');
});

test('no A for a plan without everything that was asked for, and every reason is named', () => {
  let a = 0;
  for (const [id, room] of roofs) for (const text of [ASK, 'A bedroom for the parents, two child rooms and a bathroom.', 'Two studies of 10 m2 each, a WC and a storage room.']) {
    const asked = parseBriefText(text).brief;
    for (const plan of plansOf(room, text)) {
      const w = watchPlan(room, plan, { asked });
      if (w.grade === 'A') { a += 1; assert.equal(w.compromises.length, 0); assert.ok(!(plan.hallShare > HALL_SHARE), id); assert.ok(Object.values(plan.daylight || {}).every((d) => d.by === 'window' || d.by === 'dormer'), id); }
      const less = { ...plan, rooms: plan.rooms.filter((r) => r.type !== 'study' && r.type !== 'child') };
      if (less.rooms.length < plan.rooms.length) { const m = watchPlan(room, less, { asked }); assert.notEqual(m.grade, 'A'); assert.notEqual(m.grade, 'B'); assert.ok(m.compromises.some((c) => /missing/.test(c))); assert.ok(gradeWord(m) !== 'PASS'); }
    }
  }
  assert.ok(a > 0, 'no plan was graded A: the test looks at nothing');
});

test('eaves storage is counted only where no bed, desk or fixture stands', () => {
  let units = 0;
  for (const [id, room] of roofs) for (const plan of plansOf(room)) {
    const real = planRoom(room, plan), items = furnishPlan(real, plan, { seed: 1 }).items.filter((i) => i.placed), n = neufertSpace(real, plan, { items });
    for (const s of n.storage) {
      units += 1; const out = 0.365, zone = s.side === 'left' ? [out, s.y0, out + s.depth, s.y1] : [room.width - out - s.depth, s.y0, room.width - out, s.y1];
      for (const it of items) if (/^bed|desk|toilet|basin|shower|sofa/.test(it.type)) assert.ok(overlap(itemRects(CATALOG[it.type], it).body, zone) < 0.02, `${id}: storage on the ${it.type}`);
    }
    assert.ok(Math.abs(n.storageM3 - n.storage.reduce((t, s) => t + s.m3, 0)) < 0.11);
  }
  assert.ok(units > 0);
});

test('plurals and German words reach the brief, and the typical roof has its typical pitch', () => {
  const count = (text, type) => parseBriefText(text).brief.rooms.filter((r) => r.type === type).length;
  assert.equal(count('Two studies of 10 m2 each, a WC and a storage room.', 'study'), 2);
  assert.equal(count('Ein Schlafzimmer, zwei Kinderzimmer und ein Bad.', 'child'), 2);
  assert.equal(PRESETS.find((p) => p.id === 'typical').room.pitch, 38);
});
