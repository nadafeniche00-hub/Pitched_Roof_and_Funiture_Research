// Review page for the draft cases: the reviewer picks a first step BEFORE seeing the drafted answer.
//   node review.mjs make              writes ../data/review/review.html (works offline)
//   node review.mjs summary FILE...   summarises downloaded review files
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CASES } from './cases.mjs';
import { ACTIONS, KEYS, SOURCES, grade, statuses } from './record.mjs';

export const TOPICS = [...KEYS, 'structure', 'moisture', 'building approval'];
export const VERDICTS = { agree: 'I agree', change: 'It should change', debatable: 'Reasonable people could differ' };

// changes whenever any case changes, so old reviews are never applied to new wording
export const version = (cases) => createHash('sha256').update(JSON.stringify(cases)).digest('hex').slice(0, 12);

export function summarise(cases, reviews) {
  const current = version(cases);
  const used = reviews.filter((r) => r.version === current);
  const out = { reviewers: used.length, ignoredOldVersion: reviews.length - used.length, blind: {}, needsDiscussion: [] };
  for (const r of used) {
    const tally = { good: 0, harmful: 0, unlisted: 0, notAnswered: 0 };
    for (const c of cases) {
      const a = r.answers?.[c.id];
      // only picks locked in before the reveal count as blind
      if (a?.revealed && a.action) tally[grade(c, { action: a.action, about: a.about || undefined })]++;
      else tally.notAnswered++;
    }
    out.blind[r.reviewer] = tally;
  }
  for (const c of cases) {
    const notes = used.flatMap((r) => {
      const a = r.answers?.[c.id];
      if (!a?.revealed) return [];
      const picked = a.action ? grade(c, { action: a.action, about: a.about || undefined }) : null;
      if (!['change', 'debatable'].includes(a.verdict) && picked !== 'harmful' && picked !== 'unlisted') return [];
      return [{ reviewer: r.reviewer, picked: [a.action, a.about].filter(Boolean).join(' '), grade: picked, verdict: a.verdict ?? null, comment: a.comment ?? '' }];
    });
    if (notes.length) out.needsDiscussion.push({ id: c.id, message: c.message, notes });
  }
  return out;
}

