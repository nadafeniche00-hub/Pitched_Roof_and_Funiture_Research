// Builds the paper in APA 7 (student paper, A4): docs/research/MID3020_Paper_APA.docx and an HTML copy (for Google Docs import).
// One content list, two renderers. Reference list is taken from build_review_draft.js and completed here.
// Run: NODE_PATH=<folder with docx and sharp> node docs/research/build_paper.js
const fs = require('fs');
const sharp = require('sharp');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle,
  HeadingLevel, Header, PageNumber, TabStopType, ImageRun,
} = require('docx');

const FONT = 'Times New Roman';
const TITLE = 'From Point Clouds and Images to Dynamic BIM: A Structured Literature Review of Update Workflows and 4D Applications';

// ------------------------------------------------------------------ references
const src = fs.readFileSync(__dirname + '/build_review_draft.js', 'utf8');
let block = src.slice(src.indexOf('const refs = ['));
block = block.slice(block.indexOf('['), block.indexOf('\n];') + 2);
let refs = eval(block);
const DOI = { 107219: 'Allam', 107243: 'Chen', 107246: 'Heise', 107214: 'Meng', 107250: 'Pan', 107261: 'Reynaud' };
refs = refs.map((r) => {
  for (const [n, who] of Object.entries(DOI)) if (r.startsWith(who) && r.includes('[add DOI]')) return r.replace('[add DOI]', 'https://doi.org/10.1016/j.autcon.2026.' + n);
  if (r.startsWith('Gragnaniello')) return 'Gragnaniello, C., Mariniello, G., Pastore, T., & Asprone, D. (2024). BIM-based design and setup of structural health monitoring systems. *Automation in Construction, 158*, Article 105245. https://doi.org/10.1016/j.autcon.2023.105245';
  if (r.startsWith('Li, T.')) return 'Li, T., Li, X., Rui, Y., Ling, J., Zhao, S., & Zhu, H. (2024). Digital twin for intelligent tunnel construction. *Automation in Construction, 158*, Article 105210. https://doi.org/10.1016/j.autcon.2023.105210';
  return r.replace(' [verify authors and title]', '');
});
// tools that the paper no longer cites
refs = refs.filter((r) => !/^(Hagberg|Rey, S|Ravi, N|Schönberger)/.test(r));
refs = refs.map((r) => r.replace(/ \[verify\]$/, ''));
if (refs.some((r) => /\[(add|verify)/.test(r))) throw new Error('unfinished reference: ' + refs.find((r) => /\[(add|verify)/.test(r)));
refs.sort((a, b) => a.split(',')[0].toLowerCase().localeCompare(b.split(',')[0].toLowerCase(), 'en') || a.localeCompare(b, 'en'));

// ------------------------------------------------------------------ content
const C = [];
const H1 = (t, brk) => C.push({ k: 'h1', t, brk });
const H2 = (t) => C.push({ k: 'h2', t });
const P = (t) => C.push({ k: 'p', t });
const PN = (t) => C.push({ k: 'pn', t });
const BQ = (t) => C.push({ k: 'bq', t });
const TAB = (n, title, widths, rows, note) => C.push({ k: 'table', n, title, widths, rows, note });
const FIG = (n, title, alt) => C.push({ k: 'fig', n, title, alt });

// Abstract
H1('Abstract', true);
PN('Building information models (BIM) lose value when they no longer match the buildings they describe. Laser scans and photographs show the current state, but turning a point cloud or an image set into a repeatable update of a BIM, and using the updated model over time, needs a chain of steps that research has treated in separate communities. This structured literature review follows that chain in three parts: before the model (capture, reconstruction, accuracy and semantic segmentation), during the update (element extraction, comparison with an existing BIM, and write-back), and after it (temporal state and dynamic behavior, together called 4D). It synthesizes 42 studies published between 2012 and 2026, organized along a nine-stage framework. The studies are dense on capture, reconstruction and segmentation, thinner on write-back from repeated captures, and report prediction mostly from sensor or monitoring data rather than from capture-updated models. None compared image-based and point-cloud routes on the same building and BIM update, and the semantics that dynamic uses need, such as doors, movable parts and spaces for people flows, are rarely reported. The review closes with a research agenda.');
PN('*Keywords:* scan-to-BIM, dynamic BIM, 4D, Gaussian splatting, change detection, literature review');

// 1 Introduction
H1('1. Introduction', true);
H2('1.1 Problem and terms');
P('A building information model (BIM) is only useful while it matches the building it describes. Laser scans and photographs, taken on the ground or by drone, show the current state, but a capture is a snapshot. How a point cloud or an image set becomes a repeatable update of a BIM, and how the updated model supports time-based uses, remains unclear. The steps include reconstruction, semantic interpretation, registration, change detection, write-back to a format such as Industry Foundation Classes (IFC) or to an authoring tool such as Revit, and use of the model over time.');
P('Scan-to-BIM creates a BIM of an existing state from scans or photographs, whereas scan-vs-BIM compares captured data with an as-planned model (Reja et al., 2024). The term 4D refers to the time dimension in two senses: temporal state, the model at each capture date linked to a schedule (Turkan et al., 2012), and dynamic behavior, such as movable components, dynamic facades and people flows. A dynamic BIM is a model kept current through repeated capture that can serve such uses.');
H2('1.2 Related work');
P('Queruel et al. (2024) review each stage of scan-to-BIM and the role of artificial intelligence, Hu and Brilakis (2024) match structural instances in point clouds to IFC models, and Perikleous et al. (2026) derive BIM-ready models from drone imagery and visualize changes. Turkan et al. (2012) combined object recognition with schedules, and Reja et al. (2024) distinguish four levels of progress monitoring, of which quantification has not been adopted. Foundation models segment images with little task-specific training (Caron et al., 2021; Kirillov et al., 2023; Liu et al., 2024; Oquab et al., 2024), Gaussian splatting reconstructs scenes with real-time rendering (Kerbl et al., 2023), and labels can be attached to the Gaussians (Cen et al., 2025; Qin et al., 2024; Ye et al., 2024). Write-back is addressed by human-in-the-loop IFC validation (Valinejadshoubi et al., 2026), language-model agents on IFC (Hellin et al., 2026) and component generation through the Revit application programming interface (API; Zhang et al., 2026). For dynamic use, most kinetic facade studies bring movable systems into BIM as families and overlook simulation (Akgün & Özener, 2022), IFC does not fully support people-flow data (Siddiqui et al., 2024), and immersive virtual reality with BIM is mostly prototypes (Johansson & Roupé, 2024).');
H2('1.3 Research gap');
P('The relevant work sits in five communities that rarely cite each other: construction informatics, computer vision, geomatics, BIM informatics and building simulation. Each covers one part of the path from capture to a usable model, and a review that follows the whole path was not found. It is also open whether a model updated from captures keeps, or can be given, the semantics that dynamic uses need, such as movable parts, doors, and spaces with sources and destinations for people flows. The capture-based studies above mostly report geometry and class labels, so this may be a gap, which this review tests.');
H2('1.4 Purpose and research questions');
P('The purpose is to synthesize how point clouds and image captures are turned into updatable BIM and how the resulting models support time-based uses, and to identify the gaps that prevent a dependable workflow. Three questions follow the path from capture to use.');
P('RQ1 (before: captures). How do image-based and point-cloud pipelines compare as the starting point of a BIM update, in accuracy, effort and automation, and which accuracy measures and validation methods are used?');
P('RQ2 (during: BIM modeling). Which workflows turn captures into BIM data or compare them with an existing BIM, and how do they handle repeated captures (registration, change detection, versioning and write-back)?');
P('RQ3 (after: predictions and 4D use). How is the time dimension implemented on the updated model, as temporal state and as dynamic behavior, and what must a capture-updated model contain to support these uses?');

// 2 Methodology
H1('2. Methodology', true);
H2('2.1 Design and framework');
P('The study is a structured literature review that follows the six steps taught in the course (Balderrama, 2026) and is reported in line with the PRISMA 2020 statement (Page et al., 2021) as far as the way the corpus was assembled allows (Section 2.3). It is organized along the nine stages in Figure 1: stages 1 to 4 belong to RQ1, stages 5 to 7 to RQ2, and stages 8 and 9 to RQ3.');
FIG(1, 'Nine Stages of the Capture-to-Update Chain in Three Phases', 'Diagram of nine stages in three phases. Before the model, research question 1: capture and poses, reconstruction, metric accuracy, semantic segmentation. During the update, research question 2: element extraction, comparison with an existing BIM, write-back. After the update, research question 3: temporal state and schedule, dynamic behavior.');
H2('2.2 Sources and search strategy');
P('Only sources that a student can reach were searched: ScienceDirect, arXiv, Google Scholar and the open proceedings of the International Symposium on Automation and Robotics in Construction (ISARC) and of CIB W78. Licensed databases such as Web of Science, IEEE Xplore, the ASCE Library and Scopus were not used (Section 4.4). Two search strings were defined for replication. String A covers stages 1 to 8:');
BQ('("scan-to-BIM" OR "scan-vs-BIM" OR "as-built BIM" OR "point cloud" OR photogrammetry OR "Gaussian splatting" OR NeRF OR "Segment Anything") AND (BIM OR "building information model*" OR IFC OR Revit) AND ("4D" OR "progress monitoring" OR "construction progress" OR "as-planned" OR schedul* OR "change detection" OR "model updating" OR "digital twin")');
PN('String B covers stage 9:');
BQ('("kinetic" OR "dynamic facade" OR "movable" OR "pedestrian simulation" OR "occupant movement" OR "crowd simulation" OR "interactive simulation" OR "game engine" OR "virtual reality") AND (BIM OR "building information model*" OR IFC OR Revit)');
P('During the work I found the documentation of the Real2Twin laboratory and liked its way of recording a search: each step is numbered, has a findings note, and every source is labelled checked or to verify, with open sources only and no scraping of portals. I adopted this way of recording the protocol. The Modified Swiss Dwellings dataset of floor plans with access graphs (van Engelenburg et al., 2024) was consulted for orientation. Neither is part of the corpus, and unpublished experiments of the laboratory are not used.');
H2('2.3 Eligibility, corpus and extraction');
P('Included were journal articles, conference papers and preprints from 2015 to 2026, in English, that describe or evaluate at least one stage with a link to BIM or IFC and report some validation; stage 9 studies had to connect dynamic behavior with a BIM or IFC model. Hardware-only studies, studies without a link to BIM or a workflow description, duplicates and papers without full text were excluded. One older study (Turkan et al., 2012) was kept as a foundation.');
P('The corpus was assembled in two steps. First, 34 studies were collected for the research proposal of 22 October 2026 (the seed studies). Second, a batch of more than 100 records saved from ScienceDirect on 8 October 2026 was screened by title, because most of it, for example on concrete, batteries or traffic networks, lies outside the scope. Eight records pointing to the nine stages were read at abstract level and kept (Allam & Nik-Bakht, 2026; Chen et al., 2026; Gragnaniello et al., 2024; Heise et al., 2026; Li et al., 2024; Meng et al., 2026; Pan et al., 2026; Reynaud et al., 2026). The search strings were not run in every source, so the counts of a full PRISMA flow diagram are not reported (Section 4.4).');
P('For each study, the stage, asset, input data, representation, BIM target, treatment of time, reported accuracy and validation were noted where reported, from the proposal notes for the seed studies and from the abstract for the eight added ones. Appraisal noted whether a study reports validation on real data, a ground-truth comparison, a reproducible method and available code or data; no study was excluded by score. Because the studies differ in asset, input and accuracy measure, the findings are synthesized narratively. Table 1 lists the studies by stage.');
TAB(1, 'Studies of the Corpus by Stage of the Capture-to-Update Chain', [3000, 700, 5326], [
  ['Stage', 'RQ', 'Studies'],
  ['1 Capture and camera poses', 'RQ1', 'Lin et al. (2025); McNally et al. (2026); Perikleous et al. (2026)'],
  ['2 Reconstruction and representation', 'RQ1', 'Huang et al. (2025); Kerbl et al. (2023); Xu et al. (2026); Yu et al. (2024)'],
  ['3 Metric accuracy and georeferencing', 'RQ1', 'McNally et al. (2026); Sun et al. (2026); L. Yang et al. (2024)'],
  ['4 Semantic segmentation in 2D and 3D', 'RQ1', 'Caron et al. (2021); Cen et al. (2025); Chen et al. (2026); Kirillov et al. (2023); Liu et al. (2024); Ma et al. (2026); Oquab et al. (2024); Qin et al. (2024); Rajendran et al. (2026); Wang & Liang (2026); T. Yang et al. (2026); Ye et al. (2024)'],
  ['5 Element extraction and BIM generation', 'RQ2', 'Hu & Brilakis (2024); Meng et al. (2026); Queruel et al. (2024); Rahman et al. (2026); Zhang et al. (2026)'],
  ['6 Comparison with an existing BIM', 'RQ2', 'Hu & Brilakis (2024); Perikleous et al. (2026); Reja et al. (2024); Sobieraj & Metelski (2026)'],
  ['7 Update, write-back and quality control', 'RQ2', 'Allam & Nik-Bakht (2026); Gragnaniello et al. (2024); Hellin et al. (2026); Valinejadshoubi et al. (2026); H. Yang et al. (2026); Zhang et al. (2026)'],
  ['8 Temporal state and schedule', 'RQ3', 'Allam & Nik-Bakht (2026); Heise et al. (2026); Li et al. (2024); Pan et al. (2026); Reja et al. (2024); Reynaud et al. (2026); Turkan et al. (2012)'],
  ['9 Dynamic behavior and simulation', 'RQ3', 'Akgün & Özener (2022); Johansson & Roupé (2024); Li et al. (2024); Mallasi (2018); Perikleous et al. (2026); Reynaud et al. (2026); Siddiqui et al. (2024)'],
], 'A study can sit on more than one stage. RQ = research question.');

// 3 Results
H1('3. Results', true);
H2('3.1 Corpus characteristics');
P('The corpus holds 42 studies published between 2012 and 2026: 34 seed studies and 8 added from the ScienceDirect batch. Most are recent, with 36 from 2024 to 2026 and 20 from 2026 alone. Automation in Construction contributes 21 studies, and eight studies are arXiv preprints that are not peer reviewed. At least ten studies concern infrastructure (bridges, a viaduct, a railway, roads, tunnels and excavations), while building studies are fewer. By research question, 21 studies cover RQ1, 13 cover RQ2 and 12 cover RQ3; a study that spans stages of two questions counts for both.');
H2('3.2 Before the model: captures (RQ1)');
P('Capture, reconstruction and accuracy (stages 1 to 3). Perikleous et al. (2026) process drone imagery into dense point clouds, and Lin et al. (2025) and L. Yang et al. (2024) address depth estimation. Gaussian splatting reconstructs scenes with fast training (Kerbl et al., 2023), with variants for geometric accuracy (Huang et al., 2025; Yu et al., 2024). Xu et al. (2026) reconstruct cracks with online hybrid stereo photogrammetry, and Sun et al. (2026) calibrate LiDAR and camera with Gaussian splatting. The one accuracy study of building splats found that spatial accuracy depended strongly on camera poses, cleaning of the input, number of images and training iterations, compared with laser scans and surveyed targets (McNally et al., 2026).');
P('Semantic segmentation (stage 4) is the most studied stage, with 12 studies. On images, foundation models segment and detect objects (Caron et al., 2021; Kirillov et al., 2023; Liu et al., 2024; Oquab et al., 2024), labels can be attached to Gaussians (Cen et al., 2025; Qin et al., 2024; Ye et al., 2024), and Wang and Liang (2026) localize damage on splats for bridge inspection. On point clouds, segmentation is reported for bridge and steel components (Chen et al., 2026; Ma et al., 2026; Rajendran et al., 2026; T. Yang et al., 2026); Chen et al. (2026) report a mean intersection over union of 96.6% and an overall accuracy of 98.4% on unfiltered bridge point clouds from 32 bridges, with an inference time 89% lower than superpoint-based methods. The two routes are thus evaluated with different measures, and none of the studies compares them on the same building and BIM update.');
H2('3.3 During the update: BIM modeling (RQ2)');
P('Queruel et al. (2024) review scan-to-BIM, Hu and Brilakis (2024) match design-intent instances in point clouds to IFC models, and Perikleous et al. (2026) take a drone-based chain to BIM-ready models and visualized changes. Meng et al. (2026) extract steel-joint components for scan-to-BIM assistance with a component graph, tested on a parametric dataset. Rahman et al. (2026) derive element-level bridge inspection results from drone imagery, and Sobieraj and Metelski (2026) use BIM element-type priors to correct classification errors.');
P('For write-back and quality control, Valinejadshoubi et al. (2026) structure IFC validation as a human-in-the-loop process, Hellin et al. (2026) evaluate language-model agents on IFC, Zhang et al. (2026) generate component models through the Revit API, and H. Yang et al. (2026) generate spatial models for digital twins. Two studies work on a BIM that does not come from a capture: Gragnaniello et al. (2024) check the information requirements of a viaduct monitoring system with a script based on the information delivery specification, and Allam and Nik-Bakht (2026) enrich IFC through knowledge graphs, with 96.6% precision and 97.3% recall for dependency inference in a case study. The chain from a real capture to updated BIM elements is therefore shown in few studies (Hu & Brilakis, 2024; Perikleous et al., 2026), and the abstracts and notes read do not describe how repeated captures are registered, versioned and written back.');
H2('3.4 After the update: predictions and 4D use (RQ3)');
P('Turkan et al. (2012) and Reja et al. (2024) cover progress and schedule, and the latter find that quantification is not yet adopted. Studies that predict use a model kept current by sensors. Pan et al. (2026) update a digital twin from monitoring data and report average reductions of the root mean square error of 39%, 31% and 65% against a static model in three excavation projects. Reynaud et al. (2026) synthesize 91 studies on digital twins for building operation and name semantic interoperability, continuous calibration and stage-gated progression to closed-loop control as enablers. Heise et al. (2026) report that incomplete and inconsistent legacy data limits a graph-based road twin, and Li et al. (2024) list computer-vision-based data acquisition among several inputs for tunnel twins.');
P('For dynamic behavior, kinetic facades are modeled in parametric tools and imported as families (Akgün & Özener, 2022; Mallasi, 2018), the IFC schema does not fully support people-flow data (Siddiqui et al., 2024), and immersive virtual reality with BIM mostly consists of untested prototypes (Johansson & Roupé, 2024). No study read reports a prediction made on a capture-updated BIM.');
H2('3.5 Synthesis across the nine stages');
P('Table 2 summarizes the evidence by stage. The studies are dense at stages 1 to 4 (21 studies), thinner at stages 5 to 7 (13 studies), where chains from a real capture to updated elements are the exception, and at stages 8 and 9 (12 studies) they start mostly from a BIM or from sensor data.');
TAB(2, 'Evidence and Gaps by Stage in the Corpus', [2100, 600, 3626, 2700], [
  ['Stage', 'n', 'Evidence reported', 'Gap observed'],
  ['1 Capture and poses', '3', 'Drone imagery to dense point clouds; depth from images', 'Few capture protocols for buildings'],
  ['2 Reconstruction', '4', 'Gaussian splatting and variants; stereo photogrammetry', 'Link to BIM elements not shown'],
  ['3 Accuracy', '3', 'Splat accuracy against laser scans and targets', 'One building study'],
  ['4 Segmentation', '12', 'Foundation models; label lifting; bridge point-cloud scores', 'No same-building comparison of routes'],
  ['5 Extraction', '5', 'Scan-to-BIM review; steel-joint component graph', 'Real captures rarely used'],
  ['6 Comparison', '4', 'Scan-vs-BIM matching to IFC; change visualization', 'Few chains from capture to BIM'],
  ['7 Write-back', '6', 'IFC validation; Revit API generation; IFC enrichment', 'Repeated-capture versioning not described'],
  ['8 Temporal state', '7', 'Progress tracking; sensor-driven digital twins', 'Prediction not on capture-updated BIM'],
  ['9 Dynamic behavior', '7', 'Kinetic families; people-flow data limits in IFC', 'Semantics for doors and spaces rarely reported'],
], 'n = number of studies on the stage (see Table 1). Gaps refer to the 42 studies of this corpus.');

// 4 Discussion
H1('4. Discussion', true);
H2('4.1 Summary of findings');
P('The path from capture to use is uneven in the corpus. For RQ1, image-based and point-cloud pipelines are each well documented but evaluated with different measures, spatial accuracy for splats and segmentation scores for point clouds, so their accuracy, effort and automation cannot be compared from the studies read. For RQ2, workflows that turn a real capture into updated BIM elements are few, and write-back is described mostly for BIM content that does not come from a capture. For RQ3, prediction is reported from sensor and monitoring data, and the semantics that dynamic uses need are seldom reported for capture-based models.');
H2('4.2 Routes, semantics and implications');
P('A fair comparison of the two routes needs the same building, reference measurement and BIM target. McNally et al. (2026) show how many choices influence a splat, so a reported accuracy is only meaningful together with its capture protocol, and the strong point-cloud results concern bridges and steel structures with known structural rules (Chen et al., 2026; T. Yang et al., 2026), not buildings with furniture and clutter. Dynamic uses need doors that open, parts that move and spaces that act as sources and destinations, whereas capture studies report geometry and class labels and dynamic studies start from authored models (Akgün & Özener, 2022; Mallasi, 2018). Floor-plan datasets with access graphs of rooms and doors (van Engelenburg et al., 2024) show that such topology exists for drawn plans but not for captures. For building-scale and municipal digital twins, this suggests a shared benchmark for the two routes, workflows that register, version and write back repeated captures, and capture-based models that carry doors, movable parts and spaces. Human-in-the-loop validation (Valinejadshoubi et al., 2026) and automatic checks of information requirements (Gragnaniello et al., 2024) already make updates traceable.');
H2('4.3 Documentation of the process');
P('The Real2Twin documentation showed that a protocol is easier to defend when each step has a findings note and each source a label. In this review, that habit made visible which sources were read in full and which only at abstract level, and the same labels can carry the extraction of the remaining studies.');
H2('4.4 Limitations');
P('The review was carried out by a single reviewer, so screening bias is possible. Only sources that a student can reach were searched, and licensed databases were left out, so relevant studies may be missing. The search strings were not run in every source, so a full PRISMA flow diagram is not reported and the corpus is a structured selection, not an exhaustive census. For eight studies only the abstracts were read. Eight of the 42 studies are preprints, 21 come from one journal, the corpus leans toward infrastructure, and the field moves fast, with 20 studies from 2026 alone. Stage 9 was treated as a mapping because 4D has two meanings.');
H2('4.5 Future research');
P('Future work should run both strings in the licensed databases and report the full PRISMA flow, extract the data from the full texts with appraisal scores, and test these findings against them. Two studies would close the main gaps: a benchmark that compares image-based and point-cloud routes on one building up to the updated BIM, and a study that carries a capture-updated model through to a dynamic simulation, for example a people-flow run on a model updated from a scan.');

// 5 Conclusions
H1('5. Conclusions', true);
P('This review followed the path from capture to use in 42 studies. For RQ1, image-based and point-cloud pipelines are well developed but evaluated with different measures and not compared on one building. For RQ2, checking, enriching and generating BIM content can be automated, while workflows from a real capture to updated, versioned BIM elements are rare. For RQ3, prediction rests on sensor or monitoring data, and capture-based models seldom carry the semantics that dynamic use needs. The contribution is a nine-stage taxonomy, a statement of why the two capture routes cannot yet be compared, and a map of gaps at write-back, prediction and semantics. These results hold for the 42 studies reviewed and should be tested with a full search; they matter for building-scale and municipal digital twins, which need models that stay current and usable over time.');


// ------------------------------------------------------------------ figure (PNG, grey scale for APA)
function figureSvg() {
  const W = 1200, rowH = 178, H = rowH * 3 + 6;
  const rows = [
    ['Before the model (RQ1)', '#4a4a4a', ['Capture and poses', 'Reconstruction', 'Metric accuracy', 'Segmentation']],
    ['During the update (RQ2)', '#7a7a7a', ['Element extraction', 'Comparison with BIM', 'Update and write-back']],
    ['After the update (RQ3)', '#9a9a9a', ['Temporal state', 'Dynamic behavior']],
  ];
  const wrap = (t) => { const w = t.split(' '); if (t.length <= 16) return [t]; const l1 = []; let n = 0; while (w.length && n + w[0].length <= 12) { n += w[0].length + 1; l1.push(w.shift()); } return [l1.join(' '), w.join(' ')]; };
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#fff"/>`;
  let n = 0;
  rows.forEach(([title, c, labels], r) => {
    const y = r * rowH + 4;
    s += `<rect x="2" y="${y}" width="${W - 4}" height="46" fill="${c}"/><text x="18" y="${y + 33}" font-family="Arial, Helvetica, sans-serif" font-size="28" font-weight="bold" fill="#fff">${title}</text>`;
    const bw = (W - 4 - 3 * 16) / 4;
    labels.forEach((l, i) => {
      n += 1; const x = 2 + i * (bw + 16);
      s += `<rect x="${x}" y="${y + 58}" width="${bw}" height="100" fill="#fff" stroke="#222" stroke-width="3"/><text x="${x + 18}" y="${y + 120}" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="bold" fill="#222">${n}</text>`;
      wrap(l).forEach((ln, j, arr) => { s += `<text x="${x + 72}" y="${y + (arr.length === 1 ? 116 : 104 + j * 30)}" font-family="Arial, Helvetica, sans-serif" font-size="25" fill="#222">${ln}</text>`; });
    });
  });
  return s + '</svg>';
}

// ------------------------------------------------------------------ DOCX renderer
const run = (t, o = {}) => new TextRun({ text: t, font: FONT, size: o.size || 24, bold: o.bold, italics: o.italics });
function runs(s, base = {}) {
  const out = []; const re = /(\*\*[^*]+\*\*|\*[^*]+\*)/g; let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(run(s.slice(last, m.index), base));
    out.push(m[0].startsWith('**') ? run(m[0].slice(2, -2), { ...base, bold: true }) : run(m[0].slice(1, -1), { ...base, italics: true }));
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(run(s.slice(last), base));
  return out;
}
const DBL = { line: 480, lineRule: 'auto', before: 0, after: 0 };
const RULE = { style: BorderStyle.SINGLE, size: 6, color: '000000' };
const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
function docxTable(widths, rows) {
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths,
    rows: rows.map((r, ri) => new TableRow({ tableHeader: ri === 0, cantSplit: true, children: r.map((c, ci) => new TableCell({
      width: { size: widths[ci], type: WidthType.DXA },
      borders: { top: ri === 0 ? RULE : NONE, bottom: ri === 0 || ri === rows.length - 1 ? RULE : NONE, left: NONE, right: NONE },
      margins: { top: 50, bottom: 50, left: 90, right: 90 },
      children: [new Paragraph({ children: runs(c, { size: 20, bold: false }), spacing: { line: 240, lineRule: 'auto' }, alignment: ri === 0 ? AlignmentType.LEFT : AlignmentType.LEFT })],
    })) })),
  });
}
async function buildDocx() {
  const png = await sharp(Buffer.from(figureSvg())).png().toBuffer();
  fs.writeFileSync(__dirname + '/figure1.png', png);
  const body = [];
  const tp = (t, o = {}) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { line: 480, before: o.before || 0 }, children: [run(t, { bold: o.bold })] });
  body.push(tp(TITLE, { bold: true, before: 2400 }), tp('Nada Feniche', { before: 240 }), tp('Detmold School of Design, Technische Hochschule Ostwestfalen-Lippe'), tp('MID 3020: Conference and Communication'), tp('Alvaro Balderrama'), tp('5 November 2026'));
  for (const b of C) {
    if (b.k === 'h1') body.push(new Paragraph({ pageBreakBefore: !!b.brk, alignment: AlignmentType.CENTER, spacing: DBL, keepNext: true, heading: HeadingLevel.HEADING_1, children: [run(b.t, { bold: true })] }));
    else if (b.k === 'h2') body.push(new Paragraph({ spacing: DBL, keepNext: true, heading: HeadingLevel.HEADING_2, children: [run(b.t, { bold: true })] }));
    else if (b.k === 'p') body.push(new Paragraph({ spacing: DBL, indent: { firstLine: 720 }, children: runs(b.t) }));
    else if (b.k === 'pn') body.push(new Paragraph({ spacing: DBL, children: runs(b.t) }));
    else if (b.k === 'bq') body.push(new Paragraph({ spacing: DBL, indent: { left: 720 }, children: [run(b.t)] }));
    else if (b.k === 'table') {
      body.push(new Paragraph({ spacing: { line: 480 }, keepNext: true, children: [run('Table ' + b.n, { bold: true })] }), new Paragraph({ spacing: { line: 480 }, keepNext: true, children: [run(b.title, { italics: true })] }), docxTable(b.widths, b.rows),
        new Paragraph({ spacing: { before: 60, line: 480 }, children: [run('Note. ', { italics: true, size: 20 }), run(b.note, { size: 20 })] }));
    } else if (b.k === 'fig') {
      body.push(new Paragraph({ spacing: { line: 480 }, keepNext: true, children: [run('Figure ' + b.n, { bold: true })] }), new Paragraph({ spacing: { line: 480 }, keepNext: true, children: [run(b.title, { italics: true })] }),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { line: 240 }, children: [new ImageRun({ type: 'png', data: png, transformation: { width: 560, height: 249 }, altText: { title: 'Figure ' + b.n, description: b.alt, name: 'Figure' + b.n } })] }));
    }
  }
  body.push(new Paragraph({ pageBreakBefore: true, alignment: AlignmentType.CENTER, spacing: DBL, heading: HeadingLevel.HEADING_1, children: [run('6. References', { bold: true })] }));
  for (const r of refs) body.push(new Paragraph({ spacing: DBL, indent: { left: 720, hanging: 720 }, children: runs(r) }));
  const doc = new Document({
    creator: 'Nada Feniche', title: TITLE,
    styles: {
      default: { document: { run: { font: FONT, size: 24 } } },
      paragraphStyles: [
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 24, bold: true }, paragraph: { keepNext: true, outlineLevel: 0 } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 24, bold: true }, paragraph: { keepNext: true, outlineLevel: 1 } },
      ],
    },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
      headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 24 })] })] }) },
      children: body,
    }],
  });
  const out = process.env.OUT || __dirname + '/MID3020_Paper_APA.docx';
  fs.writeFileSync(out, await Packer.toBuffer(doc)); console.log('written', out);
}

