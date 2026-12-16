// The three drawings of the pitchWise screen, all plain SVG: the floor plan, the 3D view (turn it by dragging) and the exploded axonometric.
import { useMemo, useRef } from 'react';
import { stairRect, dormerRect, roofHeight, wallOpening } from '@shared/engine.js';
import { typeOf } from '@shared/plans.js';
import { doorSwing } from '@shared/doors.js';
import { WALLS } from '@shared/knowledge.js';
import { clipPolygonToRect } from '@shared/boundary.js';
import { modelLayers, projector, drawn, partitions, furnitureBoxes, CUT } from '../lib/simpleModel.js';

export const ROOM_COLORS = { hall: '#8d8f96', bedroom: '#1f4e8c', child: '#2b63a8', living: '#7a2f6b', kitchen: '#8a6038', study: '#1f6b45', bath: '#1d5c70', wc: '#144a5c', storage: '#5a3d22' };

const NEW_WINDOW = '#d9822b'; // a window the plan asks for, it is not there yet

/** Where the name of a room goes: its middle, in an L-shaped room the middle of its largest rectangle, at an angled wall the middle of the floor that is left. */
function labelAt(r, boundary) {
  const [x0, y0, x1, y1] = r.main || r.rect, p = boundary && !r.main ? clipPolygonToRect(boundary.points, r.rect) : [];
  if (p.length < 3) return [(x0 + x1) / 2, (y0 + y1) / 2];
  let a = 0, x = 0, y = 0;
  p.forEach((q, i) => { const n = p[(i + 1) % p.length], c = q[0] * n[1] - n[0] * q[1]; a += c; x += (q[0] + n[0]) * c; y += (q[1] + n[1]) * c; });
  return Math.abs(a) < 1e-6 ? [(x0 + x1) / 2, (y0 + y1) / 2] : [x / (3 * a), y / (3 * a)];
}

