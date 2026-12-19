import express from 'express';
try { process.loadEnvFile(new URL('./.env', import.meta.url)); } catch { /* no server/.env: the model paths stay off */ }
import cors from 'cors';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFile } from 'node:child_process';
import { evaluate, solve, sanitizeRoom, sanitizeItems, DEFAULT_RULES } from '../shared/engine.js';
import { sanitizeSite } from '../shared/site.js';
import { sanitizeLph } from '../shared/lph.js';
import { CATALOG, PROGRAMS } from '../shared/catalog.js';
import { PRESETS, presetFromTemplate } from '../shared/presets.js';
import { db, zoneClasses } from './db.js';
import { windFor, cachedCells } from './wind.js';
import { searchProducts, getProduct, facets, searchGlossary, upsertProduct, seed } from './library.js';
import { scrapeUrl } from './scrape.js';
import { guessType } from '../shared/furnitureTypes.js';
import { aiStatus, briefFromText, planFromSketch, roofFromPhoto, analyzeProvidedPlan } from './ai.js';
import { devOnly } from './devOnly.js';
import { readBubbles } from './bubbles.js';
import { runPitchWise, runQuick, askCreativeSolutions } from './pitchwise.js';
import { watchPlan } from '../shared/watcher.js';
import { listSavedSessions, saveSessionRecord, deleteSavedSession } from './sessionsStore.js';

