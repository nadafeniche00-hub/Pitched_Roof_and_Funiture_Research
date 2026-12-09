// Layout format and geometry checks for gable-roof attics.
// Attic frame (metres): x across the roof span, y along the ridge.
// A layout is { items: [{ type, x, y, rot }] }. x, y is the minimum corner of the
// footprint AFTER rotation. rot says where the item's front faces:
// 0 = +y, 90 = +x, 180 = -y, 270 = -x. Sizes come from CATALOG, never from the layout.
// Every size and clearance below is a design assumption, not a standard or a code value.
import './attic.js';

// w: along the front, d: front to back, clear: roof height needed over the footprint,
// use: depth of the free zone in front, useHeight: roof height needed in that zone.
export const CATALOG = {
  bed_double:   { w: 2.0, d: 1.4, clear: 1.0, use: 0.6, useHeight: 1.5 }, // front = long side
  bed_single:   { w: 2.0, d: 0.9, clear: 1.0, use: 0.6, useHeight: 1.5 },
  desk:         { w: 1.4, d: 0.7, clear: 1.3, use: 0.8, useHeight: 1.9 },
  wardrobe:     { w: 1.2, d: 0.6, clear: 2.0, use: 0.7, useHeight: 1.9 },
  sofa:         { w: 1.8, d: 0.9, clear: 1.3, use: 0.6, useHeight: 1.7 },
  low_shelf:    { w: 1.2, d: 0.4, clear: 0.9, use: 0.5, useHeight: 1.0 },
  knee_drawers: { w: 1.2, d: 0.5, clear: 0.6, use: 0.6, useHeight: 0.9 },
};

export const BRIEFS = {
  bedroom: ['bed_double', 'wardrobe', 'knee_drawers'],
  study:   ['desk', 'low_shelf', 'sofa'],
  guest:   ['bed_single', 'desk', 'knee_drawers'],
  kids:    ['bed_single', 'desk', 'low_shelf'],
};

export const WALK = { headroom: 1.9, radius: 0.3, cell: 0.1, reach: 0.6, crouchReach: 1.2 };

const EPS = 1e-6;
const rect = (x, y, w, d) => ({ x0: x, y0: y, x1: x + w, y1: y + d });
const overlaps = (a, b) => a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.y0 < b.y1 - EPS && b.y0 < a.y1 - EPS;
const inside = (a, room) => a.x0 >= -EPS && a.y0 >= -EPS && a.x1 <= room.width + EPS && a.y1 <= room.length + EPS;
const gap = (r, x, y) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.y0 - y, 0, y - r.y1));
const between = (a, b) => Math.hypot(Math.max(a.x0 - b.x1, 0, b.x0 - a.x1), Math.max(a.y0 - b.y1, 0, b.y0 - a.y1));

export const roofHeight = (attic, x) =>
  attic.knee + Math.max(0, Math.min(x, attic.width - x)) * Math.tan((attic.pitch * Math.PI) / 180);
// The gable profile is concave, so its minimum over a rectangle is at one of the two x edges.
export const minHeight = (attic, r) => Math.min(roofHeight(attic, r.x0), roofHeight(attic, r.x1));

export function footprint(item) {
  const c = CATALOG[item.type];
  const turned = item.rot === 90 || item.rot === 270;
  return rect(item.x, item.y, turned ? c.d : c.w, turned ? c.w : c.d);
}

export function useZone(item) {
  const f = footprint(item), u = CATALOG[item.type].use;
  if (item.rot === 0) return { ...f, y0: f.y1, y1: f.y1 + u };
  if (item.rot === 180) return { ...f, y0: f.y0 - u, y1: f.y0 };
  if (item.rot === 90) return { ...f, x0: f.x1, x1: f.x1 + u };
  return { ...f, x0: f.x0 - u, x1: f.x0 };
}

// Cells a person (a circle of WALK.radius) can walk to from the stair landing.
function reachable(attic, solids) {
  const { cell, radius, headroom } = WALK;
  const nx = Math.floor(attic.width / cell), ny = Math.floor(attic.length / cell);
  const free = (i, j) => {
    const x = (i + 0.5) * cell, y = (j + 0.5) * cell;
    return x >= radius && y >= radius && x <= attic.width - radius && y <= attic.length - radius &&
      roofHeight(attic, x) >= headroom && solids.every((s) => gap(s, x, y) >= radius - EPS);
  };
  const seen = new Set(), queue = [], cells = [];
  const visit = (i, j) => {
    const key = i * ny + j;
    if (i < 0 || j < 0 || i >= nx || j >= ny || seen.has(key)) return;
    seen.add(key);
    if (free(i, j)) { queue.push([i, j]); cells.push([(i + 0.5) * cell, (j + 0.5) * cell]); }
  };
  const l = attic.landing;
  const li = Math.floor((l.x0 + l.x1) / 2 / cell), lj = Math.floor((l.y0 + l.y1) / 2 / cell);
  visit(li, lj);
  while (queue.length) {
    const [i, j] = queue.pop();
    visit(i + 1, j); visit(i - 1, j); visit(i, j + 1); visit(i, j - 1);
  }
  return cells;
}

// Returns { valid, errors }. Errors are strings "code:detail" so failures can be counted.
export function checkLayout(attic, layout) {
  const errors = [];
  const items = layout?.items;
  if (!Array.isArray(items)) return { valid: false, errors: ['format:items missing'] };
  for (const it of items) {
    if (!it || !Object.hasOwn(CATALOG, it.type) || !Number.isFinite(it.x) || !Number.isFinite(it.y) || ![0, 90, 180, 270].includes(it.rot))
      return { valid: false, errors: [`format:bad item ${JSON.stringify(it)}`] };
  }

  const wanted = [...BRIEFS[attic.brief]];
  for (const it of items) {
    const k = wanted.indexOf(it.type);
    if (k >= 0) wanted.splice(k, 1);
  }
  for (const type of wanted) errors.push(`missing:${type}`);

  const solids = items.map(footprint);
  const blocked = attic.obstacles;
  items.forEach((it, i) => {
    const c = CATALOG[it.type], f = solids[i], zone = useZone(it), name = `${it.type}#${i}`;
    if (!inside(f, attic)) errors.push(`outside:${name}`);
    else if (minHeight(attic, f) < c.clear - EPS) errors.push(`headroom:${name}`);
    if (blocked.some((o) => overlaps(f, o))) errors.push(`obstacle:${name}`);
    if (overlaps(f, attic.landing)) errors.push(`landing:${name}`);
    solids.forEach((other, j) => { if (j > i && overlaps(f, other)) errors.push(`collision:${name}+${items[j].type}#${j}`); });
    if (!inside(zone, attic) || blocked.some((o) => overlaps(zone, o)) || solids.some((s, j) => j !== i && overlaps(zone, s)))
      errors.push(`use_blocked:${name}`);
    else if (minHeight(attic, zone) < c.useHeight - EPS) errors.push(`use_headroom:${name}`);
  });

  const cells = reachable(attic, [...solids, ...blocked]);
  if (!cells.length) errors.push('access:stair landing');
  else items.forEach((it, i) => {
    const zone = useZone(it);
    const limit = CATALOG[it.type].useHeight < 1.5 ? WALK.crouchReach : WALK.reach;
    // distance from the walker's cell centre to the zone, less the body radius
    if (!cells.some(([x, y]) => gap(zone, x, y) <= limit + EPS)) errors.push(`access:${it.type}#${i}`);
  });

  return { valid: errors.length === 0, errors };
}

export { between, overlaps, rect };
