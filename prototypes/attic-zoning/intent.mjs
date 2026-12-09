// The model chooses WHERE things should go; this code finds the coordinates.
//   node --env-file=../../server/.env intent.mjs [--split val] [--limit 10] [--repairs 2] [--no-think] [--timeout 120]
//   node intent.mjs --random [--split val] [--limit 10] [--seed 1]     control: random choices, same solver, no model
// A plan is { concept, items: [{ type, against, along, near }] }, listed in order of importance.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BRIEFS, CATALOG, between, checkLayout, footprint, minHeight, overlaps, useZone } from './layout.mjs';
import { modelClient, parseLayout } from './loop.mjs';
import { random } from './generate.mjs';

export const AGAINST = ['left_slope', 'right_slope', 'start_gable', 'end_gable', 'free'];
export const ALONG = ['start', 'middle', 'end'];
const TARGET = { start: 0.17, middle: 0.5, end: 0.83 };
// the direction the front faces when the back is turned to that side
const FACING = { left_slope: 90, right_slope: 270, start_gable: 0, end_gable: 180 };
const NEAR_GAP = 1.0, WALL_GAP = 0.5;

export function checkPlan(attic, plan) {
  if (!Array.isArray(plan?.items)) return ['the answer needs an "items" list'];
  const errors = [];
  const types = plan.items.map((i) => i?.type);
  if ([...types].sort().join() !== [...BRIEFS[attic.brief]].sort().join())
    errors.push(`list exactly these items once each: ${BRIEFS[attic.brief].join(', ')}`);
  for (const item of plan.items) {
    if (!AGAINST.includes(item?.against)) errors.push(`"against" must be one of ${AGAINST.join(', ')}`);
    if (!ALONG.includes(item?.along)) errors.push(`"along" must be one of ${ALONG.join(', ')}`);
    if (item?.near != null && !['stair', 'chimney', ...types].includes(item.near)) errors.push(`unknown "near": ${item.near}`);
  }
  return [...new Set(errors)];
}

// How far the item's back is from the side it should stand against. The eave limit is the
// outermost x where the roof is still high enough for this item.
function sideDistance(attic, item, against) {
  const f = footprint(item);
  if (against === 'start_gable') return f.y0;
  if (against === 'end_gable') return attic.length - f.y1;
  const inset = Math.max(0, CATALOG[item.type].clear - attic.knee) / Math.tan((attic.pitch * Math.PI) / 180);
  return Math.max(0, against === 'left_slope' ? f.x0 - inset : attic.width - inset - f.x1);
}

// "along" runs along the ridge for slopes and free items, and across the roof for gables.
function alongFraction(attic, item, against) {
  const f = footprint(item);
  return against.endsWith('gable') ? (f.x0 + f.x1) / 2 / attic.width : (f.y0 + f.y1) / 2 / attic.length;
}

function targets(attic, name, placed) {
  if (name === 'stair' || name === 'chimney') return attic.obstacles.filter((o) => o.type === name);
  return placed.filter((p) => p.type === name).map(footprint);
}

// Which of the plan's wishes a finished layout really fulfils.
export function honoured(attic, plan, layout) {
  let kept = 0, asked = 0;
  for (const wish of plan.items) {
    const item = layout.items.find((i) => i.type === wish.type);
    if (wish.against !== 'free') {
      asked++;
      if (item.rot === FACING[wish.against] && sideDistance(attic, item, wish.against) <= WALL_GAP) kept++;
    }
    asked++;
    const t = alongFraction(attic, item, wish.against);
    if ((t < 1 / 3 ? 'start' : t <= 2 / 3 ? 'middle' : 'end') === wish.along) kept++;
    if (wish.near) {
      const others = targets(attic, wish.near, layout.items.filter((i) => i !== item));
      asked++;
      if (others.some((o) => between(footprint(item), o) <= NEAR_GAP)) kept++;
    }
  }
  return { kept, asked };
}

