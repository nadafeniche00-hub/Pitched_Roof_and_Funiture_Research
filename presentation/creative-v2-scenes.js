/* The new moving pictures of pitchwise-creative-v2.html. They use the helpers of creative-scenes.js and are put in front of its scene runner by build-creative-v2.mjs.
   V = v2_sample.json (failed plans, roofs), G = the roofs of Germany and Detmold, K = the training curves, E = the model's errors. Everything on screen comes from these files. */
const en = (n) => Math.round(n).toLocaleString('en-US');
const fade = (x, u, f) => { if (u <= 0) return; x.save(); x.globalAlpha *= cl(u); f(); x.restore(); };
const dot = (x, px, py, r, fill = C.o, w = 4) => { x.beginPath(); x.arc(px, py, r, 0, 7); x.fillStyle = fill; x.fill(); if (w) { x.strokeStyle = C.ink; x.lineWidth = w; x.stroke(); } };
const boxed = (x, px, py, w, h, fill = '#fff', lw = 5, shadow = null) => { if (shadow) { x.fillStyle = shadow; x.fillRect(px + 10, py + 10, w, h); } x.fillStyle = fill; x.fillRect(px, py, w, h); x.strokeStyle = C.ink; x.lineWidth = lw; x.strokeRect(px, py, w, h); };
const dark = (hex, k) => { const n = parseInt(hex.slice(1), 16); return `rgb(${[16, 8, 0].map((b) => Math.round(((n >> b) & 255) * k)).join(',')})`; };
/** A point on a line of points, u from 0 to 1 by length. */
function along(pts, u) { const L = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])), all = L.reduce((a, b) => a + b, 0); let d = all * cl(u); for (let i = 0; i < L.length; i++) { if (d <= L[i] || i === L.length - 1) { const k = L[i] ? d / L[i] : 0; return [mix(pts[i][0], pts[i + 1][0], k), mix(pts[i][1], pts[i + 1][1], k)]; } d -= L[i]; } return pts[0]; }

// ---------------------------------------------------------------- an attic in 3D: rooms, furniture, what stands under the roof, and the roof over it
/** q = { roof, rooms, items, storage, mezz }, v = { cx, cy, s, yaw, floor, items, store, mezz, roof (each 0 to 1), bad, blink } */
function house(x, q, v) {
  const r = q.roof, W = r.width, Dp = r.depth, tan = Math.tan((r.pitch * Math.PI) / 180), hh = (a) => Math.min(r.top, r.knee + tan * Math.max(0, Math.min(a, W - a))), el = 0.56, co = Math.cos(v.yaw), si = Math.sin(v.yaw), se = Math.sin(el), ce = Math.cos(el), s = v.s;
  const at = (a, b, c = 0) => { const p = a - W / 2, o = b - Dp / 2; return [v.cx + s * (p * co - o * si), v.cy + s * ((p * si + o * co) * se - c * ce)]; }, depth = (a, b) => (a - W / 2) * si + (b - Dp / 2) * co, sees = (nx, ny) => nx * si + ny * co > 0;
  const face = (pts, fill, alpha = 1, stroke = C.ink, lw = 2.2) => { if (alpha <= 0) return; x.globalAlpha = alpha; poly(x, pts.map((p) => at(...p)), fill, stroke, lw); x.globalAlpha = 1; };
  const box = ([x0, y0, x1, y1], z0, z1, fill, alpha = 1) => {
    const a = sees(1, 0) ? x1 : x0, b = sees(0, 1) ? y1 : y0;
    face([[a, y0, z0], [a, y1, z0], [a, y1, z1], [a, y0, z1]], dark(fill, 0.88), alpha); face([[x0, b, z0], [x1, b, z0], [x1, b, z1], [x0, b, z1]], dark(fill, 0.78), alpha); face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], fill, alpha);
  };
  const line = (pts, u = 1, lw = 3, col = C.ink, dash = []) => trace(x, pts.map((p) => at(...p)), u, col, lw, dash), red = (u = 1) => (v.blink == null ? C.m : `rgba(196,80,75,${u * (0.62 + 0.38 * Math.sin(v.blink * 7))})`);
  face([[0, 0], [W, 0], [W, Dp], [0, Dp]], '#fff', v.floor, C.ink, 5);
  (q.rooms || []).forEach((m, i) => { const u = cl(v.floor * 1.8 - i * 0.12); if (u > 0) { const [a, b, c, d] = m.rect; face([[a, b], [c, b], [c, d], [a, d]], ROOM[m.type], u, C.ink, 3); } });
  if (q.hot) for (const [a, b, c, d] of q.hot) face([[a, b], [c, b], [c, d], [a, d]], red(), 0.55 * (v.mark || 0), C.m, 5);
  if (r.stair) { const [a, b, c, d] = r.stair; for (let i = 0; i < 8; i++) face([[a, mix(b, d, i / 8)], [c, mix(b, d, i / 8)], [c, mix(b, d, (i + 1) / 8)], [a, mix(b, d, (i + 1) / 8)]], '#d5d9e0', v.floor, C.ink, 1.5); }
  const top = hh(W / 2), near = sees(1, 0), mid = Math.min(W / 2, (r.top - r.knee) / tan), slope = (right) => { const e = right ? W : 0, m = right ? W - mid : mid; return [[e, 0, r.knee], [e, Dp, r.knee], [m, Dp, top], [m, 0, top]]; };
  if (v.roof > 0) face(slope(!near), '#e2e6ee', 0.55 * v.roof, null);
  const things = [], after = [], push = (a, b, draw) => things.push({ d: depth(a, b), draw });
  (q.items || []).forEach((it, i) => { const u = cl(v.items * 2.2 - i * 0.1); if (u > 0) push((it.rect[0] + it.rect[2]) / 2, (it.rect[1] + it.rect[3]) / 2, () => box(it.rect, 0, (TALL[it.type] || 0.7) * bounce(u), '#eef0f3', cl(u * 2))); });
  (q.storage || []).forEach((g, i) => {
    const u = cl((v.store || 0) * (1 + q.storage.length * 0.25) - i * 0.25); if (u <= 0) return; const left = g.side === 'left', go = (1 - bounce(u)) * 2.6, a = left ? OUT - go : W - OUT - g.depth + go, b = a + g.depth, A = cl(u * 1.7), soft = g.use === 'bed' || g.use === 'desk', fill = soft ? C.lo : v.bad ? '#e3b5b2' : C.b, zf = hh(OUT + g.depth), zb = hh(OUT);
    push((a + b) / 2, (g.y0 + g.y1) / 2, () => {
      const z = Math.min(g.height, v.bad ? zb : zf), bk = Math.min(g.height, zb - 0.04);
      if (v.bad || soft || g.height <= bk) return box([a, g.y0, b, g.y1], 0, z, fill, A);
      const kx = left ? a + (z - bk) / tan : b - (z - bk) / tan, back = left ? a : b, fr = left ? b : a, end = (y) => [[back, y, 0], [back, y, bk], [kx, y, z], [fr, y, z], [fr, y, 0]];
      if (sees(left ? 1 : -1, 0)) { face([[fr, g.y0, 0], [fr, g.y1, 0], [fr, g.y1, z], [fr, g.y0, z]], fill, A); const n = Math.max(1, Math.round((g.y1 - g.y0) / 0.8)); for (let k = 1; k < n; k++) { const y = mix(g.y0, g.y1, k / n); line([[fr, y, 0.05], [fr, y, z - 0.05]], 1, 2, '#fff'); } } else face([[back, g.y0, 0], [back, g.y1, 0], [back, g.y1, bk], [back, g.y0, bk]], dark(fill, 0.8), A);
      face([[back, g.y0, bk], [back, g.y1, bk], [kx, g.y1, z], [kx, g.y0, z]], fill, A); face([[kx, g.y0, z], [kx, g.y1, z], [fr, g.y1, z], [fr, g.y0, z]], '#5d88c8', A); face(end(sees(0, 1) ? g.y1 : g.y0), dark(fill, 0.75), A);
    });
    if (v.bad && g.height > zb + 0.02) after.push({ d: depth((a + b) / 2, (g.y0 + g.y1) / 2), draw: () => box([a, g.y0, b, g.y1], zb, mix(zb, g.height, cl(u)), C.m, A * (0.7 + 0.3 * Math.sin((v.blink || 0) * 6))) });
  });
  const M = q.mezz;
  if (M && v.mezz > 0) {
    const u = v.mezz, z1 = M.deckHeight + (1 - bounce(u)) * 2.6, A = M.access, ok = A && A.y0 > 0.1, n = 9, hit = v.bad && hh(M.x0) < M.deckHeight;
    push((M.x0 + M.x1) / 2, (M.y0 + M.y1) / 2, () => { const y = hit ? [[(M.deckHeight - r.knee) / tan, W - (M.deckHeight - r.knee) / tan]] : [[M.x0, M.x1]]; box([y[0][0], M.y0, y[0][1], M.y1], z1 - 0.2, z1, v.bad ? '#e3b5b2' : C.o, cl(u * 1.6)); });
    if (hit) for (const right of [0, 1]) { const e = (M.deckHeight - r.knee) / tan, rc = right ? [W - e, M.y0, M.x1, M.y1] : [M.x0, M.y0, e, M.y1]; after.push({ d: right === +near ? 9 : -9, draw: () => box(rc, z1 - 0.2, z1, C.m, cl(u * 1.6) * (0.75 + 0.25 * Math.sin((v.blink || 0) * 6))) }); }
    if (ok && !v.bad) { const far = A.y0 >= M.y1 - 0.1, seen = Math.round(n * cl(u * 2 - 1)); for (let i = 0; i < seen; i++) { const k = i / n, ya = far ? mix(A.y1, A.y0, k) : mix(A.y0, A.y1, k), yb = far ? mix(A.y1, A.y0, k + 1 / n) : mix(A.y0, A.y1, k + 1 / n), hi = (M.deckHeight * (i + 1)) / n; push((A.x0 + A.x1) / 2, (ya + yb) / 2, () => box([A.x0, Math.min(ya, yb), A.x1, Math.max(ya, yb)], hi - 0.07, hi, C.lo)); } }
    if (!v.bad && u > 0.9) { const c4 = [[M.x0, M.y0], [M.x1, M.y0], [M.x1, M.y1], [M.x0, M.y1], [M.x0, M.y0]]; after.push({ d: 99, draw: () => line(c4.map(([a, b]) => [a, b, z1 + 0.9]), P(u, 0.9, 1), 2.5) }); }
  }
  things.sort((a, b) => a.d - b.d).forEach((g) => g.draw());
  if (v.roof > 0) {
    face(slope(near), '#b9c3d6', 0.13 * v.roof, null); for (const e of [true, false]) line([...slope(e), slope(e)[0]], v.roof, 3.5);
    for (const y of [0, Dp]) for (const a of [0, W]) line([[a, y, 0], [a, y, r.knee]], v.roof, 3.5);
    for (const d of r.dormers || []) { const e = d.side === 'left', a = e ? 0.35 : W - 0.35, b = e ? 1.35 : W - 1.35, [, y0, , y1] = d.rect, z = (p) => hh(p) + 0.01; face([[a, y0 + 0.25, z(a)], [a, y1 - 0.25, z(a)], [b, y1 - 0.25, z(b)], [b, y0 + 0.25, z(b)]], '#bfe0f2', 0.75 * v.roof, C.ink, 2); }
  }
  after.sort((a, b) => a.d - b.d).forEach((g) => g.draw());
  return { at, line, hh };
}
const merge = (f, side) => ({ roof: f.roof, rooms: f[side].scene.rooms, items: f[side].scene.items, storage: f[side].storage || [], mezz: f[side].mezzanine || null });
function verdict(x, px, py, s, ok, u) { if (u <= 0) return; x.save(); x.translate(px, py); x.scale(bounce(u), bounce(u)); dot(x, 0, 0, s, ok ? C.b : C.m, 5); x.restore(); const k = s * 0.45; if (ok) trace(x, [[px - k, py], [px - k * 0.2, py + k * 0.75], [px + k, py - k * 0.75]], P(u, 0.4, 1), '#fff', s * 0.2); else { trace(x, [[px - k, py - k], [px + k, py + k]], P(u, 0.3, 0.7), '#fff', s * 0.2); trace(x, [[px + k, py - k], [px - k, py + k]], P(u, 0.6, 1), '#fff', s * 0.2); } }

