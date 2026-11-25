"""Builds docs/research/MID3020_Review_Workbook.xlsx: the tracking workbook of the systematic review
(search log, screening, extraction, PRISMA counts, references, tasks, risks).
Pre-filled only with what is verified: the seed papers of the proposal, the eight ScienceDirect candidates read at
abstract level, the search strings, the course dates. Everything else is an empty, marked input cell.
Run: python docs/research/build_workbook.py
"""
import re, datetime, unicodedata
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.utils import get_column_letter

HERE = __file__.replace('\\', '/').rsplit('/', 1)[0]
F = 'Arial'
BLUE, ORANGE, RED, INK, MUTE = '3F6FB5', 'DD8A4B', 'C4504B', '14161C', '5D626B'
f_body = Font(name=F, size=10)
f_head = Font(name=F, size=10, bold=True, color='FFFFFF')
f_title = Font(name=F, size=16, bold=True, color=INK)
f_note = Font(name=F, size=9, italic=True, color=MUTE)
f_in = Font(name=F, size=10, color='0000FF')            # typed inputs
f_ex = Font(name=F, size=10, italic=True, color='808080')  # example row
fill_head = PatternFill('solid', fgColor=BLUE)
fill_in = PatternFill('solid', fgColor='FFF9D6')          # cells to fill in
fill_ex = PatternFill('solid', fgColor='EFEFEF')
thin = Side(style='thin', color='BBBBBB'); box = Border(left=thin, right=thin, top=thin, bottom=thin)
wrap = Alignment(wrap_text=True, vertical='top')
RQCOL = {'RQ1': BLUE, 'RQ2': ORANGE, 'RQ3': RED}

wb = Workbook()

def sheet(name, title, sub, first=False):
    ws = wb.active if first else wb.create_sheet()
    ws.title = name
    ws['A1'] = title; ws['A1'].font = f_title
    ws['A2'] = sub; ws['A2'].font = f_note
    ws.sheet_view.showGridLines = False
    return ws

def header(ws, row, cols, widths):
    for i, (c, w) in enumerate(zip(cols, widths), 1):
        cell = ws.cell(row=row, column=i, value=c)
        cell.font = f_head; cell.fill = fill_head; cell.alignment = Alignment(wrap_text=True, vertical='center'); cell.border = box
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.row_dimensions[row].height = 32

def put(ws, row, vals, font=None, fill=None, inputs=()):
    for i, v in enumerate(vals, 1):
        c = ws.cell(row=row, column=i, value=v)
        c.font = font or f_body; c.alignment = wrap; c.border = box
        if fill: c.fill = fill
        elif i in inputs: c.fill = fill_in

# ------------------------------------------------------------------ data from the paper draft
js = open(HERE + '/build_review_draft.js', encoding='utf8').read()
block = js[js.index('const refs = ['):]
block = block[:block.index('\n];')]
REFS = re.findall(r"^  '(.*)',$", block, re.M)
assert len(REFS) > 40, len(REFS)

def key_of(ref):
    m = re.match(r"([^,]+), ([A-Z]\.)", ref); y = re.search(r"\((\d{4})\)", ref).group(1)
    sur = unicodedata.normalize('NFKD', m.group(1)).encode('ascii', 'ignore').decode()
    if sur == 'Yang': sur = m.group(2)[0] + 'Yang'
    return sur + y

STAGES = {  # Table 1 and Table 4 of the paper draft
    'Perikleous2026': [1, 6, 9], 'McNally2026': [1, 3], 'Lin2025': [1], 'Kerbl2023': [2], 'Huang2025': [2], 'Yu2024': [2], 'Xu2026': [2],
    'Sun2026': [3], 'LYang2024': [3], 'Kirillov2023': [4], 'Caron2021': [4], 'Oquab2024': [4], 'Liu2024': [4], 'Ye2024': [4], 'Cen2025': [4],
    'Qin2024': [4], 'Wang2026': [4], 'Ma2026': [4], 'Rajendran2026': [4], 'TYang2026': [4], 'Chen2026': [4], 'Queruel2024': [5], 'Hu2024': [5, 6],
    'Zhang2026': [5, 7], 'Rahman2026': [5], 'Meng2026': [5], 'Reja2024': [6, 8], 'Sobieraj2026': [6], 'Valinejadshoubi2026': [7], 'Hellin2026': [7],
    'HYang2026': [7], 'Gragnaniello2024': [7], 'Allam2026': [7, 8], 'Turkan2012': [8], 'Heise2026': [8], 'Pan2026': [8], 'Reynaud2026': [8, 9],
    'Li2024': [8, 9], 'Mallasi2018': [9], 'Akgun2022': [9], 'Siddiqui2024': [9], 'Johansson2024': [9],
}
CAND = {'Chen2026', 'Meng2026', 'Gragnaniello2024', 'Allam2026', 'Reynaud2026', 'Heise2026', 'Pan2026', 'Li2024'}
def rq_of(stages):
    out = []
    if any(s <= 4 for s in stages): out.append('RQ1')
    if any(5 <= s <= 7 for s in stages): out.append('RQ2')
    if any(s >= 8 for s in stages): out.append('RQ3')
    return ', '.join(out)
def source_of(ref):
    if re.search(r'Automation in Construction|Expert Systems|Computer-Aided Civil', ref): return 'ScienceDirect'
    if 'arXiv' in ref: return 'arXiv'
    return 'other'

