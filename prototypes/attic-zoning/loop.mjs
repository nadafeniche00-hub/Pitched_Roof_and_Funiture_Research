// Propose -> check -> repair: the model proposes a layout, layout.mjs judges it, errors go back.
//   node --env-file=../../server/.env loop.mjs [--split val] [--limit 3] [--repairs 3] [--temperature 0.7]
//   [--timeout 180] (seconds per reply)  [--no-think]
// Uses LLM_URL, LLM_API_KEY, LLM_MODEL (same as the app). The key is never printed or stored.
// A variable already set in the shell wins over the --env-file value.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BRIEFS, CATALOG, WALK, checkLayout, footprint, minHeight, useZone } from './layout.mjs';

const n = (v) => Number(v.toFixed(2));

// The x range in which a rectangle's two edges both have at least `height` of roof.
function xRange(attic, height) {
  const inset = Math.max(0, height - attic.knee) / Math.tan((attic.pitch * Math.PI) / 180);
  return [Math.ceil(inset * 100 - 1e-6) / 100, Math.floor((attic.width - inset) * 100 + 1e-6) / 100];
}

export function prompt(attic) {
  const range = (h) => { const [a, b] = xRange(attic, h); return a <= b ? `x ${a} to ${b}` : 'nowhere'; };
  const furniture = [...new Set(BRIEFS[attic.brief])].map((type) => {
    const c = CATALOG[type];
    return `- ${type}: front width ${c.w}, depth ${c.d}. Footprint must lie within ${range(c.clear)}. ` +
      `Free zone in front: ${c.use} deep, as wide as the item, within ${range(c.useHeight)}.`;
  }).join('\n');
  const solid = (o) => `- ${o.type ?? 'stair landing'}: x ${o.x0} to ${o.x1}, y ${o.y0} to ${o.y1}`;
  return `Furnish an attic with a symmetrical gable roof. Units are metres.
x runs across the roof from 0 to ${attic.width}. y runs along the ridge from 0 to ${attic.length}.
The roof is low near x = 0 and x = ${attic.width}.

Required furniture (${attic.brief}): ${BRIEFS[attic.brief].join(', ')}
${furniture}

Blocked rectangles (no furniture and no free zone on them):
${attic.obstacles.map(solid).join('\n')}
Keep furniture off the stair landing (free zones may use it):
${solid(attic.landing)}

Rules: x, y of an item is the MINIMUM corner of its footprint after rotation.
rot is the direction the front faces: 0 = +y, 90 = +x, 180 = -y, 270 = -x.
For rot 0 or 180 the footprint is (front width along x, depth along y). For rot 90 or 270 it is swapped.
The free zone starts at the front edge. Footprints must not overlap each other or any free zone.
Footprints and free zones stay inside the room.
A person ${2 * WALK.radius} m wide must be able to walk from the stair landing to near every item
where the roof is at least ${WALK.headroom} m high.

Use the awkward low space well. Answer with JSON only:
{"items":[{"type":"...","x":0,"y":0,"rot":0}]}`;
}

// The first complete JSON object with an "items" list; reasoning text around it is ignored.
export function parseLayout(reply) {
  const s = String(reply ?? '').replace(/<think>[\s\S]*?<\/think>/g, '');
  for (let a = s.indexOf('{'); a >= 0; a = s.indexOf('{', a + 1)) {
    for (let b = s.lastIndexOf('}'); b > a; b = s.lastIndexOf('}', b - 1)) {
      try {
        const j = JSON.parse(s.slice(a, b + 1));
        if (Array.isArray(j.items)) return { items: j.items };
      } catch { /* a shorter slice may parse */ }
    }
  }
  return null;
}

