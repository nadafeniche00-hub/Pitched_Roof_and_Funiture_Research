// Attic zoning and mezzanine screening for a SYMMETRICAL gable roof.
// All inputs are interior clear dimensions in metres (to the finished surfaces).
// A geometric pre-check only: not a code compliance, structural or fire check.
(() => {
  const LIMITS = {
    tall: 2.2, ignore: 1.5, share: 0.5, // BauO NRW §46 reading, verify against the current text
    storagePeak: 1.0, loftPeak: 1.5,    // design assumptions, not legal values
  };
  const EPS = 1e-9;

  const rise = (p) => Math.tan((p.pitch * Math.PI) / 180);
  const ridge = (p) => p.knee + (p.width / 2) * rise(p);

  // Floor width (across the span) where the roof is at least h above the floor.
  const widthAt = (p, h) =>
    h <= p.knee + EPS ? p.width : Math.max(0, p.width - (2 * (h - p.knee)) / rise(p));

  // Headroom bands, as total width across both slopes.
  function bands(p) {
    const edges = [0, 1.0, 1.5, 2.0, Infinity];
    return edges.slice(0, -1).map((from, i) => {
      const to = edges[i + 1];
      const w = widthAt(p, from) - (to === Infinity ? 0 : widthAt(p, to));
      return { from, to, width: w, area: w * p.length };
    });
  }

  // "At least 2.20 m over half the area, ignoring parts up to 1.50 m."
  function heightTest(tallArea, countedArea) {
    const share = countedArea > EPS ? tallArea / countedArea : 0;
    return { share, pass: share >= LIMITS.share - EPS };
  }

  // The mezzanine spans `cover` (0..1) of the room length.
  // `under` is the clear height below it, `slab` its total build-up.
  function mezzanine(p) {
    const floor = p.under + p.slab;
    const peak = ridge(p) - floor;
    const len = p.length * p.cover;

    // Lower level: the open part follows the roof, the covered part is capped at `under`.
    const lowerArea = (h, strict) => {
      const covered = (strict ? p.under > h : p.under >= h - EPS) ? widthAt(p, h) : 0;
      return widthAt(p, h) * (p.length - len) + covered * len;
    };
    const lower = heightTest(lowerArea(LIMITS.tall, false), lowerArea(LIMITS.ignore, true));

    // Upper level, measured from its own finished floor.
    const upperWidth = (h) => widthAt(p, floor + h);
    const upper = heightTest(upperWidth(LIMITS.tall), upperWidth(LIMITS.ignore));

    let option = 'none';
    if (len > 0 && peak >= LIMITS.storagePeak) option = 'storage';
    if (len > 0 && peak >= LIMITS.loftPeak) option = 'loft';
    if (len > 0 && lower.pass && upper.pass) option = 'gallery';

    return {
      option, floor, peak, lower, upper,
      deckWidth: upperWidth(LIMITS.storagePeak), // deck ends where headroom drops below 1.0 m
      deckLength: len,
    };
  }

  const OPTIONS = {
    none: 'No mezzanine',
    storage: 'Storage deck',
    loft: 'Sleeping loft (needs approval)',
    gallery: 'Work gallery (passes the height pre-check, needs approval)',
  };

  // Starter ideas per headroom band, in the order of bands().
  const IDEAS = [
    ['Knee-wall drawers', 'Hidden services', 'Rolling boxes'],
    ['Low shelving', 'Window seat', "Children's den"],
    ['Bed head', 'Desk (check standing room)', 'Reading corner', 'Bath under the slope'],
    ['Walking route', 'Shower', 'Wardrobe', 'Standing work area'],
  ];

  globalThis.Attic = { LIMITS, OPTIONS, IDEAS, ridge, widthAt, bands, mezzanine };
})();
