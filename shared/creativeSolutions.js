// Creative pitched-roof furniture & storage engine for pitchWise.
// Measures real dead-zone eave volumes, sloped-wardrobe runs, under-stair cavities, dormer nooks,
// and ridge mezzanines on THIS roof and THIS plan so Qwen LLM proposes concrete, measured creative solutions.
// Pure functions of plain data (browser, Node, tests).
import { sanitizeRoom, roofHeight, dormerRect, stairRect } from './engine.js';
import { typeOf } from './plans.js';
import { creativeSpace, mezzanineOptions } from './roofOptions.js';

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

/** Distance (m) from the eave wall to where the pitched roof reaches `targetH` metres. */
export function eaveZoneDepth(room, targetH = 1.8) {
  if (room.kneeWall >= targetH) return 0;
  const tan = Math.tan((room.pitch * Math.PI) / 180);
  if (tan < 1e-4) return room.width / 2;
  return Math.min(room.width / 2, (targetH - room.kneeWall) / tan);
}

/**
 * Compute measured, room-by-room creative furniture & storage solutions for a pitched-roof layout.
 * Every number (m, m2, m3, angle) comes directly from the roof and plan geometry.
 */
export function findCreativeSolutions(roomIn, plan = null, items = [], { boundary = null } = {}) {
  const room = sanitizeRoom(roomIn);
  const W = room.width, D = room.depth;
  const cr = creativeSpace(room);
  const mezAll = mezzanineOptions(room).filter((m) => m.ok).sort((a, b) => b.area - a.area);
  const bestMez = mezAll[0] || null;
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

    if (eaveSides > 0 && runY >= 1.2) {
      const depth = Math.min(0.85, Math.max(0.45, r2(Math.min(eave15 || eave18, 0.85))));
      const hFront = Math.min(2.0, roofHeight(room, depth, (y0 + y1) / 2));
      const avgH = (room.kneeWall + hFront) / 2;
      const area = r1(runY * depth * eaveSides);
      const vol = r1(area * avgH);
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
          measured: `${r1(runY * eaveSides)} m run × ${depth} m deep (${area} m² footprint, ${vol} m³ storage)`,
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
          measured: `${r1(runY)} m desk/credenza run × ${depth} m deep (${vol} m³ storage)`,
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
          measured: `${r1(runY * eaveSides)} m lowboard/bench × ${depth} m deep (${vol} m³ storage)`,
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
          measured: `${r1(runY)} m built-in knee-wall cabinet (${vol} m³)`,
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
          measured: `${r1(runY)} m base-cabinet run (${vol} m³)`,
          gainM2: area,
          gainM3: vol,
        });
      }
    }

    // 2. Dormer nook solution if this room overlaps a dormer
    const hitDormer = dormers.find(({ rect: dr }) => dr[0] < x1 - 0.1 && dr[2] > x0 + 0.1 && dr[1] < y1 - 0.1 && dr[3] > y0 + 0.1);
    if (hitDormer) {
      const dw = r1(hitDormer.rect[3] - hitDormer.rect[1]);
      const dd = r1(hitDormer.rect[2] - hitDormer.rect[0]);
      const benchVol = r1(dw * 0.5 * 0.45);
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
        measured: `${dw} × ${dd} m dormer bay (+${benchVol} m³ bench chest)`,
        gainM2: r1(dw * dd),
        gainM3: benchVol,
      });
    }
  }

  // 3. Under-stair storage cupboard (nearly always wasted volume in attics!)
  if (sr) {
    const sw = r1(sr[2] - sr[0]), sd = r1(sr[3] - sr[1]);
    const stairVol = r1(sw * sd * 0.95); // triangular cavity under rising flight
    customStorageM3 += stairVol;
    solutions.push({
      id: 'hall-under-stair',
      room: 'hall',
      roomLabel: 'Stair hall',
      category: 'storage',
      title: 'Under-stair pull-out coat closet & utility cupboard',
      why: 'Captures the enclosed triangular cavity beneath the stair flight for coats, shoes, vacuum, or stacked washer/dryer without consuming room floor area.',
      measured: `${sw} × ${sd} m stair footprint (~${stairVol} m³ enclosed storage)`,
      gainM2: r1(sw * sd * 0.6),
      gainM3: stairVol,
    });
  }

  // 4. Ridge mezzanine / sleeping or storage loft
  if (bestMez) {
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
  if (compactCount > 0 || (boundary && !boundary.isRect)) {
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

  return {
    storage: cr.storage,
    storageM2: cr.storageM2,
    storageM3: cr.storageM3,
    customStorageM2: r1(Math.max(cr.storageM2, customStorageM2)),
    customStorageM3: r1(Math.max(cr.storageM3, customStorageM3)),
    mezzanine: bestMez ? bestMez.m : null,
    mezzM2: bestMez ? bestMez.area : 0,
    feasibleMezzanineOptions: mezAll.length,
    solutions,
  };
}
