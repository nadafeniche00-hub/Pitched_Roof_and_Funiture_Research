/* The moving pictures of pitchwise-creative.html: one canvas per slide, drawn from the app's own data (D). Time starts when the slide opens; SC.at(t) freezes it for checking, A plays it again. */
const C = { ink: '#14161c', b: '#3f6fb5', o: '#dd8a4b', m: '#c4504b', mute: '#5d626b', line: '#d5d9e0', lb: '#c9d8ee', lo: '#f4d9bf', lm: '#efc7c4', paper: '#ffffff' };
const ROOM = { bedroom: '#c9d8ee', child: '#dfe8f5', study: '#b7c9e6', living: '#f4d9bf', kitchen: '#f8e6d3', bath: '#efc7c4', wc: '#f5dad8', storage: '#e6e8ec', hall: '#f0f1f4' };
const NAME = { bedroom: 'bedroom', child: 'child', study: 'study', living: 'living', kitchen: 'kitchen', bath: 'bath', wc: 'wc', storage: 'store', hall: 'hall' };
const cl = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, u) => a + (b - a) * u;
const P = (t, a, b) => { const u = cl((t - a) / (b - a)); return u * u * (3 - 2 * u); }; // smooth 0 to 1 between two moments
const bounce = (u) => { u = cl(u); return 1 + 2.4 * Math.pow(u - 1, 3) + 1.4 * Math.pow(u - 1, 2); };
const FONT = (px, w = 800) => `${w} ${px}px 'JetBrains Mono', Consolas, monospace`;
function txt(x, s, px, py, size, color = C.ink, align = 'left', weight = 800) { x.font = FONT(size, weight); x.fillStyle = color; x.textAlign = align; x.textBaseline = 'middle'; x.fillText(s, px, py); }
function poly(x, pts, fill, stroke = C.ink, w = 2.5) { x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath(); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.strokeStyle = stroke; x.lineWidth = w; x.lineJoin = 'round'; x.stroke(); } }
/** A line that draws itself: u from 0 to 1. */
function trace(x, pts, u, color = C.ink, w = 6, dash = []) {
  const len = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])), all = len.reduce((a, b) => a + b, 0); let left = all * cl(u);
  if (left <= 0) return; x.beginPath(); x.moveTo(...pts[0]);
  for (let i = 0; i < len.length && left > 0; i++) { const k = Math.min(1, left / len[i]); x.lineTo(mix(pts[i][0], pts[i + 1][0], k), mix(pts[i][1], pts[i + 1][1], k)); left -= len[i]; }
  x.strokeStyle = color; x.lineWidth = w; x.lineCap = 'round'; x.lineJoin = 'round'; x.setLineDash(dash); x.stroke(); x.setLineDash([]);
}
function tag(x, s, px, py, color, size = 24, u = 1) {
  if (u <= 0) return; x.save(); x.globalAlpha = cl(u * 1.5); x.translate(px, py); x.scale(bounce(u), bounce(u)); x.font = FONT(size); const w = x.measureText(s).width + size * 1.1, h = size * 1.7;
  x.fillStyle = color; x.strokeStyle = C.ink; x.lineWidth = 3.5; x.beginPath(); x.rect(-w / 2, -h / 2, w, h); x.fill(); x.stroke(); txt(x, s, 0, 1, size, '#fff', 'center'); x.restore();
}
/** A person as a pictogram: feet at (px, py), H pixels tall. pose: 'walk' (phase moves the legs), 'lie'. */
function person(x, px, py, H, phase = 0, color = C.ink, pose = 'walk', dir = 1) {
  x.save(); x.translate(px, py); if (pose === 'lie') x.rotate(-Math.PI / 2 * dir); x.strokeStyle = x.fillStyle = color; x.lineCap = 'round'; x.lineJoin = 'round';
  const s = pose === 'lie' ? 0 : Math.sin(phase) * 0.14;
  x.lineWidth = H * 0.085; x.beginPath(); x.moveTo(0, -H * 0.5); x.lineTo(H * s, 0); x.moveTo(0, -H * 0.5); x.lineTo(-H * s, 0); x.stroke();
  x.lineWidth = H * 0.15; x.beginPath(); x.moveTo(0, -H * 0.52); x.lineTo(0, -H * 0.74); x.stroke();
  x.lineWidth = H * 0.06; x.beginPath(); x.moveTo(0, -H * 0.77); x.lineTo(-H * s * 1.1, -H * 0.5); x.moveTo(0, -H * 0.77); x.lineTo(H * s * 1.1, -H * 0.5); x.stroke();
  x.beginPath(); x.arc(0, -H * 0.92, H * 0.08, 0, 7); x.fill(); x.restore();
}

