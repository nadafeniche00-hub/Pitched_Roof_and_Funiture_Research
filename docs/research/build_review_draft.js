// Builds docs/research/MID3020_Literature_Review_Draft.docx from the text below (docx-js).
// APA 7 student-paper layout (A4, 1 inch margins, Times New Roman 12 pt, double spacing, first-line indent,
// centered bold level 1 headings, left bold level 2, hanging-indent references, open tables with three rules),
// marked as a DRAFT in the header. Key terms and research questions carry the deck colours:
// blue = RQ1 / capture side, orange = RQ2 / BIM modeling side, red = RQ3 / 4D and prediction side.
// Source text: MID3020_Research_Proposal_APA.docx (22 Oct 2026) re-cut into the course format.
// Everything marked [ ] or "To complete" is not done yet; nothing in Results is invented.
const fs = require('fs');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType,
  AlignmentType, BorderStyle, LevelFormat, Header, PageNumber, TabStopType,
} = require('docx');

const FONT = 'Times New Roman';
const COL = { b: '3F6FB5', o: 'C9702A', r: 'C4504B' }; // deck palette, orange darkened a little for print contrast
const run = (t, o = {}) => new TextRun({ text: t, font: FONT, size: o.size || 24, bold: o.bold, italics: o.italics, color: o.color });

// key terms get the deck colours (bold); RQ labels follow their question
const KEY = new RegExp(
  '(?<b>\\bRQ1\\b|point clouds?|Gaussian splat(?:ting|s)?|photogrammetry|foundation models?|semantic segmentation|image-based|camera poses?)' +
  '|(?<o>\\bRQ2\\b|scan-to-BIM|scan-vs-BIM|write-back|change detection|\\bIFC\\b|\\bRevit\\b)' +
  '|(?<r>\\bRQ3\\b|\\b4D\\b|dynamic BIM|dynamic behavior|temporal state|digital twins?|predictions?|progress monitoring)', 'gi');
function hl(text, o) {
  if (o.hl === false) return [run(text, o)];
  const out = []; let last = 0;
  for (const m of text.matchAll(KEY)) {
    if (m.index > last) out.push(run(text.slice(last, m.index), o));
    const c = m.groups.b ? COL.b : m.groups.o ? COL.o : COL.r;
    out.push(run(m[0], { ...o, bold: true, color: c }));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(run(text.slice(last), o));
  return out;
}
// *italic* and **bold** inline markup
function runs(s, base = {}) {
  const out = []; const re = /(\*\*[^*]+\*\*|\*[^*]+\*)/g; let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(...hl(s.slice(last, m.index), base));
    const t = m[0];
    out.push(...hl(t.startsWith('**') ? t.slice(2, -2) : t.slice(1, -1), t.startsWith('**') ? { ...base, bold: true } : { ...base, italics: true }));
    last = m.index + t.length;
  }
  if (last < s.length) out.push(...hl(s.slice(last), base));
  return out;
}
const DBL = { line: 480, lineRule: 'auto', after: 0 };
const P = (s, o = {}) => new Paragraph({ children: runs(s, o), spacing: DBL, indent: o.noIndent ? undefined : { firstLine: 720 }, alignment: o.align });
const PN = (s, o = {}) => P(s, { ...o, noIndent: true });
const H1 = (s, brk) => new Paragraph({ pageBreakBefore: !!brk, alignment: AlignmentType.CENTER, spacing: DBL, keepNext: true, heading: HeadingLevel.HEADING_1, children: [run(s, { bold: true })] });
const H2 = (s) => new Paragraph({ spacing: DBL, keepNext: true, heading: HeadingLevel.HEADING_2, children: [run(s, { bold: true })] });
const NOTE = (s) => P('Goal: ' + s);
const BUL = (s) => new Paragraph({ numbering: { reference: 'bul', level: 0 }, children: runs(s), spacing: DBL });
const REF = (s) => new Paragraph({ children: runs(s, { hl: false }), spacing: DBL, indent: { left: 720, hanging: 720 } });
const CAP = (n, t) => [
  new Paragraph({ children: [run(`Table ${n}`, { bold: true })], spacing: { before: 240, after: 0, line: 240 }, keepNext: true }),
  new Paragraph({ children: [run(t, { italics: true })], spacing: { after: 100, line: 240 }, keepNext: true }),
];

// APA table: no vertical rules, a rule above the table, under the header row and under the last row
const RULE = { style: BorderStyle.SINGLE, size: 6, color: '000000' };
const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
function table(widths, rows) {
  const total = widths.reduce((a, b) => a + b, 0);
  return new Table({
    width: { size: total, type: WidthType.DXA }, columnWidths: widths,
    rows: rows.map((r, ri) => new TableRow({ tableHeader: ri === 0, cantSplit: true, children: r.map((c, ci) => new TableCell({
      width: { size: widths[ci], type: WidthType.DXA },
      borders: { top: ri === 0 ? RULE : NONE, bottom: ri === 0 || ri === rows.length - 1 ? RULE : NONE, left: NONE, right: NONE },
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
      children: [new Paragraph({ children: runs(c, { size: 20, bold: ri === 0 }), spacing: { line: 252 } })],
    })) })),
  });
}

const body = [];
const add = (...x) => x.flat().forEach((e) => body.push(e));
const TITLE = 'From Point Clouds and Images to Dynamic BIM: A Systematic Literature Review of Update Workflows and 4D Applications';
const tp = (s, o = {}) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { line: 480, before: o.before || 0 }, children: [run(s, { bold: o.bold, italics: o.italics, color: o.color, size: o.size })] });