export function FloorPlan({ room, plan, items, bad, boundary = null, showGrid = true }) {
  const W = room.width, D = room.depth, sr = stairRect(room), T = WALLS.inner, O = WALLS.outer;
  const gx = showGrid ? Array.from({ length: Math.floor(W / 0.5) + 1 }, (_, i) => +(i * 0.5).toFixed(2)) : [];
  const gy = showGrid ? Array.from({ length: Math.floor(D / 0.5) + 1 }, (_, i) => +(i * 0.5).toFixed(2)) : [];
  const hasCustom = Array.isArray(boundary?.points) && boundary.points.length >= 3 && !boundary.isRect;
  const bPts = hasCustom ? boundary.points.map((p) => `${p.x},${p.y}`).join(' ') : null;
  const clipId = 'pw-bound-clip';
  return (
    <svg className="pw-svg" viewBox={`-0.55 -0.55 ${W + 1.1} ${D + 1.1}`} role="img" aria-label="Floor plan to scale">
      {hasCustom && (
        <defs>
          <clipPath id={clipId}>
            <polygon points={bPts} />
          </clipPath>
        </defs>
      )}
      <rect width={W} height={D} fill={hasCustom ? '#eef0f4' : '#fff'} />
      {hasCustom && <polygon points={bPts} fill="#fff" />}
      {showGrid && (
        <g pointerEvents="none">
          {gx.map((x) => { const maj = Math.abs(x - Math.round(x)) < 1e-6; return <line key={`gx${x}`} x1={x} y1={0} x2={x} y2={D} stroke={maj ? '#d6dbe3' : '#edf0f4'} strokeWidth={maj ? 0.022 : 0.012} />; })}
          {gy.map((y) => { const maj = Math.abs(y - Math.round(y)) < 1e-6; return <line key={`gy${y}`} x1={0} y1={y} x2={W} y2={y} stroke={maj ? '#d6dbe3' : '#edf0f4'} strokeWidth={maj ? 0.022 : 0.012} />; })}
        </g>
      )}
      <g clipPath={hasCustom ? `url(#${clipId})` : undefined}>
        {plan?.rooms.map((r) => <rect key={r.id} x={r.rect[0]} y={r.rect[1]} width={r.rect[2] - r.rect[0]} height={r.rect[3] - r.rect[1]} fill={ROOM_COLORS[r.type] || '#888'} opacity="0.14" />)}
      </g>
      {furnitureBoxes(items).map((f) => <rect key={f.id} x={f.rect[0]} y={f.rect[1]} width={f.rect[2] - f.rect[0]} height={f.rect[3] - f.rect[1]} fill={f.def.color} opacity="0.8" stroke={bad.has(f.id) ? '#e8452c' : '#14161c'} strokeWidth={bad.has(f.id) ? 0.09 : 0.025}><title>{`${f.def.label}${bad.has(f.id) ? ': does not pass fit or boundary check' : ''}`}</title></rect>)}
      {room.dormers.map((d, i) => { const r = dormerRect(room, d); return <rect key={i} x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} fill="none" stroke="#14161c" strokeWidth="0.03" strokeDasharray="0.14 0.1" />; })}
      {sr && <g><rect x={sr[0]} y={sr[1]} width={sr[2] - sr[0]} height={sr[3] - sr[1]} fill="none" stroke="#e8452c" strokeWidth="0.05" /><text x={(sr[0] + sr[2]) / 2} y={(sr[1] + sr[3]) / 2} textAnchor="middle" className="pw-lbl">stair</text></g>}
      <g clipPath={hasCustom ? `url(#${clipId})` : undefined}>{partitions(room, plan, boundary).map((s, i) => <line key={i} x1={s.vertical ? s.at : s.from} y1={s.vertical ? s.from : s.at} x2={s.vertical ? s.at : s.to} y2={s.vertical ? s.to : s.at} stroke="#14161c" strokeWidth={T} strokeLinecap="square" />)}</g>
      {plan?.doors?.length > 0 && (() => {
        const rects = Object.fromEntries((plan.rooms || []).map((r) => [r.id, r.rect]));
        return plan.doors.filter((d) => rects[d.a] && rects[d.b]).map((d, i) => {
          const sw = doorSwing(d, rects);
          const w = sw.w;
          const [cx, cy] = d.mid;
          // Hinge point, closed-end point (on wall), and open-leaf tip (90° into room b)
          const hx = d.vertical ? cx : (sw.hinge === 0 ? cx - w / 2 : cx + w / 2);
          const hy = d.vertical ? (sw.hinge === 0 ? cy - w / 2 : cy + w / 2) : cy;
          const closedX = d.vertical ? cx : (sw.hinge === 0 ? cx + w / 2 : cx - w / 2);
          const closedY = d.vertical ? (sw.hinge === 0 ? cy + w / 2 : cy - w / 2) : cy;
          const openX = d.vertical ? (sw.rect[0] < cx - 0.01 ? cx - w : cx + w) : hx;
          const openY = d.vertical ? hy : (sw.rect[1] < cy - 0.01 ? cy - w : cy + w);
          const cross = (closedX - hx) * (openY - hy) - (closedY - hy) * (openX - hx);
          const sweep = cross > 0 ? 1 : 0;
          return (
            <g key={`door${i}`} pointerEvents="none">
              <line x1={hx} y1={hy} x2={openX} y2={openY} stroke="#14161c" strokeWidth="0.045" />
              <path d={`M ${closedX} ${closedY} A ${w} ${w} 0 0 ${sweep} ${openX} ${openY}`} fill="none" stroke="#64748b" strokeWidth="0.025" strokeDasharray="0.09 0.06" />
            </g>
          );
        });
      })()}
      {hasCustom ? (
        <g>
          {/* Thick exterior wall clipped strictly inside the sketched boundary polygon (36.5 cm inward wall thickness) */}
          <polygon points={bPts} fill="none" stroke="#14161c" strokeWidth={O * 2} strokeLinejoin="miter" clipPath={`url(#${clipId})`} />
          <polygon points={bPts} fill="none" stroke="#14161c" strokeWidth="0.04" strokeLinejoin="miter" />
        </g>
      ) : (
        <rect x={O / 2} y={O / 2} width={W - O} height={D - O} fill="none" stroke="#14161c" strokeWidth={O} />
      )}
      {hasCustom && room.outline && room.windows.map((w, i) => { const q = wallOpening(room, w), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], a = mid(q[0], q[3]), b = mid(q[1], q[2]); return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={w.new ? NEW_WINDOW : '#7fc4e8'} strokeWidth={O * 0.6}><title>{w.new ? 'New window: this plan needs it' : 'Window'}</title></line>; })}
      {!hasCustom && room.windows.map((w, i) => { const horiz = w.wall === 'N' || w.wall === 'S', c = w.wall === 'N' || w.wall === 'W' ? O / 2 : (horiz ? D : W) - O / 2; return <line key={i} x1={horiz ? w.pos - w.width / 2 : c} y1={horiz ? c : w.pos - w.width / 2} x2={horiz ? w.pos + w.width / 2 : c} y2={horiz ? c : w.pos + w.width / 2} stroke={w.new ? NEW_WINDOW : '#7fc4e8'} strokeWidth={O * 0.6}><title>{w.new ? 'New window: this plan needs it' : 'Window'}</title></line>; })}
      {Object.values(plan?.daylight || {}).filter((d) => d.by === 'new-roof').map((d, i) => <g key={`rw${i}`}><rect x={d.rect[0]} y={d.rect[1]} width={d.rect[2] - d.rect[0]} height={d.rect[3] - d.rect[1]} fill={NEW_WINDOW} fillOpacity="0.25" stroke={NEW_WINDOW} strokeWidth="0.05" strokeDasharray="0.14 0.08"><title>New roof window: this plan needs it</title></rect></g>)}
      {plan?.rooms.filter((r) => r.id !== 'hall').map((r) => { const [x, y] = labelAt(r, hasCustom ? boundary : null); return (
        <g key={r.id} className="pw-roomname">
          <text x={x} y={y} textAnchor="middle" className="pw-lbl">{typeOf(r.type).label}</text>
          <text x={x} y={y + 0.34} textAnchor="middle" className="pw-sub">{r.counted.toFixed(1)} m²</text>
        </g>
      ); })}
      <text x={W / 2} y={-0.2} textAnchor="middle" className="pw-sub">{W.toFixed(2)} m</text>
      <text transform={`translate(-0.2 ${D / 2}) rotate(-90)`} textAnchor="middle" className="pw-sub">{D.toFixed(2)} m</text>
    </svg>
  );
}

