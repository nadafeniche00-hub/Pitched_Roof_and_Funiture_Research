// How a read plan is scored against the truth: one definition for every reader (sketch_eval.mjs: the language model; segment_eval.mjs: DINO + SAM).
import { checkSketchPlan } from '../../shared/planCheck.js';

const iou = (a, b) => {
  const ox = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), oy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (ox <= 0 || oy <= 0) return 0;
  const i = ox * oy, u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i;
  return i / u;
};

export function score(truth, plan) {
  const fp = plan?.footprint, list = Array.isArray(plan?.rooms) ? plan.rooms : [];
  const sx = fp?.w > 0 ? truth.footprint.w / fp.w : 1, sy = fp?.d > 0 ? truth.footprint.d / fp.d : 1; // a plan in other units is stretched onto the true outline, as planImport.js does
  const pred = list.map((r) => ({ type: r.type, rect: [r.x * sx, r.y * sy, (r.x + r.w) * sx, (r.y + r.d) * sy] })).filter((p) => p.rect.every(Number.isFinite));
  const used = new Set();
  let sum = 0, typed = 0, typedOk = 0;
  for (const t of truth.rooms) {
    const tr = [t.x, t.y, t.x + t.w, t.y + t.d];
    let best = 0, bi = -1;
    pred.forEach((p, i) => { if (used.has(i)) return; const v = iou(tr, p.rect); if (v > best) { best = v; bi = i; } });
    if (bi >= 0 && best > 0.1) { used.add(bi); sum += best; if (t.type !== 'hall') { typed += 1; if (pred[bi].type === t.type) typedOk += 1; } }
  }
  return { iou: sum / truth.rooms.length, count: pred.length === truth.rooms.length, type: typed ? typedOk / typed : null, pass: checkSketchPlan(plan).ok };
}

