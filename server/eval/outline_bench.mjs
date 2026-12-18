//   node server/eval/outline_bench.mjs [results.json]      36 cases: 9 outline shapes x 2 roofs x 2 briefs, about 2 minutes, no model or network
// Re-run of 16 Dec 2026: c08ef40 (before the fix) watcher ok 32, clean 6, ok but not clean 26; 4e01b2b: ok 34, clean 35, ok but not clean 0.
// Irregular outlines: how good is pitchWise really? The check below uses its own geometry (5 cm samples), not the engine's judgement.
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
const ROOT = process.env.PW_ROOT || fileURLToPath(new URL('../../', import.meta.url)); // PW_ROOT: test another checkout, for example an older commit
const load = (p) => import(pathToFileURL(`${ROOT}/${p}`).href);
const { normalizeBoundary } = await load('shared/boundary.js');
const { itemRects } = await load('shared/engine.js');
const { defOf } = await load('shared/params.js');
const { planRoom } = await load('shared/plans.js');
const { runFixed } = await load('server/pitchwise.js');

const P = (...a) => a.map(([x, y]) => ({ x, y }));
const r5 = (v) => Math.round(v * 2) / 2;
export const SHAPES = {
  'L lower right': (W, D) => P([0, 0], [W, 0], [W, r5(D * 0.55)], [r5(W * 0.55), r5(D * 0.55)], [r5(W * 0.55), D], [0, D]),
  'L upper left': (W, D) => P([r5(W * 0.4), 0], [W, 0], [W, D], [0, D], [0, r5(D * 0.45)], [r5(W * 0.4), r5(D * 0.45)]),
  'T': (W, D) => P([0, 0], [W, 0], [W, r5(D * 0.5)], [r5(W * 0.75), r5(D * 0.5)], [r5(W * 0.75), D], [r5(W * 0.25), D], [r5(W * 0.25), r5(D * 0.5)], [0, r5(D * 0.5)]),
  'U': (W, D) => P([0, 0], [W, 0], [W, D], [r5(W * 0.65), D], [r5(W * 0.65), r5(D * 0.65)], [r5(W * 0.35), r5(D * 0.65)], [r5(W * 0.35), D], [0, D]),
  'recess': (W, D) => P([0, 0], [W, 0], [W, D], [0, D], [0, r5(D * 0.65)], [1.5, r5(D * 0.65)], [1.5, r5(D * 0.35)], [0, r5(D * 0.35)]),
  'corner notch': (W, D) => P([0, 0], [W - 2, 0], [W - 2, 2], [W, 2], [W, D], [0, D]),
  'Z': (W, D) => P([0, 0], [r5(W * 0.7), 0], [r5(W * 0.7), r5(D * 0.3)], [W, r5(D * 0.3)], [W, D], [r5(W * 0.3), D], [r5(W * 0.3), r5(D * 0.7)], [0, r5(D * 0.7)]),
  'cut corner': (W, D) => P([0, 0], [W, 0], [W, D - 3], [W - 3, D], [0, D]),
  'slanted gable': (W, D) => P([0, 0], [W, 0], [W, D - 2.5], [0, D]),
};
export const ROOFS = {
  '8x10 45°': { width: 8, depth: 10, kneeWall: 1, pitch: 45, maxHeight: 5.5, dormers: [], stair: { x: 3.55, y: 0.5, w: 0.9, d: 2.4 }, windows: [{ wall: 'N', pos: 2, width: 1.2 }, { wall: 'S', pos: 3, width: 1.2 }, { wall: 'S', pos: 6, width: 1.2 }] },
  '11x12 40°': { width: 11, depth: 12, kneeWall: 0.8, pitch: 40, maxHeight: 5.5, dormers: [{ side: 'left', center: 3 }], stair: { x: 5.05, y: 4.5, w: 0.9, d: 2.4 }, windows: [{ wall: 'N', pos: 4, width: 1.2 }, { wall: 'N', pos: 7.5, width: 1.2 }, { wall: 'S', pos: 5.5, width: 1.5 }] },
};
export const BRIEFS = ['Two bedrooms, a study and a bathroom', 'One bedroom 14 m2, living room 18 m2, kitchen 8 m2, bathroom 5 m2'];

const dSeg = (px, py, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - a.x - t * dx, py - a.y - t * dy); };
const edges = (pts) => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
const inside = (x, y, pts) => { let c = false; for (const [a, b] of edges(pts)) if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c; return c; };
const depthIn = (x, y, pts) => (inside(x, y, pts) ? 1 : -1) * Math.min(...edges(pts).map(([a, b]) => dSeg(x, y, a, b)));
const sample = (r, step, f) => { for (let x = r[0] + step / 2; x < r[2]; x += step) for (let y = r[1] + step / 2; y < r[3]; y += step) f(x, y); };
const WALL = 0.365, TOL = 0.06;