// ---------------------------------------------------------------- 1 title: what the slope takes away, and what can be done with it
const R = D.roof, TAN = Math.tan((R.pitch * Math.PI) / 180), HH = (px) => Math.min(R.top, R.knee + TAN * Math.min(px, R.width - px)), OUT = 0.365;
function section(x, ox, oy, s, u = 1, w = 8) {
  const top = HH(R.width / 2), flat = (R.top - R.knee) / TAN, pts = flat < R.width / 2 && R.top < R.knee + TAN * R.width / 2 ? [[0, 0], [0, R.knee], [flat, R.top], [R.width - flat, R.top], [R.width, R.knee], [R.width, 0]] : [[0, 0], [0, R.knee], [R.width / 2, top], [R.width, R.knee], [R.width, 0]];
  x.save(); x.globalAlpha *= cl(u * 2 - 1); for (const m of [0, 1]) poly(x, [[0, 0], [0, R.knee], [OUT, HH(OUT)], [OUT, 0]].map(([a, b]) => [ox + (m ? R.width - a : a) * s, oy - b * s]), '#b9bec7', null); x.restore(); // the outer walls
  trace(x, pts.map(([a, b]) => [ox + a * s, oy - b * s]), u, C.ink, w);
  trace(x, [[ox - 0.3 * s, oy], [ox + (R.width + 0.3) * s, oy]], u * 1.6, C.ink, w);
}
/** A built-in under the slope, seen from the gable. `at` 0 = in the middle of the room, 1 = in place. */
function builtIn(x, ox, oy, s, side, at, depth = 0.6, height = 1.95, fill = C.b, line = 4) {
  const b = HH(OUT) - 0.06, pts = [[0, 0], [0, Math.min(height, b)], [Math.min(depth, (height - b) / TAN + 0.02), height], [depth, height], [depth, 0]], go = (1 - at) * 2.4;
  const q = pts.map(([a, z]) => [ox + (side === 'left' ? OUT + a + go : R.width - OUT - a - go) * s, oy - z * s]);
  poly(x, q, fill, C.ink, line);
  for (const z of [0.5, 1.0, 1.5]) { const in0 = z > b ? (z - b) / TAN : 0; trace(x, [[side === 'left' ? ox + (OUT + in0 + go) * s : ox + (R.width - OUT - in0 - go) * s, oy - z * s], [q[3][0], oy - z * s]], 1, '#fff', line * 0.75); }
}
function s1(x, t, w, h) {
  const s = 118, ox = (w - R.width * s) / 2, oy = h - 70, low = (2 - R.knee) / TAN, hit = (1.72 - R.knee) / TAN + 0.12;
  // the zones under 2 m
  const z = P(t, 3.2, 3.8) * (1 - 0.75 * P(t, 5.6, 6.4));
  if (z > 0) for (const side of [0, 1]) {
    const e = [[0, 0], [0, R.knee], [low, 2], [low, 0]].map(([a, b]) => [ox + (side ? R.width - a : a) * s, oy - b * s]);
    x.globalAlpha = z * (0.75 + 0.25 * Math.sin(t * 6)); poly(x, e, C.lm, C.m, 3); x.globalAlpha = 1;
  }
  section(x, ox, oy, s, P(t, 0.1, 1.5), 9);
  if (t > 3.4 && t < 6) { x.globalAlpha = P(t, 3.4, 3.9) * (1 - P(t, 5.4, 6)); txt(x, 'too low to stand', ox + R.width * s / 2, oy - 250, 34, C.m, 'center'); x.globalAlpha = 1; }
  // built-ins slide into the zones, the deck rises
  const a = P(t, 5.2, 6.2), b = P(t, 5.7, 6.7); if (t > 5.2) builtIn(x, ox, oy, s, 'left', bounce(a)); if (t > 5.7) builtIn(x, ox, oy, s, 'right', bounce(b));
  const M = D.mezzanine, up = P(t, 7.2, 8.6), dz = M.deckHeight * bounce(up);
  if (t > 7.2) {
    x.globalAlpha = P(t, 7.2, 7.6); poly(x, [[M.x0, dz], [M.x1, dz], [M.x1, dz - 0.2], [M.x0, dz - 0.2]].map(([p, q]) => [ox + p * s, oy - q * s]), C.o, C.ink, 4); x.globalAlpha = 1;
    const lad = P(t, 8.4, 9.2); trace(x, Array.from({ length: 23 }, (_, i) => [ox + (M.x1 + 1.15 - Math.ceil(i / 2) * 0.1) * s, oy - Math.floor(i / 2) * 0.2 * s]), lad, C.ink, 5);
    const r = P(t, 8.6, 9.3); trace(x, [[ox + M.x0 * s, oy - (dz + 0.9 * r) * s], [ox + M.x0 * s, oy - dz * s]], r, C.ink, 4);
    if (t > 9) { x.globalAlpha = P(t, 9, 9.6); poly(x, [[M.x0 + 0.1, dz + 0.2], [M.x1 - 0.1, dz + 0.2], [M.x1 - 0.1, dz], [M.x0 + 0.1, dz]].map(([p, q]) => [ox + p * s, oy - q * s]), '#fff', C.ink, 3); person(x, ox + (M.x0 + 0.2) * s, oy - (dz + 0.33) * s, 1.62 * s, 0, C.ink, 'lie', -1); x.globalAlpha = 1; }
  }
  // the person walks to the slope, bumps the head, later walks under the deck
  let px, ph = t * 7, walk = true;
  if (t < 3.2) { px = mix(R.width / 2, hit, P(t, 1.5, 3.2)); walk = t > 1.5; } else if (t < 5) { px = hit; walk = false; } else { const q = t - 5; px = hit + (R.width - 3.5 - hit) * (0.5 - 0.5 * Math.cos(q * 0.55)); px = Math.max(OUT + 1.0, px); }
  if (t > 0.9) { x.globalAlpha = P(t, 0.9, 1.4); person(x, ox + px * s, oy, 1.72 * s, walk ? ph : 0.6); x.globalAlpha = 1; }
  if (t > 3.1 && t < 4.6) for (let i = 0; i < 5; i++) { const an = -2.6 + i * 0.5, r0 = 26 + 20 * P(t, 3.1, 3.5), hx = ox + px * s, hy = oy - 1.72 * s; x.globalAlpha = 1 - P(t, 3.7, 4.6); trace(x, [[hx + Math.cos(an) * r0, hy + Math.sin(an) * r0], [hx + Math.cos(an) * (r0 + 22), hy + Math.sin(an) * (r0 + 22)]], 1, C.m, 6); x.globalAlpha = 1; }
  tag(x, 'store', ox + 0.67 * s, oy - 2.5 * s - 10, C.b, 25, P(t, 6.6, 7.1)); tag(x, 'store', ox + (R.width - 0.67) * s, oy - 2.5 * s - 10, C.b, 25, P(t, 7, 7.5)); tag(x, 'sleep', ox + (R.width / 2) * s, oy - 3.35 * s, C.o, 25, P(t, 9.4, 9.9));
}