// Error codes -> sentences with the measured numbers, so the model can correct itself.
export function explain(attic, layout, errors) {
  const span = (r) => `x ${n(r.x0)} to ${n(r.x1)}, y ${n(r.y0)} to ${n(r.y1)}`;
  return errors.map((error) => {
    const cut = error.indexOf(':');
    const code = error.slice(0, cut), detail = error.slice(cut + 1);
    if (code === 'format') return `- Wrong format: ${detail}`;
    if (code === 'missing') return `- Required item missing: ${detail}`;
    const index = Number(detail.match(/#(\d+)/)?.[1]);
    const item = layout.items[index];
    if (!item) return `- ${error}: the stair landing is not walkable`;
    const c = CATALOG[item.type], f = footprint(item), z = useZone(item), name = `Item ${index} (${item.type})`;
    const room = `the room is x 0 to ${attic.width}, y 0 to ${attic.length}`;
    switch (code) {
      case 'outside': return `- ${name}: footprint ${span(f)} leaves the room; ${room}`;
      case 'headroom': return `- ${name}: roof over footprint ${span(f)} drops to ${n(minHeight(attic, f))} m, needs ${c.clear} m`;
      case 'obstacle': return `- ${name}: footprint ${span(f)} overlaps a blocked rectangle`;
      case 'landing': return `- ${name}: footprint ${span(f)} covers the stair landing`;
      case 'collision': return `- ${error.slice(cut + 1)}: footprints overlap`;
      case 'use_blocked': return `- ${name}: free zone ${span(z)} is blocked or leaves the room; ${room}`;
      case 'use_headroom': return `- ${name}: roof over free zone ${span(z)} drops to ${n(minHeight(attic, z))} m, needs ${c.useHeight} m`;
      case 'access': return `- ${name}: a person cannot walk from the stair to its free zone ${span(z)}`;
      default: return `- ${error}`;
    }
  }).join('\n');
}

// `ask` takes the message list and resolves to the model's text, so tests can fake it.
export async function solve(attic, ask, repairs = 3) {
  const messages = [{ role: 'user', content: prompt(attic) }];
  const rounds = [];
  for (let round = 0; round <= repairs; round++) {
    const reply = await ask(messages);
    const layout = parseLayout(reply);
    const result = layout ? checkLayout(attic, layout) : { valid: false, errors: ['format:no JSON with an items list'] };
    rounds.push({ layout, errors: result.errors, reply });
    if (result.valid) return { id: attic.id, valid: true, rounds, layout };
    messages.push(
      { role: 'assistant', content: String(reply) },
      { role: 'user', content: `The checker rejected this layout:\n${explain(attic, layout ?? { items: [] }, result.errors)}\nFix these and keep what already works. Answer with the complete JSON only.` },
    );
  }
  return { id: attic.id, valid: false, rounds, layout: null };
}

export function summarise(results) {
  const answered = results.filter((r) => !r.failure);
  const codes = {};
  for (const r of answered) for (const round of r.rounds) for (const e of round.errors) {
    const code = e.split(':')[0];
    codes[code] = (codes[code] ?? 0) + 1;
  }
  return {
    attics: results.length,
    answered: answered.length,
    validFirstTry: answered.filter((r) => r.valid && r.rounds.length === 1).length,
    validAfterRepairs: answered.filter((r) => r.valid).length,
    errorsSeen: codes,
  };
}

export function modelClient({ url, key, model, temperature = 0.7, timeout = 180000, think = true }) {
  return async (messages) => {
    const r = await fetch(`${url.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      // chat_template_kwargs is how vLLM switches Qwen's reasoning off; other servers may ignore it
      body: JSON.stringify({ model, messages, temperature, stream: false, ...(think ? {} : { chat_template_kwargs: { enable_thinking: false } }) }),
      signal: AbortSignal.timeout(timeout),
    });
    if (!r.ok) throw new Error(`the model server answered ${r.status}`);
    const content = (await r.json()).choices?.[0]?.message?.content;
    if (!content) throw new Error('the model server sent an empty answer');
    return content;
  };
}

async function main() {
  const option = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const split = option('split', 'val'), limit = Number(option('limit', 3));
  const repairs = Number(option('repairs', 3)), temperature = Number(option('temperature', 0.7));
  const timeout = Number(option('timeout', 180)) * 1000, think = !process.argv.includes('--no-think');
  const { LLM_URL: url, LLM_API_KEY: key, LLM_MODEL: model } = process.env;
  if (!url || !key || !model) {
    console.error('Set LLM_URL, LLM_API_KEY and LLM_MODEL, or run with node --env-file=../../server/.env');
    process.exit(2);
  }
  const here = fileURLToPath(new URL('.', import.meta.url));
  const attics = readFileSync(join(here, 'data', `${split}.jsonl`), 'utf8').split('\n').filter(Boolean).slice(0, limit).map((l) => JSON.parse(l));
  console.log(`model ${model} at ${new globalThis.URL(url).host}; ${attics.length} attics from ${split}, up to ${repairs} repairs`);

  const ask = modelClient({ url, key, model, temperature, timeout, think });
  const out = join(here, 'data', 'runs');
  mkdirSync(out, { recursive: true });
  const file = join(out, `${split}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const results = [];
  let failuresInARow = 0;
  for (const attic of attics) {
    const t0 = Date.now();
    let result;
    try {
      result = await solve(attic, ask, repairs);
      failuresInARow = 0;
    } catch (e) {
      result = { id: attic.id, failure: e.cause?.code ?? e.message };
      failuresInARow++;
    }
    result.seconds = Math.round((Date.now() - t0) / 1000);
    result.attic = attic; // lets watch.py verify the layout on its own
    results.push(result);
    console.log(`${attic.id}: ${result.failure ? `no answer (${result.failure})` : `${result.valid ? 'valid' : 'invalid'} after ${result.rounds.length} reply(s)`}, ${result.seconds} s`);
    writeFileSync(file, JSON.stringify({ model, split, repairs, temperature, think, timeoutSeconds: timeout / 1000, summary: summarise(results), results }, null, 2));
    if (failuresInARow === 2) { console.log('Stopping: two requests in a row failed.'); break; }
  }
  console.log(JSON.stringify(summarise(results)));
  console.log(`saved ${file}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();