// ---------------------------------------------------------------- a1 floor plans that made no sense
function a1(x, t, w, h) {
  const T1 = 12.5, n = V.floors.length, i = Math.floor(t / T1) % n, u = t % T1, f = V.floors[i], lx = 430, rx = w - 420, cy = 405, yaw = -0.66 + 0.1 * Math.sin(t * 0.3);
  fade(x, P(u, 0, 0.5) * (1 - P(u, T1 - 0.4, T1)), () => {
    txt(x, `“${f.ask}”`, w / 2, 22, 27, C.ink, 'center');
    txt(x, 'first try', lx, 82, 30, C.m, 'center'); fade(x, P(u, 5, 5.5), () => txt(x, 'what it proposes now', rx, 82, 30, C.b, 'center'));
    const bad = merge(f, 'bad'), m = P(u, 2.8, 3.3), walk = f.bad.walk[0], nobed = f.bad.left.find((e) => /bed/.test(e.type)), thr = [...(walk ? [/through (.*)\./.exec(walk.msg)] : [])].map((e) => /\((\w+)\)/.exec(e[1])[1]);
    bad.hot = [...thr, ...(nobed ? [nobed.room] : [])].map((id) => bad.rooms.find((r) => r.id === id)?.rect).filter(Boolean);
    const k = house(x, bad, { cx: lx, cy, s: 47, yaw, floor: P(u, 0.1, 1), items: P(u, 0.8, 2.4), roof: 0.75 * P(u, 2.2, 3), mark: m, blink: t });
    if (walk?.route?.length && m > 0) { const R0 = walk.route; k.line(R0.map(([a, b]) => [a, b, 0.03]), P(u, 3, 4.4), 6, C.m, [4, 14]); const g = u < 4.6 ? P(u, 3, 4.6) : ((u - 4.6) / 2.6) % 1, p = along(R0, g), q = k.at(p[0], p[1], 0); person(x, q[0], q[1], 74, t * 8, C.m); }
    if (nobed && m > 0) { const [a, b, c, d] = bad.rooms.find((r) => r.id === nobed.room).rect, q = k.at((a + c) / 2, (b + d) / 2, 0.9), j = 4 * Math.sin(t * 9); fade(x, m, () => { x.setLineDash([10, 8]); x.strokeStyle = C.m; x.lineWidth = 5; x.strokeRect(q[0] - 46 + j, q[1] - 32, 92, 64); x.setLineDash([]); txt(x, 'bed?', q[0] + j, q[1], 28, C.m, 'center'); }); }
    verdict(x, lx - 300, 130, 34, false, P(u, 3.2, 3.8));
    const say = nobed ? ['the parents’ bed does not fit,', 'a child walks through the other child’s room'] : walk?.room === 'bed' ? ['the parents walk through one child’s room,', 'and everyone through the other one to the bath'] : ['to reach the study you walk through a bedroom,', 'to reach the bath through the other one'];
    fade(x, P(u, 3.4, 4), () => say.forEach((s, j) => txt(x, s, lx, 652 + j * 32, 25, C.m, 'center')));
    const good = merge(f, 'good'); house(x, good, { cx: rx, cy, s: 47, yaw, floor: P(u, 5, 5.8), items: P(u, 5.6, 7), store: P(u, 6.8, 8.3), mezz: P(u, 8, 9.3), roof: P(u, 9, 10) });
    trace(x, [[w / 2 - 70, cy], [w / 2 + 66, cy]], P(u, 4.5, 5.1), C.ink, 9); if (u > 5) poly(x, [[w / 2 + 92, cy], [w / 2 + 58, cy - 22], [w / 2 + 58, cy + 22]], C.ink, null);
    txt(x, `${Math.round(mix(f.bad.score, f.good.score, P(u, 5, 7.5)))}`, w / 2, cy - 62, 60, u > 6 ? C.b : C.m, 'center'); txt(x, 'of 100', w / 2, cy + 42, 23, C.mute, 'center', 700);
    verdict(x, rx - 300, 130, 34, true, P(u, 9.6, 10.2));
    fade(x, P(u, 9.2, 9.8), () => { txt(x, 'no walking through bedrooms', rx, 652, 25, C.b, 'center'); txt(x, `still open: ${f.good.compromises.map((e) => (/window/.test(e) ? 'one new window' : /instead of/.test(e) ? `a ${/([\d.]+ m²)/.exec(e)[1]} room` : /pieces/.test(e) ? 'one tight piece' : e)).join(', ')}`, rx, 716, 22, C.mute, 'center', 700); txt(x, `+ ${f.good.m3.toFixed(0)} m³ storage, + ${f.good.mezzM2} m² to sleep`, rx, 684, 25, C.b, 'center'); });
  });
  // all first tries as small squares
  const S = V.stats, cols = 55, c = 17, y0 = 752, seen = P(t, 0.4, 3) * S.plans, out = P(t, 3.2, 5.5) * S.rejected;
  for (let j = 0; j < S.plans && j < seen; j++) { const order = (j * 89) % S.plans, r = order < out; x.fillStyle = r ? C.m : C.lb; x.fillRect((j % cols) * c, y0 + Math.floor(j / cols) * c, c - 4, c - 4); }
  fade(x, P(t, 3.2, 4), () => { txt(x, `${Math.round(out)} of ${S.plans}`, 970, y0 + 16, 50, C.m); txt(x, 'first tries thrown out by our own checker', 970, y0 + 60, 25, C.ink); });
}

