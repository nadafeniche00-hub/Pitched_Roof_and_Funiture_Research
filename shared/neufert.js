// Planning dimensions after Neufert, each with the page and figure it was read from.
//
// Edition: Ernst and Peter Neufert, Architects' Data, 4th English edition, Wiley-Blackwell 2012. "p." is the printed page (the PDF page is 13 higher), "f." the figure on it.
// Only the dimensions are taken over, in metres and in our own words. No text, table or drawing of the book is copied here or into the training data: the book is in copyright.
//
// What this file is for: the space a normal floor plan gives up, under the slope and under the ridge. A cabinet in the eaves is only worth something when a person can get in front of it, and a
// mezzanine when a person can climb to it and do something there. Both are questions of body height under a slope, so the body heights (p. 28) decide most of the rules in shared/creativeNeufert.js.
//
// basis: 'book'     the number is printed in the book
//        'derived'  put together from printed numbers (the parts are named in the note)
// What is NOT from the book (deck build-up, size limits) is in shared/creativeNeufert.js PROJECT, so that nobody quotes it as Neufert.

export const NEUFERT_EDITION = { authors: 'Ernst and Peter Neufert', title: "Architects' Data", edition: '4th English edition', publisher: 'Wiley-Blackwell', year: 2012 };

const b = (v, page, fig, what, basis = 'book') => ({ v, page, fig, what, basis });

/** Height a body needs (p. 28), above the surface it is on. */
export const BODY = {
  lying: b(0.3, 28, '23', 'lying'),
  lyingRaised: b(0.625, 28, '22', 'lying with a raised back'),
  crawling: b(0.75, 28, '1', 'crawling'),
  sittingMattress: b(0.875, 28, '20', 'sitting up on a mattress, above the mattress'),
  sittingFloor: b(0.875, 28, '2', 'sitting cross-legged'),
  kneeling: b(1.0, 28, '5', 'kneeling'),
  squatting: b(1.125, 28, '6', 'squatting'),
  desk: b(1.35, 28, '12', 'sitting at a desk'),
  bending: b(1.375, 28, '7', 'standing bent over'),
  sittingChair: b(1.45, 28, '18', 'sitting on a chair'),
  standing: b(1.75, 28, '10', 'standing'),
};

/**
 * Working at a cabinet (p. 28): the head height of the person, the floor the body takes in front of the cabinet, the gap between cabinet front and chest, and the highest point of the cabinet that is
 * drawn in that posture. Under a slope the head sits about `gap` in front of the cabinet, where the roof is higher than at the cabinet itself.
 */
export const WORK = {
  floor: { id: 'floor', label: 'sitting on the floor', head: 1.02, depth: 0.71, gap: 0.46, top: 0.9, page: 28, fig: '19', basis: 'book' },
  kneel: { id: 'kneel', label: 'kneeling', head: 1.42, depth: 0.71, gap: 0.46, top: 1.22, page: 28, fig: '17', basis: 'book' },
  stand: { id: 'stand', label: 'standing', head: 1.93, depth: 0.66, gap: 0.46, top: 1.5, page: 28, fig: '16', basis: 'book' }, // gap taken from figures 17 and 19, figure 16 gives none
};

/** Storage furniture and storerooms (p. 158, 159, 162). */
export const STORE = {
  hangingDepth: b(0.6, 159, '1', 'depth of a wardrobe with hanging clothes'),
  hangingHeight: b(1.6, 159, '2', 'clear height for hanging coats and dresses'),
  doubleDepth: b(1.0, 159, '3', 'depth of a built-in double wardrobe: 0.65 m hanging clothes and 0.35 m shelves'),
  linenDepth: b(0.35, 159, '3', 'depth of shelves for linen'),
  larderDepth: b(0.5, 162, '5', 'depth of larder shelves'),
  reachTop: b(1.5, 159, '8', 'top of a cupboard reached from the floor'),
  reachTopStep: b(2.0, 159, '8', 'top of a cupboard reached from a step'),
  flatMin: b(1.0, 162, 'text', 'storage inside every flat, m2'),
  flatShare: b(0.02, 162, 'text', 'storage in larger flats, share of the floor area; may be split into many small places'),
};