// ---------- title page (APA 7 student)
add(
  tp(TITLE, { bold: true, before: 1800 }),
  tp('Nada Feniche', { before: 240 }),
  tp('Detmold School of Design, Technische Hochschule Ostwestfalen-Lippe'),
  tp('MID 3020: Conference and Communication'),
  tp('Alvaro Balderrama'),
  tp('5 November 2026'),
  new Paragraph({ spacing: { before: 480, after: 120 }, alignment: AlignmentType.CENTER, children: [run('DRAFT', { bold: true, color: '000000', size: 24 }), run('  (first draft due 19 November 2026)', { color: '000000', size: 22 })] }),
  new Paragraph({ spacing: { after: 80, line: 252 }, alignment: AlignmentType.CENTER, children: [run('Colour key: ', { italics: true, size: 20 }), run('blue', { bold: true, color: COL.b, size: 20 }), run(' = RQ1, before (captures) · ', { size: 20 }), run('orange', { bold: true, color: COL.o, size: 20 }), run(' = RQ2, BIM modeling · ', { size: 20 }), run('red', { bold: true, color: COL.r, size: 20 }), run(' = RQ3, predictions and 4D use', { size: 20 })] }),
);

// ---------- abstract (own page)
add(
  H1('Abstract', true),
  PN('Building information models (BIM) lose value when they no longer match the buildings they describe. Laser scans and photographs show the current state, but turning a point cloud or an image set into a repeatable update of a BIM requires a chain of steps: reconstruction, semantic interpretation, registration, change detection, write-back, and use of the updated model over time. This paper reviews that chain in three parts: what happens before the model (capture and reconstruction), during the model update (extraction, comparison and write-back), and after it (time-based use of the updated model for monitoring, simulation and prediction). The review follows PRISMA 2020 and a nine-stage framework, compares image-based and point-cloud routes, and examines which 4D uses the updated models support. [Results: studies included n = [ ]; main findings to be added after extraction.] [Conclusion to be added.]'),
  P('*Keywords:* scan-to-BIM, dynamic BIM, 4D, Gaussian splatting, change detection, systematic review'),
);
// body starts on a new page with the title repeated (APA 7)
add(new Paragraph({ pageBreakBefore: true, alignment: AlignmentType.CENTER, spacing: DBL, children: [run(TITLE, { bold: true })] }));

// ---------- 1 Introduction
add(
  H1('1. Introduction'),
  H2('1.1 Problem'),
  P('A building information model (BIM) is only useful while it matches the building it describes. Laser scans and photographs, taken on the ground or by drone, can show the current state of a building or site, but a capture is a snapshot. How a point cloud or an image set becomes a repeatable update of a BIM, and how the updated model then supports time-based uses, remains unclear. The steps involved include reconstruction, semantic interpretation, registration to the existing model, change detection, write-back to a model format such as Industry Foundation Classes (IFC) or to an authoring tool such as Revit, and use of the model over time.'),
  H2('1.2 Terms'),
  P('Scan-to-BIM creates a BIM model of an existing or as-built state from scans or photographs, whereas scan-vs-BIM compares captured data with an existing as-planned model (Reja et al., 2024). In this paper, 4D refers to the time dimension of a building model in two senses. The first is temporal state: the model as it was at each capture date, including construction progress and its link to a schedule, which is the common meaning of 4D BIM (Turkan et al., 2012). The second is dynamic behavior: movable components modeled as families, dynamic facades, people flows, and other interactive simulations that run on the model. The term dynamic BIM is used for models that are kept current through repeated capture and can serve such time-based purposes.'),
  H2('1.3 Background'),
  P('Queruel et al. (2024) review each stage of scan-to-BIM, from point cloud generation and pre-processing to BIM modeling and formatting, and discuss how artificial intelligence changes it. Hu and Brilakis (2024) match design-intent structural instances in point clouds to IFC models, an example of scan-vs-BIM. Perikleous et al. (2026) process drone imagery into dense point clouds, derive BIM-ready models, and visualize changes between as-designed and as-built states in an interactive environment built in Unreal Engine. For progress monitoring, Turkan et al. (2012) combined 3D object recognition with schedule information in a 4D, object-oriented progress-tracking system, and Reja et al. (2024) distinguish four levels of computer-vision-based progress monitoring: visualization, comparison, quantification, and quantification followed by schedule updates and notifications. They note that the first two levels are widely accepted, whereas methods for quantifying progress have not been adopted because of several limitations.'),
  P('Foundation models now allow images to be segmented and interpreted with little task-specific training, for example the Segment Anything Model (Kirillov et al., 2023), self-supervised visual features (Caron et al., 2021; Oquab et al., 2024), text-prompted detection (Liu et al., 2024), and monocular and multi-view depth estimation (Lin et al., 2025; L. Yang et al., 2024). In parallel, 3D Gaussian splatting reconstructs scenes from images with fast training and real-time rendering (Kerbl et al., 2023), and variants target geometric accuracy (Huang et al., 2025; Yu et al., 2024). Labels can be attached to the Gaussians themselves, using masks from the Segment Anything Model (Cen et al., 2025; Ye et al., 2024) or language features (Qin et al., 2024). McNally et al. (2026) compared splats of buildings with laser scans and surveyed targets and found that spatial accuracy depended strongly on the input camera poses, the cleaning of the input point cloud, the number of images, and the number of training iterations. For point clouds, learning-based segmentation has progressed for bridges and steel structures (Ma et al., 2026; Rajendran et al., 2026; T. Yang et al., 2026), and BIM-based priors can correct classification errors (Sobieraj & Metelski, 2026).'),
  P('Updates must also be written back to model formats and checked. Valinejadshoubi et al. (2026) describe a human-in-the-loop framework for IFC validation, Hellin et al. (2026) evaluate language-model agents that extract information from IFC models, and Zhang et al. (2026) generate component models through the Revit application programming interface (API). Beyond schedules, BIM models are used to simulate behavior over time. In kinetic architecture, most studies model movable facade systems in a parametric tool and then bring them into BIM as families, and Akgün and Özener (2022) argue that many studies overlook simulation and analysis. Mallasi (2018) used the Revit API to link the kinetic behavior of a digital model to a physical prototype of a responsive facade. For people flows, the Occupant Movement Analysis project reports that the IFC schema does not fully support the data properties needed for two-way data sharing with pedestrian modeling tools (Siddiqui et al., 2024). Immersive and game-engine environments add interaction, but Johansson and Roupé (2024) note that much research on immersive virtual reality with BIM consists of prototypes that have not been tested in real construction projects.'),
  H2('1.4 Research gap'),
  P('The relevant work sits in five research communities that rarely cite each other: construction informatics (scan-to-BIM and progress monitoring), computer vision (foundation models and Gaussian splatting), geomatics (accuracy and georeferencing), BIM informatics (IFC and authoring tools), and building simulation (kinetic components, people flows, and interactive environments). Each covers one part of the path from capture to a living, usable model. I have not found a review that follows the whole path. A further question is whether a model updated from captures keeps, or can be given, the semantics that dynamic uses require, such as movable parts, doors, and spaces with sources and destinations for people flows. The capture-based studies cited above mostly report geometry and class labels, so this may be a gap, which the review will test.'),
  H2('1.5 Purpose and research questions'),
  P('The purpose of the study is to synthesize how point clouds and image captures are turned into updatable BIM and how the resulting models support time-based uses, and to identify the gaps that prevent a dependable, updatable workflow. Three research questions follow the path from capture to use: before the model, during the update, and after it.'),
  BUL('**RQ1 (before: captures).** How do image-based pipelines (photogrammetry, neural radiance fields, Gaussian splatting with foundation-model segmentation) compare with point-cloud pipelines as the starting point of a BIM update, in accuracy, effort and level of automation, and which accuracy measures and validation methods are used?'),
  BUL('**RQ2 (during: BIM modeling).** Which workflows turn captures into BIM data or compare them with an existing BIM, and how do they handle repeated captures: registration, change detection, model updating, versioning, and write-back to IFC or authoring tools such as Revit?'),
  BUL('**RQ3 (after: predictions).** How is the time dimension (4D) implemented on the updated model, as temporal state (progress, schedule and its forecasting) and as dynamic behavior (movable components, dynamic facades, people flows, interactive simulation), and what does a model updated from captures need in order to support these uses?'),
  NOTE('Settle with the lecturer how the five questions of the proposal are regrouped into three (RQ1 = old RQ2 + RQ5, RQ2 = old RQ1 + RQ3, RQ3 = old RQ4), and whether RQ3 keeps the word “predictions”: the literature so far covers monitoring, schedule linking and simulation, and only a little forecasting.'),
);