# ------------------------------------------------------------------ 1 README
ws = sheet('README', 'MID 3020 review workbook', 'From Point Clouds and Images to Dynamic BIM: a systematic literature review. Working file, 5 November 2026.', first=True)
rows = [
    ('Purpose', 'Tracks every step of the review so the paper (Methodology, Results) can be written from it and the search can be repeated: search log, screening, extraction, appraisal, PRISMA counts, references, tasks, risks.'),
    ('How to use', 'Work left to right: Search_Log (every run) > Screening (every record) > Extraction (included studies) > PRISMA (counts, computed) > References. Stages and PRISMA update from the other sheets.'),
    ('Cells to fill in', 'Pale yellow cells are inputs. Blue text = something you typed. Black text = a formula. Do not overwrite black cells. Grey italic rows named EXAMPLE show the expected format; they are not counted.'),
    ('Research questions', 'RQ1 before (captures, stages 1 to 4) · RQ2 during (BIM modeling, stages 5 to 7) · RQ3 after (predictions and 4D use, stages 8 and 9). The proposal had five questions; see Research_Questions.'),
    ('What is verified', 'The seed papers (from the proposal), the eight ScienceDirect candidates (abstracts read, numbers copied from the abstracts), the two search strings, the course dates.'),
    ('What is NOT done', 'No search has been run and logged; PRISMA counts are open; full texts are not extracted; appraisal is blank; several references need DOIs (see References and Open_Items).'),
    ('Searching the Real2Twin way', 'Numbered steps (Search_Log), a findings note per step (Notes columns), a label on every source (Screening, last column: checked / to verify), open and student-accessible sources only, no scraping.'),
    ('Colour code', 'Blue = RQ1 / capture side · orange = RQ2 / BIM side · red = RQ3 / 4D and prediction side.'),
    ('Sheets', 'Research_Questions · Stages · Search_Strings · Search_Log · Screening · Extraction · PRISMA · References · Resources · Tools · Timeline_Tasks · Risks · Open_Items'),
    ('Recalculation', 'Formulas were written without cached values. Excel calculates them when the file is opened (press F9 if a cell shows 0 or empty).'),
]
for i, (a, b) in enumerate(rows, 4):
    ws.cell(row=i, column=1, value=a).font = Font(name=F, size=10, bold=True)
    c = ws.cell(row=i, column=2, value=b); c.font = f_body; c.alignment = wrap
    ws.cell(row=i, column=1).alignment = wrap
ws.column_dimensions['A'].width = 22; ws.column_dimensions['B'].width = 110
for i in range(4, 4 + len(rows)): ws.row_dimensions[i].height = 32

# ------------------------------------------------------------------ 2 Research questions
ws = sheet('Research_Questions', 'Research questions', 'Three questions follow the path from capture to use. Old numbers are the five questions of the proposal of 22 October.')
header(ws, 4, ['RQ', 'Phase', 'Question', 'Stages', 'Old RQ (proposal)', 'Keywords', 'Studies placed', 'Included (final)', 'Status / open point'], [8, 14, 70, 10, 16, 42, 14, 14, 50])
RQ = [
    ('RQ1', 'before: captures', 'How do image-based pipelines (photogrammetry, NeRF, Gaussian splatting with foundation-model segmentation) compare with point-cloud pipelines as the starting point of a BIM update, in accuracy, effort and automation, and which accuracy measures and validation methods are used?', '1-4', 'RQ2 + RQ5', 'point cloud, Gaussian splatting, photogrammetry, foundation models, camera poses', 'No study read so far compares both routes on the same building and BIM update.'),
    ('RQ2', 'during: BIM modeling', 'Which workflows turn captures into BIM data or compare them with an existing BIM, and how do they handle repeated captures: registration, change detection, model updating, versioning and write-back to IFC or Revit?', '5-7', 'RQ1 + RQ3', 'scan-to-BIM, scan-vs-BIM, change detection, IFC, Revit, write-back', 'No abstract read so far describes versioning and write-back of repeated captures.'),
    ('RQ3', 'after: predictions', 'How is the time dimension (4D) implemented on the updated model, as temporal state and as dynamic behavior, and what must a model updated from captures contain to support these uses?', '8-9', 'RQ4', '4D, dynamic BIM, digital twin, progress monitoring, dynamic behavior', 'Decide whether RQ3 keeps the word "predictions" (the literature covers monitoring, schedule linking and simulation, little forecasting).'),
]
for i, (rq, ph, q, st, old, kw, st_note) in enumerate(RQ, 5):
    put(ws, i, [rq, ph, q, st, old, kw, f'=COUNTIF(Screening!$G$6:$G$1005,"*"&A{i}&"*")', f'=COUNTIFS(Screening!$G$6:$G$1005,"*"&A{i}&"*",Screening!$K$6:$K$1005,"Include")', st_note])
    ws.cell(row=i, column=1).font = Font(name=F, size=10, bold=True, color=RQCOL[rq]); ws.row_dimensions[i].height = 78
ws.freeze_panes = 'A5'