// ---------------------------------------------------------------- 2 creative solutions: the real plan in 3D
const TALL = { bed_double: 0.5, bed_single: 0.5, desk: 0.74, wardrobe: 2, chest: 0.9, shelf: 1.8, toilet: 0.42, basin: 0.85, shower: 0.12, sofa: 0.7, armchair: 0.7 };
function s2(x, t, w, h) {
  const S = D.scene, s = 77, yaw = -0.72 + 0.42 * Math.sin(t * 0.16), el = 0.56, co = Math.cos(yaw), si = Math.sin(yaw), se = Math.sin(el), ce = Math.cos(el), cx = w / 2 - 10, cy = h * 0.635;
  const at = (a, b, c = 0) => { const p = a - S.w / 2, q = b - S.d / 2; return [cx + s * (p * co - q * si), cy + s * ((p * si + q * co) * se - c * ce)]; }, depth = (a, b) => (a - S.w / 2) * si + (b - S.d / 2) * co, sees = (nx, ny) => nx * si + ny * co > 0;
  const face = (pts, fill, alpha = 1, stroke = C.ink, lw = 2.2) => { x.globalAlpha = alpha; poly(x, pts.map((p) => at(...p)), fill, stroke, lw); x.globalAlpha = 1; };
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); return `rgb(${[16, 8, 0].map((b) => Math.round(((n >> b) & 255) * k)).join(',')})`; };
  const box = ([x0, y0, x1, y1], z0, z1, fill, alpha = 1) => {
    if (sees(1, 0)) face([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], shade(fill, 0.88), alpha); else face([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], shade(fill, 0.88), alpha);
    if (sees(0, 1)) face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], shade(fill, 0.78), alpha); else face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], shade(fill, 0.78), alpha);
    face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], fill, alpha);
  };
  // floor, rooms, names
  const f = P(t, 0.1, 1); face([[0, 0], [S.w, 0], [S.w, S.d], [0, S.d]], '#fff', f, C.ink, 5);
  S.rooms.forEach((r, i) => { const u = P(t, 0.5 + i * 0.16, 1 + i * 0.16), [a, b, c, d] = r.rect, mx = (a + c) / 2, my = (b + d) / 2, k = 0.5 + 0.5 * u; if (u > 0) face([[mx + (a - mx) * k, my + (b - my) * k], [mx + (c - mx) * k, my + (b - my) * k], [mx + (c - mx) * k, my + (d - my) * k], [mx + (a - mx) * k, my + (d - my) * k]], ROOM[r.type], u, C.ink, 3.5); });
  // the far roof lines behind everything
  const roof = P(t, 11.2, 13), top = HH(S.w / 2), near = sees(1, 0), rl = (pts, u = roof, lw = 3.5, col = C.ink) => trace(x, pts.map((p) => at(...p)), u, col, lw);
  const slope = (right) => (right ? [[S.w, 0, R.knee], [S.w, S.d, R.knee], [S.w / 2, S.d, top], [S.w / 2, 0, top]] : [[0, 0, R.knee], [0, S.d, R.knee], [S.w / 2, S.d, top], [S.w / 2, 0, top]]);
  if (roof > 0) face(slope(!near), '#e2e6ee', 0.5 * roof, null);
  // things that stand on the floor, far ones first
  const things = [];
  S.items.forEach((it, i) => { const u = P(t, 1.9 + i * 0.1, 2.4 + i * 0.1); if (u > 0) things.push({ d: depth((it.rect[0] + it.rect[2]) / 2, (it.rect[1] + it.rect[3]) / 2), draw: () => box(it.rect, 0, TALL[it.type] * bounce(u), '#eef0f3', cl(u * 2)) }); });
  if (S.stair) things.push({ d: depth((S.stair[0] + S.stair[2]) / 2, (S.stair[1] + S.stair[3]) / 2), draw: () => { const n = 9, [a, b, c, d] = S.stair; for (let i = 0; i < n; i++) face([[a, mix(b, d, i / n)], [c, mix(b, d, i / n)], [c, mix(b, d, (i + 1) / n)], [a, mix(b, d, (i + 1) / n)]], '#d5d9e0', f, C.ink, 1.6); } });
  let m3 = 0; const tags = [];
  D.storage.forEach((q, i) => {
    const t0 = 4 + i * 1.15, u = P(t, t0, t0 + 0.9); if (u <= 0) return; m3 += q.m3 * P(t, t0 + 0.4, t0 + 1);
    const go = (1 - bounce(u)) * 3.2, left = q.side === 'left', a = left ? OUT - go : S.w - OUT - q.depth + go, z = Math.min(q.height, HH(OUT + q.depth)), zb = Math.min(q.height, HH(OUT) - 0.04), bk = left ? a : a + q.depth, fr = left ? a + q.depth : a, kn = left ? bk + (z - zb) / TAN : bk - (z - zb) / TAN;
    things.push({ d: depth(a + q.depth / 2, (q.y0 + q.y1) / 2) + (left === near ? -0.3 : 0.3), draw: () => {
      const A = cl(u * 1.6), end = (y) => [[bk, y, 0], [bk, y, zb], [kn, y, z], [fr, y, z], [fr, y, 0]];
      if (sees(left ? 1 : -1, 0)) { face([[fr, q.y0, 0], [fr, q.y1, 0], [fr, q.y1, z], [fr, q.y0, z]], C.b, A); const n = Math.max(1, Math.round((q.y1 - q.y0) / 0.7)); for (let k = 1; k < n; k++) { const y = mix(q.y0, q.y1, k / n); rl([[fr, y, 0.04], [fr, y, z - 0.04]], 1, 2, '#fff'); } } else face([[bk, q.y0, 0], [bk, q.y1, 0], [bk, q.y1, zb], [bk, q.y0, zb]], shade(C.b, 0.8), A);
      face([[bk, q.y0, zb], [bk, q.y1, zb], [kn, q.y1, z], [kn, q.y0, z]], shade(C.b, 1), A); face([[kn, q.y0, z], [kn, q.y1, z], [fr, q.y1, z], [fr, q.y0, z]], '#5d88c8', A); face(end(sees(0, 1) ? q.y1 : q.y0), shade(C.b, 0.75), A);
    } });
    tags.push(() => { const p = at(a + q.depth / 2, (q.y0 + q.y1) / 2, z + 0.55); tag(x, `${q.m3.toFixed(1)} m³`, p[0], p[1], C.b, 22, P(t, t0 + 0.8, t0 + 1.3) * (1 - P(t, 12.5, 13.5))); });
  });
  things.sort((p, q) => p.d - q.d).forEach((q) => q.draw());
  // the mezzanine comes down from the ridge, then its stair and guard rail
  const M = D.mezzanine, u = P(t, 8.8, 10), z1 = M.deckHeight + (1 - bounce(u)) * 2.6;
  if (u > 0) {
    const A = M.access, st = P(t, 9.9, 11), n = 10, seen = Math.round(n * st), fromDeck = A.y0 >= M.y1 - 0.1;
    const steps = () => { for (let i = 0; i < seen; i++) { const k = i / n, hi = M.deckHeight * (i + 1) / n, ya = fromDeck ? mix(A.y1, A.y0, k) : mix(A.y0, A.y1, k), yb = fromDeck ? mix(A.y1, A.y0, k + 1 / n) : mix(A.y0, A.y1, k + 1 / n); box([A.x0, Math.min(ya, yb), A.x1, Math.max(ya, yb)], hi - 0.07, hi, C.lo, 1); } };
    if (!sees(0, 1) === fromDeck) steps();
    box([M.x0, M.y0, M.x1, M.y1], z1 - 0.2, z1, C.o, cl(u * 1.5));
    const g = P(t, 10.4, 11.2), c4 = [[M.x0, M.y0], [M.x1, M.y0], [M.x1, M.y1], [M.x0, M.y1], [M.x0, M.y0]];
    if (g > 0) { c4.slice(1).forEach((p, i) => { for (let k = 0; k <= 4; k++) { const a = mix(c4[i][0], p[0], k / 4), b = mix(c4[i][1], p[1], k / 4); rl([[a, b, z1], [a, b, z1 + 0.9 * g]], 1, 2.2); } }); rl(c4.map(([a, b]) => [a, b, z1 + 0.9 * g]), 1, 3); }
    if (g > 0.5) { x.globalAlpha = P(t, 10.9, 11.5); box([M.x0 + 0.35, M.y0 + 0.4, M.x1 - 0.35, M.y0 + 2.4], z1, z1 + 0.22, '#ffffff', P(t, 10.9, 11.5)); x.globalAlpha = 1; }
    if (!sees(0, 1) !== fromDeck) steps();
  }
  // the roof closes
  if (roof > 0) { face(slope(near), '#b9c3d6', 0.13 * roof, null); rl([...slope(true), slope(true)[0]]); rl([...slope(false), slope(false)[0]]); for (const y of [0, S.d]) { rl([[0, y, 0], [0, y, R.knee]]); rl([[S.w, y, 0], [S.w, y, R.knee]]); } }
  tags.forEach((q) => q());
  set('#m3', m3.toFixed(1)); set('#mz', (D.mezzM2 * P(t, 9, 10)).toFixed(0));
}