// Every position (0.1 m grid) that is acceptable for one item in the empty attic.
function positions(attic, type) {
  const c = CATALOG[type], out = [];
  const inRoom = (r) => r.x0 >= -1e-6 && r.y0 >= -1e-6 && r.x1 <= attic.width + 1e-6 && r.y1 <= attic.length + 1e-6;
  const steps = (max) => {
    const list = [];
    for (let k = 0; k <= max * 10 + 1e-6; k++) list.push(k / 10);
    if (max - list.at(-1) > 1e-6) list.push(Math.round(max * 100) / 100); // flush with the far wall
    return list;
  };
  // outermost positions under each slope, which usually fall between grid lines
  const inset = Math.ceil((Math.max(0, c.clear - attic.knee) / Math.tan((attic.pitch * Math.PI) / 180)) * 100 - 1e-6) / 100;
  for (const rot of [0, 90, 180, 270]) {
    const f = footprint({ type, x: 0, y: 0, rot });
    if (f.x1 > attic.width || f.y1 > attic.length) continue;
    const xs = [...steps(attic.width - f.x1), inset, Math.floor((attic.width - inset - f.x1) * 100 + 1e-6) / 100];
    for (const x of xs) {
      if (x < 0) continue;
      for (const y of steps(attic.length - f.y1)) {
        const item = { type, x, y, rot }, a = footprint(item), z = useZone(item);
        if (inRoom(a) && inRoom(z) && minHeight(attic, a) >= c.clear - 1e-6 && minHeight(attic, z) >= c.useHeight - 1e-6 &&
          !overlaps(a, attic.landing) && !attic.obstacles.some((o) => overlaps(a, o) || overlaps(z, o)))
          out.push(item);
      }
    }
  }
  return out;
}

const compatible = (a, b) => !overlaps(footprint(a), footprint(b)) &&
  !overlaps(useZone(a), footprint(b)) && !overlaps(footprint(a), useZone(b));

function cost(attic, wish, item, placed) {
  let total = Math.abs(alongFraction(attic, item, wish.against) - TARGET[wish.along]) * 4;
  if (wish.against !== 'free') total += (item.rot === FACING[wish.against] ? 0 : 10) + sideDistance(attic, item, wish.against) * 3;
  if (wish.near) {
    const others = targets(attic, wish.near, placed);
    if (others.length) total += Math.max(0, Math.min(...others.map((o) => between(footprint(item), o))) - 0.5) * 2;
  }
  return total;
}

// Best-first search with backtracking. "null" means this search found nothing, not that nothing exists.
export function place(attic, plan, { width = 25, budget = 400 } = {}) {
  const all = plan.items.map((wish) => positions(attic, wish.type));
  let checks = 0;
  const search = (placed) => {
    const k = placed.length;
    if (k === plan.items.length) {
      checks++;
      return checkLayout(attic, { items: placed }).valid ? placed : null;
    }
    const ranked = all[k].filter((c) => placed.every((p) => compatible(c, p)))
      .map((c) => ({ c, s: cost(attic, plan.items[k], c, placed) })).sort((a, b) => a.s - b.s);
    // keep candidates that differ by at least 0.3 m, so that backtracking really moves things
    const tried = [];
    for (const { c } of ranked) {
      if (tried.length >= width || checks >= budget) break;
      if (tried.some((t) => t.rot === c.rot && Math.abs(t.x - c.x) < 0.3 && Math.abs(t.y - c.y) < 0.3)) continue;
      tried.push(c);
      const done = search([...placed, c]);
      if (done) return done;
    }
    return null;
  };
  const items = search([]);
  return items ? { items } : null;
}

export function prompt(attic) {
  const where = (o) => `${o.type}: x ${o.x0} to ${o.x1} (of ${attic.width}), y ${o.y0} to ${o.y1} (of ${attic.length})`;
  return `You are designing how to use an attic with a symmetrical gable roof. Code will calculate all coordinates and check
headroom, collisions and walking access. You only make the design choices.

The attic is ${attic.width} m across the roof (x) and ${attic.length} m along the ridge (y).
Roof pitch ${attic.pitch} degrees, knee wall ${attic.knee} m, ridge height ${attic.ridge} m.
left_slope is the low side at x = 0, right_slope the low side at x = ${attic.width}.
start_gable is the full-height end wall at y = 0, end_gable the one at y = ${attic.length}.
${attic.obstacles.map(where).join('\n')}

Room use: ${attic.brief}. Place exactly these items: ${BRIEFS[attic.brief].join(', ')}.
Make creative use of the low space under the slopes, and zone the room so that it works well for a person.

For each item give:
- "against": ${AGAINST.join(' | ')} (the side its back stands against)
- "along": ${ALONG.join(' | ')} (position along the ridge; for a gable, from left to right)
- "near": null, "stair"${attic.obstacles.some((o) => o.type === 'chimney') ? ', "chimney"' : ''} or the type of another item
List the most important item first. Answer with JSON only:
{"concept":"one sentence","items":[{"type":"...","against":"...","along":"...","near":null}]}`;
}

