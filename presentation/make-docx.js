// Builds presentation/Capture-to-Dynamic-BIM-Presentation.docx: the 10-slide proposal talk as a Word file,
// one landscape 16:10 page per slide, deck palette (blue / orange / red), coloured keywords, colour-coded tables.
// Run: NODE_PATH=<folder with docx> node presentation/make-docx.js
const fs = require('fs');
const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, AlignmentType, BorderStyle, PageOrientation, Footer, PageNumber } = require('docx');

const FONT = 'JetBrains Mono';
const C = { b: '3F6FB5', o: 'DD8A4B', r: 'C4504B', ink: '14161C', mute: '5D626B' };
// PAGE=a4 builds the A4 portrait version (one slide per page, tighter type); default is the 16:10 landscape version
const A4 = process.env.PAGE === 'a4';
const SZ = (n) => (A4 ? Math.round(n * 0.78) : n); // font size in half-points
const WF = A4 ? 9906 / 14400 : 1; // table width factor

// inline markup: {b|text} blue, {o|text} orange, {r|text} red, **bold**
function runs(s, base = {}) {
  const out = []; const re = /\{([bor])\|([^}]*)\}|\*\*([^*]+)\*\*/g; let last = 0, m;
  const mk = (t, o) => new TextRun({ text: t, font: FONT, size: SZ(base.size || 28), bold: base.bold, color: base.color || C.ink, ...o });
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(mk(s.slice(last, m.index)));
    if (m[1]) out.push(mk(m[2], { color: C[m[1]], bold: true })); else out.push(mk(m[3], { bold: true }));
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(mk(s.slice(last)));
  return out;
}
const kicker = (t, first) => new Paragraph({ pageBreakBefore: !first, spacing: { after: 80 }, children: [new TextRun({ text: t.toUpperCase(), font: FONT, size: SZ(20), bold: true, color: C.mute, characterSpacing: 40 })] });
const title = (s) => new Paragraph({ spacing: { after: 240 }, children: runs(s, { size: 60, bold: true }) });
const line = (s, size = 30, after = 140) => new Paragraph({ spacing: { after }, children: runs(s, { size }) });
const small = (s) => new Paragraph({ spacing: { before: 120, after: 60 }, children: runs(s, { size: 20, color: C.mute }) });
const B = { style: BorderStyle.SINGLE, size: 6, color: C.ink };
const borders = { top: B, bottom: B, left: B, right: B };
function table(widths0, rows, opts = {}) {
  const widths = widths0.map((w) => Math.round(w * WF));
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths,
    rows: rows.map((r, ri) => new TableRow({ children: r.map((c, ci) => {
      const cell = typeof c === 'string' ? { t: c } : c;
      return new TableCell({
        width: { size: widths[ci], type: WidthType.DXA }, borders,
        shading: cell.fill ? { type: ShadingType.CLEAR, fill: cell.fill } : undefined,
        margins: { top: 90, bottom: 90, left: 140, right: 140 },
        children: String(cell.t).split('\n').map((ln) => new Paragraph({ children: runs(ln, { size: SZ(opts.size || 24), color: cell.white ? 'FFFFFF' : C.ink, bold: cell.bold }) })),
      });
    }) })),
  });
}
const hd = (t, fill) => ({ t, fill, white: true, bold: true });

const kids = [];
const add = (...x) => x.flat().forEach((e) => kids.push(e));

// 1
add(kicker('MID 3020 · research proposal · first presentation', true),
  new Paragraph({ spacing: { after: 120 }, children: runs('FROM {b|CAPTURES}\nTO'.split('\n')[0], { size: 88, bold: true }) }),
  new Paragraph({ spacing: { after: 240 }, children: runs('TO {r|DYNAMIC BIM}', { size: 88, bold: true }) }),
  line('**A systematic review of update workflows and 4D applications**', 34, 200),
  line('{b|■ 1 BEFORE}   {o|■ 2 AFTER}   {r|■ 3 PREDICTIONS}', 30, 260),
  line('**Nada Feniche**', 26, 40), line('MID 3020 Conference and Communication · Alvaro Balderrama', 24, 40), line('Detmold School of Design, TH OWL · 5 November 2026', 24, 40),
  small('10 min · 10 slides · {b|blue = before} · {o|orange = during} · {r|red = after}'));

// 2
add(kicker('Slide 2 · 1 Introduction · 1.4'), title('{b|RESEARCH GAP}: A {r|FRAGMENTED} FIELD'),
  line('**KEY TAKEAWAY**  No review follows the whole path from capture to use', 22, 140),
  table([2880, 2880, 2880, 2880, 2880], [[hd('CONSTRUCTION', C.b), hd('VISION', C.r), hd('GEOMATICS', C.o), hd('BIM', C.o), hd('SIMULATION', C.r)]], { size: 24 }),
  line(' ', 20, 60),
  line('{r|NO REVIEW} follows the {r|whole path} from capture to use.', 34),
  line('Does the updated model keep the {r|semantics} for dynamic use?', 34),
  small('Five communities rarely cite each other: construction informatics, computer vision, geomatics, BIM informatics, building simulation.'));

