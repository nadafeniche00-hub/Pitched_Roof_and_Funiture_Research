import { useRef, useState } from 'react';
import { ROOM_TYPES, typeOf } from '@shared/plans.js';

// A bubble diagram you draw: every bubble is a room, its size is the wanted area, and bubbles that touch want to share a wall.
export const BW = 640, BH = 330;
const COLOR = { bedroom: '#1f4e8c', child: '#2b63a8', living: '#7a2f6b', kitchen: '#8a6038', study: '#1f6b45', bath: '#1d5c70', wc: '#144a5c', storage: '#5a3d22' };
const SNAP = 14;

export const radiusOf = (area) => 20 + 11 * Math.sqrt(area);

/** Pairs of rooms whose bubbles touch. */
export function linksFrom(rooms, pos) {
  const out = [];
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const a = pos[rooms[i].id], b = pos[rooms[j].id];
    if (!a || !b) continue;
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= radiusOf(rooms[i].area) + radiusOf(rooms[j].area) + 3) out.push([rooms[i].id, rooms[j].id, 'near']);
  }
  return out;
}

/**
 * Positions where the bubbles of linked rooms touch and all others keep apart (here touching is what a link means), starting from where the bubbles were drawn
 * (at: {id: [x, y]} in any units, e.g. the pixels of a read diagram) or from a ring. -> { pos, kept, wanted }: kept = links whose bubbles touch at the end.
 */
export function touchingPositions(rooms, links, at = null) {
  const ids = rooms.map((r) => r.id), R = Object.fromEntries(rooms.map((r) => [r.id, radiusOf(r.area)]));
  let pos = ringPositions(rooms);
  if (at && ids.length > 1 && ids.every((id) => Array.isArray(at[id]))) {
    const xs = ids.map((id) => at[id][0]), ys = ids.map((id) => at[id][1]);
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(1, Math.max(...xs) - x0), h = Math.max(1, Math.max(...ys) - y0);
    const k = Math.min((BW - 160) / w, (BH - 120) / h);
    pos = Object.fromEntries(ids.map((id) => [id, [80 + (at[id][0] - x0) * k + (BW - 160 - w * k) / 2, 60 + (at[id][1] - y0) * k + (BH - 120 - h * k) / 2]]));
  }
  const key = (a, b) => [a, b].sort().join('|');
  const want = new Set(links.map(([a, b]) => key(a, b)));
  for (let it = 0; it < 800; it++) {
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = pos[ids[i]], b = pos[ids[j]], touch = R[ids[i]] + R[ids[j]];
      let dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
      if (d < 1e-3) { dx = 1; dy = 0.3; d = Math.hypot(dx, dy); }
      const goal = want.has(key(ids[i], ids[j])) ? (d > touch ? touch : d < touch - 8 ? touch - 8 : null) : (d < touch + 14 ? touch + 14 : null);
      if (goal === null) continue;
      const m = ((d - goal) / d) * 0.25;
      a[0] += dx * m; a[1] += dy * m; b[0] -= dx * m; b[1] -= dy * m;
    }
  }
  const box = ids.reduce((q, id) => [Math.min(q[0], pos[id][0] - R[id]), Math.min(q[1], pos[id][1] - R[id]), Math.max(q[2], pos[id][0] + R[id]), Math.max(q[3], pos[id][1] + R[id])], [Infinity, Infinity, -Infinity, -Infinity]);
  const sx = BW / 2 - (box[0] + box[2]) / 2, sy = BH / 2 - (box[1] + box[3]) / 2; // centre the group in the editor
  pos = Object.fromEntries(ids.map((id) => [id, [pos[id][0] + sx, pos[id][1] + sy]]));
  return { pos, kept: linksFrom(rooms, pos).filter(([a, b]) => want.has(key(a, b))).length, wanted: want.size };
}

/** Initial positions on a ring, bubbles of neighbours in the list touching. */
export function ringPositions(rooms) {
  const pos = {};
  rooms.forEach((r, i) => {
    const a = (i / Math.max(1, rooms.length)) * Math.PI * 2 - Math.PI / 2;
    pos[r.id] = [BW / 2 + Math.cos(a) * 130, BH / 2 + Math.sin(a) * 90];
  });
  return pos;
}