/** What is physically wrong with a plan on this outline. */
export function truth(roomIn, pts, plan, items) {
  const room = planRoom(roomIn, plan), bad = [], m = {};
  let floor = 0, covered = 0, spill = 0;
  sample([0, 0, room.width, room.depth], 0.1, (x, y) => { if (inside(x, y, pts)) { floor++; if (plan.rooms.some((r) => x > r.rect[0] && x < r.rect[2] && y > r.rect[1] && y < r.rect[3])) covered++; } });
  const angled = edges(pts).some(([a, b]) => Math.abs(a.x - b.x) > 0.01 && Math.abs(a.y - b.y) > 0.01);
  for (const r of plan.rooms) sample(r.rect, 0.1, (x, y) => { if (!inside(x, y, pts)) spill++; });
  m.covered = covered / floor; m.spill = spill * 0.01;
  m.pieces = items.filter((it) => it.placed).length; m.pieceInWall = 0;
  for (const it of items) if (it.placed) { let hit = 0, n = 0; sample(itemRects(defOf(it), it).body, 0.05, (x, y) => { n++; if (depthIn(x, y, pts) < WALL - TOL) hit++; }); if (hit / n > 0.02) m.pieceInWall++; }
  m.doorBad = 0;
  for (const d of plan.doors || []) { const w = d.width / 2, k = d.vertical ? 1 : 0; const ends = [-w, 0, w].map((s) => { const p = d.mid.slice(); p[k] += s; return p; }); if (ends.some((p) => depthIn(p[0], p[1], pts) < WALL - TOL)) m.doorBad++; }
  m.winBad = 0;
  for (const w of room.windows || []) {
    if (w.line) { // in an angled wall: both ends on one edge of the outline, floor on one side of it and none on the other
      const [p, q] = w.line, L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [-(q[1] - p[1]) / L, (q[0] - p[0]) / L], mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], on = edges(pts).some(([a, b]) => dSeg(p[0], p[1], a, b) < 0.02 && dSeg(q[0], q[1], a, b) < 0.02);
      if (!on || Math.abs(L - w.width) > 0.02 || inside(mid[0] + n[0] * 0.1, mid[1] + n[1] * 0.1, pts) === inside(mid[0] - n[0] * 0.1, mid[1] - n[1] * 0.1, pts)) m.winBad++;
      continue;
    }
    const ns = w.wall === 'N' || w.wall === 'S', at = w.at ?? (w.wall === 'N' ? 0 : w.wall === 'S' ? room.depth : w.wall === 'W' ? 0 : room.width), o = w.wall === 'N' || w.wall === 'W' ? 1 : -1;
    const ok = [-w.width / 2, 0, w.width / 2].every((s) => { const p = ns ? [w.pos + s, at] : [at, w.pos + s]; const q = ns ? [p[0], at + o * 0.1] : [at + o * 0.1, p[1]], z = ns ? [p[0], at - o * 0.1] : [at - o * 0.1, p[1]]; const dd = Math.min(...edges(pts).map(([a, b]) => dSeg(p[0], p[1], a, b))); return dd < 0.03 && inside(q[0], q[1], pts) && !inside(z[0], z[1], pts); });
    if (!ok && !w.angled) m.winBad++;
  }
  for (const d of Object.values(plan.daylight || {})) if (d.by === 'new-roof') { const [x0, y0, x1, y1] = d.rect; if ([[x0, y0], [x1, y0], [x0, y1], [x1, y1]].some(([x, y]) => depthIn(x, y, pts) < -0.02)) m.winBad++; }
  m.stairOut = 0; if (room.stair) { const s = room.stair; let o = 0, n = 0; sample([s.x, s.y, s.x + s.w, s.y + s.d], 0.1, (x, y) => { n++; if (depthIn(x, y, pts) < 0) o++; }); m.stairOut = o / n > 0.03 ? 1 : 0; }
  // one can walk through the whole room: its floor, 30 cm from every wall face, is one piece
  m.split = 0;
  for (const r of plan.rooms) {
    const N = 10, nx = Math.round((r.rect[2] - r.rect[0]) * N), ny = Math.round((r.rect[3] - r.rect[1]) * N), ok = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && i / N > 0.3 && j / N > 0.3 && (nx - i) / N > 0.3 && (ny - j) / N > 0.3 && depthIn(r.rect[0] + (i + 0.5) / N, r.rect[1] + (j + 0.5) / N, pts) > WALL + 0.28;
    const seen = new Set(), parts = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { if (!ok(i, j) || seen.has(i * 999 + j)) continue; let n = 0; const st = [[i, j]]; seen.add(i * 999 + j); while (st.length) { const [a, b] = st.pop(); n++; for (const [c, d] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) if (ok(c, d) && !seen.has(c * 999 + d)) { seen.add(c * 999 + d); st.push([c, d]); } } parts.push(n / 100); }
    if (!parts.length || parts.filter((a) => a > 0.15).length > 1) m.split++;
    let f = 0, t = 0; sample(r.rect, 0.1, (x, y) => { t++; if (inside(x, y, pts)) f++; }); if (f / t < 0.58) m.split++;
  }
  m.L = plan.rooms.filter((r) => r.main).length;
  { const t = Object.fromEntries(plan.rooms.map((r) => [r.id, r.type])); m.via = plan.doors.filter((d) => t[d.a] !== 'hall' && t[d.a] !== 'living' && t[d.a] !== 'kitchen').length; m.living = plan.doors.filter((d) => ['living', 'kitchen'].includes(t[d.a])).length; }
  m.walk = plan.walkthroughs || 0; m.unreach = (plan.findings || []).filter((f) => /cannot be reached/.test(f.msg)).length;
  if (m.covered < 0.97) bad.push('floor unused'); if (m.split) bad.push('room split'); if (m.via) bad.push('through a private room'); if (m.pieceInWall) bad.push('furniture in wall'); if (m.doorBad) bad.push('door in wall');
  if (m.winBad) bad.push('window without wall'); if (m.stairOut) bad.push('stair outside'); if (m.walk) bad.push('walk-through'); if (m.unreach) bad.push('unreachable');
  return { ...m, bad };
}