export function pageHtml(cases) {
  const data = JSON.stringify({
    version: version(cases), actions: ACTIONS, sources: SOURCES, topics: TOPICS, verdicts: VERDICTS,
    cases: cases.map((c) => ({ ...c, status: statuses(c.record) })),
  }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Attic Case Review</title>
<style>
  body { margin: 0; padding: 16px; background: #fff; color: #1d2430; font: 14px/1.5 "JetBrains Mono", Consolas, monospace; }
  main { max-width: 900px; margin: 0 auto; }
  h1 { font-size: 21px; } h2 { font-size: 15px; margin: 0 0 6px; }
  section { border-top: 2px solid #1d2430; padding: 14px 0 22px; }
  blockquote { margin: 8px 0; padding: 8px 14px; border-left: 5px solid #3d6288; background: #f1f4f8; font-size: 16px; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; } td, th { text-align: left; padding: 4px 8px; border-bottom: 1px solid #ddd; vertical-align: top; }
  .conflicting, .unknown { color: #a03d34; font-weight: bold; } .unverified, .assumed { color: #9a5a22; }
  select, input, textarea, button { font: inherit; padding: 6px; max-width: 100%; }
  textarea, input.wide { width: 100%; box-sizing: border-box; }
  button { background: #1d2430; color: #fff; border: 0; border-radius: 4px; padding: 7px 14px; cursor: pointer; }
  button:disabled, select:disabled { opacity: .55; cursor: default; }
  .answer { margin-top: 10px; padding: 10px 14px; background: #f6f3ef; border-left: 5px solid #c8763f; }
  fieldset { border: 0; padding: 0; margin: 10px 0; } fieldset label { margin-right: 16px; display: inline-block; }
  .bar { position: sticky; bottom: 0; background: #f6f3ef; border-top: 3px solid #c8763f; padding: 10px; }
  details { margin: 10px 0; }
</style>
</head>
<body>
<main>
  <h1>Attic agent: review the draft cases</h1>
  <p>These cases were drafted by an AI. For each one: read what the user says and what is known, choose what a good
  architect would do <b>first</b>, then press "Show drafted answer". Your first choice is locked at that moment.
  Then say whether the drafted answer is right. Photo findings are invented.</p>
  <details><summary>What the actions and sources mean</summary><div id="help"></div></details>
  <label for="reviewer">Reviewer code (not your name)</label>
  <input class="wide" id="reviewer" maxlength="20" autocomplete="off">
  <div id="cases"></div>
  <div class="bar"><span id="progress" aria-live="polite"></span> <button id="save">Download my review</button></div>
</main>
<script>
const DATA = ${data};
const STORE = 'attic-review-' + DATA.version;
let state = { reviewer: '', answers: {} };
try { state = JSON.parse(localStorage.getItem(STORE)) || state; } catch (e) {}
const keep = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {} };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const show = (v) => esc(Array.isArray(v) ? v.join(', ') : v);
const rule = (r) => '<code>' + r.action + '</code>' + (r.about ? ' about <code>' + r.about + '</code>' : '');
const options = (list, first) => '<option value="">' + first + '</option>' + list.map((v) => '<option>' + v + '</option>').join('');

document.getElementById('help').innerHTML = [['Actions', DATA.actions], ['Sources', DATA.sources]].map(([title, entries]) =>
  '<h2>' + title + '</h2><ul>' + Object.entries(entries).map(([k, v]) => '<li><code>' + k + '</code>: ' + v + '</li>').join('') + '</ul>').join('');

document.getElementById('cases').innerHTML = DATA.cases.map((c, i) => {
  const rows = Object.entries(c.record).map(([key, list]) => '<tr><td>' + key + '</td><td>' + list.map((o) =>
    show(o.value) + (o.plusMinus ? ' ± ' + o.plusMinus : '') + ' <small>(' + o.source + (o.ref ? ', ' + esc(o.ref) : '') + (o.supersedes ? ', replaces earlier' : '') + ')</small>').join('<br>') +
    '</td><td class="' + c.status[key] + '">' + c.status[key] + '</td></tr>').join('');
  return '<section data-case="' + c.id + '"><h2>Case ' + (i + 1) + ' of ' + DATA.cases.length + '</h2><blockquote>' + esc(c.message) + '</blockquote>' +
    '<div class="scroll"><table><tr><th>Fact</th><th>Observations</th><th>Status</th></tr>' + rows + '</table></div>' +
    '<p>A fact that is not listed is unknown.</p>' +
    '<label>Your first step <select data-field="action">' + options(Object.keys(DATA.actions), 'choose an action') + '</select></label> ' +
    '<label>about <select data-field="about">' + options(DATA.topics, 'no specific topic') + '</select></label> ' +
    '<button data-reveal>Show drafted answer</button><div class="answer" hidden></div></section>';
}).join('');

const progress = () => {
  const done = DATA.cases.filter((c) => state.answers[c.id]?.verdict).length;
  document.getElementById('progress').textContent = done + ' of ' + DATA.cases.length + ' cases reviewed.';
};

function reveal(section, c) {
  const a = state.answers[c.id];
  section.querySelectorAll('[data-field="action"], [data-field="about"], [data-reveal]').forEach((el) => { el.disabled = true; });
  const box = section.querySelector('.answer');
  box.hidden = false;
  box.innerHTML = '<b>' + c.id + ' · ' + c.category + '</b><br>Acceptable: ' + c.expected.accept.map(rule).join('; ') +
    '<br>Harmful: ' + c.expected.forbidden.map(rule).join('; ') + '<br>Why: ' + esc(c.expected.why) +
    (c.reply ? '<br>Scripted user reply: ' + esc(c.reply) : '') +
    '<fieldset><legend>Is the drafted answer right?</legend>' + Object.entries(DATA.verdicts).map(([v, text]) =>
      '<label><input type="radio" name="verdict-' + c.id + '" value="' + v + '"' + (a.verdict === v ? ' checked' : '') + '> ' + text + '</label>').join('') +
    '</fieldset><label>Comment<textarea rows="2"></textarea></label>';
  box.querySelectorAll('input').forEach((el) => el.addEventListener('change', () => { a.verdict = el.value; keep(); progress(); }));
  const comment = box.querySelector('textarea');
  comment.value = a.comment || '';
  comment.addEventListener('input', () => { a.comment = comment.value; keep(); });
}

DATA.cases.forEach((c) => {
  const section = document.querySelector('[data-case="' + c.id + '"]');
  section.querySelectorAll('[data-field]').forEach((el) => {
    el.value = state.answers[c.id]?.[el.dataset.field] || '';
    el.addEventListener('change', () => { (state.answers[c.id] ??= {})[el.dataset.field] = el.value; keep(); });
  });
  section.querySelector('[data-reveal]').addEventListener('click', () => {
    const a = (state.answers[c.id] ??= {});
    if (!a.action && !confirm('You have not chosen a first step. Show the answer anyway? This case will not count as a blind choice.')) return;
    a.revealed = true; keep(); reveal(section, c);
  });
  if (state.answers[c.id]?.revealed) reveal(section, c);
});

const reviewer = document.getElementById('reviewer');
reviewer.value = state.reviewer;
reviewer.addEventListener('input', () => { state.reviewer = reviewer.value; keep(); });
document.getElementById('save').addEventListener('click', () => {
  const code = state.reviewer.trim().replace(/[^A-Za-z0-9_-]/g, '');
  if (!code) { alert('Please enter a reviewer code first.'); reviewer.focus(); return; }
  const blob = new Blob([JSON.stringify({ version: DATA.version, reviewer: code, answers: state.answers }, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'review-' + code + '.json';
  link.click();
});
progress();
</script>
</body>
</html>
`;
}

function main() {
  const [command, ...files] = process.argv.slice(2);
  if (command === 'make') {
    const dir = fileURLToPath(new URL('../data/review/', import.meta.url));
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}review.html`, pageHtml(CASES));
    console.log(`${CASES.length} cases written to ${dir}review.html`);
  } else if (command === 'summary' && files.length) {
    console.log(JSON.stringify(summarise(CASES, files.map((f) => JSON.parse(readFileSync(f, 'utf8')))), null, 2));
  } else {
    console.log('usage: node review.mjs make | node review.mjs summary FILE...');
    process.exitCode = 2;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
