// Creative pitched-roof furniture & storage engine for pitchWise.
// Measures real dead-zone eave volumes, sloped-wardrobe runs, under-stair cavities, dormer nooks,
// and ridge mezzanines on THIS roof and THIS plan so Qwen LLM proposes concrete, measured creative solutions.
// Pure functions of plain data (browser, Node, tests).
import { sanitizeRoom, roofHeight, dormerRect, stairRect, itemRects } from './engine.js';
import { CATALOG } from './catalog.js';
import { freeRects } from './doors.js';
import { withOutline } from './outlineFit.js';
import { typeOf } from './plans.js';
import { creativeSpace, mezzanineOptions } from './roofOptions.js';
import { inside, solveCreative } from './creativeNeufert.js';
import { ACCESS, BODY, GUARD, cite } from './neufert.js';

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

const STORES = new Set(['wardrobe', 'chest', 'shelf']); // what built-in storage can take the place of

/** Distance (m) from the eave wall to where the pitched roof reaches `targetH` metres. */
export function eaveZoneDepth(room, targetH = 1.8) {
  if (room.kneeWall >= targetH) return 0;
  const tan = Math.tan((room.pitch * Math.PI) / 180);
  if (tan < 1e-4) return room.width / 2;
  return Math.min(room.width / 2, (targetH - room.kneeWall) / tan);
}

/**
 * Eaves storage and a mezzanine that a person can really use in THIS plan, with Neufert dimensions (page and figure with each): the solver behind the training data.
 * Units end at the partitions, every unit has free floor in front of it in its own room, and the way up to the mezzanine stands in one room.
 * With `items`, the furniture of the plan: no unit stands where a bed, a desk or a fixture is, or in front of one, or where a door opens. A built-in may replace a wardrobe, a chest or a shelf, and says
 * so (`replaces`). The way up stands clear of every piece.
 * On an outline that is not a rectangle the units stand only where its eaves wall is, and the deck only where there is floor below (shared/outline.js).
 */
export function neufertSpace(roomIn, plan = null, { boundary = null, items = [], loft = { use: 'sleep', area: 8 } } = {}) {
  const room = sanitizeRoom(withOutline(roomIn, boundary)), W = room.width, box = inside(room), rooms = plan?.rooms?.length ? plan.rooms : null;
  const holds = (r, q, t = 0.02) => q[0] >= r.rect[0] - t && q[1] >= r.rect[1] - t && q[2] <= r.rect[2] + t && q[3] <= r.rect[3] + t;
  const roomOf = (q) => (rooms ? rooms.find((r) => holds(r, q)) || null : { id: 'attic', type: 'attic' });
  const walls = rooms ? rooms.flatMap((r) => [r.rect[0] < 0.25 ? 'left' : null, r.rect[2] > W - 0.25 ? 'right' : null].filter(Boolean).flatMap((side) => [r.rect[1], r.rect[3]].filter((y) => y > 0.4 && y < room.depth - 0.4).map((y) => ({ side, y })))) : [];
  const wayRect = (m) => { const a = m.access; return a.y1 <= m.y0 + 0.06 ? [a.x0, a.y0 - 0.65, a.x1, a.y1] : [a.x0, a.y0, a.x1, a.y1 + 0.65]; }; // with the floor before the first step
  const strip = 0.71, deep = 0.9, meet = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0.02 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.02;
  const pieces = (items || []).filter((it) => it.placed && CATALOG[it.type]).map((it) => ({ type: it.type, rect: itemRects(CATALOG[it.type], it).body })), swings = plan ? freeRects(plan) : [];
  const zone = (side, d) => (side === 'left' ? [box.x0, 0, box.x0 + d, room.depth] : [box.x1 - d, 0, box.x1, room.depth]);
  const blocked = ['left', 'right'].flatMap((side) => [
    ...pieces.filter((p) => !STORES.has(p.type) && meet(p.rect, zone(side, 0.6 + strip))).map((p) => ({ side, y0: p.rect[1], y1: p.rect[3] })),
    ...swings.filter((r) => meet(r, zone(side, deep))).map((r) => ({ side, y0: r[1], y1: r[3] })),
  ]);
  const clear = (m) => { const w = wayRect(m); return !!roomOf(w) && ![...pieces.map((p) => p.rect), ...swings].some((r) => meet(r, w)); };
  const { proposal, check } = solveCreative(room, { storage_m3: 99, hang_m: 0, bed: false, desk: false, loft }, { full: true, walls, blocked, accept: rooms ? clear : null });
  const storage = check.storage.map((s, i) => {
    const rect = s.side === 'left' ? [box.x0, s.y0, box.x0 + s.depth + strip, s.y1] : [box.x1 - s.depth - strip, s.y0, box.x1, s.y1], r = roomOf(rect);
    const replaces = [...new Set(pieces.filter((p) => STORES.has(p.type) && meet(p.rect, rect)).map((p) => p.type))];
    return r && { ...s, replaces, room: r.id, roomLabel: typeOf(r.type)?.label || r.type, cites: [...new Set(check.checks.filter((c) => c.item === `storage ${i + 1}` && c.cite.startsWith('Neufert')).map((c) => c.cite))] };
  }).filter(Boolean);
  const m = check.mezzanine, at = m ? roomOf(wayRect(m)) : null, A = m ? ACCESS[m.access.type] : null;
  return {
    storage, storageM3: r1(storage.reduce((a, s) => a + s.m3, 0)), storageM2: r1(storage.reduce((a, s) => a + s.m2, 0)),
    mezzanine: m && { ...m, room: at?.id, roomLabel: typeOf(at?.type)?.label || at?.type, wayLabel: A.label, wayRun: r2(m.access.y1 - m.access.y0), wayWide: r2(m.access.x1 - m.access.x0), cites: [cite(BODY.crawling), cite(A), cite(GUARD.height)] },
    mezzM2: m ? r1(m.m2) : 0, proposal,
  };
}