export default function BubbleEditor({ rooms, pos, setPos, setRooms, selected, setSelected }) {
  const svg = useRef(null);
  const drag = useRef(null);
  const [fresh, setFresh] = useState(null);
  const links = linksFrom(rooms, pos);

  const toSvg = (e) => {
    const p = svg.current.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(svg.current.getScreenCTM().inverse());
    return [q.x, q.y];
  };

  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const [x, y] = toSvg(e);
    const r = radiusOf(rooms.find((q) => q.id === d.id).area);
    let nx = Math.min(BW - r, Math.max(r, x - d.dx)), ny = Math.min(BH - r, Math.max(r, y - d.dy));
    for (const o of rooms) { // bubbles never overlap; close ones snap to touching
      if (o.id === d.id) continue;
      const p = pos[o.id], need = r + radiusOf(o.area), dist = Math.hypot(nx - p[0], ny - p[1]);
      if (dist < need + SNAP) { const k = need / Math.max(dist, 0.01); nx = p[0] + (nx - p[0]) * k; ny = p[1] + (ny - p[1]) * k; }
    }
    setPos((s) => ({ ...s, [d.id]: [nx, ny] }));
  };

  const down = (e, id) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = toSvg(e), p = pos[id];
    drag.current = { id, dx: x - p[0], dy: y - p[1] };
    setSelected(id);
  };

  const add = (type) => {
    const id = `${type.slice(0, 3)}${Date.now() % 10000}`;
    setRooms((rs) => (rs.length >= 8 ? rs : [...rs, { id, type, area: ROOM_TYPES[type].area }]));
    setPos((s) => ({ ...s, [id]: [60 + Math.random() * (BW - 120), 50 + Math.random() * (BH - 100)] }));
    setFresh(id); setSelected(id);
  };

  const sel = rooms.find((r) => r.id === selected);
  const setArea = (d) => sel && setRooms((rs) => rs.map((r) => (r.id === sel.id ? { ...r, area: Math.min(30, Math.max(2, r.area + d)) } : r)));
  const remove = () => { if (!sel) return; setRooms((rs) => rs.filter((r) => r.id !== sel.id)); setSelected(null); };

  return (
    <div className="bubbles">
      <div className="bub-palette" role="group" aria-label="Add a room">
        {Object.entries(ROOM_TYPES).map(([k, t]) => <button key={k} className="chip-add" style={{ '--c': COLOR[k] }} onClick={() => add(k)}>+ {t.label}</button>)}
      </div>
      <svg ref={svg} viewBox={`0 0 ${BW} ${BH}`} className="bub-svg" role="img" aria-label="Bubble diagram: drag rooms, bubbles that touch share a wall"
        onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerDown={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
        <defs><pattern id="bubgrid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#14161c" opacity="0.18" /></pattern></defs>
        <rect width={BW} height={BH} fill="url(#bubgrid)" />
        {links.map(([a, b]) => <line key={a + b} className="bub-link" x1={pos[a][0]} y1={pos[a][1]} x2={pos[b][0]} y2={pos[b][1]} />)}
        {rooms.map((r) => {
          const p = pos[r.id];
          if (!p) return null;
          const R = radiusOf(r.area);
          return (
            <g key={r.id} className={`bub ${fresh === r.id ? 'pop' : ''} ${selected === r.id ? 'on' : ''}`} style={{ transform: `translate(${p[0]}px, ${p[1]}px)` }}
              onPointerDown={(e) => down(e, r.id)} onAnimationEnd={() => setFresh(null)}>
              <circle r={R} fill={COLOR[r.type] || '#333'} />
              <text y="-3" textAnchor="middle" className="bub-t">{typeOf(r.type).label}</text>
              <text y="14" textAnchor="middle" className="bub-s">{r.area.toFixed(1)} m²</text>
            </g>
          );
        })}
        {!rooms.length && <text x={BW / 2} y={BH / 2} textAnchor="middle" className="bub-empty">Add rooms above, drag them together</text>}
      </svg>
      <div className="bub-bar">
        {sel ? (
          <>
            <b>{typeOf(sel.type).label}</b>
            <button className="mini" onClick={() => setArea(-1)} aria-label="Smaller">−</button>
            <span>{sel.area.toFixed(1)} m²</span>
            <button className="mini" onClick={() => setArea(1)} aria-label="Bigger">+</button>
            <button className="mini ghost" onClick={remove}>remove</button>
          </>
        ) : <span className="hint">Click a bubble to resize it. Bubbles that touch want to share a wall.</span>}
      </div>
    </div>
  );
}