const app = express();
app.use(cors());
// a sketch photo is big: this route takes its own, larger body before the general small limit applies
app.post('/api/ai/sketch', express.json({ limit: '12mb' }), async (req, res) => {
  try { res.json(await planFromSketch(req.body?.image, { rounds: req.body?.rounds, room: req.body?.room, reader: req.body?.reader })); } catch (e) { res.status(e.status || 502).json({ error: e.message || 'sketch reading failed' }); }
});
app.post('/api/ai/bubbles', express.json({ limit: '12mb' }), async (req, res) => {
  try { res.json(await readBubbles(req.body?.image)); } catch (e) { res.status(e.status || 502).json({ error: e.message || 'bubble reading failed' }); }
});
app.post('/api/ai/roof', express.json({ limit: '12mb' }), async (req, res) => {
  try { res.json(await roofFromPhoto(req.body?.image)); } catch (e) { res.status(e.status || 502).json({ error: e.message || 'roof reading failed' }); }
});
// Persistent save for pitchWise Session Mode (placed before the 200kb JSON limit because sessions carry full layouts)
app.post('/api/sessions', express.json({ limit: '8mb' }), (req, res) => {
  try { res.json({ ok: true, session: saveSessionRecord(req.body) }); } catch (e) { res.status(400).json({ error: e.message }); }
});
// Provided-plan vision pipeline: Grounding DINO + SAM / wall re-segmentation -> Qwen semantic sense-check -> Architectural Watcher
app.post('/api/pitchwise/analyze-plan', express.json({ limit: '8mb' }), async (req, res) => {
  try {
    const boundary = req.body?.boundary && typeof req.body.boundary === 'object' ? req.body.boundary : null;
    res.json(await analyzeProvidedPlan(req.body?.image, { room: req.body?.room, boundary }));
  } catch (e) { res.status(e.status || 502).json({ error: e.message || 'plan analysis failed' }); }
});
// dev only: the walk view posts its exported .glb here so pipeline/render/blender_render.py can pick it up
app.post('/api/dev/glb', express.raw({ type: '*/*', limit: '300mb' }), (req, res) => {
  if (!devOnly(req)) return res.status(403).json({ error: 'local only' });
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../pipeline/render/in');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'scene.glb'), req.body);
  res.json({ ok: true, bytes: req.body.length });
});
// dev only, loopback only: the plan for the Revit demo builder (client/src/lib/revitExport.js); pipeline/revit/DemoBuild/run_demo.ps1 reads it from here.
// Nothing here starts Revit: installing an unsigned add-in is for the person at the keyboard (see pipeline/revit/README.md).
const demoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../pipeline/data/revit_demo');
const loopback = devOnly;
app.post('/api/dev/demo', express.json({ limit: '200kb' }), (req, res) => {
  if (!loopback(req)) return res.status(403).json({ error: 'local only' });
  const b = req.body;
  if (!b?.room?.width || !b?.room?.depth || !Array.isArray(b.partitions)) return res.status(400).json({ error: 'not a demo plan' });
  fs.mkdirSync(demoDir, { recursive: true });
  fs.writeFileSync(path.join(demoDir, 'demo.json'), JSON.stringify(b, null, 1));
  res.json({ ok: true, dir: demoDir, partitions: b.partitions.length });
});
// what the last run left behind: the project, the pictures, the last lines of the log
app.get('/api/dev/demo', (req, res) => {
  if (!loopback(req)) return res.status(403).json({ error: 'local only' });
  const has = (f) => fs.existsSync(path.join(demoDir, f));
  let log = [];
  try { log = fs.readFileSync(path.join(demoDir, 'demo_log.txt'), 'utf8').split(/\r?\n/).filter(Boolean).slice(-12); } catch { /* no run yet */ }
  res.json({ plan: has('demo.json'), project: has('DEMO.rvt'), done: has('done.txt'), failed: has('error.txt'), pictures: ['exterior', 'section', 'cutaway', 'plan'].filter((n) => has(`revit_${n}.png`)), log, dir: demoDir });
});
// dev only, loopback only: the Unreal level as a Pixel Streaming page (pipeline/render/unreal/pixelstreaming/). Three facts are kept apart, because the page answers seconds after the start
// but the picture only exists once Unreal has loaded the level and joined the signalling server as a streamer (minutes): up = the page answers, unreal = the process runs, streaming = a streamer
// has joined (Wilbur's REST API, --rest_api in run_stream.ps1). GET says which; POST starts run_stream.ps1 in a console of its own (Ctrl+C there stops it) and says at once if it died;
// DELETE stops Unreal and the signalling server. One stream at a time: a second start stops with a message about the ports.
const STREAM_URL = 'http://localhost:8080';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args) => new Promise((ok) => execFile(cmd, args, { windowsHide: true, timeout: 15000 }, (e, out) => ok(String(out || ''))));
const streamState = async () => {
  const get = async (p) => { try { const r = await fetch(STREAM_URL + p, { signal: AbortSignal.timeout(1500) }); return r.ok ? r : null; } catch { return null; } };
  const up = !!(await get(''));
  let streaming = null; // null = not known (a stream started without the REST API)
  if (up) {
    const r = await get('/api/streamers');
    if (r) { try { const j = await r.json(); streaming = (Array.isArray(j) ? j : j.streamers || []).length > 0; } catch { /* not a list */ } }
  } else streaming = false;
  const unreal = /UnrealEditor\.exe/i.test(await run('tasklist', ['/FI', 'IMAGENAME eq UnrealEditor.exe', '/NH']));
  return { up, unreal, streaming, ready: streaming === true || (streaming === null && up && unreal), url: STREAM_URL };
};
app.get('/api/dev/stream', async (req, res) => {
  if (!loopback(req)) return res.status(403).json({ error: 'local only' });
  res.json(await streamState());
});
app.post('/api/dev/stream', async (req, res) => {
  if (!loopback(req)) return res.status(403).json({ error: 'local only' });
  const st = await streamState();
  if (st.ready) return res.json({ ...st, started: false });
  if (st.up && st.unreal) return res.status(202).json({ ...st, started: false, note: 'Unreal is already loading the level' });
  const script = path.join(repoRoot, 'pipeline/render/unreal/pixelstreaming/run_stream.ps1');
  if (!fs.existsSync(script)) return res.status(404).json({ error: 'run_stream.ps1 not found' });
  const project = req.query.project === 'UsableSpace' ? 'UsableSpace' : 'ElectricDreams';
  // cmd /c start opens a console window of its own in the user's session and returns at once. (A PowerShell started "detached" with no console ends at once with exit code 0: found by trying it.)
  let early = null;
  const child = spawn('cmd.exe', ['/c', 'start', 'Unreal stream', 'powershell.exe', '-NoExit', '-ExecutionPolicy', 'Bypass', '-File', script, '-Project', project, '-Mute'], { cwd: repoRoot, stdio: 'ignore', windowsHide: false });
  child.on('error', (e) => { early = `could not open the console: ${e.message}`; });
  child.unref();
  await new Promise((ok) => setTimeout(ok, 8000)); // the signalling server answers within a few seconds; a script that dies on a missing file or a taken port has died by then
  const now = await streamState();
  if (!early && !now.up && !now.unreal) early = 'nothing is running 8 seconds after the start. Open the PowerShell window called "Unreal stream" (if one opened) and read its last lines.';
  if (early) return res.status(500).json({ error: early });
  res.status(202).json({ ...now, started: true, note: 'Unreal needs a minute or more to load the level' });
});
app.delete('/api/dev/stream', async (req, res) => {
  if (!loopback(req)) return res.status(403).json({ error: 'local only' });
  await run('taskkill', ['/F', '/IM', 'UnrealEditor.exe']);
  await run('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'SignallingWebServer' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"]);
  res.json(await streamState());
});
app.use(express.json({ limit: '200kb' }));
app.get('/api/ai/status', async (_q, res) => res.json(await aiStatus()));
app.post('/api/ai/brief', async (req, res) => {
  const text = String(req.body?.text || '').slice(0, 1500);
  if (!text.trim()) return res.status(400).json({ error: 'Describe the flat first, for example: 2 bedrooms, a bath next to them, a study of 6 m2.' });
  res.json(await briefFromText(text));
});

// pitchWise, the agent: a request and the roof in, the engine's layouts, the steps taken and the model's explanation out (supports follow-up state via req.body.prev)
app.post('/api/pitchwise', async (req, res) => {
  const text = String(req.body?.text || '').slice(0, 1500);
  if (!text.trim()) return res.status(400).json({ error: 'Say which rooms you want under the roof.' });
  const prev = req.body?.prev && typeof req.body.prev === 'object' ? req.body.prev : null;
  const boundary = req.body?.boundary && typeof req.body.boundary === 'object' ? req.body.boundary : null;
  try { res.json(req.body?.quick ? await runQuick(text, req.body?.room, { note: 'Quick layout: no language model was asked.', prev, boundary }) : await runPitchWise(text, req.body?.room, { prev, boundary })); } catch (e) { console.error(e); res.status(500).json({ error: e.message || 'pitchWise failed' }); }
});

// Dedicated creative furniture & storage step (Qwen LLM grounded in measured sloped-roof geometry, with engine fallback)
app.post('/api/pitchwise/creative', async (req, res) => {
  try {
    const room = sanitizeRoom(req.body?.room);
    const plan = req.body?.plan || null;
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const boundary = req.body?.boundary && typeof req.body.boundary === 'object' ? req.body.boundary : null;
    const goal = String(req.body?.goal || '').slice(0, 400);
    res.json(await askCreativeSolutions(room, plan, items, { boundary, goal }));
  } catch (e) { console.error(e); res.status(500).json({ error: e.message || 'creative solutions failed' }); }
});

// Universal Architectural Watcher API (can be called from any view, script, or pipeline)
app.post('/api/watch', (req, res) => {
  try {
    const room = sanitizeRoom(req.body?.room);
    const plan = req.body?.plan || null;
    const items = Array.isArray(req.body?.items) ? req.body.items : null;
    const boundary = req.body?.boundary && typeof req.body.boundary === 'object' ? req.body.boundary : null;
    const seed = Number.isInteger(+req.body?.seed) ? +req.body.seed : 1;
    const w = watchPlan(room, plan, { items, boundary, seed });
    res.json({ ok: w.ok, grade: w.grade, compositeScore: w.compositeScore, blockers: w.blockers, compromises: w.compromises, warnings: w.warnings, metrics: w.metrics });
  } catch (e) { res.status(400).json({ error: e.message || 'watch failed' }); }
});

// Load real server-side test sessions (recorded Qwen run, sample test session, 20-request benchmark) + user-saved sessions
app.get('/api/sessions/tests', (_req, res) => {
  const sources = [
    { id: 'recorded_qwen', label: 'Recorded Qwen 3.8 Run', file: path.join(repoRoot, 'presentation/data/pitchwise_run.json') },
    { id: 'sample_suite', label: 'Sample Test Session (3 cases)', file: path.join(repoRoot, 'server/eval/sample_test_session.json') },
    { id: 'agent_bench', label: '20-Request Benchmark (first 8)', file: path.join(repoRoot, 'server/eval/agent_bench_results.json') },
  ];
  const sessions = [];
  for (const s of sources) {
    try {
      if (!fs.existsSync(s.file)) continue;
      sessions.push({ id: s.id, label: s.label, file: path.basename(s.file), data: JSON.parse(fs.readFileSync(s.file, 'utf8')) });
    } catch { /* skip unreadable */ }
  }
  for (const saved of listSavedSessions()) {
    sessions.push({ id: `saved_${saved.id}`, label: `Saved: ${saved.name} (${saved.iterations.length} iter)`, file: `${saved.id}.json`, data: saved });
  }
  res.json({ sessions });
});

// Persistent read/delete for pitchWise Session Mode (SQLite + JSON backup in server/data/sessions/)
app.get('/api/sessions', (_req, res) => {
  try { res.json({ sessions: listSavedSessions() }); } catch (e) { res.status(500).json({ error: e.message }); }
});
app.delete('/api/sessions/:id', (req, res) => {
  const ok = deleteSavedSession(req.params.id);
  ok ? res.status(204).end() : res.status(404).json({ error: 'session not found' });
});

const clean = (b) => ({ name: String(b.name || 'Untitled').slice(0, 80), room: sanitizeRoom(b.room), items: sanitizeItems(b.items), site: sanitizeSite(b.site), lph: sanitizeLph(b.lph) });
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { console.error(e); res.status(500).json({ error: e.message || 'server error' }); } };

