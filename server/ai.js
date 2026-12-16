// The language-model and vision paths. They talk to any OpenAI-compatible endpoint, which is what the team's Open WebUI on the GX10 offers
// (http://<server>:3000/api, an API key made in its Settings > Account). Nothing is sent anywhere unless LLM_URL, LLM_API_KEY and LLM_MODEL are set
// (server/.env, git-ignored); without them the brief is read by the built-in rules (shared/briefText.js) and sketch reading says what is missing.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeBrief, planFromRects, ROOM_TYPES, countedArea, typeOf } from '../shared/plans.js';
import { parseBriefText } from '../shared/briefText.js';
import { rulebook } from '../shared/knowledge.js';
import { checkSketchPlan, findingsText } from '../shared/planCheck.js';
import { assignTypes } from '../shared/planImport.js';
import { sanitizeRoom, stairRect } from '../shared/engine.js';
import { defaultLinks } from '../shared/links.js';
import { watchPlan } from '../shared/watcher.js';
import { fitProblems } from '../shared/pitchwiseTools.js';
import { findCreativeSolutions } from '../shared/creativeSolutions.js';
import { withOutline } from '../shared/outlineFit.js';

const cfg = () => ({
  url: (process.env.LLM_URL || '').replace(/\/+$/, ''),
  key: process.env.LLM_API_KEY || '',
  model: process.env.LLM_MODEL || '',
  vision: process.env.LLM_VISION_MODEL || process.env.LLM_MODEL || '',
});
export const configured = () => { const c = cfg(); return !!(c.url && c.key && c.model); };