export function randomPlan(attic, rng) {
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const types = [...BRIEFS[attic.brief]].sort(() => rng() - 0.5);
  const near = (type) => (rng() < 0.5 ? null : pick(['stair', ...types.filter((t) => t !== type)]));
  return { concept: 'random', items: types.map((type) => ({ type, against: pick(AGAINST), along: pick(ALONG), near: near(type) })) };
}

export async function solveIntent(attic, ask, repairs = 2) {
  const messages = [{ role: 'user', content: prompt(attic) }];
  const rounds = [];
  for (let round = 0; round <= repairs; round++) {
    const reply = await ask(messages);
    const parsed = parseLayout(reply); // finds the JSON object that has an "items" list
    let plan = parsed;
    if (parsed) {
      const concept = String(reply).replace(/<think>[\s\S]*?<\/think>/g, '').match(/"concept"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1] ?? '';
      plan = { concept, items: parsed.items };
    }
    const errors = checkPlan(attic, plan);
    const layout = errors.length ? null : place(attic, plan);
    rounds.push({ plan, errors, placed: !!layout, reply });
    if (layout) return { id: attic.id, valid: true, plan, layout, wishes: honoured(attic, plan, layout), rounds };
    messages.push(
      { role: 'assistant', content: String(reply) },
      { role: 'user', content: errors.length ? `Fix the format: ${errors.join('; ')}. Answer with JSON only.`
        : 'The code found no valid arrangement for these choices. Change some of them. Answer with JSON only.' },
    );
  }
  return { id: attic.id, valid: false, rounds };
}

export function summarise(results) {
  const answered = results.filter((r) => !r.failure), placed = answered.filter((r) => r.valid);
  const sum = (f) => placed.reduce((s, r) => s + f(r), 0);
  const choices = {};
  for (const r of placed) for (const w of r.plan.items) {
    choices[w.type] ??= {};
    choices[w.type][w.against] = (choices[w.type][w.against] ?? 0) + 1;
  }
  return {
    attics: results.length,
    answered: answered.length,
    validFirstPlan: placed.filter((r) => r.rounds.length === 1).length,
    validAfterRepairs: placed.length,
    wishesKept: sum((r) => r.wishes.kept),
    wishesAsked: sum((r) => r.wishes.asked),
    againstChoicesByItem: choices,
  };
}

async function main() {
  const option = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const split = option('split', 'val'), limit = Number(option('limit', 10)), repairs = Number(option('repairs', 2));
  const control = process.argv.includes('--random'), seed = Number(option('seed', 1));
  const temperature = Number(option('temperature', 0.7)), timeout = Number(option('timeout', 120)) * 1000;
  const think = !process.argv.includes('--no-think');
  const { LLM_URL: url, LLM_API_KEY: key, LLM_MODEL: model } = process.env;
  if (!control && (!url || !key || !model)) {
    console.error('Set LLM_URL, LLM_API_KEY and LLM_MODEL (node --env-file=../../server/.env), or use --random');
    process.exit(2);
  }
  const here = fileURLToPath(new URL('.', import.meta.url));
  const attics = readFileSync(join(here, 'data', `${split}.jsonl`), 'utf8').split('\n').filter(Boolean).slice(0, limit).map((l) => JSON.parse(l));
  const rng = random(seed);
  const ask = control ? null : modelClient({ url, key, model, temperature, timeout, think });
  const label = control ? 'random' : model;
  console.log(`${control ? 'random control' : `model ${model} at ${new globalThis.URL(url).host}`}; ${attics.length} attics from ${split}`);
  const out = join(here, 'data', 'runs');
  mkdirSync(out, { recursive: true });
  const file = join(out, `intent-${control ? 'random' : 'model'}-${split}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const results = [];
  let failuresInARow = 0;
  for (const attic of attics) {
    let result;
    try {
      result = await solveIntent(attic, control ? async () => JSON.stringify(randomPlan(attic, rng)) : ask, repairs);
      failuresInARow = 0;
    } catch (e) {
      result = { id: attic.id, failure: e.cause?.code ?? e.message };
      failuresInARow++;
    }
    result.attic = attic; // kept with the result so that watch.py can verify it on its own
    results.push(result);
    console.log(`${attic.id}: ${result.failure ? `no answer (${result.failure})` : result.valid ? `valid after ${result.rounds.length} plan(s), wishes ${result.wishes.kept}/${result.wishes.asked}` : 'no layout found'}`);
    writeFileSync(file, JSON.stringify({ model: label, split, repairs, temperature, think, seed, summary: summarise(results), results }, null, 2));
    if (failuresInARow === 2) { console.log('Stopping: two requests in a row failed.'); break; }
  }
  console.log(JSON.stringify(summarise(results)));
  console.log(`saved ${file}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