// ---------------------------------------------------------------- 3 AI training: DINO learns to see
function symbol(x, it, at, s) {
  const [a, b, c, d] = it.rect, p = at(a, b), w = (c - a) * s, h = (d - b) * s, ty = it.type, tall = h >= w; x.fillStyle = /bed/.test(ty) ? '#cddceb' : /toilet|basin|shower/.test(ty) ? '#e2eef6' : /sofa|arm/.test(ty) ? '#d3e0d3' : '#e6d4b6'; x.strokeStyle = C.ink; x.lineWidth = 2; x.beginPath(); x.rect(p[0], p[1], w, h); x.fill(); x.stroke();
  const l = (...q) => { x.beginPath(); for (let i = 0; i < q.length; i += 4) { x.moveTo(p[0] + q[i] * w, p[1] + q[i + 1] * h); x.lineTo(p[0] + q[i + 2] * w, p[1] + q[i + 3] * h); } x.stroke(); };
  if (/bed/.test(ty)) { const n = ty === 'bed_double' ? 2 : 1, up = it.rot === 0 || it.rot === 3; x.fillStyle = '#fff'; for (let k = 0; k < n; k++) { const u = (k + 0.12) / n, v = 0.76 / n, e = up ? 0.04 : 0.8; x.beginPath(); tall ? x.rect(p[0] + u * w, p[1] + e * h, v * w, 0.16 * h) : x.rect(p[0] + e * w, p[1] + u * h, 0.16 * w, v * h); x.fill(); x.stroke(); } const e = up ? 0.32 : 0.68; tall ? l(0, e, 1, e) : l(e, 0, e, 1); } else if (ty === 'wardrobe' || ty === 'shower') l(0, 0, 1, 1, 0, 1, 1, 0); else if (ty === 'chest' || ty === 'shelf') l(0, 0, 1, 1); else if (ty === 'toilet' || ty === 'basin') { x.beginPath(); x.ellipse(p[0] + w * (tall ? 0.5 : 0.62), p[1] + h * (tall ? 0.62 : 0.5), w * 0.34, h * 0.34, 0, 0, 7); x.stroke(); } else if (ty === 'desk') { x.beginPath(); x.rect(p[0] + 0.3 * w, p[1] + 0.3 * h, 0.4 * w, 0.4 * h); x.stroke(); }
}
function plan2d(x, S, ox, oy, s) {
  const at = (a, b) => [ox + a * s, oy + b * s], rc = (a, b, c, d, fill) => { x.fillStyle = fill; x.fillRect(ox + a * s, oy + b * s, (c - a) * s, (d - b) * s); };
  S.rooms.forEach((r) => rc(...r.rect, ROOM[r.type] + '88'));
  S.storage.forEach(([a, b, c, d]) => { rc(a, b, c, d, '#e1cdaf'); x.save(); x.beginPath(); x.rect(ox + a * s, oy + b * s, (c - a) * s, (d - b) * s); x.clip(); x.strokeStyle = C.ink; x.lineWidth = 1.2; for (let y = b - 1; y < d; y += 0.22) { x.beginPath(); x.moveTo(ox + a * s, oy + y * s); x.lineTo(ox + c * s, oy + (y + 0.3) * s); x.stroke(); } x.restore(); x.strokeStyle = C.ink; x.lineWidth = 2; x.strokeRect(ox + a * s, oy + b * s, (c - a) * s, (d - b) * s); });
  if (S.stair) { const [a, b, c, d] = S.stair; x.strokeStyle = C.ink; x.lineWidth = 2; x.strokeRect(ox + a * s, oy + b * s, (c - a) * s, (d - b) * s); for (let i = 1; i < 9; i++) trace(x, [at(a, mix(b, d, i / 9)), at(c, mix(b, d, i / 9))], 1, C.ink, 2); }
  S.items.forEach((it) => symbol(x, it, at, s));
  S.rooms.forEach(({ rect: [a, b, c, d] }) => { x.strokeStyle = C.ink; x.lineWidth = 0.115 * s; x.lineJoin = 'miter'; x.strokeRect(ox + a * s, oy + b * s, (c - a) * s, (d - b) * s); });
  rc(0, 0, S.w, OUT, C.ink); rc(0, S.d - OUT, S.w, S.d, C.ink); rc(0, 0, OUT, S.d, C.ink); rc(S.w - OUT, 0, S.w, S.d, C.ink);
  S.doors.forEach((o) => { const [a, b] = o.mid, k = o.width / 2, q = o.swing; o.vertical ? rc(a - 0.08, b - k, a + 0.08, b + k, '#fff') : rc(a - k, b - 0.08, a + k, b + 0.08, '#fff'); const into = o.vertical ? (q[0] + q[2]) / 2 > a : (q[1] + q[3]) / 2 > b, e = o.hinge, hx = o.vertical ? a : q[e ? 2 : 0], hy = o.vertical ? q[e ? 3 : 1] : b, g = into ? 1 : -1, H = Math.PI / 2; x.strokeStyle = C.ink; x.lineWidth = 2.5; x.beginPath(); x.moveTo(...at(hx, hy)); o.vertical ? x.lineTo(...at(hx + g * o.width, hy)) : x.lineTo(...at(hx, hy + g * o.width)); x.stroke(); x.lineWidth = 1.5; x.beginPath(); const q0 = o.vertical ? (into ? (e ? 3 : 0) : e ? 2 : 1) : into ? (e ? 1 : 0) : e ? 2 : 3; x.arc(...at(hx, hy), o.width * s, q0 * H, (q0 + 1) * H); x.stroke(); });
  S.windows.forEach((o) => { const a = o.pos - o.width / 2, b = o.pos + o.width / 2, q = { N: [a, 0, b, OUT], S: [a, S.d - OUT, b, S.d], W: [0, a, OUT, b], E: [S.w - OUT, a, S.w, b] }[o.wall]; rc(...q, '#fff'); x.strokeStyle = C.ink; x.lineWidth = 2; x.strokeRect(ox + q[0] * s, oy + q[1] * s, (q[2] - q[0]) * s, (q[3] - q[1]) * s); trace(x, 'NS'.includes(o.wall) ? [at(a, (q[1] + q[3]) / 2), at(b, (q[1] + q[3]) / 2)] : [at((q[0] + q[2]) / 2, a), at((q[0] + q[2]) / 2, b)], 1, '#6eaadc', 3); });
  S.roofWindows.forEach((q) => { x.strokeStyle = C.b; x.lineWidth = 3; x.strokeRect(ox + q[0] * s, oy + q[1] * s, (q[2] - q[0]) * s, (q[3] - q[1]) * s); trace(x, [at(q[0], q[1]), at(q[2], q[3])], 1, C.b, 2); trace(x, [at(q[2], q[1]), at(q[0], q[3])], 1, C.b, 2); });
}
function eye(x, px, py, r, open, color, t = 0) {
  const bl = (t % 3.7) > 3.5 ? 0.15 : 1; open *= bl; x.save(); x.translate(px, py); x.lineWidth = r * 0.13; x.strokeStyle = C.ink; x.fillStyle = '#fff'; const lid = () => { x.beginPath(); x.moveTo(-r, 0); x.quadraticCurveTo(0, -r * 1.5 * open, r, 0); x.quadraticCurveTo(0, r * 1.5 * open, -r, 0); }; lid(); x.fill(); x.save(); x.clip(); x.fillStyle = color; x.beginPath(); const lx = t ? r * 0.16 * Math.sin(t * 0.9) : 0; x.arc(lx, 0, r * 0.4, 0, 7); x.fill(); x.fillStyle = C.ink; x.beginPath(); x.arc(lx * 1.3, 0, r * 0.18, 0, 7); x.fill(); x.restore(); lid(); x.stroke(); x.restore();
}
function s3(x, t, w, h) {
  const S = T.scene, s = 78, ox = 14, oy = 20, at = (a, b) => [ox + a * s, oy + b * s], mark = (b, color, label, u) => { if (u <= 0) return; const [a, c, d, e] = b.box, k = 1 + 0.25 * (1 - bounce(u)), mx = (a + d) / 2, my = (c + e) / 2; x.globalAlpha = cl(u * 1.5); x.strokeStyle = color; x.lineWidth = 5; x.strokeRect(ox + (mx + (a - mx) * k) * s, oy + (my + (c - my) * k) * s, (d - a) * k * s, (e - c) * k * s); x.font = FONT(17); const q = x.measureText(label).width + 12; const lx = cl(ox + a * s, 0, ox + S.w * s - q), ly = oy + c * s - 24; x.fillStyle = color; x.fillRect(lx, ly, q, 23); txt(x, label, lx + 6, ly + 12, 17, '#fff'); x.globalAlpha = 1; };
  x.save(); x.beginPath(); x.rect(0, 0, 680, oy + S.d * s * P(t, 0.1, 1.4) + 6); x.clip(); plan2d(x, S, ox, oy, s); x.restore();
  const gone = 1 - P(t, 4.6, 5.2); T.before.forEach((b, i) => mark(b, C.m, `${b.label}?`, P(t, 2 + i * 0.5, 2.5 + i * 0.5) * gone));
  const sweep = P(t, 9.5, 12.5) * S.d, n = T.after.filter((b) => b.box[1] < sweep && t > 9.5).length;
  if (t > 9.5 && t < 12.7) { x.fillStyle = C.b + '33'; x.fillRect(ox, oy + (sweep - 0.9) * s, S.w * s, 0.9 * s); trace(x, [at(-0.1, sweep), at(S.w + 0.1, sweep)], 1, C.b, 6); }
  if (t > 15) { const y = ((t - 15) % 5) / 2.4; if (y < 1) { x.fillStyle = C.b + '22'; x.fillRect(ox, oy + Math.max(0, y * S.d - 0.8) * s, S.w * s, 0.8 * s); trace(x, [at(-0.1, y * S.d), at(S.w + 0.1, y * S.d)], 1, C.b, 5); } }
  T.after.forEach((b) => { const t0 = 9.5 + 3 * (0.5 - Math.sin(Math.asin(1 - 2 * cl(b.box[1] / S.d)) / 3)); mark(b, C.b, b.label, P(t, t0, t0 + 0.35)); });
  // right: the engine draws, DINO learns, the curve climbs
  const X = 740, K = P(t, 4.8, 9.2), learn = t > 4.6, shown = Math.round(T.report.drawings * K);
  eye(x, X + 90, 120, 88, learn ? 0.55 + 0.45 * K : 0.3 + 0.05 * Math.sin(t * 5), learn ? C.b : C.m, t);
  txt(x, learn ? 'Grounding DINO, learning' : 'Grounding DINO, as it comes', X + 210, 92, 34); txt(x, learn ? `${shown.toLocaleString('en-US')} drawings from our engine · ${Math.round(T.report.seconds / 60 * K)} min on a laptop` : 'takes the two beds for doors', X + 210, 140, 25, C.mute, 'left', 700);
  if (learn && K < 1) for (let i = 0; i < 7; i++) { const u = ((t * 0.55 + i / 7) % 1), qx = w - 60 - u * (w - X - 190), qy = 205 + 8 * Math.sin(u * 9 + i); x.globalAlpha = Math.sin(Math.PI * u); mini(x, qx, qy, 32, i); x.globalAlpha = 1; }
  const gx = X + 70, gy = 622, gw = w - X - 130, gh = 312, last = T.curve.at(-1)[0], pt = ([a, b]) => [gx + (a / last) * gw, gy - b * gh];
  for (const k of [0, 0.5, 1]) { trace(x, [[gx, gy - k * gh], [gx + gw, gy - k * gh]], P(t, 1.4, 2), C.line, 2.5); x.globalAlpha = P(t, 1.4, 2); txt(x, `${k * 100}%`, gx - 12, gy - k * gh, 22, C.mute, 'right', 700); x.globalAlpha = 1; }
  x.globalAlpha = P(t, 1.4, 2); txt(x, 'objects found, 40 plans it has never seen', gx, gy - gh - 32, 24, C.ink); txt(x, 'training steps', gx + gw, gy + 30, 20, C.mute, 'right', 700); x.globalAlpha = 1;
  if (learn) { trace(x, T.curve.map(pt), K, C.b, 8); T.curve.forEach((c, i) => { const u = P(K, c[0] / last - 0.02, c[0] / last + 0.03); if (u > 0) { const p = pt(c); x.beginPath(); x.arc(...p, 11 * bounce(u), 0, 7); x.fillStyle = '#fff'; x.fill(); x.lineWidth = 5; x.strokeStyle = C.b; x.stroke(); if (i === 1 || i === T.curve.length - 1) txt(x, `${Math.round(c[1] * 100)}%`, p[0] + (i === 1 ? 40 : 0), p[1] + 38, 25, C.b, 'center'); } }); }
  tag(x, '0 %', pt(T.curve[0])[0] + 44, gy - 34, C.m, 26, P(t, 2.8, 3.3) * gone);
  set('#found', t < 4.6 ? '0' : (100 * T.test.recall * (t < 9.5 ? 0 : P(t, 9.5, 12.5))).toFixed(1)); set('#seen', `${n} of ${T.objects}`);
}
function mini(x, px, py, r, k) { const v = [0.35, 0.55, 0.45, 0.62, 0.4, 0.5, 0.58][k % 7], u = [0.6, 0.4, 0.5, 0.35, 0.65, 0.45, 0.55][k % 7]; x.save(); x.translate(px - r, py - r); const q = (a, b, c, d, f) => { x.fillStyle = f; x.fillRect(a * 2 * r, b * 2 * r, c * 2 * r, d * 2 * r); x.lineWidth = 3; x.strokeStyle = C.ink; x.strokeRect(a * 2 * r, b * 2 * r, c * 2 * r, d * 2 * r); }; q(0, 0, v, u, C.lb); q(v, 0, 1 - v, u, C.lo); q(0, u, u, 1 - u, C.lm); q(u, u, 1 - u, 1 - u, '#f0f1f4'); x.restore(); }