/** A kept-alive connection can be closed by the server while the engine calculates: the next request then fails at once, without an answer. That one is sent again, once. */
async function call(path, body, opts = {}) {
  const t0 = Date.now();
  try { return await callOnce(path, body, opts); } catch (e) { if (e instanceof TypeError && Date.now() - t0 < 5000) return callOnce(path, body, opts); throw e; }
}
async function callOnce(path, body, { timeout = 60000, method = 'POST' } = {}) {
  const c = cfg(), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(`${c.url}${path}`, { method, signal: ctl.signal, headers: { Authorization: `Bearer ${c.key}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error(`the model server answered ${r.status}${r.status === 401 ? ' (check LLM_API_KEY)' : ''}`);
    return await r.json();
  } finally { clearTimeout(timer); }
}
export const modelName = () => cfg().model;
export const chat = async (messages, model, timeout, extra = {}) => (await call('/chat/completions', { model, messages, temperature: 0.1, stream: false, ...extra }, { timeout })).choices?.[0]?.message?.content || '';
const jsonIn = (text) => { const m = String(text).match(/\{[\s\S]*\}/); if (!m) throw new Error('the model did not answer with JSON'); return JSON.parse(m[0]); };

// CLIP, if a clip service runs (pipeline/services/clip_service.py): fast zero-shot naming of a roof photo, much quicker than asking the chat model
const clipUrl = () => (process.env.CLIP_URL || 'http://127.0.0.1:5001').replace(/\/+$/, '');
async function clipUp() { try { const r = await fetch(clipUrl() + '/health', { signal: AbortSignal.timeout(1200) }); return r.ok ? await r.json() : null; } catch { return null; } }
// One sentence pattern for every label. With longer descriptions for some shapes than for others CLIP drifted to the shortest one ("flat") on busy photos:
// on four generated facade photos the long descriptions named 1 of 4 right, this pattern 3 of 4 (a sanity check on four pictures, not a benchmark).
const CLIP_LABELS = Object.fromEntries(Object.entries({ gabled: 'gabled', hipped: 'hipped', 'half-hipped': 'half-hipped', mansard: 'mansard', pyramidal: 'pyramid', skillion: 'single-slope shed', flat: 'flat' })
  .map(([id, word]) => [id, `a photo of a house with a ${word} roof`]));
async function clipRoof(dataUrl) {
  if (!(await clipUp())) return null;
  const t0 = Date.now(), ids = Object.keys(CLIP_LABELS);
  const r = await fetch(clipUrl() + '/classify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: dataUrl, labels: ids.map((k) => CLIP_LABELS[k]) }), signal: AbortSignal.timeout(30000) });
  if (!r.ok) return null;
  const j = await r.json(), ranked = ids.map((id, i) => ({ id, p: j.scores[i] })).sort((a, b) => b.p - a.p);
  return { pattern: ranked[0].id, pitch: null, confidence: ranked[0].p, scores: ranked.slice(0, 3), reason: ranked.slice(0, 3).map((q) => q.id + ' ' + Math.round(q.p * 100) + ' %').join(', '), model: 'CLIP ' + j.model.split('/').pop() + ' (' + j.device + ')', ms: Date.now() - t0 };
}

// Grounding DINO + SAM 2 on the GX10 (pipeline/services/plan_segment_service.py): the rooms of a plan picture as pixel boxes. Used for a plan picture only when no language model is set.
const segUrl = () => (process.env.SEGMENT_URL || 'http://127.0.0.1:5002').replace(/\/+$/, '');
async function segUp() { try { const r = await fetch(segUrl() + '/health', { signal: AbortSignal.timeout(1200) }); return r.ok ? await r.json() : null; } catch { return null; } }
const LABEL_TYPES = [['bedroom', /bed|schlaf/i], ['living', /living|wohn/i], ['kitchen', /kitchen|k(ü|ue)che/i], ['bath', /bath|bad/i]];

/** Room boxes in pixels -> the plan JSON of the app (metres, the footprint of the roof storey; the app stretches it the same way). */
export function planFromBoxes(seg, room) {
  const rooms = (seg.rooms || []).filter((r) => Array.isArray(r.box) && r.box.every(Number.isFinite) && r.box[2] > r.box[0] && r.box[3] > r.box[1]);
  if (rooms.length < 2) return null;
  const x0 = Math.min(...rooms.map((r) => r.box[0])), y0 = Math.min(...rooms.map((r) => r.box[1]));
  const x1 = Math.max(...rooms.map((r) => r.box[2])), y1 = Math.max(...rooms.map((r) => r.box[3]));
  const W = room?.width || 9, D = room?.depth || 7.5, sx = W / (x1 - x0), sy = D / (y1 - y0);
  const r2 = (v) => +v.toFixed(2);
  return { version: 1, footprint: { w: W, d: D }, rooms: rooms.map((r, i) => {
    const type = (LABEL_TYPES.find(([, re]) => re.test(r.label)) || [])[0];
    return { id: `r${i + 1}`, ...(type ? { type } : {}), x: r2((r.box[0] - x0) * sx), y: r2((r.box[1] - y0) * sy), w: r2((r.box[2] - r.box[0]) * sx), d: r2((r.box[3] - r.box[1]) * sy) };
  }) };
}

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OPENCV_SCRIPT = path.join(REPO_ROOT, 'pipeline/services/plan_opencv.py');
function pythonBin() {
  const candidates = [
    process.env.PYTHON_BIN,
    path.join(REPO_ROOT, '.venv/Scripts/python.exe'),
    path.join(REPO_ROOT, '.venv/bin/python'),
    'python',
    'python3',
  ].filter(Boolean);
  for (const c of candidates) {
    if (!c.includes(path.sep) || fs.existsSync(c)) return c;
  }
  return 'python';
}

/** Deterministic pixel-level wall extraction (OpenCV or SciPy fallback via pipeline/services/plan_opencv.py --stdin). */
export async function planFromWalls(dataUrl, opts = {}) {
  if (!/^data:image\/(png|jpe?g|webp);base64,/.test(dataUrl || '')) {
    throw Object.assign(new Error('Send a PNG, JPEG or WebP image.'), { status: 400 });
  }
  if (!fs.existsSync(OPENCV_SCRIPT)) return null;
  const t0 = Date.now();
  const raw = await new Promise((resolve, reject) => {
    const child = spawn(pythonBin(), [OPENCV_SCRIPT, '--stdin'], { windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('wall reader timed out')); }, 20000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(err.trim() || `wall reader exited ${code}`));
      else resolve(out.trim());
    });
    child.stdin.end(dataUrl);
  });
  const seg = JSON.parse(raw);
  const room = opts.room ? sanitizeRoom(opts.room) : null;
  const plan = planFromBoxes(seg, room);
  if (!plan) return null;
  const typed = assignTypes(plan.rooms.map((r) => ({ type: r.type || null, a: r.w * r.d }))).types;
  const typedPlan = { ...plan, rooms: plan.rooms.map((r, i) => ({ ...r, type: typed[i] })) };
  const check = checkSketchPlan(typedPlan, { room: room || undefined });
  return {
    plan: typedPlan,
    engine: 'opencv',
    model: seg.backend || 'opencv-walls',
    wallPx: seg.wall_px ?? null,
    ms: Date.now() - t0,
    check: { ok: check.ok, rounds: 0, history: [], findings: check.findings },
  };
}

async function segmentSketchRaw(dataUrl) {
  const up = await segUp();
  if (!up) return { available: false, status: 'service_offline', rooms: [], ms: 0, model: 'Grounding DINO + SAM 2.1' };
  const t0 = Date.now();
  try {
    const r = await fetch(segUrl() + '/segment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: dataUrl }), signal: AbortSignal.timeout(120000) });
    if (!r.ok) return { available: true, status: `http_${r.status}`, rooms: [], ms: Date.now() - t0, model: 'Grounding DINO + SAM 2.1' };
    const seg = await r.json();
    const rooms = Array.isArray(seg.rooms) ? seg.rooms : [];
    return { available: true, status: rooms.length >= 2 ? 'ok' : 'insufficient_rooms', rooms, image: seg.image || null, ms: Date.now() - t0, model: 'Grounding DINO + SAM 2.1' };
  } catch (e) {
    return { available: false, status: `error:${e.message}`, rooms: [], ms: Date.now() - t0, model: 'Grounding DINO + SAM 2.1' };
  }
}

async function segmentSketch(dataUrl, room) {
  const seg = await segmentSketchRaw(dataUrl);
  if (!seg.available || seg.rooms.length < 2) return null;
  const plan = planFromBoxes(seg, room ? sanitizeRoom(room) : null);
  if (!plan) return null;
  const check = checkSketchPlan(plan, { room: room ? sanitizeRoom(room) : undefined });
  return { plan, engine: 'segmentation', model: seg.model, ms: seg.ms, check: { ok: check.ok, rounds: 0, history: [], findings: check.findings } };
}

const boxIou = (a, b) => {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return ua > 1e-6 ? inter / ua : 0;
};

const VALID_ROOM_TYPES = new Set(['hall', ...Object.keys(ROOM_TYPES)]);

const SEMANTIC_REVIEW_PROMPT = `You are pitchWise (Qwen), a senior pitched-roof architect.
A floor-plan image has just been re-segmented into room rectangles (using Grounding DINO + SAM / wall extraction) and placed under the pitched roof below.
Inspect BOTH the floor-plan image and the segmented room list, then:
1. Assign the most accurate room type to each segmented room id ("hall", "bedroom", "child", "living", "kitchen", "study", "bath", "wc", "storage"). Exactly one room should be "hall" (the entry/stair circulation room).
2. Semantically analyse whether this floor plan actually MAKES ARCHITECTURAL SENSE under the pitched roof:
   - Circulation & privacy: any walk-through bedrooms/bathrooms, dead-end corridors, or missing entry access?
   - Zoning & proportions: bathroom near sleeping rooms, kitchen near living, realistic room widths/areas?
   - Pitched roof & daylight: tall rooms / standing zones under ridge vs. low eaves, habitable rooms on gables/dormers?
Answer with ONE JSON object ONLY (no prose around it):
{
  "roomTypes": { "r1": "bedroom", "r2": "bath", ... },
  "makesSense": true or false,
  "verdict": "SENSIBLE" or "NEEDS_REVISION" or "UNWORKABLE",
  "summary": "2 clear sentences explaining whether the plan makes sense and why.",
  "strengths": ["short point"],
  "semanticIssues": ["short point"],
  "suggestedFixes": ["short actionable fix"]
}`;

/**
 * Full provided-plan pipeline:
 *   1. Re-segment the uploaded plan image with Grounding DINO + SAM 2.1 (and deterministic wall refinement).
 *   2. Ask Qwen (VLM + LLM) to label the segmented rooms and semantically analyse whether the plan makes sense.
 *   3. Measure & verify the labelled plan under the pitched roof with the Architectural Watcher + Creative Solutions.
 */
export async function analyzeProvidedPlan(dataUrl, opts = {}) {
  if (!/^data:image\/(png|jpe?g|webp);base64,/.test(dataUrl || '')) {
    throw Object.assign(new Error('Send a PNG, JPEG or WebP floor-plan image.'), { status: 400 });
  }
  const t0 = Date.now();
  const boundary = opts.boundary && typeof opts.boundary === 'object' ? opts.boundary : null;
  const room = withOutline(sanitizeRoom(opts.room), boundary);
  const steps = [];

  // Stage 1: Grounding DINO + SAM 2.1 re-segmentation + deterministic pixel wall extraction
  const dino = opts.dinoSegment ? await opts.dinoSegment(dataUrl) : await segmentSketchRaw(dataUrl);
  const walls = opts.wallReader ? await opts.wallReader(dataUrl, { room }) : await planFromWalls(dataUrl, { room }).catch(() => null);
  const dinoPlan = dino.rooms?.length >= 2 ? planFromBoxes(dino, room) : null;
  const dinoCheck = dinoPlan ? checkSketchPlan(dinoPlan, { room }) : null;

  let basePlan = null;
  let segEngine = '';
  let segNote = '';
  if (dinoPlan && dinoCheck?.ok && !walls) {
    basePlan = dinoPlan;
    segEngine = 'Grounding DINO + SAM 2.1';
    segNote = `Grounding DINO + SAM 2.1 segmented ${dinoPlan.rooms.length} rooms directly.`;
  } else if (walls?.plan) {
    basePlan = walls.plan;
    if (dinoPlan) {
      // Fuse DINO semantic labels onto exact pixel-accurate wall-bounded rooms via max IoU
      basePlan = {
        ...walls.plan,
        rooms: walls.plan.rooms.map((wr) => {
          const wb = [wr.x, wr.y, wr.x + wr.w, wr.y + wr.d];
          let bestType = wr.type, bestIou = 0.25, bestLabel = null;
          for (const dr of dinoPlan.rooms) {
            const iou = boxIou(wb, [dr.x, dr.y, dr.x + dr.w, dr.y + dr.d]);
            if (iou > bestIou && dr.type) { bestIou = iou; bestType = dr.type; bestLabel = dr.type; }
          }
          return { ...wr, type: bestType, ...(bestLabel ? { dinoLabel: bestLabel } : {}) };
        }),
      };
      segEngine = 'Grounding DINO + SAM + Wall Refinement';
      segNote = `DINO+SAM detected ${dino.rooms.length} region(s); fused onto ${walls.plan.rooms.length} pixel-accurate wall-bounded rooms.`;
    } else {
      segEngine = walls.model || 'opencv-walls';
      segNote = dino.available
        ? `DINO+SAM returned ${dino.rooms.length} box(es) on this drawing (${dino.status}); re-segmented ${walls.plan.rooms.length} rooms via deterministic wall extraction.`
        : `DINO+SAM service offline (${segUrl()}); re-segmented ${walls.plan.rooms.length} rooms via deterministic wall extraction.`;
    }
  } else if (dinoPlan) {
    basePlan = dinoPlan;
    segEngine = 'Grounding DINO + SAM 2.1';
    segNote = `Grounding DINO + SAM 2.1 segmented ${dinoPlan.rooms.length} rooms.`;
  } else if (configured() || opts.ask) {
    const vlm = await planFromSketch(dataUrl, { room, rounds: 1, reader: 'vision' });
    basePlan = vlm.plan;
    segEngine = `Qwen VLM (${vlm.model})`;
    segNote = 'No closed black walls found; Qwen vision read room boxes directly.';
  }

  if (!basePlan || !basePlan.rooms?.length) {
    throw Object.assign(new Error('Could not segment rooms from that plan image. Try a clearer plan with distinct walls.'), { status: 422 });
  }
  steps.push({ by: 'vision', tool: 'dino_segment', args: { dinoBoxes: dino.rooms?.length || 0, rooms: basePlan.rooms.length }, ok: true, error: null, why: segNote });

  // Ensure every room has a clean type before Qwen reviews it
  const initialTypes = assignTypes(basePlan.rooms.map((r) => ({ type: r.type || null, a: r.w * r.d }))).types;
  const segRooms = basePlan.rooms.map((r, i) => ({
    id: r.id || `r${i + 1}`,
    type: VALID_ROOM_TYPES.has(r.type) ? r.type : (initialTypes[i] || 'bedroom'),
    x: +Number(r.x).toFixed(2),
    y: +Number(r.y).toFixed(2),
    w: +Number(r.w).toFixed(2),
    d: +Number(r.d).toFixed(2),
    area: +(r.w * r.d).toFixed(1),
    ...(r.dinoLabel ? { dinoLabel: r.dinoLabel } : {}),
  }));

  // Stage 2: Qwen semantic analysis ("does this re-segmented plan make sense?")
  // Disable extended thinking so the shared 27B model answers reliably in ~8-20 s instead of timing out inside <think>.
  const runner = opts.ask || (configured() ? (messages) => chat(messages, cfg().vision, 120000, { chat_template_kwargs: { enable_thinking: false } }) : null);
  let semanticReview = null;
  let reviewEngine = 'rules';
  let reviewModel = null;
  let reviewMs = 0;

  if (runner) {
    const rt0 = Date.now();
    try {
      const ctxText = [
        SEMANTIC_REVIEW_PROMPT,
        `Pitched roof: ${room.width} × ${room.depth} m, pitch ${room.pitch}°, knee wall ${room.kneeWall} m, max height ${room.maxHeight} m, ${room.dormers.length} dormer(s).`,
        `Segmentation source: ${segEngine} (${segNote}).`,
        `Re-segmented rooms (metres): ${JSON.stringify(segRooms)}`,
      ].join('\n');
      const raw = await runner([{
        role: 'user',
        content: [{ type: 'text', text: ctxText }, { type: 'image_url', image_url: { url: dataUrl } }],
      }]);
      const cleaned = String(raw || '').replace(/<think>[\s\S]*?<\/think>/g, '');
      const parsed = jsonIn(cleaned);
      const verdict = ['SENSIBLE', 'NEEDS_REVISION', 'UNWORKABLE'].includes(parsed.verdict)
        ? parsed.verdict
        : (parsed.makesSense ? 'SENSIBLE' : 'NEEDS_REVISION');
      semanticReview = {
        makesSense: Boolean(parsed.makesSense ?? verdict === 'SENSIBLE'),
        verdict,
        summary: String(parsed.summary || '').slice(0, 600),
        roomTypes: parsed.roomTypes && typeof parsed.roomTypes === 'object' ? parsed.roomTypes : {},
        strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(String).slice(0, 5) : [],
        semanticIssues: Array.isArray(parsed.semanticIssues) ? parsed.semanticIssues.map(String).slice(0, 6) : [],
        suggestedFixes: Array.isArray(parsed.suggestedFixes) ? parsed.suggestedFixes.map(String).slice(0, 5) : [],
      };
      reviewEngine = 'qwen';
      reviewModel = cfg().vision || cfg().model || 'qwen';
      reviewMs = Date.now() - rt0;
      steps.push({ by: 'model', tool: 'qwen_semantic_review', args: { verdict }, ok: true, error: null, why: `Qwen (${reviewModel}) semantically reviewed ${segRooms.length} segmented rooms: ${verdict}` });
    } catch (e) {
      reviewMs = Date.now() - rt0;
      steps.push({ by: 'model', tool: 'qwen_semantic_review', args: {}, ok: false, error: e.message, why: 'Qwen unavailable — using rule-based semantic check' });
    }
  }

  // Apply Qwen's semantic room labels (if provided) and pick the single 'hall' room for engine scoring
  const labeled = segRooms.map((r) => {
    const qType = semanticReview?.roomTypes?.[r.id];
    return { ...r, type: VALID_ROOM_TYPES.has(qType) ? qType : r.type };
  });
  // Pick hall: explicit 'hall' from Qwen/segmentation, else room overlapping stair, else smallest non-bath room
  const st = stairRect(room);
  let hallIdx = labeled.findIndex((r) => r.type === 'hall');
  if (hallIdx < 0 && st) {
    const sx = (st[0] + st[2]) / 2, sy = (st[1] + st[3]) / 2;
    hallIdx = labeled.findIndex((r) => r.x <= sx && sx <= r.x + r.w && r.y <= sy && sy <= r.y + r.d);
  }
  if (hallIdx < 0) {
    hallIdx = labeled.reduce((best, r, i) => (r.area < labeled[best].area ? i : best), 0);
  }

  // Scale room boxes cleanly to current roof footprint so engine measures under this roof
  const fw = basePlan.footprint?.w || room.width;
  const fd = basePlan.footprint?.d || room.depth;
  const sx = fw > 0 ? room.width / fw : 1;
  const sy = fd > 0 ? room.depth / fd : 1;
  const rects = {};
  const briefRooms = [];
  labeled.forEach((r, i) => {
    const rect = [+(r.x * sx).toFixed(2), +(r.y * sy).toFixed(2), +((r.x + r.w) * sx).toFixed(2), +((r.y + r.d) * sy).toFixed(2)];
    if (i === hallIdx) {
      rects.hall = rect;
    } else {
      const id = r.id === 'hall' ? `r${i + 1}` : r.id;
      const t = ROOM_TYPES[r.type] ? r.type : 'bedroom';
      const c = countedArea(room, rect);
      rects[id] = rect;
      briefRooms.push({ id, type: t, area: Math.max(2, +c.counted.toFixed(1)) });
    }
  });

  const brief = sanitizeBrief({ rooms: briefRooms, links: defaultLinks(briefRooms) });
  const plan = planFromRects(room, brief, rects, boundary ? { boundary } : {});
  if (!plan) {
    throw Object.assign(new Error('Segmented rooms could not be scored under this roof.'), { status: 422 });
  }
  plan.topology = 'uploaded-plan';

  // Stage 3: Architectural Watcher + Furnishing + Creative Solutions
  const w = watchPlan(room, plan, { boundary, seed: 1 });
  const fit = fitProblems(room, plan, w.items, w.evalRes);
  const byRoom = {};
  for (const it of w.items) {
    const b = (byRoom[it.spec.room] ||= { placed: 0, total: 0 });
    b.total += 1;
    if (it.placed) b.placed += 1;
  }
  const creative = findCreativeSolutions(room, plan, w.items, { boundary });
  steps.push({ by: 'rules', tool: 'furnish_and_watch', args: { grade: w.grade }, ok: w.ok, error: null, why: `Architectural Watcher verified uploaded plan: Grade ${w.grade} (${w.metrics.walkthroughs} walk-throughs, ${w.metrics.furniturePassed}/${w.metrics.furnitureTotal} fit)` });

  // Deterministic fallback semantic review if Qwen wasn't reachable
  if (!semanticReview) {
    const verdict = w.ok ? 'SENSIBLE' : w.metrics.walkthroughs > 0 || w.grade === 'FAIL' ? 'UNWORKABLE' : 'NEEDS_REVISION';
    semanticReview = {
      makesSense: w.ok,
      verdict,
      summary: w.ok
        ? `Re-segmented ${labeled.length} rooms pass the Architectural Watcher (Grade ${w.grade}, 0 walk-throughs, ${w.metrics.furniturePassed}/${w.metrics.furnitureTotal} furniture fit).`
        : `Re-segmented ${labeled.length} rooms have architectural blockers: ${w.blockers.join('; ')}.`,
      roomTypes: Object.fromEntries(labeled.map((r) => [r.id, r.type])),
      strengths: [
        ...(w.metrics.walkthroughs === 0 ? ['Direct room circulation with zero walk-through bedrooms or baths'] : []),
        ...(w.metrics.furniturePassRate >= 0.85 ? [`Strong furniture fit (${w.metrics.furniturePassed}/${w.metrics.furnitureTotal}) under the ${room.pitch}° roof`] : []),
      ],
      semanticIssues: [...w.blockers, ...plan.findings.filter((f) => f.severity === 'warn').slice(0, 3).map((f) => f.msg)],
      suggestedFixes: creative.solutions.slice(0, 3).map((s) => `${s.roomLabel}: ${s.title}`),
    };
  }

  const r1 = (v) => Math.round(v * 10) / 10;
  const encodedBriefText = brief.rooms
    .map((r) => `${(ROOM_TYPES[r.type]?.label || r.type).toLowerCase()} ${r1(r.area)} m2`)
    .join(', ');
  const facts = {
    option: 1,
    score: Math.round(plan.score * 100),
    topology: 'uploaded-plan',
    watch: {
      ok: w.ok,
      grade: w.grade,
      compositeScore: Math.round(w.compositeScore * 100),
      walkthroughs: w.metrics.walkthroughs,
      furniturePassed: w.metrics.furniturePassed,
      furnitureTotal: w.metrics.furnitureTotal,
      blockers: w.blockers,
      compromises: w.compromises,
    },
    rooms: plan.rooms.filter((r) => r.type !== 'hall').map((r) => ({
      id: r.id,
      type: r.type,
      wantedM2: brief.rooms.find((q) => q.id === r.id)?.area ?? null,
      countedM2: r1(r.counted),
      usableShare: Math.round(r.share * 100),
    })),
    warnings: plan.findings.filter((x) => x.severity === 'warn').map((x) => x.msg),
    missing: [],
    changes: [`Re-segmented from uploaded plan (${segEngine}) and semantically reviewed by ${reviewEngine === 'qwen' ? reviewModel : 'built-in rules'}.`],
    furniture: { placed: w.metrics.furniturePlaced, total: w.metrics.furnitureTotal, byRoom, passed: fit.passed, problems: fit.problems, seed: 1 },
  };

  return {
    ok: true,
    engine: reviewEngine === 'qwen' ? 'agent' : 'rules',
    model: reviewModel,
    note: `Uploaded plan: ${segEngine} → ${reviewEngine === 'qwen' ? `Qwen (${reviewModel})` : 'rules'} semantic review.`,
    ms: Date.now() - t0,
    steps,
    chosen: 1,
    seed: 1,
    layouts: [facts],
    plans: [plan],
    room,
    brief,
    furnitureItems: w.items,
    roofSuggestions: null,
    creative,
    state: { brief, seed: 1, chosen: 1 },
    briefChanged: false,
    message: semanticReview.summary,
    unverified: [],
    segmentation: {
      engine: segEngine,
      note: segNote,
      dinoAvailable: dino.available,
      dinoStatus: dino.status,
      dinoBoxes: dino.rooms?.length || 0,
      roomsSegmented: labeled.length,
    },
    architecture: {
      stage: 'encoder',
      pipeline: 'DINO/Walls -> Qwen Semantic Review -> Architectural Watcher',
      encodedBriefText,
      canDecode: brief.rooms.length > 0,
    },
    semanticReview: {
      ...semanticReview,
      engine: reviewEngine,
      model: reviewModel,
      ms: reviewMs,
    },
  };
}

export async function aiStatus() {
  const clip = await clipUp(), segment = !!(await segUp());
  if (!configured()) return { llm: false, clip: !!clip, segment, hint: 'Set LLM_URL, LLM_API_KEY and LLM_MODEL in server/.env to use the language model. The built-in rules read the brief meanwhile.' };
  try {
    const list = await call('/models', null, { method: 'GET', timeout: 6000 });
    const ids = (list.data || []).map((m) => m.id);
    return { llm: true, clip: !!clip, segment, model: cfg().model, vision: cfg().vision, served: ids.slice(0, 20), modelFound: ids.length ? ids.includes(cfg().model) : null };
  } catch (e) { return { llm: false, clip: !!clip, error: e.message, hint: 'The model server did not answer; the built-in rules read the brief meanwhile.' }; }
}

const BRIEF_PROMPT = `You turn a short description of a flat into a JSON room brief for an attic. Answer with JSON only, no text around it:
{"rooms":[{"id":"short-id","type":"bedroom|child|living|kitchen|study|bath|wc|storage","area":number}],"links":[["id-a","id-b","near"]]}
Areas are wanted usable square metres (use 12 bedroom, 10 child, 18 living, 9 kitchen, 8 study, 5 bath, 2.5 wc, 4 storage when none is given).
A link means two rooms should touch (for example a bath next to a bedroom). At most 8 rooms. The description can be English or German.
${rulebook()}`; // the planning knowledge of shared/knowledge.js: WoFlV, building code, Neufert, adjacency

export async function briefFromText(text) {
  const rules = parseBriefText(text), t0 = Date.now();
  if (!configured()) return { brief: rules.brief, engine: 'rules', understood: rules.understood, ignored: rules.ignored, ms: Date.now() - t0 };
  try {
    const out = await chat([{ role: 'system', content: BRIEF_PROMPT }, { role: 'user', content: text }], cfg().model, 45000);
    const brief = sanitizeBrief(jsonIn(out));
    if (!brief.rooms.length) throw new Error('the model returned no rooms');
    return { brief, engine: 'llm', model: cfg().model, understood: brief.rooms.map((r) => `${r.type} ${r.area} m2`), ignored: [], ms: Date.now() - t0 };
  } catch (e) { // the model failed: the rules still answer, and the reason is shown
    return { brief: rules.brief, engine: 'rules', understood: rules.understood, ignored: rules.ignored, note: `Language model unavailable (${e.message}); read with the built-in rules instead.`, ms: Date.now() - t0 };
  }
}

const SKETCH_PROMPT = `This image is a floor plan or a hand sketch of one. Read it and answer with JSON only:
{"version":1,"footprint":{"w":number,"d":number},"rooms":[{"id":"r1","type":"bedroom|child|living|kitchen|study|bath|wc|storage (leave out if unsure)","x":number,"y":number,"w":number,"d":number}]}
Metres, origin at the top-left corner of the outline, x to the right, y downwards. Use the dimensions written on the sketch; if there are none, estimate from typical room sizes.
Every room is a rectangle; the rooms should tile the outline. Do not invent rooms that are not drawn.`;

// The model proposes, the checker (shared/planCheck.js) decides: a plan with overlapping rooms, holes in the outline or rooms outside it is sent back with the measured reasons,
// at most AI_REPAIR_ROUNDS times (default 2, 0 = ask once). The answer says what the checker found, so a plan that never passed is shown as such and not believed.
const repairRounds = (v) => {
  const n = v === undefined || v === null || v === '' ? Number(process.env.AI_REPAIR_ROUNDS ?? 2) : Number(v);
  return Math.max(0, Math.min(4, Number.isFinite(n) ? Math.round(n) : 2));
};
const repairAsk = (findings) => `A deterministic checker measured your plan and found these problems:\n${findings}\nCorrect the plan and answer with the complete JSON only, in the same format. Change only what is needed to fix the problems: keep the rooms, their types and everything that was right.`;
const badAnswer = { ok: false, findings: [{ code: 'format', severity: 'error', msg: 'The answer was not valid JSON. Answer with the JSON object only.' }], stats: { errors: 1, warns: 0, coverage: 0 } };

/** @param opts { rounds: repair rounds (default AI_REPAIR_ROUNDS or 2), room: the roof storey, reader: 'auto'|'opencv'|'vision'|'segment' } */
export async function planFromSketch(dataUrl, opts = {}) {
  const reader = opts.reader || 'auto';
  if (reader === 'opencv') {
    const walls = await planFromWalls(dataUrl, opts);
    if (walls) return walls;
    throw Object.assign(new Error('No closed rooms were found by the deterministic wall reader.'), { status: 422 });
  }
  if (!configured() && reader !== 'vision') {
    if (/^data:image\/(png|jpe?g|webp);base64,/.test(dataUrl || '')) {
      const walls = await planFromWalls(dataUrl, opts).catch(() => null);
      if (walls) return walls;
      const seg = await segmentSketch(dataUrl, opts.room).catch(() => null);
      if (seg) return seg;
    }
  }
  if (!configured()) throw Object.assign(new Error('Sketch reading needs the model server: set LLM_URL, LLM_API_KEY and a vision model in LLM_VISION_MODEL (server/.env).'), { status: 501 });
  if (!/^data:image\/(png|jpe?g|webp);base64,/.test(dataUrl || '')) throw Object.assign(new Error('Send a PNG, JPEG or WebP image.'), { status: 400 });
  const t0 = Date.now(), max = repairRounds(opts.rounds);
  const messages = [{ role: 'user', content: [{ type: 'text', text: SKETCH_PROMPT }, { type: 'image_url', image_url: { url: dataUrl } }] }];
  const history = [];
  let best = null;
  for (let round = 0; round <= max; round++) {
    const out = await chat(messages, cfg().vision, 120000);
    let plan = null, check = badAnswer;
    try { plan = jsonIn(out); check = checkSketchPlan(plan, { room: opts.room ? sanitizeRoom(opts.room) : undefined }); } catch { /* not JSON: the same message goes back */ }
    const usable = !!plan && !check.findings.some((f) => f.code === 'format');
    history.push({ round, ok: check.ok, errors: check.stats.errors ?? 0, warns: check.stats.warns ?? 0, coverage: check.stats.coverage ?? 0, ...(opts.trace ? { plan } : {}) }); // trace: keep every answer (the evaluation compares the first with the last)
    const better = !best || check.stats.errors < best.check.stats.errors || (check.stats.errors === best.check.stats.errors && check.stats.warns < best.check.stats.warns);
    if (usable && better) best = { plan, check };
    if (check.ok || round === max) break;
    messages.push({ role: 'assistant', content: out }, { role: 'user', content: repairAsk(findingsText(check.findings)) });
  }
  if (!best) throw Object.assign(new Error('The model could not read rooms from that image. A clearer drawing, or a model that accepts images, may help.'), { status: 422 });
  return { plan: best.plan, engine: 'vision', model: cfg().vision, ms: Date.now() - t0, check: { ok: best.check.ok, rounds: history.length - 1, history, findings: best.check.findings } };
}

const ROOF_PROMPT = `This is a photo or drawing of a building with a pitched roof. Decide which roof shape it has and answer with JSON only:
{"pattern":"gabled|hipped|half-hipped|mansard|pyramidal|skillion|flat","pitch_deg":number,"confidence":number between 0 and 1,"reason":"one short sentence"}
gabled = two slopes and two vertical gable walls; hipped = four slopes; half-hipped = gable wall with a small hip on top (Krueppelwalm); mansard = two slopes per side, the lower one steep;
pyramidal = four slopes meeting at one point; skillion = a single slope; flat = no visible slope. pitch_deg is your estimate of the main slope in degrees (0 for flat).`;
const PATTERNS = ['gabled', 'hipped', 'half-hipped', 'mansard', 'pyramidal', 'skillion', 'flat'];

/** Name the roof shape on a photo (the job CLIP did in the notebook) with the server's vision model. */
export async function roofFromPhoto(dataUrl) {
  if (/^data:image\/(png|jpe?g|webp);base64,/.test(dataUrl || '')) { const c = await clipRoof(dataUrl).catch(() => null); if (c) return c; } // CLIP first, when it runs
  if (!configured()) throw Object.assign(new Error('Roof reading needs the model server: set LLM_URL, LLM_API_KEY and LLM_MODEL in server/.env.'), { status: 501 });
  if (!/^data:image\/(png|jpe?g|webp);base64,/.test(dataUrl || '')) throw Object.assign(new Error('Send a PNG, JPEG or WebP image.'), { status: 400 });
  const t0 = Date.now();
  const out = await chat([{ role: 'user', content: [{ type: 'text', text: ROOF_PROMPT }, { type: 'image_url', image_url: { url: dataUrl } }] }], cfg().vision, 90000);
  const j = jsonIn(out);
  if (!PATTERNS.includes(j.pattern)) throw Object.assign(new Error('The model did not name one of the known roof shapes.'), { status: 422 });
  return { pattern: j.pattern, pitch: Math.min(75, Math.max(0, Math.round(Number(j.pitch_deg) || 0))), confidence: Math.min(1, Math.max(0, Number(j.confidence) || 0)), reason: String(j.reason || '').slice(0, 200), model: cfg().vision, ms: Date.now() - t0 };
}