// ---------------------------------------------------------------- a2 ideas under the roof: before and after training
const SAY = { c_063366: ['shelves 3.78 m high, the roof is 1.8 m there', 'shelves and a bed that fit, a way up'], c_035253: ['the deck goes through the roof', 'too flat for a mezzanine: it leaves it out'], c_072282: ['the deck covers the stair opening', 'deck beside the stair, with its own steps'] };
function a2(x, t, w, h) {
  const T2 = 9.5, n = V.roofs.length, i = Math.floor(t / T2) % n, u = t % T2, f = V.roofs[i], lx = 430, rx = w - 420, cy = 400, s = Math.min(44, 520 / f.roof.depth), yaw = -0.62 + 0.14 * Math.sin(t * 0.35);
  fade(x, P(u, 0, 0.4) * (1 - P(u, T2 - 0.4, T2)), () => {
    txt(x, `the same roof, ${f.roof.pitch}°, ${f.roof.width.toFixed(1)} x ${f.roof.depth.toFixed(1)} m`, w / 2, 22, 27, C.ink, 'center');
    txt(x, 'Qwen, not trained, first answer', lx, 82, 29, C.m, 'center'); txt(x, 'our small model, trained', rx, 82, 29, C.b, 'center');
    const q = { roof: f.roof, storage: f.bad.storage, mezz: f.bad.mezzanine }, k = house(x, q, { cx: lx, cy, s, yaw, floor: P(u, 0, 0.6), roof: P(u, 0.4, 1.4), store: P(u, 1.3, 2.8), mezz: P(u, 2.3, 3.4), bad: true, blink: t });
    if (f.id === 'c_072282' && u > 3.2) { const [a, b, c, d] = f.roof.stair, z = f.bad.mezzanine.deckHeight; fade(x, 0.6 + 0.4 * Math.sin(t * 7), () => k.line([[a, b, z], [c, b, z], [c, d, z], [a, d, z], [a, b, z]], 1, 8, C.m)); const p = k.at((a + c) / 2, d, z); tag(x, 'stair below', p[0], p[1] - 30, C.m, 22, P(u, 3.2, 3.7)); }
    verdict(x, lx - 350, 120, 34, false, P(u, 3.3, 3.9)); fade(x, P(u, 3.4, 4), () => txt(x, SAY[f.id][0], lx, 668, 26, C.m, 'center'));
    house(x, { roof: f.roof, storage: f.good.storage, mezz: f.good.mezzanine }, { cx: rx, cy, s, yaw, floor: P(u, 0, 0.6), roof: P(u, 0.4, 1.4), store: P(u, 4.2, 5.6), mezz: P(u, 5.2, 6.6) });
    verdict(x, rx - 350, 120, 34, true, P(u, 6.5, 7.1)); fade(x, P(u, 6.6, 7.2), () => txt(x, SAY[f.id][1], rx, 668, 26, C.b, 'center'));
  });
  const L = V.llm.plain.first, no = Math.round(L.answers * (1 - L.buildable)), row = (x0, red, u) => { for (let j = 0; j < L.answers; j++) { const g = P(u, 0.4 + j * 0.02, 0.8 + j * 0.02); if (g > 0) dot(x, x0 + (j % 20) * 27, 752 + Math.floor(j / 20) * 27, 10 * bounce(g), (j * 37) % L.answers < red ? C.m : C.b, 2.5); } };
  row(60, no * P(t, 2, 3.4), t); row(w - 720, 0, t - 1);
  fade(x, P(t, 2.4, 3), () => { txt(x, `${no} of ${L.answers}`, 610, 762, 40, C.m); txt(x, 'cannot be built', 610, 800, 22, C.mute, 'left', 700); }); fade(x, P(t, 3.4, 4), () => { txt(x, `0 of ${L.answers}`, w - 170, 762, 40, C.b); txt(x, 'cannot', w - 170, 800, 22, C.mute, 'left', 700); });
}

