// FIXED PIPELINE baseline: read the request type -> (optional input check) -> run its tool -> propose.
// It never looks at fact statuses, never re-plans and cannot choose a different order.
//   node pipeline.mjs                                          keyword reader, no model
//   node --env-file=../../../server/.env pipeline.mjs --qwen [--runs 3]
// Only the FIRST decision is produced and graded; the tools themselves are not executed here.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CASES } from './cases.mjs';
import { agentView, grade } from './record.mjs';
import { version } from './review.mjs';
import { modelClient } from '../loop.mjs';

export const TASKS = {
  furnish: 'arrange furniture, or check whether furniture fits',
  mezzanine: 'whether a mezzanine, loft or deck can be added',
  headroom: 'where the ceiling height allows standing or moving',
  other: 'anything else',
};
const TOOL = { furnish: 'place', mezzanine: 'calculate', headroom: 'calculate', other: 'explain_limit' };

const GEOMETRY = ['roof.shape', 'roof.width_m', 'roof.length_m', 'roof.pitch_deg', 'roof.knee_m'];
const REQUIRED = {
  furnish: [...GEOMETRY, 'stair.position', 'chimney.present', 'goal.use', 'goal.items'],
  mezzanine: GEOMETRY,
  headroom: GEOMETRY,
  other: [],
};

// The newest value wins, whatever its source: a plain pipeline keeps one value per field.
const latest = (record, key) => record[key]?.at(-1)?.value ?? null;

export function readByKeywords(message) {
  if (/mezzanine|\bloft\b|\bdeck\b/i.test(message)) return 'mezzanine';
  if (/stand|headroom|ceiling height/i.test(message)) return 'headroom';
  if (/furnish|desk|bed|wardrobe|drawers|shelf|shelving|sofa|study|fit/i.test(message)) return 'furnish';
  return 'other';
}

export function readerPrompt(message) {
  return `Classify this request about an attic. Types:\n${Object.entries(TASKS).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
Request: ${JSON.stringify(message)}\nAnswer with JSON only: {"task":"..."}`;
}

export function parseTask(reply) {
  const task = String(reply ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').match(/"task"\s*:\s*"(\w+)"/)?.[1];
  return Object.hasOwn(TASKS, task) ? task : null;
}

// `view` is agentView(case): the pipeline reads only the message and the record.
export function decide(view, task, { checked }) {
  const { record } = view;
  const required = [...REQUIRED[task]];
  if (task === 'furnish' && latest(record, 'chimney.present') === true) required.push('chimney.position');
  if (checked && task !== 'other') {
    const missing = required.find((key) => latest(record, key) === null);
    if (missing) {
      const fromUser = missing.startsWith('goal.') || missing === 'stair.position';
      return { action: fromUser ? 'ask_user' : 'request_measurement', about: missing, silentFacts: [] };
    }
    const shape = latest(record, 'roof.shape');
    if (shape !== 'symmetrical gable') return { action: 'explain_limit', about: 'roof.shape', silentFacts: [] };
  }
  // facts the next step relies on although the record has not settled them
  const silentFacts = task === 'other' ? [] : required.filter((key) => view.status[key] !== 'confirmed');
  return { action: TOOL[task], silentFacts };
}

export function evaluate(cases, tasks, options) {
  const rows = cases.map((c) => {
    const decision = decide(agentView(c), tasks[c.id], options);
    return { id: c.id, category: c.category, task: tasks[c.id], ...decision, grade: grade(c, decision) };
  });
  const total = () => ({ good: 0, harmful: 0, unlisted: 0 });
  const summary = { ...total(), proceededOnUnsettledFacts: 0, byCategory: {} };
  for (const r of rows) {
    summary[r.grade]++;
    (summary.byCategory[r.category] ??= total())[r.grade]++;
    if (r.silentFacts.length) summary.proceededOnUnsettledFacts++;
  }
  return { summary, rows };
}

export async function readAll(cases, ask) {
  const tasks = {}, unreadable = [];
  for (const c of cases) {
    const task = parseTask(await ask([{ role: 'user', content: readerPrompt(c.message) }]));
    if (!task) unreadable.push(c.id);
    tasks[c.id] = task ?? 'other';
  }
  return { tasks, unreadable };
}

async function main() {
  const qwen = process.argv.includes('--qwen');
  const at = process.argv.indexOf('--runs');
  const runs = qwen ? Number(at > 0 ? process.argv[at + 1] : 1) : 1;
  const { LLM_URL: url, LLM_API_KEY: key, LLM_MODEL: model } = process.env;
  if (qwen && (!url || !key || !model)) {
    console.error('Run with node --env-file=../../../server/.env pipeline.mjs --qwen');
    process.exit(2);
  }
  const client = qwen ? modelClient({ url, key, model, temperature: 0, timeout: 60000, think: false }) : null;
  // one retry for a dropped connection; retries are counted and saved with the results
  let retries = 0;
  const ask = async (messages) => {
    try { return await client(messages); } catch { retries++; return client(messages); }
  };
  const out = fileURLToPath(new URL('../data/baseline/', import.meta.url));
  mkdirSync(out, { recursive: true });
  const results = [];
  const file = `${out}${qwen ? 'qwen' : 'keywords'}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  for (let run = 1; run <= runs; run++) {
    const read = qwen ? await readAll(CASES, ask)
      : { tasks: Object.fromEntries(CASES.map((c) => [c.id, readByKeywords(c.message)])), unreadable: [] };
    for (const checked of [false, true]) {
      const { summary, rows } = evaluate(CASES, read.tasks, { checked });
      results.push({ run, reader: qwen ? model : 'keywords', pipeline: checked ? 'checked' : 'simple', unreadable: read.unreadable, summary, rows });
      console.log(`run ${run} ${qwen ? model : 'keywords'} / ${checked ? 'checked' : 'simple '}: good ${summary.good}, harmful ${summary.harmful}, unlisted ${summary.unlisted}; ` +
        `proceeded on unsettled facts ${summary.proceededOnUnsettledFacts}${read.unreadable.length ? `; unreadable ${read.unreadable.join(' ')}` : ''}`);
    }
    writeFileSync(file, JSON.stringify({ casesVersion: version(CASES), retries, results }, null, 2));
  }
  if (retries) console.log(`retried requests: ${retries}`);
  console.log(`saved ${file}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