const q = {
  list: db.prepare('SELECT id, name, updated_at AS updatedAt FROM projects ORDER BY updated_at DESC'),
  get: db.prepare('SELECT id, name, data, updated_at AS updatedAt FROM projects WHERE id = ?'),
  insert: db.prepare('INSERT INTO projects (id,name,data,updated_at) VALUES (?,?,?,?)'),
  update: db.prepare('UPDATE projects SET name = ?, data = ?, updated_at = ? WHERE id = ?'),
  del: db.prepare('DELETE FROM projects WHERE id = ?'),
  site: db.prepare(`INSERT INTO sites (project_id,lat,lon,azimuth,wind_zone,updated_at) VALUES (?,?,?,?,?,?)
                    ON CONFLICT(project_id) DO UPDATE SET lat=excluded.lat, lon=excluded.lon, azimuth=excluded.azimuth, wind_zone=excluded.wind_zone, updated_at=excluded.updated_at`),
};
const inflate = (r) => (r ? { id: r.id, name: r.name, updatedAt: r.updatedAt, ...JSON.parse(r.data) } : null);
const save = (id, c, isNew) => {
  const now = new Date().toISOString();
  const data = JSON.stringify({ room: c.room, items: c.items, site: c.site, lph: c.lph });
  if (isNew) q.insert.run(id, c.name, data, now); else q.update.run(c.name, data, now, id);
  q.site.run(id, c.site.lat, c.site.lon, c.site.azimuth, c.site.windZone, now);
  return inflate(q.get.get(id));
};