// ---------------------------------------------------------------- a3 the databases
function a3(x, t, w, h) {
  const src = [['Roofs of Germany', 'OpenStreetMap, 16 states', G.total, 'dwellings', C.o], ['Surveyed roofs', 'LoD2, Detmold', G.lod2, 'building parts', C.o], ['Real flats', 'Modified Swiss Dwellings', G.flats, 'flats', C.b], ['Neufert', 'Architects’ Data, 4th ed.', G.neufert, 'dimensions with page', C.m], ['Two papers', 'how to train, what to check', 2, 'methods', C.ink]];
  const out = [['The designer', `${en(K.tasks)} roofs with a solution`, 'trained', C.b], ['The eyes: DINO', `${en(K.drawings)} drawings, every label known`, 'trained', C.b], ['Qwen', `${en(K.sftQwen)} examples are ready`, 'next', C.mute]];
  const H = 138, gap = 24, sy = (i) => 10 + i * (H + gap), ex = 900, ey = 400, er = 152, oy = (j) => 70 + j * 250, all = 5.2;
  const path = (i) => { const y = sy(i) + H / 2; return Array.from({ length: 24 }, (_, k) => { const v = k / 23, c = 0.5 - 0.5 * Math.cos(Math.PI * v); return [mix(560, ex - er + 14, v), mix(y, ey + (i - 2) * 34, c)]; }); }, path2 = (j) => Array.from({ length: 24 }, (_, k) => { const v = k / 23, c = 0.5 - 0.5 * Math.cos(Math.PI * v); return [mix(ex + er - 10, 1216, v), mix(ey + (j - 1) * 40, oy(j) + 70, c)]; });
  src.forEach((s, i) => {
    const t0 = 0.3 + i * 0.85, u = P(t, t0, t0 + 0.5), only = i === 0; if (u <= 0) return;
    trace(x, path(i), P(t, t0 + 0.4, t0 + 1.2), only ? C.line : s[4], only ? 5 : 8, only ? [4, 14] : []);
    if (t > t0 + 1 && !only) for (let k = 0; k < 3; k++) dot(x, ...along(path(i), (t * 0.28 + k / 3 + i * 0.13) % 1), 9, s[4], 3);
    x.save(); x.translate((1 - bounce(u)) * -260, 0); x.globalAlpha = cl(u * 2); boxed(x, 0, sy(i), 560, H, '#fff', 5, s[4]); txt(x, s[0], 24, sy(i) + 34, 29); txt(x, s[1], 24, sy(i) + 66, 21, C.mute, 'left', 700);
    txt(x, en(s[2] * P(t, t0 + 0.3, t0 + 1.4)), 24, sy(i) + 106, 40, s[4]); x.font = FONT(40); const nw = x.measureText(en(s[2])).width; txt(x, s[3], 40 + nw, sy(i) + 110, 21, C.mute, 'left', 700); x.restore();
  });
  fade(x, P(t, 1.6, 2.2), () => tag(x, 'map in the app only', 712, sy(0) + 30, C.mute, 19, P(t, 1.6, 2.1)));
  const e = P(t, 1.2, 1.9), hum = 1 + 0.02 * Math.sin(t * 5); if (e > 0) { x.save(); x.translate(ex, ey); x.scale(bounce(e) * hum, bounce(e) * hum); dot(x, 0, 0, er, C.ink, 0); for (let k = 0; k < 12; k++) { const a = t * 0.35 + (k * Math.PI) / 6; x.save(); x.rotate(a); x.fillStyle = C.ink; x.fillRect(er - 8, -17, 34, 34); x.restore(); } dot(x, 0, 0, er - 26, '#fff', 0); x.restore(); txt(x, 'the engine', ex, ey - 26, 32, C.ink, 'center'); txt(x, 'rules, solver,', ex, ey + 12, 22, C.mute, 'center', 700); txt(x, 'judge', ex, ey + 40, 22, C.mute, 'center', 700); }
  out.forEach((o, j) => {
    const t0 = all + j * 0.9, u = P(t, t0, t0 + 0.5), next = o[2] === 'next'; if (u <= 0) return; trace(x, path2(j), P(t, t0 - 0.2, t0 + 0.6), o[3], 8, next ? [4, 16] : []); if (!next && t > t0 + 0.5) for (let k = 0; k < 3; k++) { const p = along(path2(j), (t * 0.33 + k / 3) % 1); j === 1 ? mini(x, p[0], p[1], 17, k) : dot(x, ...p, 10, C.o, 3); }
    x.save(); x.translate((1 - bounce(u)) * 260, 0); x.globalAlpha = cl(u * 2) * (next ? 0.85 : 1); if (next) x.setLineDash([14, 10]); boxed(x, 1216, oy(j), 514, 140, '#fff', 5, next ? null : o[3]); x.setLineDash([]); txt(x, o[0], 1244, oy(j) + 46, 33); txt(x, o[1], 1244, oy(j) + 92, 21, C.mute, 'left', 700); x.restore(); tag(x, o[2], 1650, oy(j) + 2, next ? C.mute : C.b, 23, P(t, t0 + 0.6, t0 + 1));
  });
}

// ---------------------------------------------------------------- a4 the roofs of Germany
const GEO = (() => { const p = {}; return (id) => (p[id] ||= new Path2D(G.states[id].d)); })(), TOWN = [];
function a4(x, t, w, h) {
  const ids = G.order, k = 0.6, mx = 0, my = 6, D0 = [329, 555]; let seen = 0;
  x.save(); x.translate(mx, my); x.scale(k, k);
  ids.forEach((id, i) => { const t0 = 0.3 + i * 0.17, u = P(t, t0, t0 + 0.5), q = G.states[id]; if (u <= 0) return; seen += q.n * u; x.globalAlpha = u; x.fillStyle = '#fff'; x.fill(GEO(id)); x.globalAlpha = u * (0.15 + 0.85 * cl((q.gabled - 50) / 40)); x.fillStyle = C.o; x.fill(GEO(id)); x.globalAlpha = u; x.strokeStyle = C.ink; x.lineWidth = 3.5; x.lineJoin = 'round'; x.stroke(GEO(id)); });
  x.restore();
  const z = P(t, 4, 5.2), px = mx + D0[0] * k, py = my + D0[1] * k, lx = 880, ly = 474, lr = 252, lens = (s) => [mix(px, lx - lr * 0.72, z), mix(py, ly + s * lr * 0.69, z)];
  if (z > 0) { x.globalAlpha = 0.16; poly(x, [[px, py], lens(-1), lens(1)], C.ink, null); x.globalAlpha = 1; trace(x, [lens(-1), [px, py], lens(1)], 1, C.ink, 3); dot(x, px, py, 9 + 3 * Math.sin(t * 5), C.m, 3); }
  ids.forEach((id, i) => { const q = G.states[id], u = P(t, 0.8 + i * 0.17, 1.2 + i * 0.17); if (u > 0 && !['DE-HB', 'DE-HH', 'DE-BE', 'DE-SL'].includes(id)) fade(x, u, () => txt(x, `${Math.round(q.gabled)}%`, mx + q.cx * k, my + q.cy * k, 24, C.ink, 'center')); });
  fade(x, P(t, 0.4, 1), () => { txt(x, en(seen), 670, 66, 60, C.o); txt(x, 'dwellings with a mapped roof,', 670, 118, 23, C.ink); txt(x, `${Math.round((100 * G.gabled) / G.total)} % of them a gable roof`, 670, 150, 23, C.ink); });
  // the magnifier over Detmold
  if (z > 0) {
    const r = lr * bounce(z); x.save(); x.beginPath(); x.arc(lx, ly, Math.max(1, r), 0, 7); x.fillStyle = '#fff'; x.fill(); x.save(); x.clip(); const g = (lr / G.town.r) * 1.02; x.translate(lx, ly); x.scale(g, g); const col = [null, C.o, C.b]; if (!TOWN.length) G.town.b.forEach((b) => TOWN.push(new Path2D(b[0]))); const upto = P(t, 4.8, 7.2) * TOWN.length; for (let i = 0; i < upto; i++) { const c = G.town.b[i][1]; x.fillStyle = c === 1 ? C.o : c === 2 ? '#8fabd6' : '#d5d9e0'; x.fill(TOWN[i]); x.strokeStyle = C.ink; x.lineWidth = 0.7; x.stroke(TOWN[i]); } x.restore(); x.lineWidth = 9; x.strokeStyle = C.ink; x.stroke(); x.restore();
    fade(x, P(t, 5.2, 5.8), () => { txt(x, 'Detmold, measured from the air', lx, ly + lr + 34, 24, C.ink, 'center'); txt(x, 'orange: gable roofs', lx, ly + lr + 64, 21, C.o, 'center'); });
  }
  // pitches of the surveyed gable roofs, and a roof that takes each pitch
  const H = G.pitch, gx = 1200, gw = 540, gy = 520, gh = 250, bw = gw / H.length, most = Math.max(...H.map((q) => q[1]));
  fade(x, P(t, 7, 7.6), () => { txt(x, `the pitch of ${en(G.gabledLod2)} gable roofs`, gx, 208, 25); trace(x, [[gx, gy], [gx + gw, gy]], 1, C.ink, 4); H.forEach((q, i) => { if (i % 2 === 0) txt(x, `${q[0]}°`, gx + (i + 0.5) * bw, gy + 24, 20, C.mute, 'center', 700); }); });
  const sweep = ((t - 9) * 0.55) % 2, v = sweep < 1 ? sweep : 2 - sweep, pitch = t < 9 ? 40 : mix(G.p10, G.p90, 0.5 - 0.5 * Math.cos(Math.PI * v));
  H.forEach((q, i) => { const u = P(t, 7.2 + i * 0.1, 7.8 + i * 0.1), hot = t > 9 && pitch >= q[0] && pitch < q[0] + 5; if (u > 0) { x.fillStyle = hot ? C.m : C.o; x.strokeStyle = C.ink; x.lineWidth = 3; const bh = (q[1] / most) * gh * bounce(u); x.beginPath(); x.rect(gx + i * bw + 4, gy - bh, bw - 8, bh); x.fill(); x.stroke(); } });
  fade(x, P(t, 8.6, 9.2), () => { const s = 34, W0 = 9.06, r = Math.tan((pitch * Math.PI) / 180) * (W0 / 2), ox = gx + gw / 2 - (W0 / 2) * s, oy = 745; poly(x, [[ox, oy], [ox, oy - 0.9 * s], [ox + (W0 / 2) * s, oy - (0.9 + r) * s], [ox + W0 * s, oy - 0.9 * s], [ox + W0 * s, oy]], '#fff', C.ink, 7); txt(x, `${pitch.toFixed(0)}°`, gx + gw / 2, oy - 34, 34, C.m, 'center'); });
  fade(x, P(t, 10, 10.6), () => { txt(x, 'every training roof gets its pitch and', gx, 790, 23, C.b); txt(x, 'its width from these measured roofs', gx, 820, 23, C.b); });
}