// ---------- 2 Methodology
add(
  H1('2. Methodology'),
  H2('2.1 Review design'),
  P('The study is a systematic literature review reported according to the PRISMA 2020 statement (Page et al., 2021) and structured by the six steps taught in the course: defining the research question, searching, evaluating and selecting, extracting and synthesizing, analyzing and interpreting, and writing (Balderrama, 2026). The protocol is written before searching, and every search is documented so that it can be repeated. The review is organized along the nine stages in Table 1, which form the backbone of the extraction table and of the final taxonomy: stages 1 to 4 belong to RQ1, stages 5 to 7 to RQ2, and stages 8 and 9 to RQ3.'),
  ...CAP(1, 'Nine Stages of the Capture-to-Update Chain and Seed Sources'),
  table([450, 3200, 1400, 3976], [
    ['#', 'Stage', 'RQ', 'Seed sources'],
    ['1', 'Capture and camera poses (drone, phone, LiDAR)', 'RQ1', 'Perikleous et al. (2026); McNally et al. (2026); Lin et al. (2025)'],
    ['2', 'Reconstruction and representation (point cloud, mesh, splat)', 'RQ1', 'Kerbl et al. (2023); Huang et al. (2025); Yu et al. (2024); Xu et al. (2026)'],
    ['3', 'Metric accuracy and georeferencing', 'RQ1', 'McNally et al. (2026); Sun et al. (2026); L. Yang et al. (2024)'],
    ['4', 'Semantic segmentation in 2D and 3D', 'RQ1', 'Kirillov et al. (2023); Caron et al. (2021); Oquab et al. (2024); Liu et al. (2024); Ye et al. (2024); Cen et al. (2025); Qin et al. (2024); Wang & Liang (2026); Ma et al. (2026); Rajendran et al. (2026); T. Yang et al. (2026)'],
    ['5', 'Element extraction and BIM generation (scan-to-BIM)', 'RQ2', 'Queruel et al. (2024); Hu & Brilakis (2024); Zhang et al. (2026); Rahman et al. (2026)'],
    ['6', 'Comparison with an existing BIM and change detection (scan-vs-BIM)', 'RQ2', 'Reja et al. (2024); Hu & Brilakis (2024); Perikleous et al. (2026); Sobieraj & Metelski (2026)'],
    ['7', 'Update, write-back, and quality control (IFC, Revit)', 'RQ2', 'Valinejadshoubi et al. (2026); Hellin et al. (2026); Zhang et al. (2026); H. Yang et al. (2026)'],
    ['8', 'Temporal state and schedule (progress, 4D planning)', 'RQ3', 'Turkan et al. (2012); Reja et al. (2024)'],
    ['9', 'Dynamic behavior and interactive simulation (movable components, dynamic facades, people flows, immersive environments)', 'RQ3', 'Mallasi (2018); Akgün & Özener (2022); Siddiqui et al. (2024); Johansson & Roupé (2024); Perikleous et al. (2026)'],
  ]),
  H2('2.2 Sources and search strategy'),
  P('Only sources that a student can reach are searched: ScienceDirect, arXiv, Google Scholar and the open proceedings of ISARC and CIB W78. Databases that need a licence beyond that (for example Web of Science, IEEE Xplore, the ASCE Library and Scopus) are left out, which narrows coverage and is stated as a limitation in Section 2.6. ScienceDirect (Elsevier) is the main source of the full texts used so far: a first batch of more than 100 records, mostly from *Automation in Construction* (2024 and volume 192, 2026), *Computer-Aided Civil and Infrastructure Engineering*, *Expert Systems With Applications* and the *Journal of Building Engineering*, was saved on 8 October 2026 and is screened first (Section 3.1). Because much computer-vision work appears first on arXiv and at conferences, arXiv and Google Scholar are added for stages 2 and 4, and preprints are flagged as not peer reviewed. Proceedings of construction conferences (International Symposium on Automation and Robotics in Construction; CIB W78) are included and flagged. The seed papers in Table 1 are extended by backward and forward citation searching. Two search strings are used and adapted to each database.'),
  PN('String A covers stages 1 to 8:'),
  PN('("scan-to-BIM" OR "scan-vs-BIM" OR "as-built BIM" OR "point cloud" OR photogrammetry OR "Gaussian splatting" OR NeRF OR "Segment Anything") AND (BIM OR "building information model*" OR IFC OR Revit) AND ("4D" OR "progress monitoring" OR "construction progress" OR "as-planned" OR schedul* OR "change detection" OR "model updating" OR "digital twin")', { size: 21 }),
  PN('String B covers stage 9:'),
  PN('("kinetic" OR "dynamic facade" OR "movable" OR "pedestrian simulation" OR "occupant movement" OR "crowd simulation" OR "interactive simulation" OR "game engine" OR "virtual reality") AND (BIM OR "building information model*" OR IFC OR Revit)', { size: 21 }),
  P('Along the way I found material that is not part of the evidence base but orients the work: the Modified Swiss Dwellings dataset of floor plans with access graphs of rooms and doors (van Engelenburg et al., 2024; available on Kaggle); the Real2Twin lab documentation, whose labelling protocol and step-by-step notebooks, with one findings file per step, I find a clear model for recording a protocol, and I follow the same habits for the search (numbered steps, a findings note per step, a label on every source that says checked or to verify, open sources only and no scraping); and the open-source tools named there (COLMAP, Schönberger & Frahm, 2016; SAM 2, Ravi et al., 2024; NetworkX, Hagberg et al., 2008; PySAL, Rey & Anselin, 2007; IfcOpenShell, COMPAS, Shapely and TopologicPy as software). They are cited as sources where the reviewed workflows use them. The review itself uses published literature only.'),
  NOTE('Add references for IfcOpenShell, COMPAS, Shapely and TopologicPy, verify the four tool references in Section 6, and run both strings in all the sources named above, logging the date, the hits and the filters of every run.'),
  H2('2.3 Eligibility criteria'),
  P('Included are journal articles, conference papers, and preprints from 2015 to 2026 (older foundations are marked separately), written in English, that describe or evaluate at least one stage of the chain in Table 1 with a link to BIM or IFC and report some form of validation. For stage 9, studies must connect dynamic behavior with a BIM or IFC model. Excluded are hardware-only studies, studies without a link to BIM, studies without a workflow description, duplicates, and papers without available full text.'),
  H2('2.4 Screening and quality appraisal'),
  P('Records are screened in two steps, first by title and abstract and then by full text, and the counts are recorded in a PRISMA flow diagram. Included studies are appraised with simple criteria: validation on real data, comparison with ground truth, a reproducible method, and available code or data.'),
  H2('2.5 Data extraction and synthesis'),
  P('A spreadsheet records for each study the reference, year, asset type, input data, representation (point cloud, mesh, splat), segmentation approach, lifting to 3D, registration and georeferencing, BIM target (IFC or Revit), update step, treatment of time (temporal state, dynamic behavior), automation level, accuracy, validation, and limitations. Thematic coding of this table yields a taxonomy along the nine stages, a comparison of image-based and point-cloud routes, and a map of gaps. The target scope is roughly 30 to 60 included studies, adjusted to the length limit of the course.'),
  H2('2.6 Scope management and limitations'),
  P('The broad meaning of 4D makes the scope large. Stage 9 is therefore treated as a mapping of approaches with a smaller, purposively sampled set of studies. If feedback shows the scope is too wide, the review will narrow to stages 1 to 8 and discuss dynamic behavior as future work. Because only sources that a student can reach are searched, relevant studies in licensed databases may be missed. The review is carried out by a single reviewer, so screening bias is possible; the criteria will be tested on a sample first and all decisions documented. The author works part time at a university research project that develops AI-based synchronization of digital twins from image data and Gaussian splats. The review is independent of that project: it uses only published literature and no project data.'),
);