// 3
add(kicker('Slide 3 · 1 Introduction · 1.5'), title('{b|RESEARCH} {r|QUESTIONS}'),
  line('**KEY TAKEAWAY**  Which route, how it becomes BIM, what it can predict', 22, 140),
  table([2800, 3800, 7800], [
    [hd('RQ1 · BEFORE', C.b), { t: '**{b|CAPTURES}**' }, { t: 'Which route starts a BIM update best: {b|images} or {b|point clouds}?' }],
    [hd('RQ2 · AFTER', C.o), { t: '**{o|MODELING}**' }, { t: 'How do captures become {o|BIM}, and stay {o|updated}?' }],
    [hd('RQ3 · PREDICTIONS', C.r), { t: '**{r|4D USE}**' }, { t: 'What can the updated BIM {r|predict}, and what must it contain?' }],
  ], { size: 30 }),
  small('Regrouped from the five questions of the written proposal: RQ1 = old 2 + 5 · RQ2 = old 1 + 3 · RQ3 = old 4.'));

// 4
add(kicker('Slide 4 · Conceptual framework'), title('{b|FRAMEWORK}: BEFORE, {o|DURING}, {r|AFTER}'),
  line('**KEY TAKEAWAY**  Nine stages in three phases: before, during, after the model update', 22, 140),
  table([6000, 4800, 3600], [
    [hd('BEFORE · RQ1 CAPTURES', C.b), hd('DURING · RQ2 MODELING', C.o), hd('AFTER · RQ3 USE', C.r)],
    [{ t: '**1 Capture   2 Rebuild**\n**3 Accuracy   4 Label**' }, { t: '**5 Extract   6 Compare**\n**7 Write back**' }, { t: '**8 Schedule**\n**9 Dynamics**' }],
  ], { size: 28 }),
  small('**Resources found along the way, cited as sources**'),
  line('{b|DATASETS  Modified Swiss Dwellings · van Engelenburg et al., 2024 (Kaggle) · ResPlan · arXiv:2508.14006}', 20, 40),
  line('{o|DOCUMENTATION  Real2Twin way of searching: numbered notebooks, a findings note per step, every source labelled checked or to verify}', 20, 40),
  line('{r|TOOLS  COLMAP · SAM 2 · Grounding DINO · Depth Anything · IfcOpenShell · COMPAS · NetworkX · PySAL}', 20, 40));

// 5
add(kicker('Slide 5 · 1 Introduction · background · sources: ScienceDirect'), title('{b|LITERATURE REVIEW}: KNOWN AND {r|OPEN}'),
  line('**KEY TAKEAWAY**  Expected: strong on capture, thin on repeated updates and prediction (hypothesis)', 22, 140),
  table([4800, 4800, 4800], [
    [hd('RQ1 · BEFORE', C.b), hd('RQ2 · AFTER', C.o), hd('RQ3 · PREDICTIONS', C.r)],
    ['**Foundation models read images**\nKirillov 2023 · Oquab 2024', '**Scan-to-BIM and scan-vs-BIM**\nQueruel 2024 · Hu & Brilakis 2024', '**4D progress tracking**\nTurkan 2012 · Reja 2024'],
    ['**Gaussian splatting from photos**\nKerbl 2023 · Yu 2024', '**Drone to BIM to changes**\nPerikleous 2026', '**Kinetic facades in BIM**\nAkgün & Özener 2022 · Mallasi 2018'],
    ['**Accuracy hangs on poses and images**\nMcNally 2026', '**IFC validation, Revit API**\nValinejadshoubi 2026 · Zhang 2026', '**IFC lacks people-flow data**\nSiddiqui 2024'],
    [hd('? Images or point clouds?', C.b), hd('? Repeated captures, write-back?', C.o), hd('? Do models keep doors, movable parts?', C.r)],
  ], { size: 20 }));