// ---------------------------------------------------------------- 4 AI training: the engine teaches the model
function s4(x, t, w, h) {
  const n = Q.proposals.length, lane = 330, x0 = 300, s = 34, top = 30, H = 300, loop = 3, best = Q.proposals.reduce((a, p, i, l) => (p.reward > l[a].reward ? i : a), 0), says = { 'no way up': 'no way up', 'too tall for the slope': 'through the roof', 'deck too low to walk under': 'you hit your head' };
  // the model
  const puls = 1 + 0.03 * Math.sin(t * 4), bx = 125, by = 190; x.save(); x.translate(bx, by); x.scale(puls, puls); x.beginPath(); x.arc(0, 0, 92, 0, 7); x.fillStyle = C.b; x.fill(); x.lineWidth = 6; x.strokeStyle = C.ink; x.stroke(); x.restore();
  txt(x, 'AI', bx, by - 14, 50, '#fff', 'center'); txt(x, 'model', bx, by + 30, 26, '#fff', 'center');
  txt(x, 'proposes', bx, by + 125, 26, C.ink, 'center');
  Q.proposals.forEach((p, i) => {
    const t0 = 0.8 + i * 0.35, u = P(t, t0, t0 + 0.8); if (u <= 0) return; const gx = mix(bx, x0 + i * lane + 20, bounce(u)), gy = mix(by - 60, top, u), k = 0.25 + 0.75 * u, scan = P(t, loop + i * 1.1, loop + i * 1.1 + 0.9), win = i === best, lit = P(t, 8, 8.6);
    x.save(); x.translate(gx, gy); x.scale(k, k); x.globalAlpha = win ? 1 : 1 - 0.55 * lit; x.fillStyle = '#fff'; x.strokeStyle = win && lit > 0 ? C.b : C.ink; x.lineWidth = win ? 4 + 5 * lit : 4; x.beginPath(); x.rect(0, 0, 300, H); x.fill(); x.stroke();
    const ox = (300 - R.width * s) / 2, oy = H - 78, M = p.proposal.mezzanine; section(x, ox, oy, s, 1, 4);
    p.proposal.storage.slice(0, 2).forEach((q) => { const bad = p.mistake === 'too tall for the slope' && q.height >= 2 && scan >= 1; builtIn(x, ox, oy, s, q.side, 1, q.depth, p.mistake === 'too tall for the slope' && q.height >= 2 ? 2.35 : q.height, bad ? C.m : '#7f9fce', 2); });
    if (M) { const bad = /deck too low/.test(p.mistake || '') && scan >= 1; poly(x, [[M.x0, M.deckHeight], [M.x1, M.deckHeight], [M.x1, M.deckHeight - 0.25], [M.x0, M.deckHeight - 0.25]].map(([a, b]) => [ox + a * s, oy - b * s]), bad ? C.m : C.o, C.ink, 2); if (M.access) trace(x, Array.from({ length: 13 }, (_, j) => [ox + (M.x1 + 1.1 - Math.ceil(j / 2) * 0.18) * s, oy - Math.floor(j / 2) * (M.deckHeight / 6) * s]), 1, C.ink, 2.5); else if (scan >= 1) txt(x, '?', ox + (M.x1 + 0.75) * s, oy - 1 * s, 46, C.m, 'center'); }
    if (scan > 0 && scan < 1) { x.fillStyle = C.o + '55'; x.fillRect(scan * 300 - 34, 2, 34, H - 4); trace(x, [[scan * 300, 2], [scan * 300, H - 2]], 1, C.o, 5); }
    if (scan > 0) { txt(x, (p.reward * scan).toFixed(2), 150, H - 34, 46, win ? C.b : C.m, 'center'); x.globalAlpha *= P(scan, 0.8, 1); txt(x, win ? 'everything fits' : says[p.mistake], 150, 26, 22, win ? C.b : C.m, 'center'); }
    x.restore();
  });
  const sy = top + H + 40; x.globalAlpha = P(t, 2.4, 3); txt(x, 'the engine measures every one: 0 = cannot be built, 1 = good and usable', x0 + 20, sy, 25, C.mute, 'left', 700); x.globalAlpha = 1;
  // the best one goes back to the model
  const back = P(t, 8.4, 9.6), from = x0 + best * lane + 170, path = [[from, sy + 24], [from, sy + 62], [bx, sy + 62], [bx, by + 150]]; trace(x, path, back, C.b, 7); if (t > 9.6) { const u = (t * 0.35) % 1, L = [38, from - bx, sy + 62 - by - 150], all = L[0] + L[1] + L[2]; let d = u * all, p; if (d < L[0]) p = [from, sy + 24 + d]; else if (d < L[0] + L[1]) p = [from - (d - L[0]), sy + 62]; else p = [bx, sy + 62 - (d - L[0] - L[1])]; x.beginPath(); x.arc(...p, 13, 0, 7); x.fillStyle = C.o; x.fill(); x.lineWidth = 4; x.strokeStyle = C.ink; x.stroke(); }
  x.globalAlpha = P(t, 9, 9.6); txt(x, 'do more like this one', from - 24, sy + 92, 25, C.b, 'right'); x.globalAlpha = 1;
  // what it brought
  const by0 = sy + 160, bw = 860, rows = [['our old rule', 7.2, C.mute, 0], ['after imitation', 94.2, '#7f9fce', 1], ['+ rewarded by the engine', 97.5, C.b, 2]];
  x.globalAlpha = P(t, 9.8, 10.4); txt(x, 'Our small model: proposals that pass every check', 0, by0 - 8, 27); x.globalAlpha = 1;
  rows.forEach(([label, v, color, i]) => { const u = P(t, 10.2 + i * 0.7, 11.2 + i * 0.7), y = by0 + 46 + i * 62; if (u <= 0) return; x.globalAlpha = cl(u * 2); txt(x, label, 400, y, 25, C.ink, 'right'); x.fillStyle = color; x.strokeStyle = C.ink; x.lineWidth = 3.5; const L = Math.max(4, (v / 100) * (bw - 330) * u); x.beginPath(); x.rect(424, y - 22, L, 44); x.fill(); x.stroke(); txt(x, `${(v * u).toFixed(1)} %`, 424 + L + 16, y + 1, 30, color); x.globalAlpha = 1; });
  // Qwen: not trained yet
  const qx = 1190, u = P(t, 12.8, 13.4); if (u > 0) { x.globalAlpha = u; txt(x, 'Qwen, the big model', qx, by0 - 8, 27); x.strokeStyle = C.ink; x.lineWidth = 3.5; const L = 530, y = by0 + 46; x.setLineDash([12, 10]); x.strokeRect(qx, y - 22, L, 44); x.setLineDash([]); x.fillStyle = C.m; x.fillRect(qx, y - 22, L * 0.22 * P(t, 13, 13.8), 44); x.strokeRect(qx, y - 22, L * 0.22, 44); txt(x, '22 % today', qx + L * 0.22 + 18, y + 1, 28, C.m); const g = 0.5 + 0.5 * Math.sin(t * 3); txt(x, 'same school, next:', qx, y + 62, 26); x.globalAlpha = u * (0.55 + 0.45 * g); tag(x, 'train on the GX10', qx + 160, y + 116, C.o, 25, u); x.globalAlpha = 1; }
}

