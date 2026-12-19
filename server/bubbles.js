// A bubble diagram read by our own second DINO (pipeline/services/plan_look_service.py POST /bubbles, trained with server/training/train_dino_bubbles.py):
// the rooms and links it read, the engine's brief made from them, and notes on what the engine takes differently (one hall, at most 8 rooms, sizes).
// No language model reads the picture: the vision model finds the bubbles, their names and the lines, and plain geometry joins them (pipeline/services/bubble_read.py).
import { sanitizeBrief } from '../shared/plans.js';

const lookUrl = () => (process.env.LOOK_URL || 'http://127.0.0.1:5003').replace(/\/+$/, '');
const fail = (status, message) => Object.assign(new Error(message), { status });

export async function readBubbles(image, { url = lookUrl() } = {}) {
  if (typeof image !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(image)) throw fail(400, 'Send the diagram as a PNG, JPEG or WebP picture.');
  let r;
  try {
    r = await fetch(`${url}/bubbles`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }), signal: AbortSignal.timeout(60000) });
  } catch {
    throw fail(503, `The DINO service is not running at ${url}. Start it in the project folder: .venv\\Scripts\\python -m uvicorn plan_look_service:app --port 5003 --app-dir pipeline/services`);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw fail(r.status === 503 ? 503 : 502, typeof j.detail === 'string' ? j.detail : `The DINO service answered ${r.status}.`);
  const at = Object.fromEntries((j.brief?.rooms || []).filter((x) => Array.isArray(x.at)).map((x) => [String(x.id), x.at.map(Number)])); // where each bubble was drawn
  const brief = sanitizeBrief(j.brief);
  if (!brief.rooms.length) throw fail(422, 'No room was read in this picture. The reader knows bubble diagrams: circles with a room name in each and lines between them.');
  return { brief, at, notes: j.notes || [], program: j.program, objects: j.objects, image: j.image, ms: j.ms, model: 'our Grounding DINO, trained on bubble diagrams' };
}