// 6 methodology at a glance
add(kicker('Slide 6 · 2 Methodology · overview'), title('{b|METHODOLOGY}: DESIGN AT A {r|GLANCE}'),
  line('**KEY TAKEAWAY**  A PRISMA review on student-accessible sources, target 30 to 60 studies', 22, 140),
  table([4800, 4800, 4800], [
    [hd('KEYWORDS', C.b), hd('QUESTIONS', C.o), hd('RESOURCES', C.r)],
    [{ t: '{b|point cloud · Gaussian splatting · photogrammetry · foundation models}\n{o|scan-to-BIM · scan-vs-BIM · change detection · IFC · Revit}\n{r|4D · dynamic BIM · digital twin · progress monitoring}' },
     { t: '{b|**RQ1 BEFORE**} images or point clouds as the starting point?\n{o|**RQ2 AFTER**} from captures to BIM, kept updated?\n{r|**RQ3 PREDICTIONS**} what can the updated BIM predict?' },
     { t: '**DATABASES** ScienceDirect · arXiv · Google Scholar\n**OPEN PROCEEDINGS** ISARC · CIB W78 · citation searching\n**STANDARDS** PRISMA 2020 · IFC · Revit API\n**FOUND ALONG THE WAY** MSD dataset (Kaggle) · Real2Twin notes' }],
  ], { size: 20 }),
  line(' ', 20, 40),
  line('**DESIGN**  {b|■ systematic review}  {b|■ PRISMA 2020}  {o|■ 2015–2026}  {o|■ 30 to 60 studies}', 22, 60),
  line('**OUTPUTS**  {b|■ taxonomy}  {o|■ route comparison}  {r|■ gap map}', 22, 60),
  small('Sources: papers from ScienceDirect (Elsevier) and arXiv · datasets and documentation found along the way, cited as sources.'));

// 6
add(kicker('Slide 7 · 2 Methodology · design'), title('{b|METHOD}: SIX-STEP {r|SYSTEMATIC} REVIEW'),
  line('**KEY TAKEAWAY**  Six steps: protocol first, every search logged', 22, 140),
  table([2400, 2400, 2400, 2400, 2400, 2400], [[hd('1 DEFINE', C.b), hd('2 SEARCH', C.r), hd('3 SELECT', C.o), hd('4 EXTRACT', C.o), hd('5 ANALYZE', C.r), hd('6 WRITE', C.ink)]], { size: 24 }),
  line(' ', 20, 80),
  line('{b|■ PRISMA 2020}   {r|■ protocol before searching}   {o|■ every search logged}', 28),
  small('Page et al., 2021 · six steps of the course: Balderrama, 2026'),
  line('**THEMATIC CODING OF ONE ROW PER STUDY GIVES**', 24, 60),
  line('{b|■ taxonomy · 9 stages}   {o|■ route comparison}   {r|■ gap map}', 28));

// 7
add(kicker('Slide 8 · 2 Methodology · 2.2'), title('{b|SEARCH STRATEGY} AND {r|DATABASES}'),
  line('**KEY TAKEAWAY**  Two strings, open sources, every source labelled checked or to verify', 22, 140),
  line('{b|■ ScienceDirect  ■ arXiv  ■ Google Scholar  ■ ISARC  ■ CIB W78}', 26, 40),
  small('student-accessible sources only · every run logged · every source labelled checked or to verify'),
  table([2600, 5900, 5900], [
    [{ t: '**STRING A**\nstages 1–8', fill: 'EEEEEE' }, { t: '{b|**CAPTURE**}\nscan-to-BIM · point cloud · photogrammetry · Gaussian splatting · NeRF' }, { t: '{o|**BIM**} AND {r|**TIME**}\nBIM · IFC · Revit  /  4D · change detection · digital twin' }],
    [{ t: '**STRING B**\nstage 9', fill: 'EEEEEE' }, { t: '{r|**DYNAMIC USE**}\nkinetic · dynamic facade · pedestrian simulation · game engine · virtual reality' }, { t: '{o|**BIM**}\nIFC · Revit' }],
  ], { size: 20 }));

// 8
add(kicker('Slide 9 · 2 Methodology · 2.3 to 2.4'), title('{b|SCREENING}: {r|PRISMA 2020} FLOW'),
  line('**KEY TAKEAWAY**  Every count comes from the logged searches, so it can be repeated', 22, 140),
  table([5400, 3000], [
    [hd('Identified', C.b), { t: '**n = [ ]**' }], [hd('Title, abstract', C.r), { t: '**n = [ ]**' }],
    [hd('Full text', C.o), { t: '**n = [ ]**' }], [hd('Included (target 30 to 60)', C.o), { t: '**n = [ ]**' }],
  ], { size: 26 }),
  line(' ', 20, 40),
  line('**QUALITY APPRAISAL:** real data · ground truth · reproducible · code or data', 22, 40),
  line('{o|**✓ ELIGIBLE:**} 2015–2026 · English · BIM link · validated', 22, 40),
  line('{r|**✗ EXCLUDED:**} hardware only · no BIM link · duplicates · no full text', 22, 40),
  small('Counts are filled in after the logged searches.'));