// ---------------------------------------------------------------- 5 the plan repairs itself, and Airflow runs it
function s5(x, t, w, h) {
  const F = D.frames, hold = 4.2, start = 1.6, total = start + hold * F.length + 3.5, tt = t > total ? start + ((t - start) % (hold * F.length + 3.5)) : t, k = cl((tt - start) / hold, 0, F.length - 1 + 0.999), i = Math.min(F.length - 1, Math.floor(k)), f = k - i, u = i < F.length - 1 ? P(f, 0.62, 0.95) : 0, A = F[i], B = F[Math.min(F.length - 1, i + 1)];
  const s = 50, pw = D.roof.width * s, ph = D.roof.depth * s, ox = 420, oy = 60, cx = ox + pw / 2, cy = oy + ph / 2, last = i === F.length - 1;
  // the three who work on it, on a ring
  const Rr = 388, node = [{ a: -Math.PI * 0.84, c: C.m, n: 'DINO + watcher', l: 'what is wrong?' }, { a: -Math.PI * 0.16, c: C.b, n: 'Qwen', l: 'what to change?' }, { a: Math.PI * 0.5, c: C.o, n: 'Engine', l: 'is it better?' }].map((q) => ({ ...q, x: cx + Rr * Math.cos(q.a) * 1.02, y: cy + (q.a > 0 ? 338 : Rr * Math.sin(q.a) * 0.55) })), act = last ? -1 : f < 0.22 ? 0 : f < 0.45 ? 1 : 2;
  const arcs = [[node[0], node[1], -190], [node[1], node[2], 150], [node[2], node[0], 150]], on = P(t, 0.3, 1.2);
  arcs.forEach(([p, q, lift], j) => { const mx = (p.x + q.x) / 2 + (j === 0 ? 0 : j === 1 ? 190 : -190), my = (p.y + q.y) / 2 + (j === 0 ? lift : 120), cv = (v) => [(1 - v) ** 2 * p.x + 2 * v * (1 - v) * mx + v * v * q.x, (1 - v) ** 2 * p.y + 2 * v * (1 - v) * my + v * v * q.y]; trace(x, Array.from({ length: 30 }, (_, e) => cv(e / 29)), on, C.line, 7, [4, 16]); const go = last ? 0 : j === 0 ? P(f, 0.14, 0.28) : j === 1 ? P(f, 0.38, 0.52) : P(f, 0.86, 1); if (go > 0.01 && go < 0.99) { const c = cv(go); x.beginPath(); x.arc(...c, 15, 0, 7); x.fillStyle = C.ink; x.fill(); } });
  // the plan: rooms slide from one version to the next
  x.save(); x.globalAlpha = P(t, 0.2, 1); x.fillStyle = '#fff'; x.fillRect(ox - 8, oy - 8, pw + 16, ph + 16); x.strokeStyle = C.ink; x.lineWidth = 12; x.strokeRect(ox - 4, oy - 4, pw + 8, ph + 8);
  A.rooms.forEach((r) => { const q = B.rooms.find((e) => e.id === r.id) || r, z = r.rect.map((v, e) => mix(v, q.rect[e], u)), bad = A.problems.some((p) => p.includes(`(${r.id})`)) && u < 0.5, a = ox + z[0] * s, b = oy + z[1] * s, c = (z[2] - z[0]) * s, d = (z[3] - z[1]) * s; x.fillStyle = bad && f > 0.05 ? (Math.sin(t * 8) > -0.3 ? C.lm : '#fff') : ROOM[r.type]; x.globalAlpha = 0.94 * P(t, 0.2, 1); x.fillRect(a, b, c, d); x.strokeStyle = bad && f > 0.05 ? C.m : C.ink; x.lineWidth = bad && f > 0.05 ? 7 : 4; x.strokeRect(a, b, c, d); if (c > 70) { txt(x, NAME[r.type], a + c / 2, b + d / 2 - 12, 21, C.ink, 'center'); txt(x, `${mix(r.m2, q.m2, u).toFixed(0)} m²`, a + c / 2, b + d / 2 + 14, 19, C.mute, 'center', 700); } });
  x.restore();
  node.forEach((q, j) => { const g = P(t, 0.5 + j * 0.2, 1 + j * 0.2), hot = act === j, r = 66 * bounce(g) * (hot ? 1.14 + 0.03 * Math.sin(t * 9) : 1); x.beginPath(); x.arc(q.x, q.y, r, 0, 7); x.fillStyle = q.c; x.globalAlpha = last || hot ? 1 : 0.62; x.fill(); x.globalAlpha = 1; x.lineWidth = 6; x.strokeStyle = C.ink; x.stroke(); if (g > 0.6) { j === 0 ? eye(x, q.x, q.y, 40, hot ? 1 : 0.6, C.b, t) : j === 1 ? txt(x, '?!', q.x, q.y + 2, 48, '#fff', 'center') : gauge(x, q.x, q.y + 12, 36, hot ? 0.5 + 0.5 * Math.sin(t * 7) : 0.8); const below = j === 2; if (!below) { x.fillStyle = '#fff'; x.fillRect(q.x - 118, q.y + 80, 236, 68); } txt(x, q.n, below ? q.x + 92 : q.x, below ? q.y - 16 : q.y + 98, 26, C.ink, below ? 'left' : 'center'); txt(x, q.l, below ? q.x + 92 : q.x, below ? q.y + 17 : q.y + 130, 22, q.c, below ? 'left' : 'center', 700); } });
  // Airflow: the same loop as tasks
  const dx = 1200, dy = 54, steps = [['make_plan', 0], ['dino_look', 1], ['qwen_propose', 1], ['engine_apply', 1], ['last_look', 0], ['close', 0], ['check', 0], ['store', 0], ['report', 0]], dag = P(t, 2, 2.8); x.globalAlpha = dag; txt(x, 'The same loop as an Airflow DAG', dx, dy - 20, 27);
  const run = (t * 1.25) % (steps.length + 8), order = [0, 1, 2, 3, 1, 2, 3, 1, 2, 3, 4, 5, 6, 7, 8], now = order[Math.min(order.length - 1, Math.floor(run))];
  steps.forEach(([n, loop], j) => { const y = dy + 22 + j * 49 + (loop ? 8 : j > 3 ? 16 : 0), hot = t > 2.8 && now === j && run < order.length, done = t > 2.8 && (run >= order.length || order.indexOf(j) < run); x.fillStyle = hot ? C.o : done ? C.lb : '#fff'; x.strokeStyle = C.ink; x.lineWidth = 3.5; x.beginPath(); x.rect(dx + (loop ? 34 : 0), y, 300, 38); x.fill(); x.stroke(); txt(x, n, dx + (loop ? 50 : 16), y + 20, 22, C.ink, 'left', 700); if (j) trace(x, [[dx + 60, y - (j === 1 || j === 4 ? 19 : 11)], [dx + 60, y]], 1, C.ink, 3.5); });
  const ya = dy + 22 + 49 + 8, yb = ya + 98 + 38; trace(x, [[dx + 342, yb - 19], [dx + 378, yb - 19], [dx + 378, ya + 19], [dx + 346, ya + 19]], 1, C.b, 5); poly(x, [[dx + 338, ya + 19], [dx + 354, ya + 9], [dx + 354, ya + 29]], C.b, null); txt(x, '3 rounds', dx + 392, (ya + yb) / 2, 23, C.b); x.globalAlpha = 1;
  set('#score', Math.round(mix(A.score, B.score, u))); set('#who', i === 0 && u < 0.5 ? 'first plan' : `${(u >= 0.5 ? B : A).by === 'model' ? 'Qwen' : 'search'}: ${MOVE[(u >= 0.5 ? B : A).note] || (u >= 0.5 ? B : A).note}`);
}
const MOVE = { swap_rooms: 'two rooms swapped', new_layouts: 'a new layout', resize_room: 'size corrected', arrange: 'rooms arranged anew', move_door: 'door moved', change_piece: 'furniture changed' };
function gauge(x, px, py, r, v) { x.lineWidth = 7; x.strokeStyle = '#fff'; x.lineCap = 'round'; x.beginPath(); x.arc(px, py, r, Math.PI, 0); x.stroke(); const a = Math.PI * (1 + v); trace(x, [[px, py], [px + Math.cos(a) * r * 0.8, py + Math.sin(a) * r * 0.8]], 1, '#fff', 7); }