// ---------------------------------------------------------------- a5 Neufert: the body decides
const POSE = { // joints in metres, facing left; the head is where the book puts it: 0.46 m in front of the cabinet
  sit: { foot: [-0.42, 0.06], knee: [-0.5, 0.3], hip: [0.02, 0.12], neck: [0.02, 0.66], head: [0, 0.86], hand: [-0.52, 0.55] }, kneel: { foot: [0.46, 0.04], knee: [0.02, 0.05], hip: [0.1, 0.52], neck: [0.03, 1.03], head: [0, 1.24], hand: [-0.5, 1.0] }, stand: { foot: [0.06, 0.02], knee: [0.05, 0.46], hip: [0.06, 0.92], neck: [0.02, 1.46], head: [0, 1.7], hand: [-0.5, 1.32] },
  crawl: { foot: [0.72, 0.05], knee: [0.3, 0.05], hip: [0.3, 0.4], neck: [-0.18, 0.44], head: [-0.36, 0.5], hand: [-0.26, 0.03] }, bed: { foot: [-0.56, 0.27], knee: [-0.3, 0.52], hip: [0.1, 0.31], neck: [0.04, 0.7], head: [0, 0.885], hand: [-0.3, 0.6] }, desk: { foot: [-0.4, 0.04], knee: [-0.42, 0.5], hip: [0.08, 0.5], neck: [0.04, 1.02], head: [0, 1.24], hand: [-0.45, 0.78] },
};
function body(x, ox, oy, s, A, B, u, color = C.ink) {
  const j = Object.fromEntries(Object.keys(A).map((k) => [k, [ox + mix(A[k][0], B[k][0], u) * s, oy - mix(A[k][1], B[k][1], u) * s]])); x.lineCap = x.lineJoin = 'round';
  trace(x, [j.foot, j.knee, j.hip], 1, color, 0.115 * s); trace(x, [j.hip, j.neck], 1, color, 0.2 * s); trace(x, [j.neck, j.hand], 1, color, 0.08 * s); x.beginPath(); x.arc(j.head[0], j.head[1], 0.115 * s, 0, 7); x.fillStyle = color; x.fill();
}
function a5(x, t, w, h) {
  const tan = Math.tan((40 * Math.PI) / 180), part = 3.4, st = cl((t - 1.4) / part, 0, 2.999), i = Math.floor(st), f = P(st - i, 0.78, 1), j = Math.min(2, i + 1), N = G.work, s = 205, oy = 640;
  // left: in front of the eaves
  const knee = [0.42, 0.74, 1.06], kn = mix(knee[i], knee[j], f), top = mix(N[i].top, N[j].top, f), head = mix(N[i].head, N[j].head, f), ox = 60, on = P(t, 0.1, 1), P3 = ['sit', 'kneel', 'stand'];
  const run = Math.min(3.45, ((oy - 92) / s - kn) / tan); trace(x, [[ox, oy], [ox, oy - kn * s], [ox + run * s, oy - (kn + run * tan) * s]], on, C.ink, 11); trace(x, [[ox - 20, oy], [ox + 3.5 * s, oy]], on, C.ink, 11);
  const c = P(t, 0.8, 1.4); if (c > 0) { const b = Math.min(top, kn - 0.03), kx = Math.min(0.6, Math.max(0, (top - b) / tan)); poly(x, [[0.03, 0], [0.03, b], [0.03 + kx, top], [0.6, top], [0.6, 0]].map(([a, z]) => [ox + a * s, oy - z * s * bounce(c)]), C.b, C.ink, 6); for (let z = 0.32; z < top - 0.12; z += 0.32) trace(x, [[ox + 0.08 * s, oy - z * s], [ox + 0.56 * s, oy - z * s]], c, '#fff', 5); }
  if (t > 1) { fade(x, P(t, 1, 1.5), () => body(x, ox + 1.06 * s, oy - 6, s, POSE[P3[i]], POSE[P3[j]], f)); fade(x, P(t, 1.6, 2.1), () => { const y = oy - head * s; trace(x, [[ox + 0.72 * s, y], [ox + 2.5 * s, y]], 1, C.m, 5, [14, 12]); txt(x, `${head.toFixed(2)} m`, ox + 2.02 * s, y - 24, 32, C.m, 'center'); const y2 = oy - top * s; trace(x, [[ox + 1.5 * s, oy], [ox + 1.5 * s, y2]], 1, C.b, 5); txt(x, `cabinet ${top.toFixed(2)} m`, ox + 1.62 * s, mix(oy, y2, 0.5), 28, C.b); }); }
  // right: on the deck under the ridge
  const L = G.loft, rx = 1222, ry = 640, ridge = mix(L[i].h, L[j].h, f), half = Math.min(1.9, (ridge + 0.16) / tan), u2 = P(t, 0.5, 1.4), Q3 = ['crawl', 'bed', 'desk'];
  const edge = ridge - half * tan; trace(x, [[rx - half * s, ry - edge * s], [rx, ry - ridge * s], [rx + half * s, ry - edge * s]], u2, C.ink, 11); fade(x, u2, () => { poly(x, [[rx - 1.15 * s, ry], [rx + 1.15 * s, ry], [rx + 1.15 * s, ry + 34], [rx - 1.15 * s, ry + 34]], C.o, C.ink, 6); });
  if (t > 1) { fade(x, P(t, 1, 1.5), () => { const a = 1 - P(st - i, 0.7, 0.85); if (i === 1 || (i === 0 && f > 0.5)) fade(x, i === 1 ? a : f, () => boxed(x, rx - 0.72 * s, ry - 0.2 * s, 1.3 * s, 0.2 * s, '#fff', 4)); if (i === 2) fade(x, P(st, 2, 2.25), () => { boxed(x, rx - 0.78 * s, ry - 0.73 * s, 0.42 * s, 0.05 * s, C.lo, 4); trace(x, [[rx - 0.73 * s, ry - 0.68 * s], [rx - 0.73 * s, ry]], 1, C.ink, 5); boxed(x, rx - 0.08 * s, ry - 0.44 * s, 0.4 * s, 0.05 * s, C.lo, 4); }); body(x, rx + (i === 0 ? 0.05 : 0) * s, ry - (i === 0 ? 8 : 4), s, POSE[Q3[i]], POSE[Q3[j]], f); }); fade(x, P(t, 1.6, 2.1), () => { trace(x, [[rx, ry - ridge * s], [rx + 2.0 * s, ry - ridge * s]], 1, C.m, 4, [14, 12]); trace(x, [[rx + 1.5 * s, ry], [rx + 1.5 * s, ry - ridge * s]], 1, C.m, 5); txt(x, `${ridge.toFixed(2)} m`, rx + 1.58 * s, ry - ridge * s * 0.5 - 4, 32, C.m); txt(x, 'under the ridge', rx + 1.58 * s, ry - ridge * s * 0.5 + 30, 20, C.mute, 'left', 700); }); }
  txt(x, 'in front of the eaves cabinet', ox + 20, 40, 30); txt(x, 'on the deck under the ridge', rx - 1.15 * s, 40, 30);
  document.querySelectorAll('#a5 [data-k]').forEach((e) => e.classList.toggle('hot', t > 1.4 && +e.dataset.k === (f > 0.5 ? j : i)));
}