# ------------------------------------------------------------------ 3 Stages
ws = sheet('Stages', 'Nine stages of the capture-to-update chain', 'Backbone of the extraction table and the taxonomy. Counts come from the Screening sheet (stage column).')
header(ws, 4, ['#', 'Stage', 'RQ', 'Seed sources', 'Studies placed', 'Included (final)', 'Gap / question for this stage'], [5, 44, 8, 60, 14, 14, 52])
ST = [
    (1, 'Capture and camera poses (drone, phone, LiDAR)', 'RQ1', 'Perikleous 2026; McNally 2026; Lin 2025', 'Which capture setups are used for buildings, and how are poses obtained?'),
    (2, 'Reconstruction and representation (point cloud, mesh, splat)', 'RQ1', 'Kerbl 2023; Huang 2025; Yu 2024; Xu 2026', 'Which representation leads to a usable BIM update?'),
    (3, 'Metric accuracy and georeferencing', 'RQ1', 'McNally 2026; Sun 2026; L. Yang 2024', 'Which accuracy measures are reported, and against what ground truth?'),
    (4, 'Semantic segmentation in 2D and 3D', 'RQ1', 'Kirillov 2023; Oquab 2024; Liu 2024; Ye 2024; Cen 2025; Qin 2024; Ma 2026; Rajendran 2026; T. Yang 2026; Chen 2026', 'How are labels lifted to 3D, and how accurate are they on buildings?'),
    (5, 'Element extraction and BIM generation (scan-to-BIM)', 'RQ2', 'Queruel 2024; Hu & Brilakis 2024; Zhang 2026; Rahman 2026; Meng 2026', 'Which workflows start from real captures and end in BIM elements?'),
    (6, 'Comparison with an existing BIM and change detection (scan-vs-BIM)', 'RQ2', 'Reja 2024; Hu & Brilakis 2024; Perikleous 2026; Sobieraj & Metelski 2026', 'How are changes detected and attached to elements?'),
    (7, 'Update, write-back and quality control (IFC, Revit)', 'RQ2', 'Valinejadshoubi 2026; Hellin 2026; Zhang 2026; H. Yang 2026; Gragnaniello 2024; Allam & Nik-Bakht 2026', 'How are repeated captures versioned and written back to IFC or Revit?'),
    (8, 'Temporal state and schedule (progress, 4D planning)', 'RQ3', 'Turkan 2012; Reja 2024; Pan 2026; Heise 2026; Reynaud 2026; Li 2024', 'Is progress quantified and used to forecast, and from what input?'),
    (9, 'Dynamic behavior and interactive simulation', 'RQ3', 'Mallasi 2018; Akgun & Ozener 2022; Siddiqui 2024; Johansson & Roupe 2024', 'Does the updated model keep doors, movable parts and spaces for people flows?'),
]
for i, (n, name, rq, seeds, gap) in enumerate(ST, 5):
    put(ws, i, [n, name, rq, seeds, f'=COUNTIF(Screening!$F$6:$F$1005,"*"&A{i}&"*")', f'=COUNTIFS(Screening!$F$6:$F$1005,"*"&A{i}&"*",Screening!$K$6:$K$1005,"Include")', gap])
    ws.cell(row=i, column=3).font = Font(name=F, size=10, bold=True, color=RQCOL[rq]); ws.row_dimensions[i].height = 44
ws.cell(row=15, column=1, value='"Studies placed" counts every row of Screening that lists the stage (a study can sit on several stages). Stage numbers 1 to 9 are single digits, so the text match is safe.').font = f_note
ws.freeze_panes = 'A5'

# ------------------------------------------------------------------ 4 Search strings
ws = sheet('Search_Strings', 'Search strings', 'As in the proposal. Adapt syntax per database (field codes, wildcards) and record the version actually run in Search_Log.')
header(ws, 4, ['String', 'Covers', 'Concept block', 'Terms', 'Added / changed terms (log here)'], [10, 14, 22, 100, 50])
SS = [
    ('A', 'stages 1-8', 'CAPTURE', '"scan-to-BIM" OR "scan-vs-BIM" OR "as-built BIM" OR "point cloud" OR photogrammetry OR "Gaussian splatting" OR NeRF OR "Segment Anything"'),
    ('A', 'stages 1-8', 'BIM', 'BIM OR "building information model*" OR IFC OR Revit'),
    ('A', 'stages 1-8', 'TIME / UPDATE', '"4D" OR "progress monitoring" OR "construction progress" OR "as-planned" OR schedul* OR "change detection" OR "model updating" OR "digital twin"'),
    ('B', 'stage 9', 'DYNAMIC USE', '"kinetic" OR "dynamic facade" OR "movable" OR "pedestrian simulation" OR "occupant movement" OR "crowd simulation" OR "interactive simulation" OR "game engine" OR "virtual reality"'),
    ('B', 'stage 9', 'BIM', 'BIM OR "building information model*" OR IFC OR Revit'),
]
for i, r in enumerate(SS, 5):
    put(ws, i, list(r) + [''], inputs=(5,)); ws.row_dimensions[i].height = 44
ws.cell(row=11, column=1, value='Blocks of one string are joined with AND. String A = CAPTURE AND BIM AND TIME / UPDATE. String B = DYNAMIC USE AND BIM.').font = f_note
ws.cell(row=12, column=1, value='Full strings and eligibility criteria: paper draft, Section 2.2 and 2.3. Eligibility: 2015 to 2026, English, link to BIM or IFC, some validation; exclude hardware-only, no BIM link, no workflow, duplicates, no full text.').font = f_note

# ------------------------------------------------------------------ 5 Search log
ws = sheet('Search_Log', 'Search log', 'One row per run. Every search must be repeatable: paste the query exactly as run. Hits feed the PRISMA sheet.')
cols = ['Run ID', 'Date run', 'Database', 'String', 'Query exactly as run', 'Filters (years, language, type)', 'Field searched', 'Hits (n)', 'Exported (Y/N)', 'Export file / reference manager folder', 'Notes']
header(ws, 4, cols, [9, 12, 22, 8, 60, 28, 18, 10, 12, 34, 40])
put(ws, 5, ['EXAMPLE', datetime.date(2026, 11, 5), 'ScienceDirect', 'A', 'Title, abstract, keywords: ("scan-to-BIM" OR ...) AND (BIM OR ...) AND ("4D" OR ...)', '2015-2026; English; research articles', 'Title, abstract, keywords', 120, 'Y', 'sciencedirect_A_2026-11-05.ris', 'Example row, not counted'], font=f_ex, fill=fill_ex)
runs = [('ScienceDirect', 'A'), ('ScienceDirect', 'B'), ('arXiv', 'A'), ('Google Scholar', 'A'), ('Google Scholar', 'B'), ('ISARC / CIB W78 proceedings', 'A')]
for i, (db, s) in enumerate(runs, 6):
    note = 'flag as not peer reviewed' if db in ('arXiv',) else 'planned'
    put(ws, i, [f'S{i-5:02d}', None, db, s, None, '2015-2026; English', None, None, 'N', None, note], inputs=(2, 5, 6, 7, 8, 9, 10))
    ws.cell(row=i, column=2).number_format = 'yyyy-mm-dd'
