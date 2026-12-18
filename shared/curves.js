// Curved outlines (18 Dec 2026). A curved wall is planned as straight facets: the fewest whose middle stays within SAG of the curve, on the floor's side of it. So the plan never reaches past the
// real wall face, and each facet is long enough to hold a window (a window needs its width and a wall corner on each side within one straight edge, shared/outlineFit.js).
// Plain functions on [x, y] points in metres, y down as on the plan (browser, Node, tests). shared/outline.js then plans on the result like on any polygon.

export const SAG = 0.15; // m: a facet lies at most this far from the curve, always towards the floor
const r3 = (v) => +v.toFixed(3);
const at = (cx, cy, r, a) => [r3(cx + r * Math.cos(a)), r3(cy + r * Math.sin(a))];
const area2 = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
const inside = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };

/**
 * Facets of the arc around (cx, cy) with radius r from angle a0 to a1 (radians, in path order). floor 'in': the floor is inside the circle (a convex wall), the facets are chords; 'out': the floor is
 * outside it (a concave wall), the facets touch the circle from outside. Both ends of the arc are kept, so it joins its neighbours where they meet it.
 */
export function arcFacets(cx, cy, r, a0, a1, { floor = 'in', sag = SAG } = {}) {
  const span = a1 - a0, half = floor === 'in' ? Math.acos(Math.max(-1, 1 - sag / r)) : Math.acos(r / (r + sag));
  const n = Math.max(1, Math.ceil(Math.abs(span) / (2 * half) - 1e-9)), step = span / n;
  if (floor === 'in') return Array.from({ length: n + 1 }, (_, i) => at(cx, cy, r, a0 + step * i));
  const R = r / Math.cos(step / 2); // corners of the tangent facets
  return [at(cx, cy, r, a0), ...Array.from({ length: n }, (_, i) => at(cx, cy, R, a0 + step * (i + 0.5))), at(cx, cy, r, a1)];
}

/**
 * An outline from a path of corners and arcs: [x, y] for a corner, { arc: [cx, cy, r, a0, a1] } for an arc from a0 to a1. Whether the floor lies inside each arc's circle is read from the path itself.
 * Returns the corner points, without repeats.
 */
export function facetPath(path, { sag = SAG } = {}) {
  const fine = path.flatMap((q) => (Array.isArray(q) ? [q] : arcFacets(...q.arc, { floor: 'in', sag: 0.005 })));
  const pts = path.flatMap((q) => {
    if (Array.isArray(q)) return [q];
    const [cx, cy, r, a0, a1] = q.arc, am = (a0 + a1) / 2, probe = [cx + (r - 0.02) * Math.cos(am), cy + (r - 0.02) * Math.sin(am)];
    return arcFacets(cx, cy, r, a0, a1, { floor: inside(probe[0], probe[1], fine) ? 'in' : 'out', sag });
  });
  return pts.filter((p, i) => { const q = pts[(i + pts.length - 1) % pts.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-3; });
}

/** The circle through points by least squares (Kasa): { x, y, r, res } with res the largest distance of a point from it, or null. */
export function fitCircle(pts) {
  if (pts.length < 3) return null;
  const mx = pts.reduce((s, q) => s + q[0], 0) / pts.length, my = pts.reduce((s, q) => s + q[1], 0) / pts.length;
  let suu = 0, svv = 0, suv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0;
  for (const [x, y] of pts) { const u = x - mx, v = y - my; suu += u * u; svv += v * v; suv += u * v; suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u; }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-12) return null;
  const bu = (suuu + suvv) / 2, bv = (svvv + svuu) / 2, uc = (bu * svv - bv * suv) / det, vc = (suu * bv - suv * bu) / det;
  const x = uc + mx, y = vc + my, r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / pts.length);
  return { x, y, r, res: Math.max(...pts.map((q) => Math.abs(Math.hypot(q[0] - x, q[1] - y) - r))) };
}

const CORNER = (35 * Math.PI) / 180, BEND = (0.5 * Math.PI) / 180, SHORT = 2, ROUND = 0.03; // a corner turns by 35° or more; an arc point by 0.5 to 35° between edges under 2 m; points within 3 cm of a circle lie on it

