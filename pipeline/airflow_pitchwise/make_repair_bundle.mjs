// Pack what the DAG pitchwise_self_repair needs into pipeline/data/pitchwise/pitchwise_repair/ and a zip next to it (git-ignored): the DAG, the engine, the test cases, and the DINO service with its trained weights.
// node pipeline/airflow_pitchwise/make_repair_bundle.mjs        No key and no personal data goes in: the files are listed here one by one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { PRESETS } from '../../shared/presets.js';
import { DEFAULT_ROOM } from '../../shared/engine.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), OUT = path.join(ROOT, 'pipeline/data/pitchwise/pitchwise_repair'), DINO = path.join(ROOT, 'pipeline/data/pitchwise/dino');
fs.rmSync(OUT, { recursive: true, force: true });
const put = (from, to) => { const t = path.join(OUT, 'pitchWise', to); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.copyFileSync(path.join(ROOT, from), t); };
for (const f of ['pitchwise_self_repair.py', 'repair_lib.py', 'pitchwise_eval.py', 'pitchwise_lib.py']) put(`pipeline/airflow_pitchwise/dags/${f}`, `dags/${f}`);
const need = new Set(), walk = (f) => { if (need.has(f)) return; need.add(f); for (const [, rel] of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/from '(\.[^']+)'/g)) walk(path.posix.join(path.posix.dirname(f), rel)); };
walk('server/repairServer.mjs'); // only the files the engine really imports
for (const f of need) put(f, `engine/${f}`);
fs.writeFileSync(path.join(OUT, 'pitchWise/engine/package.json'), '{ "type": "module", "private": true }\n');
for (const f of ['pipeline/services/plan_look_service.py', 'pipeline/services/plan_draw.py', 'server/training/train_dino_plans.py']) put(f, `look/${f}`);
for (const f of ['dino_plans.safetensors', 'dino_report.json']) if (fs.existsSync(path.join(DINO, f))) put(`pipeline/data/pitchwise/dino/${f}`, `look/pipeline/data/pitchwise/dino/${f}`);
const ASK = { two_beds: 'Two bedrooms, a study and a bathroom next to the main bedroom.', couple: 'A flat for a couple: living room 28 m2, kitchen, bedroom and bathroom.', children: 'Two children rooms, parents bedroom, bathroom.', office: 'Two studies of 10 m2 each, a WC and a storage room.' };
const roofs = { start: DEFAULT_ROOM, ...Object.fromEntries(PRESETS.filter((p) => ['generous', 'typical', 'median'].some((k) => p.id.includes(k))).map((p) => [p.id, p.room])) };
const cases = Object.entries(roofs).flatMap(([r, room]) => Object.entries(ASK).map(([a, text]) => ({ id: `${r}_${a}`, text, room })));
fs.mkdirSync(path.join(OUT, 'pitchWise/repair'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'pitchWise/repair/cases.json'), JSON.stringify(cases, null, 1));
const py = path.join(ROOT, '.venv/Scripts/python.exe'), zip = `${OUT}.zip`;
fs.rmSync(zip, { force: true });
execFileSync(fs.existsSync(py) ? py : 'python', ['-m', 'zipfile', '-c', zip, path.join(OUT, 'pitchWise')]);
console.log(`${need.size} engine files, ${cases.length} cases -> ${path.relative(ROOT, zip)} (${(fs.statSync(zip).size / 1e6).toFixed(1)} MB)`);