for r in range(12, 41):
    put(ws, r, [f'S{r-5:02d}'] + [None] * 10, inputs=tuple(range(2, 12))); ws.cell(row=r, column=2).number_format = 'yyyy-mm-dd'
ws.cell(row=5, column=2).number_format = 'yyyy-mm-dd'
dv = DataValidation(type='list', formula1='"A,B"', allow_blank=True); ws.add_data_validation(dv); dv.add('D6:D40')
dv2 = DataValidation(type='list', formula1='"Y,N"', allow_blank=True); ws.add_data_validation(dv2); dv2.add('I6:I40')
ws.cell(row=42, column=1, value='Total hits').font = Font(name=F, size=10, bold=True)
ws.cell(row=42, column=8, value='=SUM(H6:H40)').font = Font(name=F, size=10, bold=True)
ws.freeze_panes = 'A6'; ws.auto_filter.ref = 'A4:K40'

# ------------------------------------------------------------------ 6 Screening
ws = sheet('Screening', 'Screening list', 'One row per record. Decisions in the yellow columns; the PRISMA and Stages sheets count from here. Pre-filled: the seed papers and the eight ScienceDirect candidates (decisions still blank).')
cols = ['ID', 'Record (author, year)', 'Year', 'Source / journal', 'Database', 'Stage(s)', 'RQ', 'Type', 'Title/abstract decision', 'Exclusion reason (title/abstract)', 'Full-text decision', 'Exclusion reason (full text)', 'Notes', 'Source label (checked / to verify)']
header(ws, 4, cols, [10, 30, 7, 30, 14, 10, 12, 18, 16, 28, 14, 28, 44, 22])
# column order: A ID, B record, C year, D source, E database, F stages, G RQ, H type, I TA decision, J reason, K FT decision, L reason, M notes
put(ws, 5, ['EXAMPLE', 'Author et al. (2026)', 2026, 'Automation in Construction', 'ScienceDirect', '5, 7', 'RQ2', 'search', 'Include', None, 'Include', None, 'Example row, not counted', 'checked'], font=f_ex, fill=fill_ex)
def short(ref):
    y = re.search(r"\((\d{4})\)", ref).group(1)
    head = ref.split('(')[0].strip().rstrip('.').strip()
    names = [n.strip() for n in re.split(r"(?<=\.),\s*(?:&\s*)?|\s&\s", head) if n.strip()]
    sur = [n.split(',')[0].strip() for n in names]
    if sur[0] == 'Yang':
        sur[0] = names[0].split(',')[1].strip().replace(' ', '')[0] + '. Yang'
    if len(sur) == 1: lab = sur[0]
    elif len(sur) == 2: lab = sur[0] + ' & ' + sur[1]
    else: lab = sur[0] + ' et al.'
    return f"{lab} ({y})"
journal_of = lambda ref: ('Automation in Construction' if 'Automation in Construction' in ref else 'Comput.-Aided Civil Infrastruct. Eng.' if 'Computer-Aided Civil' in ref else 'Expert Systems With Applications' if 'Expert Systems' in ref else 'arXiv' if 'arXiv' in ref else 'ACM Trans. Graph.' if 'ACM Transactions' in ref else 'other')
r = 6; sid = 1; keyrow = {}
screen_rows = []
for ref in REFS:
    k = key_of(ref)
    if k not in STAGES: continue
    st = STAGES[k]; y = int(re.search(r"\((\d{4})\)", ref).group(1))
    typ = 'candidate (ScienceDirect batch)' if k in CAND else 'seed (proposal)'
    note = 'abstract read in full; full text not extracted' if k in CAND else 'read for the proposal; apply criteria'
    put(ws, r, [f'R{sid:03d}', short(ref), y, journal_of(ref), source_of(ref) if source_of(ref) != 'other' else 'other', ', '.join(map(str, st)), rq_of(st), typ, None, None, None, None, note, 'checked at abstract level; full text to verify' if k in CAND else 'checked (read for the proposal)'], inputs=(9, 10, 11, 12, 14))
    keyrow[k] = f'R{sid:03d}'; screen_rows.append(k); r += 1; sid += 1
last_prefill = r - 1
for rr in range(r, 1006):
    ws.cell(row=rr, column=1, value=None)
dv = DataValidation(type='list', formula1='"Include,Exclude,Maybe"', allow_blank=True); ws.add_data_validation(dv); dv.add('I6:I1005')
dv = DataValidation(type='list', formula1='"Include,Exclude,Pending"', allow_blank=True); ws.add_data_validation(dv); dv.add('K6:K1005')
dv = DataValidation(type='list', formula1='=PRISMA!$A$21:$A$27', allow_blank=True); ws.add_data_validation(dv); dv.add('J6:J1005'); dv.add('L6:L1005')
dv = DataValidation(type='list', formula1='"checked,to verify,checked at abstract level; full text to verify,checked (read for the proposal)"', allow_blank=True); ws.add_data_validation(dv); dv.add('N6:N1005')
ws.freeze_panes = 'C6'; ws.auto_filter.ref = f'A4:N{max(last_prefill, 60)}'
ws.cell(row=2, column=1).value = ws.cell(row=2, column=1).value + ' Add new records below the last row (up to row 1005).'