/**
 * Compute measured, room-by-room creative furniture & storage solutions for a pitched-roof layout.
 * Every number (m, m2, m3, angle) comes directly from the roof and plan geometry.
 */
export function findCreativeSolutions(roomIn, plan = null, items = [], { boundary = null } = {}) {
  const room = sanitizeRoom(withOutline(roomIn, boundary));
  const W = room.width, D = room.depth;
  const cr = creativeSpace(room);
  const mezAll = mezzanineOptions(room).filter((m) => m.ok).sort((a, b) => b.area - a.area);
  const bestMez = mezAll[0] || null;
  const neufert = neufertSpace(room, plan, { boundary, items });
  const eave18 = eaveZoneDepth(room, 1.8);
  const eave15 = eaveZoneDepth(room, 1.5);
  const dormers = (room.dormers || []).map((d) => ({ def: d, rect: dormerRect(room, d) }));
  const sr = stairRect(room);

  const solutions = [];
  let customStorageM3 = 0;
  let customStorageM2 = 0;

  const rooms = plan?.rooms?.length ? plan.rooms : [{ id: 'attic', type: 'living', rect: [0, 0, W, D] }];

  // 1. Room-by-room eaves & slope solutions
  for (const r of rooms) {
    if (r.type === 'hall') continue;
    const [x0, y0, x1, y1] = r.rect;
    const runY = Math.max(0, y1 - y0 - 0.5); // leave 0.5 m clear for corner/wall thickness
    const touchesLeftEave = x0 < 0.25 && eave18 > 0.35;
    const touchesRightEave = x1 > W - 0.25 && eave18 > 0.35;
    const eaveSides = (touchesLeftEave ? 1 : 0) + (touchesRightEave ? 1 : 0);
    const label = typeOf(r.type)?.label || r.type;

    // what is free in this room, next to the furniture that is drawn (neufertSpace); for a polygon outline the whole run along the eaves
    const units = neufert ? neufert.storage.filter((u) => u.room === r.id) : null;
    if (eaveSides > 0 && runY >= 1.2 && (!units || units.length)) {
      const depth = Math.min(0.85, Math.max(0.45, r2(Math.min(eave15 || eave18, 0.85))));
      const hFront = Math.min(2.0, roofHeight(room, depth, (y0 + y1) / 2));
      const avgH = (room.kneeWall + hFront) / 2;
      const sum = (k) => units.reduce((s, u) => s + k(u), 0);
      const run = units ? r1(sum((u) => u.y1 - u.y0)) : r1(runY * eaveSides);
      const area = units ? r1(sum((u) => u.m2)) : r1(runY * depth * eaveSides);
      const vol = units ? r1(sum((u) => u.m3)) : r1(area * avgH);
      const deepest = units?.length ? Math.max(...units.map((u) => u.depth)) : depth;
      customStorageM2 += area;
      customStorageM3 += vol;

      if (r.type === 'bedroom' || r.type === 'child') {
        solutions.push({
          id: `${r.id}-eaves-wardrobe`,
          room: r.id,
          roomLabel: label,
          category: 'storage',
          title: `Sloped built-in eaves wardrobe & pull-out drawers (${room.pitch}° bevel)`,
          why: `Turns the ${r1(eave18)} m low-headroom strip under the ${room.kneeWall} m knee wall into custom stepped cabinetry, freeing full-height central floor space.`,
          measured: `${run} m run × ${deepest} m deep (${area} m² footprint, ${vol} m³ storage)`,
          gainM2: area,
          gainM3: vol,
        });
        if (room.kneeWall <= 1.1) {
          solutions.push({
            id: `${r.id}-platform-bed`,
            room: r.id,
            roomLabel: label,
            category: 'furniture',
            title: 'Low platform bed with under-bed storage drawers + knee-wall headboard niche',
            why: `A 0.35 m low platform bed preserves sitting-up headroom under the ${room.pitch}° roof while adding ~0.7 m³ of hidden drawer storage.`,
            measured: `Headboard shelf ${depth} m deep along eave + ~0.7 m³ under-bed drawers`,
            gainM2: 0,
            gainM3: 0.7,
          });
          customStorageM3 += 0.7;
        }
      } else if (r.type === 'study') {
        solutions.push({
          id: `${r.id}-slope-desk`,
          room: r.id,
          roomLabel: label,
          category: 'furniture',
          title: 'Built-in under-slope desk run + recessed low-eave credenza',
          why: `Seated work only needs 1.3 m headroom; placing a custom continuous desk along the eave reclaims the low slope and adds ${vol} m³ of lower filing storage.`,
          measured: `${run} m desk/credenza run × ${deepest} m deep (${vol} m³ storage)`,
          gainM2: area,
          gainM3: vol,
        });
      } else if (r.type === 'living') {
        solutions.push({
          id: `${r.id}-media-bench`,
          room: r.id,
          roomLabel: label,
          category: 'furniture',
          title: 'Built-in knee-wall bookcase, media lowboard & bench storage',
          why: `Replaces bulky tall shelving that clips the ${room.pitch}° slope with continuous custom cabinetry under the ${room.kneeWall} m knee wall.`,
          measured: `${run} m lowboard/bench × ${deepest} m deep (${vol} m³ storage)`,
          gainM2: area,
          gainM3: vol,
        });
      } else if (r.type === 'bath' || r.type === 'wc') {
        solutions.push({
          id: `${r.id}-bath-niche`,
          room: r.id,
          roomLabel: label,
          category: 'storage',
          title: 'Recessed knee-wall vanity & concealed cistern / linen cabinet',
          why: `Uses the low eave wall behind the WC or bathtub for a flush concealed cistern and ${vol} m³ of towel/laundry storage while keeping standing shower clearance under the ridge.`,
          measured: `${run} m built-in knee-wall cabinet (${vol} m³)`,
          gainM2: area,
          gainM3: vol,
        });
      } else if (r.type === 'kitchen') {
        solutions.push({
          id: `${r.id}-eave-counter`,
          room: r.id,
          roomLabel: label,
          category: 'furniture',
          title: 'Deep under-eave base cabinets & pull-out pantry drawers (no upper wall units)',
          why: `Avoids head-clash with sloped rafters by using 0.75 m deep base drawers under the knee wall and keeping tall fridge/oven units against the ridge partition.`,
          measured: `${run} m base-cabinet run (${vol} m³)`,
          gainM2: area,
          gainM3: vol,
        });
      }
    }

    // 2. Dormer nook solution if this room overlaps a dormer
    const hitDormer = dormers.find(({ rect: dr }) => dr[0] < x1 - 0.1 && dr[2] > x0 + 0.1 && dr[1] < y1 - 0.1 && dr[3] > y0 + 0.1);
    // the seat needs the bay free: a bed or a desk there rules it out, and built-in storage already counted there is not counted twice
    const bayBox = hitDormer?.rect, across = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0.05 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.05;
    const taken = bayBox && (items || []).some((it) => it.placed && CATALOG[it.type] && !STORES.has(it.type) && across(itemRects(CATALOG[it.type], it).body, bayBox));
    const counted = bayBox && (units || []).some((u) => u.side === hitDormer.def.side && Math.min(u.y1, bayBox[3]) - Math.max(u.y0, bayBox[1]) > 0.05);
    if (hitDormer && !taken) {
      const dw = r1(hitDormer.rect[3] - hitDormer.rect[1]);
      const dd = r1(hitDormer.rect[2] - hitDormer.rect[0]);
      const benchVol = counted ? 0 : r1(dw * 0.5 * 0.45);
      customStorageM3 += benchVol;
      solutions.push({
        id: `${r.id}-dormer-nook`,
        room: r.id,
        roomLabel: label,
        category: 'nook',
        title: r.type === 'bath'
          ? `Full-height dormer shower / basin alcove (${hitDormer.def.height || 2.3} m clear)`
          : `Built-in dormer window seat / study alcove with lift-up chest`,
        why: `Capitalizes on the ${dw} m wide dormer's extra daylight and ${hitDormer.def.height || 2.3} m clear height.`,
        measured: `${dw} × ${dd} m dormer bay${benchVol ? ` (+${benchVol} m³ bench chest)` : ' (instead of the eaves storage there)'}`,
        gainM2: r1(dw * dd),
        gainM3: benchVol,
      });
    }
  }

  // 3. Under-stair storage cupboard (nearly always wasted volume in attics!)
  if (sr) {
    const sw = r1(sr[2] - sr[0]), sd = r1(sr[3] - sr[1]);
    const stairVol = r1(sw * sd * 0.95); // triangular cavity under rising flight
    if (!neufert) customStorageM3 += stairVol;
    solutions.push({
      id: 'hall-under-stair',
      room: 'hall',
      roomLabel: 'Stair hall',
      category: 'storage',
      title: 'Coat closet under the stair, in the storey below',
      why: 'The flight that comes up here leaves a triangular cavity in the storey below: room for coats, shoes or a vacuum cleaner. It does not count as storage under the roof.',
      measured: `${sw} × ${sd} m stair footprint (~${stairVol} m³ enclosed storage)`,
      gainM2: r1(sw * sd * 0.6),
      gainM3: stairVol,
    });
  }

  // 4. Ridge mezzanine / sleeping or storage loft
  const deck = neufert?.mezzanine;
  if (deck) {
    solutions.push({
      id: 'ridge-mezzanine', room: deck.room, roomLabel: 'Under ridge', category: 'mezzanine',
      title: `Ridge mezzanine for ${{ sleep: 'sleeping', work: 'working', storage: 'storage' }[deck.use]} (${neufert.mezzM2} m²)`,
      why: 'A deck under the ridge with a way up, a guard rail and the headroom its use needs.',
      measured: `${neufert.mezzM2} m² deck at ${r2(deck.deckHeight)} m height, ${r2(deck.ridgeFree)} m free under the ridge, way up: ${deck.wayLabel} in ${deck.roomLabel}`,
      gainM2: neufert.mezzM2, gainM3: 0,
    });
  } else if (bestMez && !neufert) {
    solutions.push({
      id: 'ridge-mezzanine',
      room: 'attic',
      roomLabel: 'Under ridge',
      category: 'mezzanine',
      title: `Ridge mezzanine sleeping/storage loft (${bestMez.area} m²)`,
      why: `The ${room.pitch}° roof with ${room.maxHeight} m ceiling leaves ${bestMez.m.freeAbove} m clear above a ${bestMez.m.deckHeight} m deck — ideal for a loft bed, reading gallery, or overhead luggage deck.`,
      measured: `${bestMez.area} m² deck at ${bestMez.m.deckHeight} m height (${bestMez.m.freeAbove} m free above)`,
      gainM2: bestMez.area,
      gainM3: r1(bestMez.area * bestMez.m.freeAbove * 0.6),
    });
  }

  // 5. Pocket / sliding door recommendation when rooms are compact or irregular
  const compactCount = rooms.filter((r) => r.type !== 'hall' && (r.counted || 0) < 9).length;
  if (compactCount > 0 || room.outline) {
    solutions.push({
      id: 'pocket-doors',
      room: 'hall',
      roomLabel: 'Circulation',
      category: 'furniture',
      title: 'Pocket sliding doors for compact rooms (reclaims ~0.7 m² swing area each)',
      why: 'Eliminating inward door swings frees wall space for built-in wardrobes, desks, or bathroom fixtures in compact or irregular-boundary rooms.',
      measured: `${Math.max(1, compactCount)} compact room(s) · ~${r1(Math.max(1, compactCount) * 0.7)} m² swing area freed`,
      gainM2: r1(Math.max(1, compactCount) * 0.7),
      gainM3: 0,
    });
  }

  if (room.outline && neufert) return { storage: [], storageM2: neufert.storageM2, storageM3: neufert.storageM3, customStorageM2: r1(customStorageM2), customStorageM3: r1(customStorageM3), neufert, mezzanine: null, mezzM2: 0, feasibleMezzanineOptions: 0, solutions }; // the rest below is measured on the full rectangle
  return {
    storage: cr.storage,
    storageM2: cr.storageM2,
    storageM3: cr.storageM3,
    customStorageM2: r1(neufert ? customStorageM2 : Math.max(cr.storageM2, customStorageM2)),
    customStorageM3: r1(neufert ? customStorageM3 : Math.max(cr.storageM3, customStorageM3)),
    neufert,
    mezzanine: bestMez ? bestMez.m : null,
    mezzM2: bestMez ? bestMez.area : 0,
    feasibleMezzanineOptions: mezAll.length,
    solutions,
  };
}
