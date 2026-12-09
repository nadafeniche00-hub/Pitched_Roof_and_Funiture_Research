// Grounding DINO + SAM 2.1 (pipeline/services/plan_segment_service.py) on the same drawn plans and with the same score as the language model (sketch_eval.mjs).
//   node server/eval/segment_eval.mjs            (the service must be running, SEGMENT_URL or http://127.0.0.1:5002)
// The app's own conversion is used (planFromBoxes). It is given the true outline size, because boxes in pixels have no scale; the language model reads the size from the drawing.
// "raw" = types from the detector's labels only; "app" = after the app's import step, which guesses the missing types from the room size (assignTypes, shared/planImport.js).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { planFromBoxes } from '../ai.js';
import { assignTypes } from '../../shared/planImport.js';
import { score } from './score.mjs';

// SEGMENT_FILE=<json from pipeline/services/segment_batch.py>: score answers made earlier (for example on the GX10) instead of calling the service.
const FILE = process.env.SEGMENT_FILE ? JSON.parse(readFileSync(process.env.SEGMENT_FILE, 'utf8')) : null;
const URL_ = (process.env.SEGMENT_URL || 'http://127.0.0.1:5002').replace(/\/+$/, '');
const health = FILE ? { models: FILE.models, device: FILE.device } : await fetch(`${URL_}/health`).then((r) => r.json()).catch(() => null);
if (!health) { console.error(`No segmentation service at ${URL_}`); process.exit(2); }

const DIR = new URL('./cases/', import.meta.url);
const files = readdirSync(DIR).filter((f) => /^case_\d+\.json$/.test(f)).sort();
const rows = [];
for (const f of files) {
  const truth = JSON.parse(readFileSync(new URL(f, DIR), 'utf8'));
  const image = `data:image/png;base64,${readFileSync(new URL(f.replace('.json', '.png'), DIR)).toString('base64')}`;
  const t0 = Date.now();
  try {
    let seg;
    if (FILE) { seg = FILE.cases[f.replace('.json', '')]; if (!seg || seg.error) throw new Error(seg?.error || 'no answer in the file'); }
    else {
      const r = await fetch(`${URL_}/segment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }), signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error(`the service answered ${r.status}`);
      seg = await r.json();
    }
    const plan = planFromBoxes(seg, { width: truth.footprint.w, depth: truth.footprint.d });
    if (!plan) throw new Error(`fewer than two rooms found (${seg.rooms.length} boxes)`);
    const typed = assignTypes(plan.rooms.map((x) => ({ type: x.type || null, a: x.w * x.d }))).types;
    const row = { case: truth.name, rooms: truth.rooms.length, found: plan.rooms.length, raw: score(truth, plan), app: score(truth, { ...plan, rooms: plan.rooms.map((x, i) => ({ ...x, type: typed[i] })) }), ms: FILE ? seg.ms : Date.now() - t0 };
    rows.push(row);
    console.log(`${row.case}  rooms ${row.rooms}  found ${row.found}  IoU ${row.raw.iou.toFixed(2)}  types raw ${row.raw.type?.toFixed(2)} app ${row.app.type?.toFixed(2)}  ${(row.ms / 1000).toFixed(1)} s`);
  } catch (e) {
    rows.push({ case: truth.name, rooms: truth.rooms.length, error: e.message });
    console.log(`${truth.name}  FAILED: ${e.message}`);
  }
}
const ok = rows.filter((r) => !r.error);
const mean = (xs) => (xs.length ? +(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(3) : null);
const sum = (k) => ({ iou: mean(ok.map((r) => r[k].iou)), pass: ok.filter((r) => r[k].pass).length, count: ok.filter((r) => r[k].count).length, type: mean(ok.map((r) => r[k].type).filter((v) => v !== null)) });
const summary = { model: `${health.models.join(' + ')} (${health.device})`, cases: rows.length, answered: ok.length, raw: sum('raw'), app: sum('app'), meanMs: mean(ok.map((r) => r.ms)), at: new Date().toISOString() };
console.log(JSON.stringify(summary, null, 1));
writeFileSync(new URL(FILE ? './results_segment_base.json' : './results_segment.json', import.meta.url), JSON.stringify({ summary, rows }, null, 1));