# ------------------------------------------------------------------ 7 Extraction
ws = sheet('Extraction', 'Data extraction and appraisal', 'One row per included study (fields of the proposal, Section 2.5). Pre-filled only what the abstracts state; blank = not yet extracted from the full text.')
cols = ['ID', 'Reference', 'Year', 'Stage(s)', 'RQ', 'Asset type', 'Input data', 'Representation (point cloud / mesh / splat)', 'Segmentation approach', 'Lifting to 3D', 'Registration and georeferencing', 'BIM target (IFC / Revit)', 'Update step', 'Treatment of time (temporal state / dynamic behavior)', 'Automation level', 'Accuracy (as reported)', 'Validation', 'Limitations', 'Preprint?', 'Real data (Y/N)', 'Ground truth (Y/N)', 'Reproducible (Y/N)', 'Code or data (Y/N)', 'Appraisal score (0-4)', 'Source', 'Notes']
header(ws, 4, cols, [9, 26, 7, 9, 10, 18, 26, 18, 26, 18, 22, 24, 26, 28, 14, 34, 30, 30, 9, 11, 11, 12, 11, 12, 16, 36])
put(ws, 5, ['EXAMPLE', 'Author et al. (2026)', 2026, '5, 7', 'RQ2', 'bridge', 'drone images', 'splat', 'SAM masks lifted to Gaussians', 'mask lifting', 'GCPs, RMSE 2 cm', 'IFC via IfcOpenShell', 'new elements added to IFC', 'temporal state (progress)', 'semi-automatic', 'RMSE 2 cm', 'laser scan reference', 'one site only', 'N', 'Y', 'Y', 'Y', 'N', '=COUNTIF(T5:W5,"Y")', 'ScienceDirect', 'Example row, not counted'], font=f_ex, fill=fill_ex)
EX = {
    'Chen2026': dict(asset='bridges', inp='point clouds (3 datasets, 32 bridges)', rep='point cloud', seg='BridgeSeg: 12-dim structural feature embedding, structure-aware encoder-decoder, loss constrained by the vertical hierarchy of components', acc='96.6% mean IoU; 98.4% overall accuracy on unfiltered data; inference time 89% lower than superpoint-based methods', val='three datasets covering 32 bridges', cd='Y', note='Dataset links in the paper (figshare, zenodo). Segmentation only: no BIM target in the abstract.'),
    'Meng2026': dict(asset='steel-structure joints', inp='heterogeneous local steel-joint geometry (parametric steel-joint dataset)', rep='component graph', seg='multi-view component recognition (instance segmentation)', lift='2D-3D surface mapping', bim='BIM-oriented component-topology representation', upd='graph encoding refines ambiguous components', acc='improves component-level extraction (numbers not in the abstract)', val='experiments on a parametric steel-joint dataset', lim='parametric dataset; future work: larger datasets, more input sources, link to BIM databases', note='Names scan-to-BIM assistance as a use. Check whether any real capture is used.'),
    'Gragnaniello2024': dict(asset='viaduct (Naples-Salerno highway)', inp='BIM model and information requirements', rep='BIM', bim='BIM (EIR, process map, Levels of Information Need)', upd='requirements checked by an IDS script', time='structural health monitoring setup', val='applied to a viaduct on the Naples-Salerno highway', note='BIM-side workflow; does not start from captures.'),
    'Allam2026': dict(asset='buildings (real-world case study)', inp='IFC model', rep='IFC + knowledge graph', bim='IFC', upd='semantic enrichment with deconstruction sequencing (DeconPlanner)', time='deconstruction sequencing (4D simulation keyword)', acc='dependency inference 96.6% precision, 97.3% recall; market integration 99.4% precision, 94% recall', val='real-world case study; expert interviews', note='Input is a BIM, not a capture.'),
    'Reynaud2026': dict(asset='buildings (O&M)', inp='review of 91 studies, 2019-2025', time='digital twins for operation and maintenance', val='scoping review', note='Review. Enablers: semantic interoperability, continuous calibration, stage-gated progression to closed-loop control.'),
    'Heise2026': dict(asset='road infrastructure', inp='heterogeneous road infrastructure data', rep='knowledge graphs (system of systems)', bim='knowledge-graph digital twin (not BIM)', time='temporal relationships; predictive maintenance as motivation', val='real German road data; synthetic scalability experiments', lim='incomplete and inconsistent legacy data', note='Not building-scale.'),
    'Pan2026': dict(asset='deep excavations', inp='monitoring data (wall deflection, ground settlement)', bim='numerical model (not BIM)', upd='soil parameters updated from monitoring data (EBSA)', time='near real-time deformation prediction, risk warning', acc='average RMSE reduction 39%, 31% and 65% vs static model', val='TNEC, Formosa, Hangzhou excavation projects', note='Prediction with a model kept current by sensors, not by captures.'),
    'Li2024': dict(asset='tunnel construction', inp='review (systematic literature survey)', time='digital twin framework closing the information and control loop', val='literature survey', note='Review. Clusters computer-vision-based twin data acquisition among other inputs; compares the digital twin with BIM.'),
}
r = 6
for k in screen_rows:
    if k not in EX: continue
    e = EX[k]; ref = [x for x in REFS if key_of(x) == k][0]; st = STAGES[k]
    vals = [keyrow[k], short(ref), int(re.search(r"\((\d{4})\)", ref).group(1)), ', '.join(map(str, st)), rq_of(st), e.get('asset'), e.get('inp'), e.get('rep'), e.get('seg'), e.get('lift'), e.get('reg'), e.get('bim'), e.get('upd'), e.get('time'), e.get('auto'), e.get('acc'), e.get('val'), e.get('lim'), 'N', None, None, None, e.get('cd'), f'=COUNTIF(T{r}:W{r},"Y")', 'ScienceDirect', 'Abstract level only. ' + e.get('note', '')]
    put(ws, r, vals, inputs=tuple(range(6, 24)))
    ws.row_dimensions[r].height = 92; r += 1
for rr in range(r, r + 40):
    put(ws, rr, [None] * 23 + [f'=IF(A{rr}="","",COUNTIF(T{rr}:W{rr},"Y"))', None, None], inputs=tuple(range(1, 23)) + (25, 26))