// ---------------------------------------------------------------- running them
const set = (q, v) => { const e = document.querySelector(q); if (e && e.textContent !== String(v)) e.textContent = v; };
const SC = (() => {
  const draw = { s1, s2, s3, s4, s5 }, cv = {}; let shown = -1, t0 = 0, frozen = null;
  document.querySelectorAll('canvas[data-w]').forEach((c) => { const k = 1.7, w = +c.dataset.w, h = +c.dataset.h; c.width = w * k; c.height = h * k; c.style.width = `${w}px`; c.style.height = `${h}px`; cv[c.closest('.slide').id] = { x: c.getContext('2d'), w, h, k }; });
  const frame = (now) => {
    if (shown !== cur) { shown = cur; t0 = now; }
    const id = slides[cur].id, q = cv[id], t = frozen ?? (now - t0) / 1000;
    if (q) { q.x.setTransform(q.k, 0, 0, q.k, 0, 0); q.x.clearRect(0, 0, q.w, q.h); q.x.globalAlpha = 1; draw[id](q.x, t, q.w, q.h); }
    slides[cur].querySelectorAll('[data-at]').forEach((e) => e.classList.toggle('in', t >= +e.dataset.at));
    if (frozen == null) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  document.addEventListener('keydown', (e) => { if ((e.key === 'a' || e.key === 'A') && !e.ctrlKey && !e.metaKey) t0 = performance.now(); });
  return { at(t) { const was = frozen; frozen = t; if (t != null) frame(performance.now()); else if (was != null) requestAnimationFrame(frame); } };
})();
window.SC = SC;