/** Beds (p. 158). Figure 3 is drawn under a sloping roof. */
export const BED = {
  single: b(0.9, 158, '3', 'width of a single bed'),
  length: b(2.0, 158, '3', 'length of a bed'),
  mattress: b(0.2, 158, '10', 'thickness of the mattress on a cupboard bed'),
  highBed: b(1.1, 158, '9', 'height of a high bed with deep drawers'),
  bunkGap: b(0.75, 158, '11', 'from bed to bed in bunks'),
};

/** Loft windows and dormers (p. 102). */
export const LOFT_WINDOW = {
  share: b(1 / 8, 102, 'text', 'window area, share of the floor area of a living room'),
  sill: b(0.9, 102, '7', 'lower edge of the glass of a dormer window, seated view'),
  top: b(2.0, 102, '7', 'upper edge of the glass'),
};

/** Guard rail of a gallery or mezzanine (p. 122). */
export const GUARD = { from: b(1.0, 122, 'text', 'height difference that makes a guard rail compulsory'), height: b(0.9, 122, 'text', 'guard rail for a drop below 12 m') };

/** Stair clearance (p. 121, f. 2): a slope may cut a corner of 0.25 x 0.25 m off the profile of a stair in a small house. */
export const STAIR = { clearance: b(2.0, 121, '2', 'clear height above a stair'), slopeCut: b(0.25, 121, '2', 'corner the roof slope may cut off') };

/**
 * Ways up to a mezzanine, from the most to the least comfortable. run(h) = floor length of the flight for a deck h above the floor. arrive = free height wanted above the deck where one steps off:
 * the book gives 2.00 m for stairs; for the steep ones it gives none, so a body height of p. 28 is used (derived).
 */
export const ACCESS = {
  stair: { id: 'stair', label: 'additional stair 21/21', width: 0.5, run: (h) => (Math.ceil(h / 0.21 - 1e-9) - 1) * 0.21, arrive: 2.0, page: 121, fig: '3', note: 'row 5, not a required stair: at least 0.50 m wide, rise and going 0.21 m', basis: 'book' },
  alternating: { id: 'alternating', label: 'alternating-tread stair', width: 0.8, run: (h) => (1.9 / 2.1) * h, arrive: BODY.bending.v, page: 122, fig: '8, 10', note: 'drawn 1.90 m long and 0.80 m wide for 2.10 m; arriving bent over', basis: 'derived' },
  steep: { id: 'steep', label: 'space-saving stair 63 degrees', width: 0.6, run: (h) => h / Math.tan((63 * Math.PI) / 180), arrive: BODY.squatting.v, page: 122, fig: '7', note: '0.60 m wide, 63 degrees; arriving squatting', basis: 'derived' },
  ladder: { id: 'ladder', label: 'loft ladder', width: 0.6, run: () => 1.0, arrive: BODY.kneeling.v, page: 122, fig: '6', note: 'opening 1.00 x 0.60 m for 2.20 to 2.80 m, pitch 45 to 75 degrees; arriving on the knees', basis: 'derived' },
};
export const LADDER_MAX = 3.0; // p. 122 f. 6: loft ladders are listed for clear heights of 2.20 to 3.00 m

export const cite = (x) => `Neufert p. ${x.page}${/text/.test(x.fig) ? '' : ` f. ${x.fig}`}`;

/** The easiest posture in which a person can use a cabinet of this height, and the head height it needs. A cabinet above 1.50 m is used standing (the top from a step, up to 2.00 m). */
export const postureFor = (cabinetHeight) => (cabinetHeight <= WORK.floor.top + 1e-6 ? WORK.floor : cabinetHeight <= WORK.kneel.top + 1e-6 ? WORK.kneel : WORK.stand);