app.get('/api/health', (_q, r) => r.json({ ok: true }));
app.get('/api/catalog', (_q, r) => r.json({ catalog: CATALOG, programs: PROGRAMS }));
app.get('/api/rules', (_q, r) => r.json(DEFAULT_RULES));
// the attic storeys read from the Revit samples (pipeline/revit/convert_sample.mjs) join the examples as soon as that file exists
const sampleTemplates = () => { try { return JSON.parse(fs.readFileSync(new URL('../shared/revit/sampleTemplates.json', import.meta.url), 'utf8')).map(presetFromTemplate); } catch { return []; } };
app.get('/api/presets', (_q, r) => r.json([...PRESETS, ...sampleTemplates()]));

app.post('/api/evaluate', (req, res) => {
  const { room, items } = clean(req.body || {});
  res.json(evaluate(room, items));
});

app.post('/api/solve', (req, res) => {
  const { room, items } = clean(req.body || {});
  const seed = Number.isFinite(+req.body?.seed) ? +req.body.seed : 1;
  res.json(solve(room, items, { seed }));
});

// --- wind
app.get('/api/wind/zones', (_q, r) => r.json(zoneClasses()));
app.get('/api/wind/cells', (_q, r) => r.json(cachedCells()));
app.get('/api/wind', wrap(async (req, res) => {
  const lat = +req.query.lat, lon = +req.query.lon;
  if (!(Math.abs(lat) <= 85) || !(Math.abs(lon) <= 180)) return res.status(400).json({ error: 'lat/lon required' });
  try { res.json(await windFor(lat, lon)); }
  catch (e) { res.status(502).json({ error: `wind data unavailable: ${e.message}` }); }
}));

