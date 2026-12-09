// How far could a roof be optimized, and by what? For one roof and one brief: the usable share of the floor now, and after each roof change the designer could make;
// for every change the best layout is searched again by the engine (shared/plans.js) and scored. Nothing here comes from a model.
//   usableShare = counted floor / gross floor, counted by the engine's rule (full above 2.0 m, half between 1.0 and 2.0 m, shared/plans.js countedArea)
//   score       = the best layout's score (scorePlan, 0 to 1) for the same brief
// The changes are the ones a roof can really take: raise the knee wall (Drempel), steepen the pitch, add dormers. Limits: knee wall 1.8 m, pitch 60 degrees, three dormers.
import { sanitizeRoom } from '../../shared/engine.js';
import { countedArea, generatePlans } from '../../shared/plans.js';

export const usableShare = (room) => { const c = countedArea(room, [0, 0, room.width, room.depth]); return c.gross > 0 ? c.counted / c.gross : 0; };
const ridgeOf = (r) => r.kneeWall + (r.width / 2) * Math.tan((r.pitch * Math.PI) / 180);
const dormers = (r, list) => list.map(([side, f]) => ({ side, center: +(r.depth * f).toFixed(1) }));

export const CHANGES = [
  { id: 'knee03', label: 'knee wall +0.3 m', icon: 'ruler', apply: (r) => ({ kneeWall: Math.min(1.8, r.kneeWall + 0.3) }) },
  { id: 'knee06', label: 'knee wall +0.6 m', icon: 'ruler', apply: (r) => ({ kneeWall: Math.min(1.8, r.kneeWall + 0.6) }) },
  { id: 'pitch8', label: 'steeper by 8°', icon: 'trending', apply: (r) => ({ pitch: Math.min(60, r.pitch + 8) }) },
  { id: 'dorm2', label: '2 dormers, both sides', icon: 'building', apply: (r) => ({ dormers: dormers(r, [['left', 0.3], ['right', 0.7]]) }) },
  { id: 'dorm3', label: '3 dormers', icon: 'building', apply: (r) => ({ dormers: dormers(r, [['left', 0.25], ['right', 0.5], ['left', 0.75]]) }) },
  { id: 'knee03dorm2', label: 'knee +0.3 m and 2 dormers', icon: 'cube', apply: (r) => ({ kneeWall: Math.min(1.8, r.kneeWall + 0.3), dormers: dormers(r, [['left', 0.3], ['right', 0.7]]) }) },
];

const best = (room, brief, seed) => {
  const p = generatePlans(room, brief, { seed, keep: 1, tries: 150 })[0];
  return p ? { score: +p.score.toFixed(4), counted_m2: +p.rooms.reduce((a, r) => a + (r.counted || 0), 0).toFixed(1) } : { score: null, counted_m2: null };
};

/** { base: {share, score}, options: [{id, label, roof, share, score, dShare, dScore}], bestOption } */
export function roofOptions(room, brief, { seed = 7 } = {}) {
  const base = { share: +usableShare(room).toFixed(4), ...best(room, brief, seed), ridge: +ridgeOf(room).toFixed(2) };
  const options = CHANGES.map((c) => {
    const patch = c.apply(room);
    const next = sanitizeRoom({ ...room, ...patch, maxHeight: Math.min(6, Math.max(room.maxHeight, ridgeOf({ ...room, ...patch }) + 0.1)) });
    const share = usableShare(next), b = best(next, brief, seed);
    return { id: c.id, label: c.label, icon: c.icon, roof: { width: next.width, depth: next.depth, kneeWall: next.kneeWall, pitch: next.pitch, maxHeight: next.maxHeight, dormers: next.dormers, stair: next.stair },
      share: +share.toFixed(4), score: b.score, counted_m2: b.counted_m2, dShare: +(share - base.share).toFixed(4), dScore: b.score != null && base.score != null ? +(b.score - base.score).toFixed(4) : null };
  });
  const ranked = options.filter((o) => o.score != null).sort((a, b) => b.share + b.score - (a.share + a.score));
  return { base, options, bestOption: ranked[0] && ranked[0].dShare + ranked[0].dScore > 0 ? ranked[0].id : null };
}