// ---------------------------------------------------------------- a6 two papers, five formulas: a small picture under each
function a6(x, t, w, h) {
  const R0 = Q.proposals.map((p) => p.reward), mu = R0.reduce((a, b) => a + b, 0) / 4, sd = Math.sqrt(R0.reduce((a, b) => a + (b - mu) ** 2, 0) / 3), A0 = R0.map((r) => (r - mu) / sd), colw = 600;
  // 1 copy: the words of the engine's answer become likely
  const words = ['left', 'shelf', '0.60', '1.95', 'ridge', 'sleep'], b0 = 372; fade(x, P(t, 0.8, 1.4), () => { words.forEach((s, i) => { const learn = P((t - 1.4) % 7, 0.3 + i * 0.3, 2.4 + i * 0.3), v = mix(0.12 + 0.06 * ((i * 7) % 4), 0.97 - 0.02 * ((i * 5) % 4), learn), px = 34 + i * 82; x.fillStyle = C.b; x.strokeStyle = C.ink; x.lineWidth = 3; x.beginPath(); x.rect(px, b0 - v * 120, 58, v * 120); x.fill(); x.stroke(); txt(x, s, px + 29, b0 + 20, 18, C.ink, 'center'); }); trace(x, [[24, b0], [522, b0]], 1, C.ink, 4); });
  // 2 compare: four real proposals for one roof against their mean
  const q0 = 340, c2 = colw; fade(x, P(t, 2.2, 2.8), () => { R0.forEach((r, i) => { const u = P(t, 2.4 + i * 0.25, 3.2 + i * 0.25), px = c2 + 40 + i * 120, good = A0[i] > 0; x.fillStyle = good ? C.b : C.m; x.strokeStyle = C.ink; x.lineWidth = 3; x.beginPath(); x.rect(px, q0 - Math.max(4, r * 112 * u), 70, Math.max(4, r * 112 * u)); x.fill(); x.stroke(); txt(x, r.toFixed(2), px + 35, q0 + 20, 22, C.ink, 'center'); fade(x, P(t, 4 + i * 0.15, 4.5 + i * 0.15), () => txt(x, `${good ? '+' : '−'}${Math.abs(A0[i]).toFixed(1)}`, px + 35, q0 + 50, 26, good ? C.b : C.m, 'center')); }); trace(x, [[c2 + 24, q0], [c2 + 520, q0]], 1, C.ink, 4); trace(x, [[c2 + 24, q0 - mu * 112], [c2 + 520, q0 - mu * 112]], P(t, 3.4, 4.2), C.o, 6, [14, 10]); });
  // 3 push: the better ones get likelier
  const c3 = colw * 2, k3 = P((t - 4.6) % 6, 0.6, 3.6); fade(x, P(t, 4.4, 5), () => { const e = A0.map((a) => Math.exp(a * 1.1 * k3)), all = e.reduce((a, b) => a + b, 0); e.forEach((v, i) => { const p = (v / all) * 1.75, px = c3 + 40 + i * 120, good = A0[i] > 0; x.fillStyle = good ? C.b : C.m; x.strokeStyle = C.ink; x.lineWidth = 3; x.beginPath(); x.rect(px, b0 - p * 190, 70, p * 190); x.fill(); x.stroke(); txt(x, good ? '▲' : '▼', px + 35, b0 + 20, 22, good ? C.b : C.m, 'center'); }); trace(x, [[c3 + 24, b0], [c3 + 520, b0]], 1, C.ink, 4); });
  // 4 the judge: zero, or the mean of five parts
  const y4 = 712, parts = ['storage', 'mezzanine', 'wishes', 'Neufert', 'low zone'], lit = t - 6.4; fade(x, P(t, 6.2, 6.8), () => parts.forEach((s, i) => { const u = P(lit, 0.4 + i * 0.35, 1.1 + i * 0.35), px = 90 + i * 158; x.lineWidth = 15; x.lineCap = 'butt'; x.strokeStyle = C.line; x.beginPath(); x.arc(px, y4, 36, 0, 7); x.stroke(); x.strokeStyle = [C.b, C.o, C.b, C.m, C.b][i]; x.beginPath(); x.arc(px, y4, 36, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * u * 0.9999); x.stroke(); txt(x, s, px, y4 + 64, 21, C.ink, 'center'); }));
  // 5 the sum of the rooms against the floor
  const c5 = 985, y5 = 722, u5 = P(t, 8.4, 10), wob = t > 10 ? 0.12 * Math.sin((t - 10) * 1.3) : 0; fade(x, P(t, 8, 8.6), () => { const L = 520, parts5 = [0.3, 0.22, 0.2, 0.12, 0.1], cols = ['#c9d8ee', '#f4d9bf', '#b7c9e6', '#efc7c4', '#e6e8ec']; let a = 0; x.fillStyle = C.lb + '88'; x.fillRect(c5 + L * 0.75, y5 - 58, L * 0.5, 116); for (const e of [0.75, 1.25]) trace(x, [[c5 + L * e, y5 - 58], [c5 + L * e, y5 + 58]], 1, C.b, 4, [10, 8]); parts5.forEach((p, i) => { const v = p * L * u5 * (1 + wob); boxed(x, c5 + a, y5 - 34, v, 68, cols[i], 3); a += v; }); trace(x, [[c5 + L, y5 - 66], [c5 + L, y5 + 66]], 1, C.ink, 5); txt(x, 'floor', c5 + L, y5 + 86, 20, C.ink, 'center'); txt(x, '−25 %', c5 + L * 0.75, y5 + 86, 20, C.b, 'center'); txt(x, '+25 %', c5 + L * 1.25, y5 + 86, 20, C.b, 'center'); });
}

