// Blind A/B rating of layouts: Qwen's design choices against random ones (same solver for both).
//   node rating.mjs make [--pairs 20] [--seed 1]     writes data/rating/sheet.html and key.json
//   node rating.mjs score                            reads data/rating/responses/*.json
// Give raters ONLY sheet.html. key.json says who made which layout.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CATALOG, footprint, useZone } from './layout.mjs';
import { random } from './generate.mjs';

export const QUESTIONS = {
  useful: 'Which would work better for the person using this room?',
  original: 'Which uses the space in a more original way?',
};
const ANSWERS = ['A', 'B', 'same', 'unsure'];
const NAMES = {
  bed_double: 'Double bed', bed_single: 'Single bed', desk: 'Desk', wardrobe: 'Wardrobe',
  sofa: 'Sofa', low_shelf: 'Low shelf', knee_drawers: 'Drawers',
};

function shuffle(list, rng) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const signature = (layout) => layout.items.map((i) => `${i.type},${i.x},${i.y},${i.rot}`).sort().join(';');

// Only geometry goes into the sheet: no ids, concepts, wishes or model names.
const drawable = (layout) => shuffle(layout.items, random(1))
  .map((i) => ({ name: NAMES[i.type], foot: footprint(i), zone: useZone(i) }))
  .sort((a, b) => a.name.localeCompare(b.name));

export function makePairs(modelRun, randomRun, count, seed) {
  const rng = random(seed);
  const other = new Map(randomRun.results.filter((r) => r.valid).map((r) => [r.id, r]));
  const usable = modelRun.results.filter((r) => r.valid && other.has(r.id) &&
    signature(r.layout) !== signature(other.get(r.id).layout));
  const chosen = shuffle(usable, rng).slice(0, count);
  // The model is on side A in half of the pairs, in random order.
  const sides = shuffle(chosen.map((_, i) => (i % 2 ? 'A' : 'B')), rng);
  const pairs = [], key = [];
  chosen.forEach((r, i) => {
    const { width, length, pitch, knee, ridge, brief, obstacles, landing } = r.attic;
    const mine = drawable(r.layout), theirs = drawable(other.get(r.id).layout);
    const modelSide = sides[i];
    pairs.push({
      pair: i + 1, attic: { width, length, pitch, knee, ridge, brief, obstacles, landing },
      A: modelSide === 'A' ? mine : theirs, B: modelSide === 'A' ? theirs : mine,
    });
    key.push({ pair: i + 1, atticId: r.id, model: modelSide, random: modelSide === 'A' ? 'B' : 'A' });
  });
  return { pairs, key };
}

// Two-sided exact sign test: how surprising is a split this uneven if both were equally good?
export function signTest(a, b) {
  const n = a + b;
  if (!n) return 1;
  let term = 0.5 ** n, tail = 0;
  for (let k = 0; k <= Math.min(a, b); k++) {
    tail += term;
    term *= (n - k) / (k + 1);
  }
  return Math.min(1, 2 * tail);
}

// Each PAIR counts once (majority of its raters), because several raters of one pair are not independent.
export function score(key, sheetId, responses) {
  const good = responses.filter((r) => r.sheetId === sheetId);
  const out = { raters: good.length, ignoredFromOtherSheets: responses.length - good.length, questions: {} };
  for (const question of Object.keys(QUESTIONS)) {
    const votes = { model: 0, random: 0, same: 0, unsure: 0 };
    const pairs = { model: 0, random: 0, tied: 0 };
    for (const k of key) {
      let balance = 0, seen = 0;
      for (const r of good) {
        const answer = r.answers?.[k.pair]?.[question];
        if (!ANSWERS.includes(answer)) continue;
        seen++;
        if (answer === k.model) { votes.model++; balance++; }
        else if (answer === k.random) { votes.random++; balance--; }
        else votes[answer]++;
      }
      if (seen) pairs[balance > 0 ? 'model' : balance < 0 ? 'random' : 'tied']++;
    }
    out.questions[question] = { votes, pairs, signTestP: Number(signTest(pairs.model, pairs.random).toFixed(4)) };
  }
  return out;
}