/** Everything with its source, for the docs, the app and the tests. */
export const NEUFERT_TABLE = [
  ...[['body', BODY], ['store', STORE], ['bed', BED], ['window', LOFT_WINDOW], ['guard', GUARD], ['stair', STAIR]].flatMap(([g, o]) => Object.entries(o).map(([k, x]) => ({ id: `${g}.${k}`, value: x.v, what: x.what, page: x.page, fig: x.fig, basis: x.basis }))),
  ...Object.values(WORK).map((w) => ({ id: `work.${w.id}`, value: w.head, what: `head height ${w.label} at a cabinet up to ${w.top} m, ${w.depth} m of floor in front`, page: w.page, fig: w.fig, basis: w.basis })),
  ...Object.values(ACCESS).map((a) => ({ id: `access.${a.id}`, value: a.arrive, what: `${a.label}: ${a.note}`, page: a.page, fig: a.fig, basis: a.basis })),
];

/**
 * The rounded values of shared/knowledge.js NEUFERT (used by the Watcher and the furniture catalogue) next to the book. They stay as they are, because every earlier result was measured with them;
 * this table says what they correspond to and which way they differ.
 */
export const KNOWLEDGE_SOURCES = [
  { key: 'headSit', ours: 1.5, book: 1.375, page: 28, fig: '20', note: 'mattress at 0.50 m plus 0.875 m sitting up; ours is 0.125 m stricter' },
  { key: 'standing', ours: 1.8, book: 1.75, page: 28, fig: '10', note: 'standing; ours is 0.05 m stricter. Working at a cabinet while standing is drawn with 1.93 m (f. 16): the creative check uses that' },
  { key: 'circulation', ours: 0.9, book: 0.9, page: 148, fig: '1', note: 'corridor with little traffic, at least 0.90 m; a person in movement takes 0.875 m (p. 28 f. 9)' },
  { key: 'showerStanding', ours: 2.0, book: null, page: 161, fig: '2', note: 'the shower is drawn without a height: ours is a project value' },
  { key: 'basinStanding', ours: 1.9, book: 1.93, page: 28, fig: '16', note: 'working while standing; ours is 0.03 m lower' },
];

/** The rules as text for the prompt of the language model. Our own wording. */
export function neufertCreativeText() {
  return [
    'Dimensions to respect (after Neufert, Architects\' Data, 4th ed.):',
    `- Reaching a cabinet under the slope: up to ${WORK.floor.top} m high it is used sitting on the floor and needs ${WORK.floor.head} m clear height at the head; up to ${WORK.kneel.top} m kneeling, ${WORK.kneel.head} m; higher ones standing, ${WORK.stand.head} m. The head is ${WORK.floor.gap} m in front of the cabinet. Keep ${WORK.floor.depth} m of floor free in front (p. 28).`,
    `- Hanging clothes need ${STORE.hangingDepth.v} m depth and ${STORE.hangingHeight.v} m clear height over that whole depth; behind them, towards the eaves, a second low row may follow, ${STORE.doubleDepth.v} m deep in all (p. 159). No cabinet above ${STORE.reachTopStep.v} m.`,
    `- A bed in the eaves is ${BED.single.v} x ${BED.length.v} m; sitting up needs ${BODY.sittingMattress.v} m above the mattress, lying ${BODY.lying.v} m (p. 28, 158). A desk needs ${BODY.desk.v} m over its front edge (p. 28).`,
    `- In front of a dormer nothing higher than ${LOFT_WINDOW.sill.v} m (p. 102).`,
    `- Mezzanine: to crawl, ${BODY.crawling.v} m above the deck at its long edges; storage needs ${BODY.kneeling.v} m under the ridge, sleeping ${(BED.mattress.v + BODY.sittingMattress.v).toFixed(2)} m, working ${BODY.sittingChair.v} m over a strip 0.88 m wide (p. 28). A guard rail of ${GUARD.height.v} m (p. 122).`,
    `- Way up, outside the deck and touching its edge. Its length runs away from the deck, its width along the edge: stair (0.50 m wide, as long as the deck is high less one step, 2.00 m free above the deck on arrival), alternating (0.80 m wide, 0.90 x the height long, 1.38 m free), steep (0.60 m wide, 0.51 x the height long, 1.13 m free), ladder (0.60 m wide, 1.00 m long, 1.00 m free) (p. 121, 122).`,
  ].join('\n');
}
