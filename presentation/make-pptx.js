// Builds presentation/Capture-to-Dynamic-BIM-Proposal-5Nov2026.pptx: the 10-slide proposal talk as an editable PowerPoint,
// same content, pictograms and palette (blue / orange / red) as the HTML deck. JetBrains Mono must be installed to show as designed.
// Run: NODE_PATH=<folder with pptxgenjs and sharp> node presentation/make-pptx.js
const pptxgen = require('pptxgenjs');
const sharp = require('sharp');
const fs = require('fs');
const { applyTheme } = require('C:/Users/nadaf/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/local-agent-mode-sessions/skills-plugin/c345f3a7-8126-401a-bd4d-b4b3a435d1a7/bedcd701-69a1-4465-a9e4-c71fd02b424b/skills/pptx/scripts/apply_theme.js');

const FONT = 'JetBrains Mono';
const K = { b: '3F6FB5', o: 'DD8A4B', r: 'C4504B', ink: '14161C', mute: '5D626B', white: 'FFFFFF', pale: 'EEEEEE' };
const THEME = { name: 'Nada presentations', headFontFace: FONT, bodyFontFace: FONT, colors: { dk1: K.ink, lt1: 'FFFFFF', dk2: K.mute, lt2: 'F4F4F4', accent1: K.b, accent2: K.o, accent3: K.r, accent4: K.mute, accent5: K.ink, accent6: 'B8C4D6', hlink: K.b, folHlink: K.mute } };