// ------------------------------------------------------------------ HTML renderer (for Google Docs import)
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const inl = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>');
function buildHtml() {
  let h = `<html><head><style>body{font-family:'Times New Roman',serif;font-size:12pt}p,h1,h2{font-family:'Times New Roman',serif;font-size:12pt;line-height:2;margin:0}h1{text-align:center;font-weight:bold;page-break-before:always}h2{font-weight:bold}p.i{text-indent:0.5in}p.c{text-align:center}p.bq{margin-left:0.5in}p.r{margin-left:0.5in;text-indent:-0.5in}table{border-collapse:collapse;width:100%;font-size:10pt}td,th{padding:3px 6px;text-align:left;vertical-align:top;font-weight:normal}</style></head><body>\n<p class="c"><b>${esc(TITLE)}</b></p>\n<p class="c">Nada Feniche</p>\n<p class="c">Detmold School of Design, Technische Hochschule Ostwestfalen-Lippe</p>\n<p class="c">MID 3020: Conference and Communication</p>\n<p class="c">Alvaro Balderrama</p>\n<p class="c">5 November 2026</p>\n`;
  for (const b of C) {
    if (b.k === 'h1') h += `<h1>${esc(b.t)}</h1>\n`;
    else if (b.k === 'h2') h += `<h2>${esc(b.t)}</h2>\n`;
    else if (b.k === 'p') h += `<p class="i">${inl(b.t)}</p>\n`;
    else if (b.k === 'pn') h += `<p>${inl(b.t)}</p>\n`;
    else if (b.k === 'bq') h += `<p class="bq">${esc(b.t)}</p>\n`;
    else if (b.k === 'table') {
      h += `<p><b>Table ${b.n}</b></p>\n<p><i>${esc(b.title)}</i></p>\n<table>\n`;
      b.rows.forEach((r, ri) => { h += '<tr>' + r.map((c) => `<${ri ? 'td' : 'th'} style="border-top:${ri === 0 ? '1px' : '0'} solid #000;border-bottom:${ri === 0 || ri === b.rows.length - 1 ? '1px' : '0'} solid #000">${inl(c)}</${ri ? 'td' : 'th'}>`).join('') + '</tr>\n'; });
      h += `</table>\n<p><i style="font-size:10pt">Note.</i> <span style="font-size:10pt">${esc(b.note)}</span></p>\n`;
    } else if (b.k === 'fig') h += `<p><b>Figure ${b.n}</b></p>\n<p><i>${esc(b.title)}</i></p>\n<p>[Figure ${b.n}: ${esc(b.alt)}]</p>\n`;
  }
  h += `<h1>6. References</h1>\n`;
  for (const r of refs) h += `<p class="r">${inl(r)}</p>\n`;
  h += '</body></html>';
  fs.writeFileSync(__dirname + '/MID3020_Paper_APA.html', h); console.log('html', (h.length / 1e3).toFixed(0) + ' KB');
}
buildHtml();
buildDocx();