const shade = (hex, k) => `rgb(${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k)).join(',')})`;
const points = (p) => p.map((q) => `${q[0].toFixed(3)},${q[1].toFixed(3)}`).join(' ');

function Faces({ list, opacity, roof }) {
  return list.map((f, i) => {
    const fill = shade(f.fill, f.shade);
    return <polygon key={i} points={points(f.p)} fill={fill} fillOpacity={opacity ?? f.opacity ?? 1} stroke={f.seamless ? fill : roof ? '#7a3f1d' : '#14161c'} strokeWidth={f.seamless ? 0.012 : 0.018} strokeOpacity={roof ? 0.55 : 1} strokeLinejoin="round" />;
  });
}

/** exploded = the layers lifted apart, with a name beside each; otherwise they sit where they belong and the roof is see-through. */
export function Axo({ room, plan, items, bad, angle, onAngle, exploded, boundary = null }) {
  const layers = useMemo(() => modelLayers(room, plan, items, ROOM_COLORS, bad, boundary), [room, plan, items, bad, boundary]);
  const drag = useRef(null);
  const project = projector(room, angle);
  const gap = Math.max(room.width, room.depth) * 0.42;
  const lift = exploded ? { floor: 0, inside: gap, roof: gap * 2 + 0.2 } : { floor: 0, inside: 0, roof: 0 };
  const floor = [...drawn(layers.floor, project, lift.floor), ...drawn(layers.floorTop, project, lift.floor)];
  const inside = drawn(layers.inside, project, lift.inside);
  const roof = drawn(layers.roof, project, lift.roof);
  const all = [...floor, ...inside, ...roof].flatMap((f) => f.p);
  const minX = Math.min(...all.map((q) => q[0])), maxX = Math.max(...all.map((q) => q[0])), minY = Math.min(...all.map((q) => q[1])), maxY = Math.max(...all.map((q) => q[1]));
  const side = exploded ? (maxX - minX) * 0.3 : 0;
  const hasCustom = Array.isArray(boundary?.points) && boundary.points.length >= 3 && !boundary.isRect;
  const names = [[`Roof (${room.pitch}°)`, lift.roof + room.kneeWall], [`Walls and furniture, cut at ${CUT} m`, lift.inside + 0.5], ['Floor and rooms', 0]];
  const corners = hasCustom ? boundary.points.map((p) => [p.x, p.y]) : [[0, 0], [room.width, 0], [room.width, room.depth], [0, room.depth]];
  return (
    <svg className="pw-svg pw-axo" viewBox={`${minX - 0.3} ${minY - 0.5} ${maxX - minX + side + 0.6} ${maxY - minY + 1}`} role="img" aria-label={exploded ? 'Exploded axonometric: floor, walls and furniture, roof' : '3D view under the roof, drag to turn'}
      onPointerDown={(e) => { drag.current = { x: e.clientX, angle }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (drag.current) onAngle(((Math.round(drag.current.angle - (e.clientX - drag.current.x) * 0.5) % 360) + 360) % 360); }}
      onPointerUp={() => { drag.current = null; }}>
      <Faces list={floor} />
      {exploded && corners.map(([x, y], i) => { const hz = hasCustom ? roofHeight(room, Math.min(room.width, Math.max(0, x)), Math.min(room.depth, Math.max(0, y))) : room.kneeWall; const a = project([x, y, 0]), b = project([x, y, lift.roof + hz]); return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#14161c" strokeWidth="0.015" strokeDasharray="0.12 0.1" />; })}
      <Faces list={inside} />
      <Faces list={roof} opacity={exploded ? 0.82 : 0.22} roof />
      {exploded && names.map(([text, z]) => {
        const right = corners.map(([x, y]) => project([x, y, z])).sort((a, b) => b[0] - a[0])[0];
        return <g key={text}><line x1={right[0] + 0.05} y1={right[1]} x2={maxX + 0.25} y2={right[1]} stroke="#14161c" strokeWidth="0.02" /><text x={maxX + 0.35} y={right[1] + 0.12} className="pw-tag" style={{ fontSize: Math.max(0.3, (maxX - minX) * 0.034) }}>{text.split(', ').map((line, i) => <tspan key={line} x={maxX + 0.35} dy={i ? '1.2em' : 0}>{line}</tspan>)}</text></g>;
      })}
    </svg>
  );
}