// --- library: live search, import, scraping
app.get('/api/products/search', (req, res) => {
  const { q, type, source, project, limit } = req.query;
  res.json(searchProducts({ q, type, source, project, limit }));
});
app.get('/api/products/facets', (_q, res) => res.json(facets()));
app.get('/api/products/:id', (req, res) => {
  const p = getProduct(+req.params.id);
  p ? res.json(p) : res.status(404).json({ error: 'not found' });
});
app.post('/api/products/import', (req, res) => {
  const rows = Array.isArray(req.body?.products) ? req.body.products.slice(0, 500) : [];
  let n = 0;
  for (const r of rows) {
    if (!r || !r.name) continue;
    upsertProduct({ ...r, source: String(r.source || 'import').slice(0, 40), source_key: r.source_key ?? r.url ?? r.name, type: r.type || guessType(`${r.name} ${r.category || ''}`) });
    n++;
  }
  res.json({ imported: n });
});
app.post('/api/scrape', wrap(async (req, res) => {
  const urls = (Array.isArray(req.body?.urls) ? req.body.urls : []).map(String).slice(0, 5);
  if (!urls.length) return res.status(400).json({ error: 'urls required (max 5 per request)' });
  const results = [];
  for (const url of urls) {
    try { results.push(await scrapeUrl(url)); } catch (e) { results.push({ url, ok: false, error: e.message }); }
  }
  res.json({ results });
}));
app.get('/api/glossary', (req, res) => res.json(searchGlossary(req.query)));

// --- projects (SQLite)
app.get('/api/projects', (_q, res) => res.json(q.list.all()));
app.get('/api/projects/:id', (req, res) => {
  const p = inflate(q.get.get(req.params.id));
  p ? res.json(p) : res.status(404).json({ error: 'not found' });
});
app.post('/api/projects', (req, res) => res.status(201).json(save(randomUUID(), clean(req.body || {}), true)));
app.put('/api/projects/:id', (req, res) => {
  if (!q.get.get(req.params.id)) return res.status(404).json({ error: 'not found' });
  res.json(save(req.params.id, clean(req.body || {}), false));
});
app.delete('/api/projects/:id', (req, res) => {
  const { changes } = q.del.run(req.params.id);
  changes ? res.status(204).end() : res.status(404).json({ error: 'not found' });
});

// production: serve the built client (npm run build) from the same port, so one process is the whole app
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

seed();
const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`usable-space API on http://localhost:${port}`));
