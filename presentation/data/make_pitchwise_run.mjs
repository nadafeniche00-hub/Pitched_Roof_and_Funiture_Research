// One real pitchWise run (the language model of server/.env) on the median Detmold roof, saved for the deck.
//   node presentation/data/make_pitchwise_run.mjs
try { process.loadEnvFile(new URL('../../server/.env', import.meta.url)); } catch { /* the rules answer */ }
import { writeFileSync } from 'node:fs';
const { runPitchWise } = await import('../../server/pitchwise.js');
const { PRESETS } = await import('../../shared/presets.js');
const request = 'Two bedrooms, a bathroom next to the main bedroom, and a small study of 6 m2.';
const out = await runPitchWise(request, PRESETS.find((p) => p.id === 'median').room);
writeFileSync(new URL('./pitchwise_run.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), request, ...out }));
const f = out.layouts[(out.chosen || 1) - 1];
console.log(JSON.stringify({ engine: out.engine, model: out.model, s: out.ms / 1000, note: out.note, chosen: out.chosen, steps: out.steps.map((s) => [s.tool, s.ok]), score: f?.score, furniture: f?.furniture && { placed: f.furniture.placed, total: f.furniture.total, passed: f.furniture.passed }, missing: f?.missing, warnings: f?.warnings, unverified: out.unverified, message: out.message }, null, 1));