// 9
add(kicker('Slide 10 · Course format (MID 3020)'), title('{b|PAPER STRUCTURE}: {r|SIX PARTS}'),
  line('**KEY TAKEAWAY**  Six parts of the course format, each answering a question', 22, 140),
  table([2057, 2057, 2057, 2057, 2057, 2057, 2058], [
    ['**Abstract**', hd('1 INTRO', C.b), hd('2 METHOD', C.r), hd('3 RESULTS', C.o), hd('4 DISCUSS', C.r), hd('5 CONCLUDE', C.o), '**6 REFS**'],
    ['purpose, result', 'gap, 3 RQs', 'PRISMA', 'taxonomy', 'gaps, limits', 'per RQ', 'APA 7'],
    ['', '{b|RQ1} {o|RQ2} {r|RQ3}', '', '{b|RQ1} {o|RQ2}', '{r|RQ3}', '{b|RQ1} {o|RQ2} {r|RQ3}', ''],
  ], { size: 22 }),
  small('The proposal’s background moves into the introduction.'));

// 10
add(kicker('Slide 11 · Work plan'), title('{b|TIMELINE} AND {r|FEEDBACK}'),
  line('**KEY TAKEAWAY**  First draft 19 Nov, final paper 14 Jan, final talk 4 Feb', 22, 140),
  table([2057, 2057, 2057, 2057, 2057, 2057, 2058], [
    ['**22 Oct**', '**29 Oct**', { t: '**5 Nov**', fill: C.r, white: true }, '**19 Nov**', '**3 Dec**', '**14 Jan**', '**4 Feb**'],
    ['Proposal', 'Feedback', { t: '**TODAY**: protocol, searches, PRISMA counts', fill: C.r, white: true }, 'First draft', 'Peer review', 'Final paper', 'Talk'],
  ], { size: 20 }),
  line(' ', 20, 60),
  line('**FEEDBACK WANTED**', 24, 60),
  line('{r|■ Dynamic behavior in scope?}   {o|■ “Predictions” the right frame for RQ3?}   {b|■ Databases and strings enough?}', 22, 40),
  small('Dates follow the MID 3020 course plan · 20 hours a week next to the studies.'));

// 11 references
add(kicker('References and resources'), new Paragraph({ spacing: { after: 140 }, children: runs('{b|KEY} SOURCES BY RESEARCH QUESTION', { size: 44, bold: true }) }),
  line('{b|**RQ1 BEFORE**} Kerbl et al. (2023), ACM Trans. Graph. 42(4) · McNally et al. (2026), ISPRS Annals XI-M-1-2026 · Kirillov et al. (2023), ICCV · Oquab et al. (2024), TMLR · Huang et al. (2025), arXiv:2403.17888 · Yu et al. (2024), ACM Trans. Graph. 43(6) · Chen et al. (2026), Autom. Constr. 192', 18, 80),
  line('{o|**RQ2 AFTER**} Queruel et al. (2024), ISARC 41 · Hu & Brilakis (2024), Autom. Constr. 158 · Perikleous et al. (2026), CACAIE 51 · Valinejadshoubi et al. (2026), Autom. Constr. 192 · Hellin et al. (2026), Autom. Constr. 192 · Zhang et al. (2026), Expert Syst. Appl. 315 · Meng et al. (2026), Autom. Constr. 192', 18, 80),
  line('{r|**RQ3 PREDICTIONS**} Turkan et al. (2012), Autom. Constr. 22 · Reja et al. (2024), Autom. Constr. 158 · Akgün & Özener (2022), CCIS 1627 · Mallasi (2018), J. Facade Des. Eng. 6(1) · Siddiqui et al. (2024), Collective Dynamics · Johansson & Roupé (2024), Autom. Constr. 158 · Reynaud et al. (2026), Autom. Constr. 192 · Pan et al. (2026), Autom. Constr. 192', 18, 80),
  line('**METHOD AND TOOLS** Page et al. (2021), BMJ 372, n71 · Balderrama (2026), lecture slides MID 3020 · COLMAP, SAM 2, NetworkX, PySAL (slide 4)', 18, 60),
  small('Full reference list: see the literature review document. Papers: ScienceDirect (Elsevier). Some entries still need DOIs and verification.'));

const doc = new Document({
  creator: 'Nada Feniche', title: 'MID 3020 presentation: From captures to dynamic BIM',
  styles: { default: { document: { run: { font: FONT, size: 28 } } } },
  sections: [{
    properties: { page: A4 ? { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } : { size: { width: 9900, height: 15840, orientation: PageOrientation.LANDSCAPE }, margin: { top: 720, bottom: 720, left: 720, right: 720 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 18, color: C.mute })] })] }) },
    children: kids,
  }],
});
Packer.toBuffer(doc).then((b) => { const out = __dirname + (A4 ? '/Capture-to-Dynamic-BIM-Presentation-A4.docx' : '/Capture-to-Dynamic-BIM-Presentation.docx'); fs.writeFileSync(out, b); console.log('written', out, b.length); });