export function sheetHtml(pairs, sheetId) {
  const data = JSON.stringify({ sheetId, pairs, questions: QUESTIONS }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Attic Layout Rating</title>
<style>
  body { margin: 0; padding: 16px; background: #fff; color: #1d2430; font: 15px/1.5 "JetBrains Mono", Consolas, monospace; }
  main { max-width: 1000px; margin: 0 auto; }
  h1 { font-size: 21px; } h2 { font-size: 16px; margin: 36px 0 6px; border-top: 2px solid #1d2430; padding-top: 12px; }
  .plans { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 24px; align-items: start; }
  figure { margin: 0; } figcaption { font-weight: bold; font-size: 18px; }
  svg { width: 100%; height: auto; max-height: 620px; }
  fieldset { border: 0; padding: 0; margin: 12px 0; } legend { padding: 0; margin-bottom: 4px; }
  fieldset label { display: inline-block; margin: 0 8px 6px 0; padding: 6px 14px; border: 1px solid #8a94a3; border-radius: 4px; cursor: pointer; }
  fieldset label:has(:checked) { background: #3d6288; border-color: #3d6288; color: #fff; }
  textarea, input[type=text] { width: 100%; box-sizing: border-box; font: inherit; padding: 6px; }
  .bar { position: sticky; bottom: 0; background: #f6f3ef; border-top: 3px solid #c8763f; padding: 10px; margin-top: 32px; }
  button { font: inherit; padding: 8px 16px; background: #1d2430; color: #fff; border: 0; border-radius: 4px; cursor: pointer; }
</style>
</head>
<body>
<main>
  <h1>Attic layout rating</h1>
  <p>Each pair shows two layouts, A and B, for the same attic and the same use. All of them passed the same geometry
  checks. Judge only what you see. There are no right answers; "same" and "can't tell" are fine.</p>
  <p>You are looking down on the attic. The roof is lowest at the left and right edges and highest along the dashed
  middle line. Darker shading means less headroom: under 1.0 m, 1.0 to 1.5 m, 1.5 to 2.0 m. White is over 2.0 m.
  The dotted area beside each item is the free space in front of it. A small grey square is a chimney. The grey
  dashed box next to the stair is the stair landing.</p>
  <label for="rater">Your rater code (not your name), for example R1</label>
  <input type="text" id="rater" maxlength="20" autocomplete="off">
  <div id="pairs"></div>
  <div class="bar"><span id="progress" aria-live="polite"></span> <button id="save">Download my answers</button></div>
</main>
<script>
const DATA = ${data};
const STORE = 'attic-rating-' + DATA.sheetId;
let state = { rater: '', answers: {} };
try { state = JSON.parse(localStorage.getItem(STORE)) || state; } catch (e) {}
const keep = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {} };

function plan(attic, items, label) {
  const W = attic.width, L = attic.length, slope = Math.tan(attic.pitch * Math.PI / 180);
  const r = (b, style) => '<rect x="' + b.x0 + '" y="' + b.y0 + '" width="' + (b.x1 - b.x0) + '" height="' + (b.y1 - b.y0) + '" ' + style + '/>';
  const t = (x, y, s, size) => '<text x="' + x + '" y="' + y + '" font-size="' + size + '" text-anchor="middle" dominant-baseline="middle" fill="#1d2430">' + s + '</text>';
  let out = '';
  [[2.0, '#e4e9f0'], [1.5, '#c9d3df'], [1.0, '#a9b8ca']].forEach(([h, colour]) => {
    const w = Math.min(W / 2, Math.max(0, (h - attic.knee) / slope));
    out += r({ x0: 0, y0: 0, x1: w, y1: L }, 'fill="' + colour + '"') + r({ x0: W - w, y0: 0, x1: W, y1: L }, 'fill="' + colour + '"');
  });
  out += '<line x1="' + W / 2 + '" y1="0" x2="' + W / 2 + '" y2="' + L + '" stroke="#7b8492" stroke-width="0.03" stroke-dasharray="0.2 0.15"/>';
  out += r({ x0: 0, y0: 0, x1: W, y1: L }, 'fill="none" stroke="#1d2430" stroke-width="0.08"');
  attic.obstacles.forEach((o) => {
    out += r(o, 'fill="#5b6573"');
    const cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2;
    if (o.type === 'stair') out += '<text transform="translate(' + cx + ' ' + cy + ') rotate(90)" font-size="0.32" text-anchor="middle" dominant-baseline="middle" fill="#fff">Stair</text>';
  });
  out += r(attic.landing, 'fill="none" stroke="#5b6573" stroke-width="0.04" stroke-dasharray="0.1 0.08"');
  items.forEach((i) => { out += r(i.zone, 'fill="none" stroke="#c8763f" stroke-width="0.04" stroke-dasharray="0.04 0.09"'); });
  items.forEach((i) => {
    const f = i.foot, cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2, tall = f.y1 - f.y0 > f.x1 - f.x0;
    out += r(f, 'fill="#e8b98f" stroke="#1d2430" stroke-width="0.04"');
    out += '<text transform="translate(' + cx + ' ' + cy + ')' + (tall ? ' rotate(90)' : '') + '" font-size="0.26" text-anchor="middle" dominant-baseline="middle" fill="#1d2430">' + i.name + '</text>';
  });
  return '<figure><figcaption>' + label + '</figcaption><svg role="img" aria-label="Layout ' + label + '" viewBox="-0.1 -0.1 ' + (W + 0.2) + ' ' + (L + 0.2) + '">' + out + '</svg></figure>';
}

const choices = [['A', 'A'], ['B', 'B'], ['same', 'Same'], ['unsure', "Can't tell"]];
document.getElementById('pairs').innerHTML = DATA.pairs.map((p) => {
  const a = p.attic;
  return '<section><h2>Pair ' + p.pair + ' of ' + DATA.pairs.length + ': ' + ({ bedroom: 'bedroom', study: 'study', guest: 'guest room', kids: 'children\u2019s room' })[a.brief] + '</h2>' +
    '<div>' + a.width + ' × ' + a.length + ' m, roof ' + a.pitch + '°, knee wall ' + a.knee + ' m, ridge ' + a.ridge + ' m</div>' +
    '<div class="plans">' + plan(a, p.A, 'A') + plan(a, p.B, 'B') + '</div>' +
    Object.entries(DATA.questions).map(([q, text]) => '<fieldset><legend>' + text + '</legend>' +
      choices.map(([v, name]) => '<label><input type="radio" name="' + p.pair + '-' + q + '" data-pair="' + p.pair + '" data-q="' + q + '" value="' + v + '"> ' + name + '</label>').join('') + '</fieldset>').join('') +
    '<label>Comment (optional)<textarea rows="2" data-pair="' + p.pair + '" data-q="comment"></textarea></label></section>';
}).join('');

const total = DATA.pairs.length * Object.keys(DATA.questions).length;
const answered = () => Object.values(state.answers).reduce((s, a) => s + Object.keys(DATA.questions).filter((q) => a[q]).length, 0);
const progress = () => { document.getElementById('progress').textContent = answered() + ' of ' + total + ' questions answered.'; };

document.querySelectorAll('[data-pair]').forEach((el) => {
  const saved = state.answers[el.dataset.pair]?.[el.dataset.q];
  if (el.type === 'radio') el.checked = saved === el.value;
  else if (saved) el.value = saved;
  el.addEventListener('input', () => {
    (state.answers[el.dataset.pair] ??= {})[el.dataset.q] = el.value;
    keep(); progress();
  });
});
const rater = document.getElementById('rater');
rater.value = state.rater;
rater.addEventListener('input', () => { state.rater = rater.value; keep(); });
document.getElementById('save').addEventListener('click', () => {
  const code = state.rater.trim().replace(/[^A-Za-z0-9_-]/g, '');
  if (!code) { alert('Please enter a rater code first.'); rater.focus(); return; }
  if (answered() < total && !confirm((total - answered()) + ' questions are unanswered. Download anyway?')) return;
  const blob = new Blob([JSON.stringify({ sheetId: DATA.sheetId, rater: code, answers: state.answers }, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'ratings-' + code + '.json';
  link.click();
});
progress();
</script>
</body>
</html>
`;
}

function latestRun(dir, wanted) {
  const found = readdirSync(dir).filter((f) => f.startsWith('intent-') && f.endsWith('.json')).sort().reverse()
    .map((f) => ({ file: f, ...JSON.parse(readFileSync(join(dir, f), 'utf8')) })).find(wanted);
  if (!found) throw new Error(`no matching run in ${dir}; run intent.mjs first`);
  return found;
}

function main() {
  const option = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
  const here = fileURLToPath(new URL('.', import.meta.url));
  const dir = join(here, 'data', 'rating'), keyFile = join(dir, 'key.json'), responses = join(dir, 'responses');
  const command = process.argv[2];
  if (command === 'make') {
    const count = Number(option('pairs', 20)), seed = Number(option('seed', 1));
    // answers already collected belong to the existing sheet: do not replace it underneath them
    if (existsSync(responses) && readdirSync(responses).length && !process.argv.includes('--replace'))
      throw new Error('data/rating/responses already has answers; move them first, or pass --replace');
    const runs = join(here, 'data', 'runs');
    const model = latestRun(runs, (r) => r.model !== 'random' && r.split === 'val' && r.results.length === 44);
    const control = latestRun(runs, (r) => r.model === 'random' && r.split === 'val' && r.seed === 1 && r.results.length === 44);
    const { pairs, key } = makePairs(model, control, count, seed);
    const sheetId = `s${seed}-${pairs.length}-${Date.now().toString(36)}`;
    mkdirSync(responses, { recursive: true });
    writeFileSync(join(dir, 'sheet.html'), sheetHtml(pairs, sheetId));
    writeFileSync(keyFile, JSON.stringify({ sheetId, seed, model: model.model, modelRun: model.file, randomRun: control.file, key }, null, 2));
    console.log(`${pairs.length} pairs written to ${join(dir, 'sheet.html')}\nGive raters only sheet.html. Put their downloaded files in ${responses}`);
  } else if (command === 'score') {
    const { sheetId, key } = JSON.parse(readFileSync(keyFile, 'utf8'));
    const files = existsSync(responses) ? readdirSync(responses).filter((f) => f.endsWith('.json')) : [];
    if (!files.length) { console.log(`No answers yet. Put the downloaded files in ${responses}`); return; }
    // one response per rater code: a later file (by name) replaces an earlier one
    const byRater = new Map(files.sort().map((f) => { const r = JSON.parse(readFileSync(join(responses, f), 'utf8')); return [r.rater, r]; }));
    console.log(JSON.stringify(score(key, sheetId, [...byRater.values()]), null, 2));
  } else {
    console.log('usage: node rating.mjs make [--pairs 20] [--seed 1] | node rating.mjs score');
    process.exitCode = 2;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