dv = DataValidation(type='list', formula1='"Y,N"', allow_blank=True); ws.add_data_validation(dv); dv.add(f'S6:W{r+40}')
ws.freeze_panes = 'C6'; ws.auto_filter.ref = f'A4:Z{r+39}'
ws.cell(row=3, column=1, value='Appraisal score = number of Y among real data, ground truth, reproducible, code or data. Preprints: mark Y in "Preprint?" and say so in the paper.').font = f_note

# ------------------------------------------------------------------ 8 PRISMA
ws = sheet('PRISMA', 'PRISMA 2020 counts', 'Computed from Search_Log and Screening. Only the duplicates cell is typed.')
header(ws, 4, ['Step', 'Count', 'How it is computed'], [52, 14, 80])
P = [
    ('Records identified (all searches)', '=Search_Log!H42', 'sum of hits in Search_Log'),
    ('Duplicates removed', 0, 'INPUT: count removed in the reference manager'),
    ('Records screened (title and abstract)', '=COUNTA(Screening!A6:A1005)', 'rows in Screening (the EXAMPLE row is outside the range)'),
    ('Check: identified - duplicates - screened', '=B5-B6-B7', 'is 0 once every exported record is listed in Screening; until then it shows what is still missing'),
    ('Excluded at title and abstract', '=COUNTIF(Screening!I6:I1005,"Exclude")', 'decision column I'),
    ('Assessed in full text', '=COUNTIF(Screening!K6:K1005,"Include")+COUNTIF(Screening!K6:K1005,"Exclude")', 'decision column K, Include or Exclude'),
    ('Excluded in full text', '=COUNTIF(Screening!K6:K1005,"Exclude")', 'decision column K'),
    ('Included in the review', '=COUNTIF(Screening!K6:K1005,"Include")', 'decision column K'),
    ('Target: 30 to 60 studies', '=IF(B12=0,"not started",IF(B12<30,"below target",IF(B12>60,"above target","within target")))', 'scope of the proposal, adjusted to the course length limit'),
]
for i, (a, b, c) in enumerate(P, 5):
    put(ws, i, [a, b, c], inputs=(2,) if i == 6 else ())
    if i == 6: ws.cell(row=i, column=2).font = f_in
ws.cell(row=18, column=1, value='Exclusion reasons (also the drop-down list of Screening columns J and L)').font = Font(name=F, size=10, bold=True)
header(ws, 20, ['Reason', 'Count', 'Comment'], [52, 14, 80])
REASONS = ['hardware only', 'no link to BIM or IFC', 'no workflow description', 'duplicate', 'no full text available', 'outside date range or language', 'other (explain in notes)']
for i, a in enumerate(REASONS, 21):
    put(ws, i, [a, f'=COUNTIF(Screening!J6:J1005,A{i})+COUNTIF(Screening!L6:L1005,A{i})', 'title/abstract plus full-text exclusions'])
ws.cell(row=28, column=1, value='Total').font = Font(name=F, size=10, bold=True); ws.cell(row=28, column=2, value='=SUM(B21:B27)').font = Font(name=F, size=10, bold=True)
ws.cell(row=29, column=1, value='Compare with the sum of the two exclusion rows above; a difference means a decision without a reason.').font = f_note

# ------------------------------------------------------------------ 9 References
ws = sheet('References', 'Reference tracker', 'APA entries of the paper draft with what is still missing. Source: build_review_draft.js (Section 6).')
header(ws, 4, ['Ref ID', 'Key', 'APA reference', 'Year', 'DOI / URL', 'Status', 'Source', 'Stage(s)', 'Role'], [8, 20, 100, 7, 40, 22, 14, 10, 20])
for i, ref in enumerate(REFS, 5):
    k = key_of(ref); doi = re.search(r"(https?://\S+)", ref)
    plain = re.sub(r"\*", "", ref)
    status = 'add volume, article and DOI' if '[add volume' in ref else 'add DOI' if '[add DOI]' in ref else 'verify' if '[verify]' in ref else 'complete (from proposal)'
    role = 'candidate (ScienceDirect batch)' if k in CAND else 'seed' if k in STAGES else 'resource found along the way' if k.startswith('van Engelenburg') else 'method / course'
    put(ws, i, [f'F{i-4:03d}', k, plain.replace('[add DOI]', '').strip(), int(re.search(r"\((\d{4})\)", ref).group(1)), doi.group(1).rstrip('.') if doi else None, status, source_of(ref), ', '.join(map(str, STAGES.get(k, []))), role], inputs=(5, 6))
    ws.row_dimensions[i].height = 42
ws.freeze_panes = 'C5'; ws.auto_filter.ref = f'A4:I{4+len(REFS)}'
nr = 4 + len(REFS) + 2
ws.cell(row=nr, column=2, value='Still open').font = Font(name=F, size=10, bold=True)
ws.cell(row=nr, column=3, value=f'=COUNTIF(F5:F{4+len(REFS)},"<>complete (from proposal)")&" of "&COUNTA(F5:F{4+len(REFS)})&" references need work"').font = f_body