/**
 * Dense points of a drawn or imported outline (a curve as many short edges) -> the same kind of facets.
 *   corners that turn by 35° or more stay exactly where they are;
 *   a run of points that lies on a circle (within 3 cm) is cut like an arc given by centre and radius (arcFacets): facets of equal length, chords of a convex wall, tangents of a concave one;
 *   anything else: each facet as long as it can be with every point within sag of it, then made about equally long (a short last facet would hold no window). A facet with points of the drawing
 *   on its floor side moves towards the floor until none is, and its corners are where it meets its neighbours.
 */
export function simplifyOutline(raw, { sag = SAG } = {}) {
  let p = raw.map((q) => (Array.isArray(q) ? [+q[0], +q[1]] : [+q.x, +q.y]));
  if (p.length < 4) return p;
  if (area2(p) < 0) p = p.slice().reverse(); // clockwise on the plan: the floor lies to the right of a -> b, on (-dy, dx); a corner that turns > 0 is convex
  const n = p.length, dist = (q, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-9; return ((q[0] - a[0]) * -dy + (q[1] - a[1]) * dx) / L; }; // > 0: on the floor side
  const turnOf = (a, b, c) => Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]));
  const T = p.map((b, i) => turnOf(p[(i + n - 1) % n], b, p[(i + 1) % n])), E = p.map((a, i) => Math.hypot(p[(i + 1) % n][0] - a[0], p[(i + 1) % n][1] - a[1]));
  const onArc = (i) => Math.abs(T[i]) > BEND && Math.abs(T[i]) < CORNER && E[i] < SHORT && E[(i + n - 1) % n] < SHORT;
  const sweepOf = (c, pts) => pts.slice(1).reduce((s, q, k) => { let d = Math.atan2(q[1] - c.y, q[0] - c.x) - Math.atan2(pts[k][1] - c.y, pts[k][0] - c.x); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return s + d; }, 0);
  if (p.every((_, i) => onArc(i) && T[i] > 0)) { // one round outline
    const c = fitCircle(p);
    if (c && c.res <= ROUND) { const a0 = Math.atan2(p[0][1] - c.y, p[0][0] - c.x), f = arcFacets(c.x, c.y, c.r, a0, a0 + sweepOf(c, [...p, p[0]]), { floor: 'in', sag }); f.pop(); return f; }
  }
  let s = 0; for (let i = 1; i < n; i++) if ((!onArc(i) && onArc(s)) || (onArc(i) === onArc(s) && Math.abs(T[i]) > Math.abs(T[s]))) s = i; // start at the sharpest corner that is no arc point
  const q = [...p.slice(s), ...p.slice(0, s), p[s]], last = q.length - 1, at = (t) => (s + t) % n;
  // arcs: runs of arc points turning the same way; the arc spans from the point before the run to the point after it
  const arcs = [];
  for (let t = 1; t < last; t++) {
    if (!onArc(at(t))) continue;
    let u = t; while (u + 1 < last && onArc(at(u + 1)) && Math.sign(T[at(u + 1)]) === Math.sign(T[at(t)])) u++;
    const a = Math.max(t - 1, arcs.length ? arcs[arcs.length - 1].b : 0), b = u + 1, pts = q.slice(a, b + 1), c = b - a >= 3 ? fitCircle(pts) : null;
    if (c && c.res <= ROUND) arcs.push({ a, b, c, sweep: sweepOf(c, pts), floor: T[at(t)] > 0 ? 'in' : 'out' });
    t = u;
  }
  const breaks = [...new Set([0, last, ...arcs.flatMap((r) => [r.a, r.b]), ...Array.from({ length: last - 1 }, (_, t) => t + 1).filter((t) => Math.abs(T[at(t)]) >= CORNER)])].sort((x, y) => x - y);
  const fits = (i, j) => { for (let t = i + 1; t < j; t++) if (Math.abs(dist(q[t], q[i], q[j])) > sag) return false; return true; };
  const len = [0]; for (let t = 1; t <= last; t++) len.push(len[t - 1] + Math.hypot(q[t][0] - q[t - 1][0], q[t][1] - q[t - 1][1]));
  const V = [q[0]], offs = [];
  for (let k = 0; k + 1 < breaks.length; k++) {
    const a = breaks[k], b = breaks[k + 1], r = arcs.find((x) => x.a === a && x.b === b);
    if (r) { // an arc: facets of equal length on its floor side
      const a0 = Math.atan2(q[a][1] - r.c.y, q[a][0] - r.c.x), f = arcFacets(r.c.x, r.c.y, r.c.r, a0, a0 + r.sweep, { floor: r.floor, sag });
      f[f.length - 1] = q[b];
      V.push(...f.slice(1)); offs.push(...f.slice(1).map(() => 0));
      continue;
    }
    const g = [a];
    for (let i = a; i < b;) { let j = i + 1; while (j < b && fits(i, j + 1)) j++; g.push(j); i = j; }
    const m = g.length - 1;
    if (m > 1) { // the same number of facets, about equally long
      const even = [a];
      for (let h = 1; h < m; h++) { const want = len[a] + ((len[b] - len[a]) * h) / m; let t = even[h - 1] + 1; while (t < b - (m - h) && Math.abs(len[t + 1] - want) < Math.abs(len[t] - want)) t++; even.push(t); }
      even.push(b);
      if (even.every((t, h) => h === 0 || (t > even[h - 1] && fits(even[h - 1], t)))) g.splice(0, g.length, ...even);
    }
    for (let h = 1; h < g.length; h++) { let off = 0; for (let t = g[h - 1] + 1; t < g[h]; t++) off = Math.max(off, dist(q[t], q[g[h - 1]], q[g[h]])); V.push(q[g[h]]); offs.push(off); }
  }
  V.pop(); // the loop closes on its start
  // each facet as a line, moved in by its offset; a corner next to a moved facet is where the two lines meet
  const lines = V.map((a, k) => { const b = V[(k + 1) % V.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1e-9, nx = -dy / L, ny = dx / L, off = offs[k]; return { a: [a[0] + nx * off, a[1] + ny * off], d: [dx, dy], n: [nx, ny], off }; });
  const meet = (u, v) => { const det = u.d[0] * v.d[1] - u.d[1] * v.d[0]; if (Math.abs(det) < 1e-9) return null; const t = ((v.a[0] - u.a[0]) * v.d[1] - (v.a[1] - u.a[1]) * v.d[0]) / det; return [u.a[0] + u.d[0] * t, u.a[1] + u.d[1] * t]; };
  return lines.map((u, k) => {
    const v = lines[(k + lines.length - 1) % lines.length], o = V[k];
    if (u.off <= 1e-3 && v.off <= 1e-3) return o.map(r3);
    const m = meet(v, u);
    if (m && Math.hypot(m[0] - o[0], m[1] - o[1]) < 1) return m.map(r3);
    const off = Math.max(u.off, v.off); // two facets almost in line: move the corner in along both normals
    return [o[0] + ((u.n[0] + v.n[0]) / 2) * off, o[1] + ((u.n[1] + v.n[1]) / 2) * off].map(r3);
  });
}

/**
 * True for points that draw a curve: three short edges in a row (under 2 m, too short for a window with its wall corners) that turn the same way, each by less than 35°. Sketches with right or 45°
 * corners are not curves.
 */
export function drawsCurve(raw) {
  const p = raw.map((q) => (Array.isArray(q) ? q : [q.x, q.y])), n = p.length;
  if (n < 5) return false;
  const len = (i) => Math.hypot(p[(i + 1) % n][0] - p[i][0], p[(i + 1) % n][1] - p[i][1]);
  const turn = (i) => { const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n]; return Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])); };
  const MAX = (35 * Math.PI) / 180;
  for (let i = 0; i < n; i++) {
    const t1 = turn(i), t2 = turn((i + 1) % n);
    if ([i - 1, i, i + 1].every((k) => len((k + n) % n) < 2) && Math.abs(t1) > 1e-3 && Math.abs(t1) < MAX && Math.abs(t2) > 1e-3 && Math.abs(t2) < MAX && t1 * t2 > 0) return true;
  }
  return false;
}