// ---------- 3 Results
add(
  H1('3. Results (temporary, hypothetical)'),
  P('The results below are temporary and hypothetical. They state what the review is expected to find, from the seed papers and from the abstracts of eight ScienceDirect records, and they will be confirmed, changed or rejected after the searches in all sources and the full-text extraction.'),
  NOTE('Confirm, change or reject hypotheses H1 to H3 after the full searches and the full-text extraction, and report the PRISMA counts.'),
  H2('3.1 Search and selection'),
  ...CAP(2, 'PRISMA 2020 Counts (to be filled after the logged searches)'),
  table([4900, 2000, 2126], [
    ['Step', 'Count', 'Status'],
    ['Records identified (databases, preprints, citation searching)', 'n = [ ]', 'open'],
    ['Duplicates removed', 'n = [ ]', 'open'],
    ['Screened by title and abstract', 'n = [ ]', 'open'],
    ['Excluded at title and abstract', 'n = [ ]', 'open'],
    ['Assessed in full text', 'n = [ ]', 'open'],
    ['Excluded in full text, with reasons', 'n = [ ]', 'open'],
    ['Included (target 30 to 60)', 'n = [ ]', 'open'],
  ]),
  P('The ScienceDirect batch saved on 8 October 2026 holds more than 100 records. Judged by title, most of them are outside the scope of this review (for example concrete materials, batteries, traffic networks, text and speech models). Eight records whose titles point to the nine stages were read at abstract level (Table 3). They are screening candidates, not yet included studies. Further records of the batch are the seed papers of Table 1, which were already read for the proposal.'),
  ...CAP(3, 'Candidates From the ScienceDirect Batch, Read at Abstract Level'),
  table([1900, 700, 1000, 5426], [
    ['Record', 'Stage', 'RQ', 'What the abstract reports'],
    ['Chen et al. (2026)', '4', 'RQ1', 'BridgeSeg segments bridge components from raw point clouds without manual denoising; three datasets covering 32 bridges; 96.6% mean intersection over union and 98.4% overall accuracy on unfiltered data; inference time 89% lower than superpoint-based methods.'],
    ['Meng et al. (2026)', '5', 'RQ2', 'Multi-view component recognition, 2D–3D surface mapping and a component graph with topology-aware encoding turn steel-joint geometry into a BIM-oriented component-topology representation; tested on a parametric steel-joint dataset; named uses include scan-to-BIM assistance.'],
    ['Gragnaniello et al. (2024)', '7', 'RQ2', 'BIM-based design and setup of structural health monitoring systems: exchange information requirements, a process map and Levels of Information Need, checked by a script using the information delivery specification (IDS); applied to a viaduct on the Naples–Salerno highway.'],
    ['Allam & Nik-Bakht (2026)', '7, 8', 'RQ2, RQ3', 'DeconPlanner combines knowledge graphs and IFC to enrich a BIM with deconstruction sequencing and market links; case study with 96.6% precision and 97.3% recall for dependency inference, 99.4% and 94% for market integration; expert interviews. Input is a BIM, not a capture.'],
    ['Reynaud et al. (2026)', '8, 9', 'RQ3', 'Scoping review of 91 studies (2019–2025) on digital twins for building operation and maintenance; three enablers: semantic interoperability (ontologies, knowledge graphs), continuous calibration, and stage-gated progression from advisory analytics to safeguarded closed-loop control.'],
    ['Heise et al. (2026)', '8', 'RQ3', 'Graph-based digital twin for heterogeneous road infrastructure data, with spatial, temporal and mereological relationships; evaluated on real German data, which revealed limits from incomplete and inconsistent legacy data; aimed at exploratory analysis for predictive maintenance.'],
    ['Pan et al. (2026)', '8', 'RQ3', 'Closed-loop digital twin for deep excavations: monitoring data update soil parameters, then the model predicts deformation and gives risk warnings; three projects; average RMSE reductions of 39%, 31% and 65% against a static model.'],
    ['Li et al. (2024)', '8, 9', 'RQ3', 'Systematic survey of digital twins for tunnel construction, clustered by sensor networks, IoT, computer-vision-based twin data acquisition, communication, NLP, control, and integrated twin modelling; proposes a framework to close the information and control loop; compares the digital twin with BIM.'],
  ]),
  H2('3.2 Study characteristics'),
  NOTE('Add a table of the included studies (year, asset type, input data, representation, BIM target, automation level, accuracy, validation) with counts per year, journal and asset type. So far seven of the eight candidates are from Automation in Construction, and the assets are bridges, steel joints, a viaduct, buildings, roads, excavations and tunnels.'),
  H2('3.3 RQ1 (before): captures'),
  P('**H1.** Image-based and point-cloud routes will be reported with different accuracy measures (spatial accuracy for splats, segmentation scores for point clouds), and few studies will compare them on the same building and the same BIM update. First indications: McNally et al. (2026) report splat accuracy against laser scans and surveyed targets, Chen et al. (2026) report 96.6% mean intersection over union for bridge point clouds, and no abstract read so far compares both routes.'),
  NOTE('Add a comparison of image-based and point-cloud routes (accuracy, effort, automation, validation) once the other sources are searched, and state RQ1 as answered only if several studies compare both routes directly; otherwise state it as a gap.'),
  H2('3.4 RQ2 (during): BIM modeling'),
  P('**H2.** Workflows that start from real captures and end in updated BIM elements will be rare compared with work on segmentation, and repeated captures (registration, versioning, write-back) will rarely be described. First indications: Meng et al. (2026) extract steel-joint components for scan-to-BIM assistance on a parametric dataset, and Gragnaniello et al. (2024) and Allam and Nik-Bakht (2026) check and enrich a BIM that does not come from a capture.'),
  NOTE('Build the taxonomy of workflows along stages 5 to 7, with the repeated-capture question answered per study (registration, change detection, versioning, write-back target), and answer RQ2 from it.'),
  H2('3.5 RQ3 (after): predictions and 4D use'),
  P('**H3.** Prediction will mostly rest on sensor or monitoring data, not on capture-updated BIM, and updated models will rarely keep the semantics that dynamic uses need (doors, movable parts, spaces). First indications: Pan et al. (2026) update a digital twin from monitoring data and report RMSE reductions of 39%, 31% and 65% against a static model on three excavations, Reynaud et al. (2026) name continuous calibration as one of three enablers, and no abstract read so far reports a prediction on a capture-updated BIM.'),
  NOTE('Map the 4D uses (progress, forecast, simulation, people flows) against what the updated model must contain, and check in the full texts whether capture-based studies report semantics (doors, movable parts, spaces) beyond geometry and class labels.'),
  H2('3.6 Synthesis across the nine stages'),
  P('Table 4 places the seed papers and the eight candidates on the nine stages as a first sketch. The expected pattern is dense on stages 1 to 4, thinner on stages 5 to 7, and mostly based on sensor data or on an existing BIM at stages 8 and 9. The placement is temporary.'),
  ...CAP(4, 'Studies Placed on the Nine Stages So Far (Temporary: Seed Papers and Candidates, Not the Final Included Set)'),
  table([1900, 900, 6226], [
    ['Stage', 'RQ', 'Studies placed so far'],
    ['1 Capture', 'RQ1', 'Perikleous et al. (2026); McNally et al. (2026); Lin et al. (2025)'],
    ['2 Reconstruction', 'RQ1', 'Kerbl et al. (2023); Huang et al. (2025); Yu et al. (2024); Xu et al. (2026)'],
    ['3 Accuracy', 'RQ1', 'McNally et al. (2026); Sun et al. (2026); L. Yang et al. (2024)'],
    ['4 Segmentation', 'RQ1', 'Kirillov et al. (2023); Oquab et al. (2024); Liu et al. (2024); Ye et al. (2024); Cen et al. (2025); Qin et al. (2024); Wang & Liang (2026); Ma et al. (2026); Rajendran et al. (2026); T. Yang et al. (2026); Chen et al. (2026)'],
    ['5 Extraction', 'RQ2', 'Queruel et al. (2024); Hu & Brilakis (2024); Zhang et al. (2026); Rahman et al. (2026); Meng et al. (2026)'],
    ['6 Comparison', 'RQ2', 'Reja et al. (2024); Hu & Brilakis (2024); Perikleous et al. (2026); Sobieraj & Metelski (2026)'],
    ['7 Write-back', 'RQ2', 'Valinejadshoubi et al. (2026); Hellin et al. (2026); Zhang et al. (2026); H. Yang et al. (2026); Gragnaniello et al. (2024); Allam & Nik-Bakht (2026)'],
    ['8 Temporal state', 'RQ3', 'Turkan et al. (2012); Reja et al. (2024); Pan et al. (2026); Heise et al. (2026); Reynaud et al. (2026); Li et al. (2024); Allam & Nik-Bakht (2026)'],
    ['9 Dynamic behavior', 'RQ3', 'Mallasi (2018); Akgün & Özener (2022); Siddiqui et al. (2024); Johansson & Roupé (2024); Perikleous et al. (2026); Reynaud et al. (2026); Li et al. (2024)'],
  ]),
  NOTE('Replace Table 4 with the taxonomy of the final included set, with counts per stage and per route, and add the gap map as a figure.'),
);