# ------------------------------------------------------------------ 10 Tools
ws = sheet('Resources', 'Resources found along the way', 'Datasets and documentation found while preparing the review. Orientation only: they are not part of the evidence base, and no unpublished project result is used.')
header(ws, 4, ['Resource', 'Type', 'Where found', 'What it contains', 'Serves the review?', 'Status'], [34, 14, 38, 60, 60, 30])
RS = [
    ('Modified Swiss Dwellings (MSD)', 'dataset', 'Kaggle; van Engelenburg et al., ECCV 2024, arXiv:2407.10121', '5,372 floor plans, 18,903 units and 1,086,846 entities as polygons, with access graphs of rooms and doors (figures from our local notes of the download)', 'Indirectly: it shows that room and door topology exists as data for drawn plans. It is relevant to the gap on semantics for people flows (stage 9), but it is not a capture-based study. Use as context in the Discussion only.', 'found; reference to verify (in References)'),
    ('ResPlan', 'dataset', 'arXiv:2508.14006', 'Residential floor plan dataset (details still to be read)', 'Same as MSD. Read it and check authors and content before citing.', 'to read'),
    ('Real2Twin lab documentation', 'documentation', 'Real2Twin lab notes (labelling sample protocol, numbered notebooks with one findings file per step, checked / to-verify labels on every source)', 'The way of searching: numbered steps, a findings note per step, a label on every source, open sources only, no scraping', 'Serves the methodology as a model for documenting the protocol and the extraction. It is not evidence, and results in it that are unpublished are not used.', 'found along the way; liked for its structure'),
    ('Other archives on the machine', 'datasets', 'ArchDaily-style photo archive, drone photos, FloorPlanCAD, heritage elements, CMP facades, world map shapefile', 'Photos, plans and facade images (details in the project notes)', 'Not used in the review. Possibly relevant background for stage 1 and 2 if a published paper describes them.', 'source and licence to confirm'),
]
for i, t in enumerate(RS, 5): put(ws, i, list(t), inputs=(6,)); ws.row_dimensions[i].height = 78
ws.freeze_panes = 'A5'

ws = sheet('Tools', 'Tools and packages cited as sources', 'Open-source tools met along the way (named in the Real2Twin documentation and in the reviewed literature). Cited as sources; not part of the evidence base.')
header(ws, 4, ['Tool', 'What it does', 'Stage', 'Reference in the paper draft', 'Status'], [20, 60, 10, 52, 30])
TL = [
    ('COLMAP', 'Structure from motion and multi-view stereo for photo sets', '1, 2', 'Schönberger & Frahm (2016)', 'verify'),
    ('SAM 2', 'Segmentation of images and video', '4', 'Ravi et al. (2024)', 'verify'),
    ('Grounding DINO', 'Text-prompted detection', '4', 'Liu et al. (2024)', 'in proposal'),
    ('Depth Anything', 'Monocular depth estimation', '1, 3', 'Yang et al. (2024); Lin et al. (2025)', 'in proposal'),
    ('IfcOpenShell', 'Open-source library to read and write IFC', '7', 'software: add reference', 'add reference'),
    ('COMPAS (ETH Zurich BRG)', 'Framework for computational design: geometry and data structures', '5, 6', 'software: add reference', 'add reference'),
    ('Shapely', '2D geometry operations', '6', 'software: add reference', 'add reference'),
    ('TopologicPy', 'Topology and cell complexes', '6', 'software: add reference', 'add reference'),
    ('NetworkX', 'Graph analysis', '9', 'Hagberg, Schult & Swart (2008)', 'verify'),
    ('PySAL', 'Spatial statistics', '-', 'Rey & Anselin (2007)', 'verify'),
]
for i, t in enumerate(TL, 5): put(ws, i, list(t), inputs=(5,))

# ------------------------------------------------------------------ 11 Timeline and tasks
ws = sheet('Timeline_Tasks', 'Timeline and tasks', 'Dates follow the MID 3020 course plan (winter semester 2026/27). Tasks are the review work behind each milestone. 20 hours a week next to the studies.')
header(ws, 4, ['Date', 'Milestone', 'Planned work (proposal)', 'Days left', 'Status'], [13, 40, 70, 11, 16])
D = datetime.date
MS = [(D(2026, 10, 22), 'Submit research proposal', 'Proposal; questions to the lecturer', 'done'), (D(2026, 10, 29), 'Feedback on proposals', 'Refine questions, scope, search strings', 'done'),
      (D(2026, 11, 5), 'First presentation (topic and progress)', 'Final protocol; searches run and logged; first PRISMA counts; seed papers sorted by stage', 'today'),
      (D(2026, 11, 19), 'Submit first draft; peer review starts', 'Introduction, method, first results; extraction about half complete', 'open'),
      (D(2026, 12, 3), 'Submit two reviewed papers; second draft starts', "Review two classmates' drafts; revise own draft", 'open'),
      (D(2027, 1, 14), 'Submit final paper', 'Full paper with taxonomy, gap map, discussion; check references', 'open'),
      (D(2027, 2, 4), 'Final presentation (conference type)', 'Slides and short talk based on the paper', 'open')]
for i, (d, m, w, s) in enumerate(MS, 5):
    put(ws, i, [d, m, w, f'=IF(A{i}="","",A{i}-TODAY())', s], inputs=(5,)); ws.cell(row=i, column=1).number_format = 'yyyy-mm-dd'; ws.row_dimensions[i].height = 30
header(ws, 14, ['Due', 'Task', 'Notes', 'Days left', 'Status'], [13, 40, 70, 11, 16])
TK = [(D(2026, 11, 8), 'Run String A and B in ScienceDirect, arXiv, Google Scholar and the open proceedings; log every run', 'Search_Log; export RIS to the reference manager'),
      (D(2026, 11, 9), 'Add arXiv and Google Scholar for stages 2 and 4; flag preprints', ''),
      (D(2026, 11, 10), 'Remove duplicates; enter the count in PRISMA', ''),
      (D(2026, 11, 12), 'Test the criteria on a sample of about 30 records; write down decisions', 'Single reviewer: document every decision'),
      (D(2026, 11, 14), 'Screen title and abstract (all records)', 'Screening sheet columns I and J'),
      (D(2026, 11, 17), 'Full-text screening; extraction about half complete', 'Extraction sheet'),
      (D(2026, 11, 19), 'Submit first draft', 'Sections 1 and 2 done; Results with first synthesis'),
      (D(2026, 11, 25), 'Finish extraction; appraisal scores', ''),
      (D(2026, 12, 3), 'Peer reviews of two classmates; start second draft', ''),
      (D(2026, 12, 20), 'Taxonomy and gap map; Discussion and Conclusions', ''),
      (D(2027, 1, 10), 'Check references: DOIs, tools, formatting', 'References sheet'),
      (D(2027, 1, 14), 'Submit final paper', '')]
