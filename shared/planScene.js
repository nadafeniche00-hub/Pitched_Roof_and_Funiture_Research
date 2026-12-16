// A furnished plan as a scene to draw, in metres: what plan_draw.py draws and Grounding DINO looks at. Pure function of plain data.
import { dormerRect, itemRects, stairRect, wallOpening } from './engine.js';
import { CATALOG } from './catalog.js';
import { neufertSpace } from './creativeSolutions.js';
import { doorSwing, swingRects } from './doors.js';
import { planRoom } from './plans.js';

const r2 = (v) => +v.toFixed(3);

/** One furnished plan -> the scene to draw, in metres: rooms, walls, openings, pieces. The same function feeds the training, the test and the repair loop. */
export function sceneOf(roomIn, plan, items, { storage = true } = {}) {
  const room = planRoom(roomIn, plan), swings = swingRects(plan), rects = Object.fromEntries(plan.rooms.map((r) => [r.id, r.rect])), space = storage ? neufertSpace(roomIn, plan, { items }) : null;
  const units = (space?.storage || []).map((u) => [u.side === 'left' ? 0.365 : room.width - 0.365 - u.depth, u.y0, u.side === 'left' ? 0.365 + u.depth : room.width - 0.365, u.y1].map(r2));
  const meet = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0.02 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.02;
  return {
    w: room.width, d: room.depth, ...(room.outline ? { outline: room.outline } : {}),
    rooms: plan.rooms.map((r) => ({ id: r.id, type: r.type, rect: r.rect.map(r2), light: !!plan.daylight?.[r.id] })),
    windows: [...room.windows.map((w) => ({ wall: w.wall, pos: r2(w.pos), width: w.width, ...(w.at !== undefined || w.line ? { quad: wallOpening(room, w).map((p) => p.map(r2)) } : {}) })), ...room.dormers.map((d) => { const b = dormerRect(room, d); return { wall: d.side === 'right' ? 'E' : 'W', pos: r2((b[1] + b[3]) / 2), width: r2((b[3] - b[1]) * 0.7) }; })],
    roofWindows: Object.values(plan.daylight || {}).filter((x) => x.by === 'new-roof').map((x) => x.rect.map(r2)),
    stair: stairRect(room)?.map(r2) || null,
    doors: plan.doors.map((d, i) => ({ mid: d.mid.map(r2), vertical: d.vertical, width: d.width, swing: swings[i]?.map(r2), hinge: rects[d.a] && rects[d.b] ? doorSwing(d, rects).hinge : 0 })).filter((d) => d.swing),
    items: items.filter((it) => it.placed && CATALOG[it.type]).map((it) => ({ type: it.type, rot: it.rot || 0, room: it.spec?.room, rect: itemRects(CATALOG[it.type], it).body.map(r2) }))
      .filter((it) => !(['wardrobe', 'chest', 'shelf'].includes(it.type) && units.some((u) => meet(u, it.rect)))), // the built-in takes the place of that piece
    storage: units,
  };
}

const PIECE = { bed: /^bed_/, desk: /^desk/, sofa: /^sofa/, toilet: /^toilet/, sink: /^basin/ };
/**
 * Does the plan itself disprove what DINO says about its drawing? "The drawing shows no window in bed2" is false when bed2 has one: then DINO missed it, or the drawing is wrong. Either way no other layout helps,
 * so it goes into the log for people and does not steer the repair. Anything this cannot decide counts as seen.
 */
export function disproved(scene, sentence) {
  const [, what, id] = /^The drawing shows no (\w+) in (\S+)$/.exec(sentence) || [], r = scene.rooms.find((q) => q.id === id)?.rect;
  if (!r) return false;
  if (what !== 'window') return !!PIECE[what] && scene.items.some((it) => it.room === id && PIECE[what].test(it.type));
  const within = (p) => p[0] > r[0] - 0.02 && p[0] < r[2] + 0.02 && p[1] > r[1] - 0.02 && p[1] < r[3] + 0.02;
  if (scene.windows.some((w) => w.quad && within([(w.quad[0][0] + w.quad[2][0]) / 2, (w.quad[0][1] + w.quad[2][1]) / 2]))) return true; // in a wall of the outline: the middle of the hole lies in the room
  const at = { N: r[1] <= 0.02, S: r[3] >= scene.d - 0.02, W: r[0] <= 0.02, E: r[2] >= scene.w - 0.02 };
  return scene.windows.some((w) => { const [lo, hi] = 'NS'.includes(w.wall) ? [r[0], r[2]] : [r[1], r[3]]; return !w.quad && at[w.wall] && Math.min(hi, w.pos + w.width / 2) - Math.max(lo, w.pos - w.width / 2) >= Math.min(0.4, w.width / 2); })
    || scene.roofWindows.some((b) => Math.min(b[2], r[2]) - Math.max(b[0], r[0]) > 0.2 && Math.min(b[3], r[3]) - Math.max(b[1], r[1]) > 0.2);
}