// ---------- 4 Discussion, 5 Conclusions
add(
  H1('4. Discussion'),
  NOTE('Discuss four points: the image-based and point-cloud routes (where each is ahead, and the evidence); the missing step from updated geometry to semantics for dynamic use; what “prediction” means in the reviewed studies and whether RQ3 is answered or only mapped; and the limitations (single reviewer, preprints, English only, scope of stage 9, a first batch dominated by one journal) with future work. The first batch already suggests that the capture-to-BIM chain is well covered up to segmentation and thin at write-back from repeated captures, and that the prediction studies keep their models current with sensor data, not with captures.'),
  H1('5. Conclusions'),
  NOTE('Give one answer per research question (RQ1 before, RQ2 during, RQ3 after), state the contribution (taxonomy, route comparison, gap map), and point to the relevance for building-scale and municipal digital twins and for the author’s thesis.'),
);

// ---------- 6 References
const refs = [
  'Akgün, Y., & Özener, O. Ö. (2022). Kinetic architecture and BIM: The state of art and future visions. In *Advances in building information modeling: Second Eurasian BIM Forum, EBF 2021* (Communications in Computer and Information Science, Vol. 1627, pp. 135–144). Springer. https://doi.org/10.1007/978-3-031-16895-6_9',
  'Allam, A. S., & Nik-Bakht, M. (2026). IFC-based automated deconstructability analysis with market data integration through knowledge graphs. *Automation in Construction, 192*, Article 107219. [add DOI]',
  'Balderrama, A. (2026). *Introduction to MID 3020: Reading and writing research papers* [Lecture slides]. Detmold School of Design, Technische Hochschule Ostwestfalen-Lippe.',
  'Caron, M., Touvron, H., Misra, I., Jegou, H., Mairal, J., Bojanowski, P., & Joulin, A. (2021). Emerging properties in self-supervised vision transformers. *arXiv*. https://arxiv.org/abs/2104.14294',
  'Cen, J., Fang, J., Yang, C., Xie, L., Zhang, X., Shen, W., & Tian, Q. (2025). Segment any 3D Gaussians. *arXiv*. https://arxiv.org/abs/2312.00860',
  'Chen, Y., Lin, C., Yamane, T., Kubo, S., & Chun, P. (2026). Structure-oriented deep learning for semantic segmentation of bridge point clouds. *Automation in Construction, 192*, Article 107243. [add DOI]',
  'Gragnaniello, C., Mariniello, G., Pastore, T., & Asprone, D. (2024). BIM-based design and setup of structural health monitoring systems. *Automation in Construction*. [add volume, article number and DOI]',
  'Hagberg, A. A., Schult, D. A., & Swart, P. J. (2008). Exploring network structure, dynamics, and function using NetworkX. In *Proceedings of the 7th Python in Science Conference* (pp. 11–15). [verify]',
  'Heise, I., Esser, S., & Borrmann, A. (2026). Comprehensive graph-based digital twin for correlation analysis of heterogeneous road infrastructure data. *Automation in Construction, 192*, Article 107246. [add DOI]',
  'Hellin, S., Jang, S., Fuchs, S., Nousias, S., & Borrmann, A. (2026). Agentic search for BIM information extraction: Systematic evaluation. *Automation in Construction, 192*, Article 107260. https://doi.org/10.1016/j.autcon.2026.107260',
  'Hu, Z., & Brilakis, I. (2024). Matching design-intent planar, curved, and linear structural instances in point clouds. *Automation in Construction, 158*, Article 105219. https://doi.org/10.1016/j.autcon.2023.105219',
  'Huang, B., Yu, Z., Chen, A., Geiger, A., & Gao, S. (2025). 2D Gaussian splatting for geometrically accurate radiance fields. *arXiv*. https://arxiv.org/abs/2403.17888',
  'Johansson, M., & Roupé, M. (2024). Real-world applications of BIM and immersive VR in construction. *Automation in Construction, 158*, Article 105233. https://doi.org/10.1016/j.autcon.2023.105233',
  'Kerbl, B., Kopanas, G., Leimkühler, T., & Drettakis, G. (2023). 3D Gaussian splatting for real-time radiance field rendering. *ACM Transactions on Graphics, 42*(4), Article 139. https://doi.org/10.1145/3592433',
  'Kirillov, A., Mintun, E., Ravi, N., Mao, H., Rolland, C., Gustafson, L., Xiao, T., Whitehead, S., Berg, A. C., Lo, W.-Y., Dollár, P., & Girshick, R. (2023). Segment anything. In *Proceedings of the IEEE/CVF International Conference on Computer Vision* (pp. 4015–4026). https://arxiv.org/abs/2304.02643',
  'Li, T., Li, X., Rui, Y., Ling, J., Zhao, S., & Zhu, H. (2024). Digital twin for intelligent tunnel construction. *Automation in Construction*. [add volume, article number and DOI]',
  'Lin, H., Chen, S., Liew, J. H., Chen, D. Y., Li, Z., Shi, G., Feng, J., & Kang, B. (2025). Depth Anything 3: Recovering the visual space from any views. *arXiv*. https://arxiv.org/abs/2511.10647',
  'Liu, S., Zeng, Z., Ren, T., Li, F., Zhang, H., Yang, J., Jiang, Q., Li, C., Yang, J., Su, H., Zhu, J., & Zhang, L. (2024). Grounding DINO: Marrying DINO with grounded pre-training for open-set object detection. *arXiv*. https://arxiv.org/abs/2303.05499',
  'Ma, X., Zhou, X., Liu, J., Zeng, Y., Wang, J., Hu, W., & Wei, G. (2026). Semantic-guided and geometry-enhanced training-free instance segmentation of bridge point clouds. *Automation in Construction, 192*, Article 107249. https://doi.org/10.1016/j.autcon.2026.107249',
  'Mallasi, Z. (2018). Using parametric BIM integration for prototyping future responsive facades. *Journal of Facade Design and Engineering, 6*(1), 89–100. https://doi.org/10.7480/jfde.2018.1.1865',
  'McNally, S., Jabari, S., McGrath, H., & Masry, M. (2026). A comprehensive evaluation of the spatial accuracy of building Gaussian splatting. *ISPRS Annals of the Photogrammetry, Remote Sensing and Spatial Information Sciences, XI-M-1-2026*, 31–38. https://doi.org/10.5194/isprs-annals-XI-M-1-2026-31-2026',
  'Meng, H., Zhou, X., Zhou, C., Zhao, X., Hu, Y., & Wang, X. (2026). Component-level BIM information extraction for steel-structure joints via multi-view recognition and graph-based relational encoding. *Automation in Construction, 192*, Article 107214. [add DOI]',
  'Oquab, M., Darcet, T., Moutakanni, T., Vo, H. V., Szafraniec, M., Khalidov, V., Fernandez, P., Haziza, D., Massa, F., El-Nouby, A., Assran, M., Ballas, N., Galuba, W., Howes, R., Huang, P.-Y., Li, S.-W., Misra, I., Rabbat, M., Sharma, V., . . . Bojanowski, P. (2024). DINOv2: Learning robust visual features without supervision. *Transactions on Machine Learning Research*. https://openreview.net/forum?id=a68SUt6zFt',
  'Page, M. J., McKenzie, J. E., Bossuyt, P. M., Boutron, I., Hoffmann, T. C., Mulrow, C. D., Shamseer, L., Tetzlaff, J. M., Akl, E. A., Brennan, S. E., Chou, R., Glanville, J., Grimshaw, J. M., Hróbjartsson, A., Lalu, M. M., Li, T., Loder, E. W., Mayo-Wilson, E., McDonald, S., . . . Moher, D. (2021). The PRISMA 2020 statement: An updated guideline for reporting systematic reviews. *BMJ, 372*, Article n71. https://doi.org/10.1136/bmj.n71',
  'Pan, Y., Jin, Y.-F., Mo, J.-F., & Chen, X. (2026). Closed-loop digital twin framework with adaptive deformation prediction and risk assessment for automated deep excavations. *Automation in Construction, 192*, Article 107250. [add DOI]',
  'Perikleous, D., Garcia-Gago, J., Ospina-Bohorquez, A., Aldea-Sanchez, D., Morcillo-Sanz, A., & Gonzalez-Aguilera, D. (2026). Automated drone-based scan-to-BIM for railway infrastructure: An interactive immersive framework for macro-geometric change visualisation. *Computer-Aided Civil and Infrastructure Engineering, 51*, Article 100229. https://doi.org/10.1016/j.cacaie.2026.100229',
  'Qin, M., Li, W., Zhou, J., Wang, H., & Pfister, H. (2024). LangSplat: 3D language Gaussian splatting. *arXiv*. https://arxiv.org/abs/2312.16084',
  'Queruel, M., Bornhofen, S., Histace, A., & Ducoulombier, L. (2024). Scan-to-BIM: Unlocking current limitations through artificial intelligence. In *Proceedings of the 41st International Symposium on Automation and Robotics in Construction* (pp. 1040–1047). International Association for Automation and Robotics in Construction. https://www.iaarc.org/publications/fulltext/134_ISARC_2024_Paper_197.pdf',
  'Rahman, A. U., Hassanlou, D., & Hoskere, V. (2026). Automated element-level bridge inspection from unmanned aerial vehicle imagery using 3D damage mapping and condition-state quantification. *Automation in Construction, 192*, Article 107224. https://doi.org/10.1016/j.autcon.2026.107224',
  'Rajendran, M., Basimtaal, A. F., Sim, S.-H., Kim, M.-K., & Yi, C.-Y. (2026). Automated shape-aware dimensional classification and semantic instance segmentation of steel structures from occluded point cloud data. *Automation in Construction, 192*, Article 107241. https://doi.org/10.1016/j.autcon.2026.107241',
  'Ravi, N., Gabeur, V., Hu, Y.-T., Hu, R., Ryali, C., Ma, T., Khedr, H., Rädle, R., Rolland, C., Gustafson, L., Mintun, E., Pan, J., Alwala, K. V., Carion, N., Wu, C.-Y., Girshick, R., Dollár, P., & Feichtenhofer, C. (2024). SAM 2: Segment anything in images and videos. *arXiv*. https://arxiv.org/abs/2408.00714 [verify]',
  'Reja, V. K., Goyal, S., Varghese, K., Ravindran, B., & Ha, Q. P. (2024). Hybrid self-supervised learning-based architecture for construction progress monitoring. *Automation in Construction, 158*, Article 105225. https://doi.org/10.1016/j.autcon.2023.105225',
  'Rey, S. J., & Anselin, L. (2007). PySAL: A Python library of spatial analytical methods. *The Review of Regional Studies, 37*(1), 5–27. [verify]',
  'Reynaud, S., Journaux, L., & Roxin, A. (2026). Digital twins for building operation and maintenance: A scoping review (2019–2025). *Automation in Construction, 192*, Article 107261. [add DOI]',
  'Schönberger, J. L., & Frahm, J.-M. (2016). Structure-from-motion revisited. In *Proceedings of the IEEE Conference on Computer Vision and Pattern Recognition* (pp. 4104–4113). [verify]',
  'Siddiqui, A., Thompson, P., Lawrence, P. J., Kneidl, A., Künnecke, R., Geraerts, R., & Brunner, S. (2024). The birth of a new BIM standard: From PED 2018 to 2023, new parameters and workflows "going live" for everyone. *Collective Dynamics*, Article A160. https://doi.org/10.17815/CD.2024.160',
  'Sobieraj, J., & Metelski, D. (2026). BIM-informed Bayesian post-hoc correction for deep learning-based concrete defect classification: Eliminating cross-element misclassifications through element-type priors. *Automation in Construction, 192*, Article 107242. https://doi.org/10.1016/j.autcon.2026.107242',
  'Sun, W., Meng, Y., Dong, Y., Li, D., Shan, Y., & Wang, J. (2026). Automated targetless LiDAR–camera calibration for construction environments via adaptive dense 3D Gaussian splatting. *Automation in Construction, 192*, Article 107222. https://doi.org/10.1016/j.autcon.2026.107222',
  'Turkan, Y., Bosché, F., Haas, C. T., & Haas, R. (2012). Automated progress tracking using 4D schedule and 3D sensing technologies. *Automation in Construction, 22*, 414–421. https://doi.org/10.1016/j.autcon.2011.10.003',
  'Valinejadshoubi, M., Mannarella, O., Valdivieso, F., & Corneau-Gauvin, C. (2026). Human-in-the-loop framework for automated IFC model validation and closed-loop quality management in BIM. *Automation in Construction, 192*, Article 107247. https://doi.org/10.1016/j.autcon.2026.107247',
  'van Engelenburg, C., Mostafavi, F., Kuhn, E., Jeon, Y., Franzen, M., Standfest, M., van Gemert, J., & Khademi, S. (2024). MSD: A benchmark dataset for floor plan generation of building complexes. In *Computer Vision – ECCV 2024*. https://arxiv.org/abs/2407.10121 [verify authors and title]',
  'Wang, Z., & Liang, X. (2026). Component-aware 3D damage localization on Gaussian splatting for bridge inspection. *Computer-Aided Civil and Infrastructure Engineering, 51*, Article 100236. https://doi.org/10.1016/j.cacaie.2026.100236',
  'Xu, J., Cai, E., Zhang, Y., Zhu, H., Huo, S., & Faes, M. G. R. (2026). Complex 3D structure and crack reconstruction by an online hybrid stereo photogrammetry approach. *Computer-Aided Civil and Infrastructure Engineering, 51*, Article 100232. https://doi.org/10.1016/j.cacaie.2026.100232',
  'Yang, H., Qu, X., Wu, B., Zhang, J., Liang, H., & Yu, P. (2026). Scene-to-Twin: Just-in-time generation of fine-grained spatial models for multiscale digital twins in hydraulic construction. *Automation in Construction, 192*, Article 107251. https://doi.org/10.1016/j.autcon.2026.107251',
  'Yang, L., Kang, B., Huang, Z., Zhao, Z., Xu, X., Feng, J., & Zhao, H. (2024). Depth Anything V2. *arXiv*. https://arxiv.org/abs/2406.09414',
  'Yang, T., Zou, Y., & del Rey Castillo, E. (2026). Structural prior knowledge-guided point cloud classification of reinforced concrete bridge components. *Automation in Construction, 192*, Article 107266. https://doi.org/10.1016/j.autcon.2026.107266',
  'Ye, M., Danelljan, M., Yu, F., & Ke, L. (2024). Gaussian Grouping: Segment and edit anything in 3D scenes. *arXiv*. https://arxiv.org/abs/2312.00732',
  'Yu, Z., Sattler, T., & Geiger, A. (2024). Gaussian opacity fields: Efficient adaptive surface reconstruction in unbounded scenes. *ACM Transactions on Graphics, 43*(6). https://doi.org/10.1145/3687937',
  'Zhang, H., Yan, J., Liu, Q., Yang, J., Su, Y., Li, Z., & Chen, S. (2026). BIMVLM: A vision-language model for iterative generation of component BIM models. *Expert Systems With Applications, 315*, Article 131765. https://doi.org/10.1016/j.eswa.2026.131765',
];
add(H1('6. References', true), refs.map(REF));

const doc = new Document({
  creator: 'Nada Feniche',
  title: 'MID 3020 literature review (working draft)',
  styles: {
    default: { document: { run: { font: FONT, size: 24 } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 28, bold: true }, paragraph: { spacing: { before: 360, after: 160 }, keepNext: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 24, bold: true }, paragraph: { spacing: { before: 240, after: 120 }, keepNext: true, outlineLevel: 1 } },
    ],
  },
  numbering: { config: [{ reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
    headers: { default: new Header({ children: [new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: 9026 }], children: [new TextRun({ text: 'DRAFT', font: FONT, size: 20, bold: true, color: '000000' }), new TextRun({ text: '\t', font: FONT, size: 24 }), new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 24 })] })] }) },
    children: body,
  }],
});
Packer.toBuffer(doc).then((b) => { fs.writeFileSync(process.env.OUT || (__dirname + '/MID3020_Literature_Review_Draft.docx'), b); console.log('written', b.length); });