for i, (d, t, n) in enumerate(TK, 15):
    put(ws, i, [d, t, n, f'=IF(A{i}="","",A{i}-TODAY())', 'open'], inputs=(1, 5)); ws.cell(row=i, column=1).number_format = 'yyyy-mm-dd'; ws.row_dimensions[i].height = 28
ws.cell(row=27, column=1, value='Task dates are proposed, not agreed: adjust them (yellow). Days left uses TODAY() and changes every day.').font = f_note
dv = DataValidation(type='list', formula1='"open,in progress,done,today,blocked"', allow_blank=True); ws.add_data_validation(dv); dv.add('E5:E11'); dv.add('E15:E26')

# ------------------------------------------------------------------ 12 Risks
ws = sheet('Risks', 'Risks, limitations and mitigation', 'From the proposal (Section 2.6) and what the first batch showed.')
header(ws, 4, ['Risk / limitation', 'Why it matters', 'Mitigation', 'Owner', 'Status'], [40, 60, 60, 12, 14])
RK = [
    ('Wide scope of 4D', 'Two meanings of 4D make the review large', 'Stage 9 as a mapping of a smaller, purposively sampled set; narrow to stages 1-8 if feedback says so', 'Nada', 'open'),
    ('Single reviewer', 'Screening bias is possible', 'Test criteria on a sample first; document every decision in Screening', 'Nada', 'open'),
    ('First batch is ScienceDirect-heavy', 'Seven of eight candidates are from Automation in Construction', 'Search ScienceDirect, arXiv, Google Scholar and the open proceedings; report the journal distribution', 'Nada', 'open'),
    ('Preprints are not peer reviewed', 'Much vision work appears first on arXiv', 'Flag preprints in Extraction; discuss them separately', 'Nada', 'open'),
    ('Abstract-only reading', 'Numbers and claims may differ from the full text', 'Read full texts before any claim in Results; mark abstract-level items', 'Nada', 'open'),
    ('"Predictions" vs "time-based uses"', 'The literature covers monitoring and simulation more than forecasting', 'Decide the RQ3 wording with the lecturer', 'Nada', 'open'),
    ('Independence from the research project', 'The author works part time in a project on digital twin synchronisation', 'Use published literature only; no project data', 'Nada', 'ongoing'),
    ('Only student-accessible sources', 'Licensed databases (Web of Science, IEEE Xplore, ASCE Library, Scopus) are not searched, so some studies may be missed', 'State it as a limitation; check citations of the included studies (backward and forward) to catch missing work', 'Nada', 'open'),
    ('Reference quality', 'Several entries lack DOIs or were written from memory', 'Complete and verify everything in References before submitting', 'Nada', 'open'),
]
for i, r_ in enumerate(RK, 5): put(ws, i, list(r_), inputs=(4, 5)); ws.row_dimensions[i].height = 44

# ------------------------------------------------------------------ 13 Open items
ws = sheet('Open_Items', 'Open items', 'Goals still open in the paper draft and the deck, in one list.')
header(ws, 4, ['#', 'Item', 'Where', 'Needed for', 'Status'], [5, 90, 26, 24, 14])
OI = [
    ('Run and log the searches in all the sources; fill PRISMA counts', 'Search_Log, PRISMA', 'Results 3.1'),
    ('Decide whether RQ3 keeps the word "predictions"; check the regrouping of the five questions with the lecturer', 'Research_Questions', 'Introduction 1.5'),
    ('Read the full texts of included studies; fill Extraction; appraise', 'Extraction', 'Results 3.2 to 3.5'),
    ('Image-based vs point-cloud comparison table; state RQ1 as answered only if studies compare both routes', 'Extraction', 'Results 3.3'),
    ('Taxonomy of workflows along stages 5 to 7, repeated-capture question per study', 'Extraction, Stages', 'Results 3.4'),
    ('Map of 4D uses against what the updated model must contain; check semantics (doors, movable parts, spaces)', 'Extraction', 'Results 3.5'),
    ('Write Discussion (four points) and Conclusions (one answer per RQ)', 'Paper draft', 'Sections 4 and 5'),
    ('DOIs and volumes for the new ScienceDirect references; verify COLMAP, SAM 2, NetworkX, PySAL', 'References', 'Section 6'),
    ('References for IfcOpenShell, COMPAS, Shapely, TopologicPy', 'Tools', 'Section 2.2'),
    ('Refresh the Google Docs copies of the paper and the presentation after the next edit (they are separate copies)', 'Drive', 'Submission'),
]
for i, (a, b, c) in enumerate(OI, 5): put(ws, i, [i - 4, a, b, c, 'open'], inputs=(5,)); ws.row_dimensions[i].height = 30
dv = DataValidation(type='list', formula1='"open,in progress,done"', allow_blank=True); ws.add_data_validation(dv); dv.add('E5:E40')

# tab colours and font sweep
tabs = {'Resources': RED, 'README': INK, 'Research_Questions': BLUE, 'Stages': BLUE, 'Search_Strings': ORANGE, 'Search_Log': ORANGE, 'Screening': ORANGE, 'Extraction': ORANGE, 'PRISMA': RED, 'References': RED, 'Tools': RED, 'Timeline_Tasks': MUTE, 'Risks': MUTE, 'Open_Items': MUTE}
for w in wb.worksheets:
    w.sheet_properties.tabColor = tabs.get(w.title, MUTE)
    w.sheet_view.zoomScale = 100
out = HERE + '/MID3020_Review_Workbook.xlsx'
wb.save(out); print('saved', out, 'screening rows', len(screen_rows), 'refs', len(REFS))