// ---------------------------------------------------------------- a7 the training as an encoder and a decoder
function a7(x, t, w, h) {
  const TL = 24, u = t < TL ? t : TL + ((t - TL) % 8), cy = 250, s = 25, look = [1, 0, 3, 2].map((i) => Q.proposals[i]); // too tall, no way up, too low, right: the typical mistakes of the training data, then the engine's answer
  const score = (k) => (k <= 0 ? 0 : k), ph = t < 4 ? 0 : t < 13 ? 1 : 2; // 0 forward, 1 copy, 2 reward
  // the roof and the wish go in
  const rw = R.width * s, rx = 6, ry = cy + 78; fade(x, P(t, 0.1, 0.7), () => { section(x, rx, ry, s, 1, 5); txt(x, 'roof + wish', rx + rw / 2, ry + 32, 25, C.ink, 'center'); txt(x, '“sleep up there,', rx + rw / 2, ry + 64, 19, C.mute, 'center', 700); txt(x, '10 m³ storage”', rx + rw / 2, ry + 88, 19, C.mute, 'center', 700); });
  const trap = (x0, x1, a, b, fill, name, e) => { if (e <= 0) return; x.globalAlpha = cl(e * 2); poly(x, [[x0, cy - a * bounce(e)], [x1, cy - b * bounce(e)], [x1, cy + b * bounce(e)], [x0, cy + a * bounce(e)]], fill, C.ink, 6); x.globalAlpha = 1; fade(x, e, () => txt(x, name, (x0 + x1) / 2, cy, 34, '#fff', 'center')); };
  trap(272, 520, 170, 72, C.b, 'encoder', P(t, 0.8, 1.5)); trap(752, 1000, 72, 170, C.o, 'decoder', P(t, 2.4, 3.1));
  // the code in the middle: 34 rows of numbers
  const gx = 566, gw = 140, rows = 17, cols = 8; fade(x, P(t, 1.6, 2.3), () => { for (let a = 0; a < rows; a++) for (let b = 0; b < cols; b++) { const v = 0.5 + 0.5 * Math.sin(a * 2.1 + b * 3.7 + Math.floor(t * 2.2) * 1.7); x.fillStyle = v > 0.66 ? C.ink : v > 0.33 ? '#9aa3b2' : '#e3e5ea'; x.fillRect(gx + b * (gw / cols), cy - 70 + a * 8.3, gw / cols - 3, 6); } txt(x, '34 x 256', gx + gw / 2, cy + 98, 24, C.ink, 'center'); txt(x, 'numbers', gx + gw / 2, cy + 124, 20, C.mute, 'center', 700); });
  // the pulse through it
  const beat = (t * 0.42) % 1, way = [[rx + rw + 4, cy], [272, cy], [520, cy], [752, cy], [1000, cy], [1070, cy]]; if (t > 3) { const p = along(way, beat); dot(x, p[0], p[1], 13, '#fff', 5); }
  for (const [a, b, e] of [[rx + rw + 8, 264, 0.7], [524, 560, 1.6], [712, 746, 2.3], [1006, 1062, 3]]) trace(x, [[a, cy], [b, cy]], P(t, e, e + 0.4), C.ink, 6);
  // what comes out, better with time
  const k = t < 4 ? 0 : t < 7 ? 1 : t < 11 ? 2 : 3, pr = look[k], M = pr.proposal.mezzanine, ox = 1082, o2 = 40, oy = cy + 120, good = k === 3; fade(x, P(t, 3, 3.6), () => {
    x.save(); boxed(x, ox, cy - 180, 372, 350, '#fff', good ? 8 : 5, good ? C.b : C.m); const px = ox + (372 - R.width * o2) / 2; section(x, px, oy, o2, 1, 5);
    pr.proposal.storage.forEach((q) => { const tall = pr.mistake === 'too tall for the slope' && q.height >= 2; builtIn(x, px, oy, o2, q.side, 1, q.depth, tall ? 2.35 : q.height, tall ? C.m : good ? C.b : '#7f9fce', 2); });
    if (M) { poly(x, [[M.x0, M.deckHeight], [M.x1, M.deckHeight], [M.x1, M.deckHeight - 0.25], [M.x0, M.deckHeight - 0.25]].map(([a, b]) => [px + a * o2, oy - b * o2]), /low/.test(pr.mistake || '') ? C.m : C.o, C.ink, 2.5); if (M.access) trace(x, Array.from({ length: 13 }, (_, j) => [px + (M.x1 + 1.1 - Math.ceil(j / 2) * 0.18) * o2, oy - Math.floor(j / 2) * (M.deckHeight / 6) * o2]), 1, C.ink, 3); else txt(x, '?', px + (M.x1 + 0.75) * o2, oy - 0.9 * o2, 48, C.m, 'center'); }
    txt(x, good ? 'fits' : { 'no way up': 'no way up', 'too tall for the slope': 'through the roof', 'deck too low to walk under': 'you hit your head' }[pr.mistake], ox + 186, cy + 148, 25, good ? C.b : C.m, 'center'); x.restore();
    txt(x, 'storage + mezzanine', ox + 186, cy - 206, 25, C.ink, 'center'); });
  // the engine measures, the result goes back
  const jx = 1600, jy = cy, j0 = P(t, 3.6, 4.2); if (j0 > 0) { trace(x, [[1458, cy], [1530, cy]], j0, C.ink, 6); dot(x, jx, jy, 64 * bounce(j0), ph === 2 ? C.m : C.ink, 6); gauge(x, jx, jy + 12, 34, good ? 0.9 + 0.04 * Math.sin(t * 6) : 0.3 + 0.1 * Math.sin(t * 5)); txt(x, 'the engine', jx, jy + 96, 25, C.ink, 'center'); txt(x, ph === 2 ? 'rewards' : 'shows how', jx, jy + 126, 21, C.mute, 'center', 700); }
  const back = [[jx, jy + 146], [jx, cy + 222], [396, cy + 222], [396, cy + 150]], bk = P(t, 4.2, 5.4); if (bk > 0) { trace(x, back, bk, ph === 2 ? C.m : C.b, 8); if (bk > 0.98) { poly(x, [[396, cy + 134], [380, cy + 162], [412, cy + 162]], ph === 2 ? C.m : C.b, null); for (let q = 0; q < 4; q++) dot(x, ...along(back, (t * 0.3 + q / 4) % 1), 11, ph === 2 ? C.m : C.b, 3); } }
  if (t > 5) { x.fillStyle = '#fff'; x.fillRect(620, cy + 198, 560, 48); fade(x, P(t, 5, 5.5), () => txt(x, ph === 2 ? '2  reward what measures well' : '1  copy the engine’s answer', 900, cy + 222, 29, ph === 2 ? C.m : C.b, 'center')); }
  // the real curves underneath
  const X0 = 110, X1 = 1180, Y0 = h - 48, H = 210, lo = 88, hi = 98, half = 0.52, py = (v) => Y0 - ((v - lo) / (hi - lo)) * H, c1 = K.sft.map(([e, v]) => [X0 + (e / 20) * (X1 - X0) * half, py(v)]), c2 = K.rl.map(([e, v]) => [X0 + (X1 - X0) * (half + (e / 600) * (1 - half)), py(v)]), p1 = P(t, 5, 12.5), p2 = P(t, 13, 20);
  fade(x, P(t, 4.4, 5), () => { for (const v of [90, 94, 98]) { trace(x, [[X0, py(v)], [X1, py(v)]], 1, C.line, 2.5); txt(x, `${v}%`, X0 - 14, py(v), 21, C.mute, 'right', 700); } txt(x, 'proposals that pass every check', X0, Y0 - H - 28, 25); txt(x, '20 rounds of copying', X0 + (X1 - X0) * half * 0.5, Y0 + 28, 21, C.b, 'center'); txt(x, '600 steps of reward', X0 + (X1 - X0) * (half + 0.24), Y0 + 28, 21, C.m, 'center'); trace(x, [[X0 + (X1 - X0) * half, Y0], [X0 + (X1 - X0) * half, Y0 - H]], 1, C.line, 4, [8, 10]); });
  trace(x, c1, p1, C.b, 8); trace(x, c2, p2, C.m, 8); if (p1 > 0 && p1 < 1) dot(x, ...along(c1, p1), 12, '#fff', 5); if (p2 > 0 && p2 < 1) dot(x, ...along(c2, p2), 12, '#fff', 5);
  const bx = 1270; fade(x, P(t, 12, 12.8), () => { txt(x, `${K.test[0]} %`, bx, Y0 - 168, 52, C.b); txt(x, 'after copying', bx, Y0 - 124, 22, C.mute, 'left', 700); }); fade(x, P(t, 19.6, 20.4), () => { txt(x, `${K.test[1]} %`, bx, Y0 - 62, 66, C.m); txt(x, `after the reward, ${en(K.testRoofs)} new roofs`, bx, Y0 - 10, 22, C.mute, 'left', 700); });
}