if (process.argv[2] !== 'lib' && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { // run, not imported
  const out = [];
  for (const [rn, room] of Object.entries(ROOFS)) for (const [sn, f] of Object.entries(SHAPES)) for (const brief of BRIEFS) {
    const b = normalizeBoundary(f(room.width, room.depth)), t0 = Date.now();
    const r = runFixed(brief, { ...room, width: b.width, depth: b.depth }, { boundary: b, keepSession: true }), s = r.session, ms = Date.now() - t0;
    if (!s.plans.length) { out.push({ rn, sn, brief, ms, none: true, bad: ['no plan'] }); console.log(`${rn} ${sn} ${brief.slice(0, 12)}: NO PLAN ${ms} ms`); continue; }
    const items = s.furnished[0]?.items || [], t = truth(s.room, b.points, s.plans[0], items), w = s.watches[0];
    out.push({ rn, sn, brief, ms, ok: w.ok, grade: w.grade, score: Math.round(w.compositeScore * 100), missing: w.metrics.missingRooms, fit: [w.metrics.furniturePassed, w.metrics.furnitureTotal], dark: w.metrics.missingLight, topo: s.plans[0].topology, storage: s.creative?.customStorageM3 ?? null, neufert: !!s.creative?.neufert, ...t });
    console.log(`${rn.padEnd(10)} ${sn.padEnd(14)} ${brief.slice(0, 11)} ${String(ms).padStart(5)} ms ${w.grade} ${String(Math.round(w.compositeScore * 100)).padStart(3)} miss ${w.metrics.missingRooms} fit ${w.metrics.furniturePassed}/${w.metrics.furnitureTotal} cover ${(t.covered * 100).toFixed(0)}% L ${t.L} ${t.bad.join(', ') || 'clean'}`);
  }
  const n = out.length, c = (k) => out.filter((o) => o.bad.includes(k)).length;
  console.log(`\n${n} cases: clean ${out.filter((o) => !o.bad.length).length}, watcher ok ${out.filter((o) => o.ok).length}, watcher ok but not clean ${out.filter((o) => o.ok && o.bad.length).length}, all rooms ${out.filter((o) => !o.missing && !o.none).length}`);
  console.log(['no plan', 'floor unused', 'room split', 'furniture in wall', 'door in wall', 'window without wall', 'stair outside', 'walk-through', 'unreachable'].map((k) => `${k} ${c(k)}`).join(' | '));
  console.log(`furniture fit ${out.reduce((s, o) => s + (o.fit?.[0] || 0), 0)}/${out.reduce((s, o) => s + (o.fit?.[1] || 0), 0)}, in wall ${out.reduce((s, o) => s + (o.pieceInWall || 0), 0)}, score ${(out.reduce((s, o) => s + (o.score || 0), 0) / n).toFixed(1)}, median ms ${out.map((o) => o.ms).sort((a, b) => a - b)[n >> 1]}, checked storage ${out.filter((o) => o.neufert).length}`);
  fs.writeFileSync(process.argv[2] || fileURLToPath(new URL('outline_bench_results.json', import.meta.url)), JSON.stringify(out, null, 1));
}