const ICON = {
  camera: '<path d="M3 8h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="14" r="3.5"/>',
  drone: '<circle cx="4.5" cy="5.5" r="2.5"/><circle cx="19.5" cy="5.5" r="2.5"/><circle cx="4.5" cy="18.5" r="2.5"/><circle cx="19.5" cy="18.5" r="2.5"/><path d="M6.3 7.3L9.5 10.5M17.7 7.3L14.5 10.5M6.3 16.7L9.5 13.5M17.7 16.7L14.5 13.5"/><rect x="9" y="10" width="6" height="4" rx="1"/>',
  points: '<g fill="currentColor" stroke="none"><circle cx="5" cy="6" r="1.4"/><circle cx="11" cy="4" r="1.4"/><circle cx="17" cy="7" r="1.4"/><circle cx="20" cy="12" r="1.4"/><circle cx="8" cy="11" r="1.4"/><circle cx="14" cy="12" r="1.4"/><circle cx="4" cy="16" r="1.4"/><circle cx="10" cy="17" r="1.4"/><circle cx="16" cy="17" r="1.4"/><circle cx="8" cy="21" r="1.4"/><circle cx="14" cy="21" r="1.4"/><circle cx="20" cy="19" r="1.4"/></g>',
  splat: '<ellipse cx="9" cy="10" rx="6" ry="4" transform="rotate(-25 9 10)"/><ellipse cx="15" cy="9" rx="5" ry="3" transform="rotate(30 15 9)"/><ellipse cx="12" cy="16" rx="7" ry="3.5"/>',
  brain: '<path d="M12 4v16M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 3zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-3 3z"/><path d="M6 12h3M15 12h3"/>',
  ruler: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M8 12l2 2M11 9l2 2M14 6l2 2"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2" fill="currentColor"/>',
  cube: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 12l9-5M12 12v10M12 12L3 7"/>',
  building: '<path d="M5 21V4h9v17M14 9h5v12M3 21h18"/><path d="M8 8h3M8 12h3M8 16h3M17 13h.01M17 17h.01"/>',
  compare: '<rect x="3" y="4" width="12" height="12"/><rect x="9" y="8" width="12" height="12"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>',
  write: '<path d="M6 3h9l4 4v14H6zM15 3v4h4"/><path d="M12 18v-7M9 14l3-3 3 3"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  gantt: '<path d="M3 5h8M7 10h10M12 15h9M5 20h8"/>',
  people: '<circle cx="9" cy="7" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14a5 5 0 0 1 4 5v1"/>',
  facade: '<path d="M4 3l16 2M4 8l16 2M4 13l16 2M4 18l16 2"/>',
  vr: '<path d="M2 8h20v9h-6l-2-3h-4l-2 3H2z"/>',
  search: '<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/>',
  database: '<path d="M4 6c0-3 16-3 16 0v12c0 3-16 3-16 0z"/><path d="M4 6c0 3 16 3 16 0M4 12c0 3 16 3 16 0"/>',
  funnel: '<path d="M3 4h18l-7 9v7l-4-2v-5z"/>',
  doc: '<path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7"/>',
  book: '<path d="M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1z"/><path d="M12 6v14"/>',
  flag: '<path d="M5 21V4M5 4h13l-3 4 3 4H5"/>',
  question: '<path d="M9 9a3 3 0 1 1 4.5 2.6C12.5 12.2 12 13 12 14.5M12 18h.01"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10z"/>',
  linkbroken: '<path d="M10 14a4 4 0 0 1 0-6l2-2a4 4 0 0 1 5 0M14 10a4 4 0 0 1 0 6l-2 2a4 4 0 0 1-5 0M4 4l3 3M20 20l-3-3"/>',
  check: '<path d="M4 12l5 5L20 6"/>', cross: '<path d="M5 5l14 14M19 5L5 19"/>',
  pencil: '<path d="M4 20l1-5 11-11 4 4L9 19zM14 6l4 4"/>',
  table: '<path d="M3 4h18v16H3zM3 10h18M3 15h18M9 4v16"/>',
  network: '<circle cx="12" cy="5" r="2.2"/><circle cx="5" cy="19" r="2.2"/><circle cx="19" cy="19" r="2.2"/><path d="M12 7v5M12 12L6 17.5M12 12l6 5.5"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  trending: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
  code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
  stage: '<path d="M3 5h18v10H3zM12 15v5M7 20h10"/>',
};
const iconCache = {};
async function icon(name, color) {
  const key = name + color; if (iconCache[key]) return iconCache[key];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="256" height="256" fill="none" stroke="#${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" color="#${color}">${ICON[name].replace(/currentColor/g, '#' + color)}</svg>`;
  const buf = await sharp(Buffer.from(svg)).png().toBuffer();
  return (iconCache[key] = 'image/png;base64,' + buf.toString('base64'));
}

// "FROM {b|CAPTURES}" -> runs
function rich(s, base = {}) {
  const out = []; const re = /\{([bor])\|([^}]*)\}/g; let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), options: { ...base } });
    out.push({ text: m[2], options: { ...base, color: K[m[1]], bold: true } });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), options: { ...base } });
  return out;
}

(async () => {
  const pres = new pptxgen();
  pres.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5
  pres.title = 'MID 3020 research proposal: From captures to dynamic BIM';
  pres.author = 'Nada Feniche';
  pres.theme = { headFontFace: FONT, bodyFontFace: FONT };
  const X0 = 0.6, CW = 12.13;

  pres.defineSlideMaster({
    title: 'TITLE_ONLY', background: { color: 'FFFFFF' },
    objects: [
      { text: { text: 'Feniche · MID 3020 · first presentation · 5 Nov 2026', options: { x: 0.6, y: 7.0, w: 8, h: 0.3, fontFace: FONT, fontSize: 10, color: K.mute, margin: 0 } } },
      { placeholder: { options: { name: 'title', type: 'title', x: 0.6, y: 0.75, w: 12.13, h: 0.8, fontFace: FONT, fontSize: 32, bold: true, color: K.ink, margin: 0, valign: 'top', align: 'left' }, text: '' } },
    ],
    slideNumber: { x: 12.2, y: 7.0, w: 0.55, h: 0.3, fontFace: FONT, fontSize: 10, color: K.mute, align: 'right' },
  });
  pres.defineSlideMaster({ title: 'BLANK_WHITE', background: { color: 'FFFFFF' }, objects: [] });

  const kicker = (s, t) => s.addText(t.toUpperCase(), { x: 0.6, y: 0.4, w: 9, h: 0.3, fontFace: FONT, fontSize: 11, bold: true, color: K.mute, charSpacing: 2, margin: 0, isTextBox: true, objectName: 'Kicker' });
  const title = (s, t) => s.addText(rich(t.toUpperCase().replace(/\{([BOR])\|/g, (m, c) => '{' + c.toLowerCase() + '|')), { placeholder: 'title' });
  async function circ(s, cx, cy, d, color, name, nm) {
    s.addShape(pres.ShapeType.ellipse, { x: cx - d / 2 + 0.05, y: cy - d / 2 + 0.05, w: d, h: d, fill: { color: K.ink }, line: { color: K.ink, width: 0 }, objectName: 'Shadow' });
    s.addShape(pres.ShapeType.ellipse, { x: cx - d / 2, y: cy - d / 2, w: d, h: d, fill: { color }, line: { color: K.ink, width: 2 }, objectName: nm || 'Pictogram ' + name });
    const q = d * 0.56;
    s.addImage({ data: await icon(name, 'FFFFFF'), x: cx - q / 2, y: cy - q / 2, w: q, h: q, altText: name + ' icon' });
  }
  function card(s, x, y, w, h, shadow, fill) {
    s.addShape(pres.ShapeType.rect, { x: x + 0.07, y: y + 0.07, w, h, fill: { color: shadow || K.ink }, line: { color: shadow || K.ink, width: 0 }, objectName: 'Card shadow' });
    s.addShape(pres.ShapeType.rect, { x, y, w, h, fill: { color: fill || 'FFFFFF' }, line: { color: K.ink, width: 2 }, objectName: 'Card' });
  }
  const T = (s, text, o) => s.addText(typeof text === 'string' ? rich(text) : text, { fontFace: FONT, color: K.ink, margin: 0, isTextBox: true, ...o });
  const pill = (s, text, x, y, w, color, filled, fs = 12) => s.addText(text, { x, y, w, h: 0.38, shape: pres.ShapeType.roundRect, rectRadius: 0.19, fill: filled ? { color } : { color: 'FFFFFF' }, line: { color, width: 1.5 }, color: filled ? 'FFFFFF' : color, bold: true, fontFace: FONT, fontSize: fs, align: 'center', valign: 'middle', margin: 0, isTextBox: true });

  const take = (s, t, y = 1.36) => { s.addText('KEY TAKEAWAY', { x: X0, y, w: 1.75, h: 0.3, fill: { color: K.ink }, color: 'FFFFFF', bold: true, fontFace: FONT, fontSize: 10, align: 'center', valign: 'middle', margin: 0, isTextBox: true, charSpacing: 1 }); T(s, t, { x: X0 + 1.9, y, w: CW - 1.9, h: 0.3, fontSize: 13, bold: true, valign: 'middle' }); };
  // ---------- 1 title
  let s = pres.addSlide({ masterName: 'BLANK_WHITE' });
  kicker(s, 'MID 3020 · research proposal · first presentation');
  T(s, [{ text: 'FROM ', options: { breakLine: false } }, { text: 'CAPTURES', options: { color: K.b, breakLine: true } }, { text: 'TO ', options: {} }, { text: 'DYNAMIC BIM', options: { color: K.r } }].map((r) => ({ ...r, options: { ...r.options, bold: true, fontSize: 48 } })), { x: 0.6, y: 1.0, w: 7.6, h: 2.2, valign: 'top', objectName: 'Title' });
  T(s, 'A systematic review of update workflows and 4D applications', { x: 0.6, y: 3.35, w: 6.6, h: 0.9, fontSize: 20, bold: true, valign: 'top' });
  pill(s, '1 BEFORE', 0.6, 4.5, 1.6, K.b, true); pill(s, '2 AFTER', 2.35, 4.5, 1.6, K.o, true); pill(s, '3 PREDICTIONS', 4.1, 4.5, 2.2, K.r, true);
  T(s, [{ text: 'Nada Feniche', options: { bold: true, fontSize: 14, breakLine: true } }, { text: 'MID 3020 Conference and Communication · Alvaro Balderrama', options: { fontSize: 11, color: K.mute, breakLine: true } }, { text: 'Detmold School of Design, TH OWL · 5 November 2026', options: { fontSize: 11, color: K.mute } }], { x: 0.6, y: 5.6, w: 8, h: 0.9, valign: 'top' });
  s.addShape(pres.ShapeType.line, { x: 10.1, y: 2.1, w: 1.5, h: 1.6, line: { color: K.ink, width: 2, dashType: 'sysDot' } });
  s.addShape(pres.ShapeType.line, { x: 10.1, y: 3.5, w: 1.6, h: 1.1, flipV: true, line: { color: K.ink, width: 2, dashType: 'sysDot' } });
  await circ(s, 9.8, 1.9, 1.45, K.b, 'camera'); await circ(s, 11.9, 3.6, 1.45, K.o, 'cube'); await circ(s, 9.8, 5.3, 1.45, K.r, 'clock');
  take(s, 'Before, during, after: three questions along one path', 5.05);
  s.addNotes('Title. 10 minutes in total. Three questions: before (captures), after (modeling), predictions. Blue = before, orange = during, red = after.');

  // ---------- 2 gap
  s = pres.addSlide({ masterName: 'TITLE_ONLY' }); kicker(s, '1 Introduction · 1.4');
  title(s, '{b|Research gap}: a {r|fragmented} field');
  take(s, 'No review follows the whole path from capture to use');
  const comm = [['building', 'CONSTRUCTION', K.b], ['brain', 'VISION', K.r], ['globe', 'GEOMATICS', K.o], ['cube', 'BIM', K.o], ['people', 'SIMULATION', K.r]];
  for (let i = 0; i < 5; i++) { const cx = X0 + (i + 0.5) * (CW / 5); await circ(s, cx, 2.75, 1.25, comm[i][2], comm[i][0]); T(s, comm[i][1], { x: cx - 1.1, y: 3.55, w: 2.2, h: 0.35, fontSize: 14, bold: true, align: 'center' }); }
  card(s, X0, 4.6, 5.8, 1.7, K.r); await circ(s, X0 + 0.85, 5.45, 0.95, K.r, 'linkbroken'); T(s, '{r|NO REVIEW} follows the {r|whole path} from capture to use.', { x: X0 + 1.6, y: 4.85, w: 4.0, h: 1.2, fontSize: 16, bold: true, valign: 'middle' });
  card(s, X0 + 6.2, 4.6, 5.8, 1.7, K.o); await circ(s, X0 + 7.05, 5.45, 0.95, K.o, 'question'); T(s, 'Does the updated model keep the {r|semantics} for dynamic use?', { x: X0 + 7.8, y: 4.85, w: 4.0, h: 1.2, fontSize: 16, bold: true, valign: 'middle' });
  s.addNotes('Five communities rarely cite each other: construction informatics, computer vision, geomatics, BIM informatics, building simulation. Each covers one part of the path. I have not found a review that follows the whole path.');

  // ---------- 3 RQs
  s = pres.addSlide({ masterName: 'TITLE_ONLY' }); kicker(s, '1 Introduction · 1.5');
  title(s, '{b|Research} {r|questions}');
  take(s, 'Which route, how it becomes BIM, what it can predict');
  const rqs = [['RQ1 · BEFORE', K.b, 'camera', 'CAPTURES', 'Which route starts a BIM update best: {b|images} or {b|point clouds}?'], ['RQ2 · AFTER', K.o, 'cube', 'MODELING', 'How do captures become {o|BIM}, and stay {o|updated}?'], ['RQ3 · PREDICTIONS', K.r, 'trending', '4D USE', 'What can the updated BIM {r|predict}, and what must it contain?']];
  for (let i = 0; i < 3; i++) { const x = X0 + i * 4.1, w = 3.93, [lab, col, ic, hd, q] = rqs[i]; card(s, x, 1.95, w, 3.9, col); pill(s, lab, x + 0.25, 2.2, 2.2, col, true, 11); await circ(s, x + 0.95, 3.5, 1.2, col, ic); T(s, hd, { x: x + 1.75, y: 3.2, w: 2.1, h: 0.6, fontSize: 20, bold: true, color: col, valign: 'middle' }); T(s, q, { x: x + 0.25, y: 4.3, w: w - 0.5, h: 1.3, fontSize: 14, bold: true, valign: 'top' }); }
  T(s, 'Regrouped from the five questions of the written proposal: RQ1 = old 2 + 5 · RQ2 = old 1 + 3 · RQ3 = old 4.', { x: X0, y: 6.2, w: CW, h: 0.4, fontSize: 11, color: K.mute });
  s.addNotes('Say the three questions with their colours. RQ3 says predictions; the proposal says time-based uses. Ask for feedback on this framing at the end.');

  // ---------- 4 framework
  s = pres.addSlide({ masterName: 'TITLE_ONLY' }); kicker(s, 'Conceptual framework');
  title(s, '{b|Framework}: before, {o|during}, {r|after}');
  take(s, 'Nine stages in three phases: before, during, after the model update');
  const colW = CW / 9; const grp = [[0, 4, K.b, 'BEFORE · RQ1 CAPTURES'], [4, 3, K.o, 'DURING · RQ2 MODELING'], [7, 2, K.r, 'AFTER · RQ3 USE']];
  grp.forEach(([st, n, col, lab]) => s.addText(lab, { x: X0 + st * colW, y: 1.75, w: n * colW - 0.08, h: 0.42, fill: { color: col }, color: 'FFFFFF', bold: true, fontFace: FONT, fontSize: 12, valign: 'middle', margin: 6, isTextBox: true, objectName: 'Phase ' + lab }));
  s.addShape(pres.ShapeType.line, { x: X0 + colW / 2, y: 3.15, w: CW - colW, h: 0, line: { color: K.ink, width: 2.5, dashType: 'sysDot' } });
  const st9 = [['camera', 'Capture', K.b], ['points', 'Rebuild', K.b], ['ruler', 'Accuracy', K.b], ['tag', 'Label', K.b], ['cube', 'Extract', K.o], ['compare', 'Compare', K.o], ['write', 'Write back', K.o], ['gantt', 'Schedule', K.r], ['people', 'Dynamics', K.r]];
  for (let i = 0; i < 9; i++) { const cx = X0 + (i + 0.5) * colW; await circ(s, cx, 3.15, 0.95, st9[i][2], st9[i][0]); T(s, String(i + 1), { x: cx - 0.6, y: 3.78, w: 1.2, h: 0.25, fontSize: 11, bold: true, color: st9[i][2], align: 'center' }); T(s, st9[i][1], { x: cx - 0.68, y: 4.03, w: 1.36, h: 0.3, fontSize: 12, bold: true, align: 'center' }); }
  T(s, 'RESOURCES FOUND ALONG THE WAY, CITED AS SOURCES', { x: X0, y: 4.85, w: CW, h: 0.3, fontSize: 11, bold: true, color: K.mute });
  T(s, 'DATASETS  Modified Swiss Dwellings · van Engelenburg et al., 2024 (Kaggle) · ResPlan · arXiv:2508.14006', { x: X0, y: 5.25, w: CW, h: 0.3, fontSize: 11, color: K.b, bold: true });
  T(s, 'DOCUMENTATION  Real2Twin way of searching: numbered notebooks, a findings note per step, every source labelled checked or to verify', { x: X0, y: 5.7, w: CW, h: 0.3, fontSize: 11, color: K.o, bold: true });
  T(s, 'TOOLS  COLMAP · SAM 2 · Grounding DINO · Depth Anything · IfcOpenShell · COMPAS · NetworkX · PySAL', { x: X0, y: 6.15, w: CW, h: 0.3, fontSize: 11, color: K.r, bold: true });
  s.addNotes('Nine stages, three phases. Stages 1 to 7: a capture becomes an updated model. Stages 8 and 9: the updated model is used over time. The datasets, documentation and tools were found along the way and are cited as sources, not as evidence.');

  // ---------- 5 literature
  s = pres.addSlide({ masterName: 'TITLE_ONLY' }); kicker(s, '1 Introduction · background');
  title(s, '{b|Literature review}: known and {r|open}');
  take(s, 'Expected: strong on capture, thin on repeated updates and prediction (hypothesis)');
  pill(s, 'Sources: ScienceDirect', 9.6, 0.38, 3.1, K.o, false, 11);
  const lit = [
    ['RQ1 · BEFORE', K.b, [['brain', 'Foundation models read images', 'Kirillov 2023 · Oquab 2024'], ['splat', 'Gaussian splatting from photos', 'Kerbl 2023 · Yu 2024'], ['ruler', 'Accuracy hangs on poses and images', 'McNally 2026']], 'Images or point clouds?'],
    ['RQ2 · AFTER', K.o, [['cube', 'Scan-to-BIM and scan-vs-BIM', 'Queruel 2024 · Hu & Brilakis 2024'], ['drone', 'Drone to BIM to changes', 'Perikleous 2026'], ['shield', 'IFC validation, Revit API', 'Valinejadshoubi 2026 · Zhang 2026']], 'Repeated captures, write-back?'],
    ['RQ3 · PREDICTIONS', K.r, [['gantt', '4D progress tracking', 'Turkan 2012 · Reja 2024'], ['facade', 'Kinetic facades in BIM', 'Akgün & Özener 2022 · Mallasi 2018'], ['people', 'IFC lacks people-flow data', 'Siddiqui 2024']], 'Do models keep doors, movable parts?'],
  ];
  const lw = 3.85, lg = 0.29;
  for (let c = 0; c < 3; c++) {
    const x = X0 + c * (lw + lg), [lab, col, items, open] = lit[c];
    s.addText(lab, { x, y: 1.75, w: lw, h: 0.4, fill: { color: col }, color: 'FFFFFF', bold: true, fontFace: FONT, fontSize: 12, valign: 'middle', margin: 6, isTextBox: true });
    for (let r = 0; r < 3; r++) { const y = 2.35 + r * 1.28; card(s, x, y, lw, 1.1, col); await circ(s, x + 0.6, y + 0.55, 0.8, col, items[r][0]); T(s, items[r][1], { x: x + 1.15, y: y + 0.1, w: lw - 1.3, h: 0.55, fontSize: 12, bold: true, valign: 'top' }); T(s, items[r][2], { x: x + 1.15, y: y + 0.68, w: lw - 1.3, h: 0.35, fontSize: 10, color: K.mute, valign: 'top' }); }
    card(s, x, 6.2, lw, 0.65, K.ink, col); T(s, '? ' + open, { x: x + 0.15, y: 6.2, w: lw - 0.3, h: 0.65, fontSize: 12, bold: true, color: 'FFFFFF', valign: 'middle' });
  }
  s.addNotes('One slide for all three questions. Left to right: what is known, then what is open. All papers come from ScienceDirect (Elsevier) except the arXiv and conference items.');

  // ---------- methodology at a glance
  s = pres.addSlide({ masterName: 'TITLE_ONLY' }); kicker(s, '2 Methodology · overview');
  title(s, '{b|Methodology}: design at a {r|glance}');
  take(s, 'A PRISMA review on student-accessible sources, target 30 to 60 studies');
  const cw3 = 3.85, cg3 = 0.29;
  const flow = (sl, items, x, y, maxW) => { let cx = x, cy = y; items.forEach(([t, c]) => { const w = t.length * 0.092 + 0.32; if (cx + w > x + maxW) { cx = x; cy += 0.46; } pill(sl, t, cx, cy, w, c, false, 10.5); cx += w + 0.1; }); };
  // keywords
  card(s, X0, 1.75, cw3, 3.95, K.b); await circ(s, X0 + 0.6, 2.35, 0.75, K.b, 'tag'); T(s, 'KEYWORDS', { x: X0 + 1.15, y: 2.0, w: 2.5, h: 0.7, fontSize: 16, bold: true, color: K.b, valign: 'middle' });
  flow(s, [['point cloud', K.b], ['Gaussian splatting', K.b], ['photogrammetry', K.b], ['scan-to-BIM', K.o], ['scan-vs-BIM', K.o], ['change detection', K.o], ['4D', K.r], ['dynamic BIM', K.r], ['digital twin', K.r]], X0 + 0.2, 2.95, cw3 - 0.4);
  // questions
  const qx = X0 + cw3 + cg3; card(s, qx, 1.75, cw3, 3.95, K.o); await circ(s, qx + 0.6, 2.35, 0.75, K.o, 'question'); T(s, 'QUESTIONS', { x: qx + 1.15, y: 2.0, w: 2.5, h: 0.7, fontSize: 16, bold: true, color: K.o, valign: 'middle' });
  [[K.b, 'RQ1 BEFORE', 'Images or point clouds as the starting point?'], [K.o, 'RQ2 AFTER', 'From captures to BIM, kept updated?'], [K.r, 'RQ3 PREDICTIONS', 'What can the updated BIM predict?']].forEach(([col, lab, q], i) => { const y = 3.05 + i * 0.88; pill(s, lab, qx + 0.2, y, 1.9, col, true, 10.5); T(s, q, { x: qx + 0.2, y: y + 0.42, w: cw3 - 0.4, h: 0.4, fontSize: 11, bold: true, valign: 'top' }); });
  // resources
  const rx = X0 + 2 * (cw3 + cg3); card(s, rx, 1.75, cw3, 3.95, K.r); await circ(s, rx + 0.6, 2.35, 0.75, K.r, 'book'); T(s, 'RESOURCES', { x: rx + 1.15, y: 2.0, w: 2.5, h: 0.7, fontSize: 16, bold: true, color: K.r, valign: 'middle' });
  [['DATABASES', 'ScienceDirect · arXiv · Google Scholar'], ['OPEN PROCEEDINGS', 'ISARC · CIB W78 · citation searching'], ['STANDARDS', 'PRISMA 2020 · IFC · Revit API'], ['FOUND ALONG THE WAY', 'MSD dataset (Kaggle) · Real2Twin notes']].forEach(([lab, txt], i) => { const y = 2.9 + i * 0.7; T(s, lab, { x: rx + 0.2, y, w: cw3 - 0.4, h: 0.25, fontSize: 10, bold: true, color: K.mute }); T(s, txt, { x: rx + 0.2, y: y + 0.27, w: cw3 - 0.4, h: 0.42, fontSize: 11, valign: 'top' }); });
  // design and outputs
  T(s, 'DESIGN', { x: X0, y: 5.95, w: 4, h: 0.25, fontSize: 11, bold: true, color: K.mute });
  let dx = X0; [['systematic review', K.b, true], ['PRISMA 2020', K.b, true], ['2015–2026', K.o, false], ['30 to 60 studies', K.o, false]].forEach(([t, c, f]) => { const w = t.length * 0.092 + 0.32; pill(s, t, dx, 6.25, w, c, f, 10.5); dx += w + 0.1; });
  T(s, 'OUTPUTS', { x: 7.6, y: 5.95, w: 3, h: 0.25, fontSize: 11, bold: true, color: K.mute });
  let ox = 7.6; [['taxonomy', K.b], ['route comparison', K.o], ['gap map', K.r]].forEach(([t, c]) => { const w = t.length * 0.092 + 0.32; pill(s, t, ox, 6.25, w, c, true, 10.5); ox += w + 0.1; });
  s.addNotes('Methodology in one slide: the keywords (blue = capture side, orange = BIM side, red = 4D and prediction side), the three research questions, the resources (databases, preprints and conferences, standards and tools), the review design and the three outputs. The next three slides give the steps, the search strings and the screening.');

  // ---------- 6 method
  s = pres.addSlide({ masterName: 'TITLE_ONLY' }); kicker(s, '2 Methodology · design');
  title(s, '{b|Method}: six-step {r|systematic} review');
  take(s, 'Six steps: protocol first, every search logged');
  const steps = [['target', 'DEFINE', K.b], ['search', 'SEARCH', K.r], ['funnel', 'SELECT', K.o], ['table', 'EXTRACT', K.o], ['bulb', 'ANALYZE', K.r], ['pencil', 'WRITE', K.ink]];
  s.addShape(pres.ShapeType.line, { x: X0 + CW / 12, y: 2.75, w: CW - CW / 6, h: 0, line: { color: K.ink, width: 2.5, dashType: 'sysDot' } });
  for (let i = 0; i < 6; i++) { const cx = X0 + (i + 0.5) * (CW / 6); await circ(s, cx, 2.75, 1.25, steps[i][2], steps[i][0]); T(s, steps[i][1], { x: cx - 1, y: 3.55, w: 2, h: 0.4, fontSize: 16, bold: true, color: steps[i][2], align: 'center' }); }
  pill(s, 'PRISMA 2020', X0, 4.55, 2.4, K.b, true, 13); pill(s, 'protocol before searching', X0 + 2.6, 4.55, 3.5, K.r, false, 13); pill(s, 'every search logged', X0 + 6.3, 4.55, 3.0, K.o, false, 13);
  T(s, 'Page et al., 2021 · six steps of the course: Balderrama, 2026', { x: X0, y: 5.1, w: CW, h: 0.3, fontSize: 11, color: K.mute });
  T(s, 'THEMATIC CODING OF ONE ROW PER STUDY GIVES', { x: X0, y: 5.8, w: CW, h: 0.3, fontSize: 11, bold: true, color: K.mute });
  pill(s, 'taxonomy · 9 stages', X0, 6.2, 3.2, K.b, true, 12); pill(s, 'route comparison', X0 + 3.4, 6.2, 3.0, K.o, true, 12); pill(s, 'gap map', X0 + 6.6, 6.2, 1.8, K.r, true, 12);
  s.addNotes('Systematic literature review, reported to PRISMA 2020, following the six steps taught in the course. The protocol is written before searching and every search is logged so it can be repeated.');

  // ---------- 7 search
  s = pres.addSlide({ masterName: 'TITLE_ONLY' }); kicker(s, '2 Methodology · 2.2');
  title(s, '{b|Search strategy} and {r|databases}');
  take(s, 'Two strings, open sources, every source labelled checked or to verify');
  const dbs = ['ScienceDirect', 'arXiv', 'Google Scholar', 'ISARC', 'CIB W78'];
  for (let i = 0; i < dbs.length; i++) { const x = X0 + i * (2.25 + 0.22); card(s, x, 1.75, 2.25, 0.6, K.b); s.addImage({ data: await icon('database', K.b), x: x + 0.12, y: 1.9, w: 0.3, h: 0.3, altText: 'database' }); T(s, dbs[i], { x: x + 0.5, y: 1.75, w: 1.7, h: 0.6, fontSize: 11, bold: true, valign: 'middle' }); }
  T(s, 'student-accessible sources only · every run logged · every source labelled checked or to verify', { x: X0, y: 2.6, w: CW, h: 0.3, fontSize: 11, color: K.mute });
  T(s, 'STRING A · STAGES 1–8', { x: X0, y: 3.0, w: 6, h: 0.3, fontSize: 11, bold: true, color: K.mute });
  const A = [[5.0, K.b, 'camera', 'CAPTURE', 'scan-to-BIM · point cloud · photogrammetry · Gaussian splatting · NeRF'], [2.3, K.o, 'cube', 'BIM', 'BIM · IFC · Revit'], [3.73, K.r, 'clock', 'TIME', '4D · change detection · digital twin']];
  let x = X0;
  for (let i = 0; i < 3; i++) { const [w, col, ic, hd, kw] = A[i]; card(s, x, 3.35, w, 1.6, col); s.addImage({ data: await icon(ic, col), x: x + 0.15, y: 3.48, w: 0.34, h: 0.34, altText: ic }); T(s, hd, { x: x + 0.6, y: 3.45, w: w - 0.8, h: 0.4, fontSize: 13, bold: true, color: col, valign: 'middle' }); T(s, kw, { x: x + 0.15, y: 3.95, w: w - 0.3, h: 0.9, fontSize: 11, valign: 'top' }); x += w; if (i < 2) { T(s, 'AND', { x, y: 3.35, w: 0.55, h: 1.6, fontSize: 11, bold: true, align: 'center', valign: 'middle' }); x += 0.55; } }
  T(s, 'STRING B · STAGE 9', { x: X0, y: 5.2, w: 6, h: 0.3, fontSize: 11, bold: true, color: K.mute });
  card(s, X0, 5.55, 8.4, 1.15, K.r); s.addImage({ data: await icon('people', K.r), x: X0 + 0.15, y: 5.68, w: 0.34, h: 0.34, altText: 'people' }); T(s, 'DYNAMIC USE', { x: X0 + 0.6, y: 5.62, w: 4, h: 0.4, fontSize: 13, bold: true, color: K.r, valign: 'middle' }); T(s, 'kinetic · dynamic facade · pedestrian simulation · game engine · virtual reality', { x: X0 + 0.15, y: 6.08, w: 8.1, h: 0.5, fontSize: 11, valign: 'top' });
  T(s, 'AND', { x: X0 + 8.4, y: 5.55, w: 0.55, h: 1.15, fontSize: 11, bold: true, align: 'center', valign: 'middle' });
  card(s, X0 + 8.95, 5.55, 3.18, 1.15, K.o); s.addImage({ data: await icon('cube', K.o), x: X0 + 9.1, y: 5.68, w: 0.34, h: 0.34, altText: 'cube' }); T(s, 'BIM', { x: X0 + 9.55, y: 5.62, w: 2, h: 0.4, fontSize: 13, bold: true, color: K.o, valign: 'middle' }); T(s, 'IFC · Revit', { x: X0 + 9.1, y: 6.08, w: 2.9, h: 0.5, fontSize: 11, valign: 'top' });
  s.addNotes('Two search strings on sources a student can reach: ScienceDirect, arXiv, Google Scholar and the open proceedings of ISARC and CIB W78. Searched the Real2Twin way: every run logged, every source labelled checked or to verify. Full strings are in the paper, section 2.2.');

  // ---------- 8 screening
  s = pres.addSlide({ masterName: 'TITLE_ONLY' }); kicker(s, '2 Methodology · 2.3 to 2.4');
  title(s, '{b|Screening}: {r|PRISMA 2020} flow');
  take(s, 'Every count comes from the logged searches, so it can be repeated');
  const fun = [['database', 'Identified', K.b, 7.2], ['search', 'Title, abstract', K.r, 6.2], ['doc', 'Full text', K.o, 5.2], ['check', 'Included (30 to 60)', K.o, 4.2]];
  for (let i = 0; i < 4; i++) { const [ic, lab, col, w] = fun[i], xx = X0 + (7.2 - w) / 2, y = 1.8 + i * 0.95; s.addShape(pres.ShapeType.rect, { x: xx, y, w, h: 0.78, fill: { color: col }, line: { color: K.ink, width: 2 }, objectName: 'Funnel ' + lab }); s.addImage({ data: await icon(ic, 'FFFFFF'), x: xx + 0.15, y: y + 0.18, w: 0.42, h: 0.42, altText: ic }); T(s, lab, { x: xx + 0.7, y, w: w - 2.3, h: 0.78, fontSize: 13, bold: true, color: 'FFFFFF', valign: 'middle' }); T(s, 'n = [ ]', { x: xx + w - 1.5, y, w: 1.35, h: 0.78, fontSize: 13, bold: true, color: 'FFFFFF', align: 'right', valign: 'middle' }); }
  T(s, 'Counts are filled in after the logged searches.', { x: X0, y: 5.7, w: 7.2, h: 0.3, fontSize: 11, color: K.mute, align: 'center' });
  T(s, 'QUALITY APPRAISAL', { x: 8.3, y: 1.75, w: 4.4, h: 0.3, fontSize: 11, bold: true, color: K.mute });
  const qa = [['database', 'Real data'], ['ruler', 'Ground truth'], ['refresh', 'Reproducible'], ['code', 'Code or data']];
  for (let i = 0; i < 4; i++) { const y = 2.15 + i * 0.85; card(s, 8.3, y, 4.4, 0.7, K.o); s.addImage({ data: await icon(qa[i][0], K.o), x: 8.5, y: y + 0.16, w: 0.38, h: 0.38, altText: qa[i][0] }); T(s, qa[i][1], { x: 9.1, y, w: 3.4, h: 0.7, fontSize: 13, bold: true, valign: 'middle' }); }
  pill(s, '✓ ELIGIBLE: 2015–2026 · English · BIM link · validated', X0, 6.15, 5.4, K.o, true, 10.5); pill(s, '✗ EXCLUDED: hardware only · no BIM link · duplicates · no full text', X0 + 5.55, 6.15, 6.58, K.r, true, 10.5);
  s.addNotes('Two-step screening, first title and abstract, then full text, counted in a PRISMA flow diagram. Appraisal uses four simple criteria. Single reviewer: criteria are tested on a sample first and every decision is documented.');

  // ---------- 9 structure
  s = pres.addSlide({ masterName: 'TITLE_ONLY' }); kicker(s, 'Course format (MID 3020)');
  title(s, '{b|Paper structure}: {r|six parts}');
  take(s, 'Six parts of the course format, each answering a question');
  const parts = [['doc', 'ABSTRACT', 'purpose, result', K.ink], ['bulb', '1 INTRO', 'gap, 3 RQs', K.b], ['search', '2 METHOD', 'PRISMA', K.r], ['table', '3 RESULTS', 'taxonomy', K.o], ['map', '4 DISCUSS', 'gaps, limits', K.r], ['flag', '5 CONCLUDE', 'per RQ', K.o], ['book', '6 REFS', 'APA 7', K.ink]];
  const pw = (CW - 6 * 0.14) / 7;
  for (let i = 0; i < 7; i++) { const x = X0 + i * (pw + 0.14), [ic, nm, cap, col] = parts[i]; card(s, x, 1.85, pw, 2.7, col); await circ(s, x + pw / 2, 2.75, 0.9, col, ic); T(s, nm, { x: x + 0.05, y: 3.45, w: pw - 0.1, h: 0.4, fontSize: 12, bold: true, color: col, align: 'center' }); T(s, cap, { x: x + 0.1, y: 3.9, w: pw - 0.2, h: 0.55, fontSize: 11, color: K.mute, align: 'center', valign: 'top' }); }
  T(s, 'WHICH QUESTION EACH PART ANSWERS', { x: X0, y: 4.95, w: CW, h: 0.3, fontSize: 11, bold: true, color: K.mute });
  const ans = { 1: [1, 2, 3], 3: [1, 2], 4: [3], 5: [1, 2, 3] }; const qc = { 1: K.b, 2: K.o, 3: K.r };
  Object.entries(ans).forEach(([idx, list]) => { const x = X0 + idx * (pw + 0.14) + pw / 2 - list.length * 0.22; list.forEach((q, j) => s.addText(String(q), { x: x + j * 0.44, y: 5.4, w: 0.38, h: 0.38, shape: pres.ShapeType.roundRect, rectRadius: 0.06, fill: { color: qc[q] }, color: 'FFFFFF', bold: true, fontFace: FONT, fontSize: 12, align: 'center', valign: 'middle', margin: 0, isTextBox: true })); });
  T(s, 'The proposal’s background moves into the introduction.', { x: X0, y: 6.2, w: CW, h: 0.3, fontSize: 11, color: K.mute });
  s.addNotes('The course enforces this six-part format: Abstract, Introduction, Methodology, Results, Discussion, Conclusions, References. The colour chips show which research question each part answers.');

  // ---------- 10 timeline
  s = pres.addSlide({ masterName: 'TITLE_ONLY' }); kicker(s, 'Work plan');
  title(s, '{b|Timeline} and {r|feedback}');
  take(s, 'First draft 19 Nov, final paper 14 Jan, final talk 4 Feb');
  const tl = [['doc', '22 Oct', 'Proposal'], ['pencil', '29 Oct', 'Feedback'], ['flag', '5 Nov', 'Today'], ['write', '19 Nov', 'First draft'], ['people', '3 Dec', 'Peer review'], ['book', '14 Jan', 'Final paper'], ['stage', '4 Feb', 'Talk']];
  const tw = CW / 7;
  s.addShape(pres.ShapeType.line, { x: X0 + tw / 2, y: 2.55, w: CW - tw, h: 0, line: { color: K.ink, width: 3 } });
  for (let i = 0; i < 7; i++) { const cx = X0 + (i + 0.5) * tw, today = i === 2; await circ(s, cx, 2.55, today ? 1.1 : 0.8, today ? K.r : K.ink, tl[i][0]); T(s, tl[i][1], { x: cx - 0.85, y: 3.25, w: 1.7, h: 0.4, fontSize: 16, bold: true, color: today ? K.r : K.b, align: 'center' }); T(s, tl[i][2], { x: cx - 0.85, y: 3.7, w: 1.7, h: 0.35, fontSize: 12, align: 'center', bold: today }); }
  card(s, X0, 4.45, CW - 0.07, 0.9, K.r); await circ(s, X0 + 0.65, 4.9, 0.6, K.r, 'search'); T(s, '{r|5 Nov} · protocol final, searches logged, first PRISMA counts', { x: X0 + 1.2, y: 4.45, w: CW - 1.5, h: 0.9, fontSize: 15, bold: true, valign: 'middle' });
  T(s, 'FEEDBACK WANTED', { x: X0, y: 5.75, w: CW, h: 0.3, fontSize: 11, bold: true, color: K.mute });
  pill(s, 'Dynamic behavior in scope?', X0, 6.15, 3.6, K.r, false, 12); pill(s, '“Predictions” the right frame for RQ3?', X0 + 3.75, 6.15, 4.6, K.o, false, 12); pill(s, 'Databases and strings enough?', X0 + 8.5, 6.15, 3.63, K.b, false, 12);
  s.addNotes('Today: protocol final, searches run and logged, first PRISMA counts. Three questions for the guests: is dynamic behavior in scope, is predictions the right frame for RQ3, and are the databases and strings enough? Dates follow the course plan; 20 hours a week next to the studies.');

  // ---------- 11 references (backup)
  s = pres.addSlide({ masterName: 'TITLE_ONLY' }); kicker(s, 'References and resources · backup');
  title(s, '{b|Key} sources');
  take(s, 'Sources per research question; the full list is in the paper');
  const refs = [[K.b, 'RQ1 BEFORE', 'Kerbl et al. (2023), ACM Trans. Graph. 42(4) · McNally et al. (2026), ISPRS Annals XI-M-1-2026 · Kirillov et al. (2023), ICCV · Oquab et al. (2024), TMLR · Huang et al. (2025), arXiv:2403.17888 · Yu et al. (2024), ACM Trans. Graph. 43(6) · Chen et al. (2026), Autom. Constr. 192'], [K.o, 'RQ2 AFTER', 'Queruel et al. (2024), ISARC 41 · Hu & Brilakis (2024), Autom. Constr. 158 · Perikleous et al. (2026), CACAIE 51 · Valinejadshoubi et al. (2026), Autom. Constr. 192 · Hellin et al. (2026), Autom. Constr. 192 · Zhang et al. (2026), Expert Syst. Appl. 315 · Meng et al. (2026), Autom. Constr. 192'], [K.r, 'RQ3 PREDICTIONS', 'Turkan et al. (2012), Autom. Constr. 22 · Reja et al. (2024), Autom. Constr. 158 · Akgün & Özener (2022), CCIS 1627 · Mallasi (2018), J. Facade Des. Eng. 6(1) · Siddiqui et al. (2024), Collective Dynamics · Johansson & Roupé (2024), Autom. Constr. 158 · Reynaud et al. (2026), Autom. Constr. 192 · Pan et al. (2026), Autom. Constr. 192']];
  refs.forEach(([col, lab, txt], i) => { const y = 1.75 + i * 1.5; pill(s, lab, X0, y, 2.4, col, true, 11); T(s, txt, { x: X0, y: y + 0.45, w: CW, h: 0.95, fontSize: 11, valign: 'top' }); });
  T(s, 'METHOD AND TOOLS  Page et al. (2021), BMJ 372, n71 · Balderrama (2026), lecture slides MID 3020 · COLMAP, SAM 2, NetworkX, PySAL (slide 4)', { x: X0, y: 6.3, w: CW, h: 0.5, fontSize: 11, valign: 'top' });
  T(s, 'Full list: see the literature review document. Papers: ScienceDirect (Elsevier). Some entries still need DOIs and verification.', { x: X0, y: 6.75, w: CW, h: 0.25, fontSize: 10, color: K.mute });
  s.addNotes('Backup slide for questions: key sources per research question.');

  const out = process.env.OUT || (__dirname + '/Capture-to-Dynamic-BIM-Proposal-5Nov2026.pptx');
  await pres.writeFile({ fileName: out });
  await applyTheme(out, THEME);
  console.log('written', out);
})();