// ---------------------------------------------------------------- a9 three plots that show where the model fails
function a9(x, t, w, h) {
  const W = 500, y0 = 575, H = 485, px = [58, 658, 1240], blink = 0.6 + 0.4 * Math.sin(t * 5), axis = (i, u, name, right) => { trace(x, [[px[i], y0 - H], [px[i], y0], [px[i] + W, y0]], u, C.ink, 5); fade(x, u, () => { txt(x, name, px[i] - 40, 34, 28); txt(x, right, px[i] + W, y0 + 62, 20, C.mute, 'right', 700); }); };
  // 1 the distribution: what it was trained on, what is really there
  const X1 = (v) => px[0] + ((v - 10) / 60) * W, Y1 = (v) => y0 - (v / 6) * H, a = P(t, 0.2, 0.9); axis(0, a, '1  the distribution', 'roof pitch');
  const zone = P(t, 3.4, 4); if (zone > 0) { x.globalAlpha = 0.5 * zone; x.fillStyle = C.lm; x.fillRect(X1(10), y0 - H, X1(E.range[0]) - X1(10), H); x.fillRect(X1(E.range[1] + 1), y0 - H, X1(70) - X1(E.range[1] + 1), H); x.globalAlpha = 1; }
  E.real.forEach(([v, d], i) => { const u = P(t, 0.8 + i * 0.07, 1.4 + i * 0.07); if (u > 0) { x.fillStyle = C.lo; x.strokeStyle = C.o; x.lineWidth = 4; x.beginPath(); x.rect(X1(v), Y1(d * bounce(u)), X1(v + 5) - X1(v), y0 - Y1(d * bounce(u))); x.fill(); x.stroke(); } });
  E.trained.forEach(([v, d], i) => { const u = P(t, 2 + i * 0.035, 2.5 + i * 0.035), hot = v === E.range[0] && t > 3.6; if (u > 0) { x.globalAlpha = hot ? 1 : 0.82; x.fillStyle = hot ? C.m : C.b; const z = d * bounce(u) * (hot ? 1 : 1); x.fillRect(X1(v) + 1, Y1(z), X1(v + 1) - X1(v) - 2, y0 - Y1(z)); x.globalAlpha = 1; } });
  trace(x, [[px[0], y0], [px[0] + W, y0]], a, C.ink, 5); fade(x, a, () => [10, 30, 50, 70].forEach((v) => txt(x, `${v}°`, X1(v), y0 + 28, 21, C.mute, 'center', 700)));
  fade(x, P(t, 1.2, 1.8), () => txt(x, 'real roofs', X1(28), y0 - H + 22, 23, C.o)); fade(x, P(t, 2.2, 2.8), () => txt(x, 'training', X1(28), y0 - H + 54, 23, C.b));
  fade(x, zone, () => [17, 62.5].forEach((v) => { txt(x, 'never', X1(v), y0 - 230, 22, C.m, 'center'); txt(x, 'seen', X1(v), y0 - 202, 22, C.m, 'center'); }));
  // 2 the regression: the engine's cubic metres against the model's
  const top = 14, X2 = (v) => px[1] + (v / top) * W, Y2 = (v) => y0 - (cl(v, 0, top) / top) * H, b = P(t, 4.4, 5.1); axis(1, b, '2  the regression', 'storage, engine (m³)'); fade(x, b, () => { [0, 5, 10].forEach((v) => { txt(x, `${v}`, X2(v), y0 + 28, 21, C.mute, 'center', 700); if (v) txt(x, `${v}`, px[1] - 12, Y2(v), 21, C.mute, 'right', 700); }); txt(x, 'model (m³)', px[1] + 14, y0 - H + 22, 20, C.mute, 'left', 700); });
  const band = P(t, 7.6, 8.2); if (band > 0) { x.globalAlpha = 0.5 * band; poly(x, [[X2(0), Y2(1)], [X2(0), Y2(0)], [X2(1), Y2(0)], [X2(top), Y2(top - 1)], [X2(top), Y2(top)], [X2(top - 1), Y2(top)]], C.lb, null); x.globalAlpha = 1; }
  const go = P(t, 5, 7) * (top + 1); for (const bad of [false, true]) E.points.forEach(([p, q, ok]) => { if (!ok !== bad || p > go || p > top) return; const far = Math.abs(p - q) > 1; x.beginPath(); x.arc(X2(p), Y2(q), bad ? 6 : 3.6, 0, 7); x.globalAlpha = bad ? (band > 0 && far ? 0.55 + 0.45 * blink : 0.85) : 0.45; x.fillStyle = bad ? C.m : C.b; x.fill(); x.globalAlpha = 1; });
  trace(x, [[X2(0), Y2(0)], [X2(top), Y2(top)]], P(t, 5.2, 6.8), C.ink, 4); fade(x, P(t, 6.8, 7.3), () => { txt(x, `R² ${E.rSquared}`, px[1] + W - 6, y0 - 30, 32, C.b, 'right'); txt(x, 'red: every wrong one', px[1] + 14, y0 - H + 54, 19, C.m); txt(x, 'blue: 1 in 13 of the right', px[1] + 14, y0 - H + 80, 19, C.b); });
  // 3 the errors by the height of the ridge
  const R3 = E.ridge, bw = W / R3.length, Y3 = (v) => y0 - (v / 10) * H, d = P(t, 9, 9.7); axis(2, d, '3  the errors', 'height of the ridge (m)'); fade(x, d, () => txt(x, 'wrong answers', px[2] + W, y0 - H + 22, 20, C.mute, 'right', 700));
  R3.forEach((q, i) => { const u = P(t, 9.6 + i * 0.16, 10.2 + i * 0.16); if (u <= 0) return; const z = q.fail * bounce(u), hot = i === 0 && t > 11; x.globalAlpha = hot ? 0.7 + 0.3 * blink : 1; x.fillStyle = i < 2 ? C.m : i < 4 ? C.o : C.b; x.strokeStyle = C.ink; x.lineWidth = 3.5; x.beginPath(); x.rect(px[2] + i * bw + 6, Y3(z), bw - 12, y0 - Y3(z)); x.fill(); x.stroke(); x.globalAlpha = 1; txt(x, `${q.fail.toFixed(1)}%`, px[2] + (i + 0.5) * bw, Y3(z) - 20, 21, C.ink, 'center'); txt(x, i === 0 ? '<2.6' : i === R3.length - 1 ? '>5' : `${q.from}`, px[2] + (i + 0.5) * bw, y0 + 28, 20, C.mute, 'center', 700); });
  // what each one found
  const say = (i, t0, big, color, one, two) => fade(x, P(t, t0, t0 + 0.6), () => { txt(x, big, px[i] - 40, y0 + 124, 58, color); txt(x, one, px[i] - 40, y0 + 176, 23); txt(x, two, px[i] - 40, y0 + 208, 23); });
  const spike = E.trained.find(([v]) => v === E.range[0])[1];
  say(0, 3.8, `${spike.toFixed(1)} %`, C.m, `of the training sits at ${E.range[0]}°:`, 'our sampler cuts the flat roofs off'); say(1, 8, `${E.offLineWrong} of ${E.offLine}`, C.m, 'outliers are really wrong,', `but ${E.onLine} errors sit on the line`); say(2, 11.4, `${Math.round(R3[0].fail / R3.at(-1).fail)} x`, C.m, 'more errors under a low ridge:', 'that is what to train next');
}

// ---------------------------------------------------------------- a8 the recorded app
function a8(x, t) { const v = document.querySelector('#a8 video'); if (v && v.paused && t < 1 && !v.dataset.on) { v.dataset.on = '1'; v.currentTime = 0; v.play().catch(() => {}); } }
const rest = () => document.querySelectorAll('video').forEach((v) => { v.pause(); delete v.dataset.on; });
{ const g = go; go = function (n) { const was = cur; g(n); if (cur !== was) rest(); }; document.addEventListener('keydown', (e) => { if (/^a$/i.test(e.key) && !e.ctrlKey && !e.metaKey) rest(); }); document.querySelectorAll('video').forEach((v) => { v.addEventListener('click', (e) => e.stopPropagation()); v.addEventListener('pointerenter', () => (v.controls = true)); v.addEventListener('pointerleave', () => (v.controls = false)); }); } // the controls only under the mouse: they would cover the captions
