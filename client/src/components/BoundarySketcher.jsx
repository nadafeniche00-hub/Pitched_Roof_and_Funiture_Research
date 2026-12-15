// Interactive 50 cm snapping grid where the user can sketch EITHER:
//   1. Plan boundary (Polygon click-to-draw or Rectangle drag)
//   2. Spaces / rooms (drag room rectangles inside the roof footprint, color-coded by type, live roof-counted area & engine evaluation)
import { useEffect, useRef, useState } from 'react';
import { stairRect, dormerRect } from '@shared/engine.js';
import { countedArea, typeOf } from '@shared/plans.js';
import {
  GRID_STEP, MAX_W, MAX_D, MIN_SIZE,
  snap50, polygonArea, edgeLength, boundsOfPts, normalizeBoundary, snapSpace, findSpaceOverlaps,
} from '@shared/boundary.js';
import { ROOM_COLORS } from './SimpleViews.jsx';

const SPACE_TYPES = [
  ['bedroom', 'Bed'],
  ['child', 'Child'],
  ['living', 'Living'],
  ['kitchen', 'Kitchen'],
  ['study', 'Study'],
  ['bath', 'Bath'],
  ['wc', 'WC'],
  ['storage', 'Store'],
  ['hall', 'Hall'],
];

const PAD = 0.85;

export default function BoundarySketcher({
  room,
  plan = null,
  boundary,
  pts = [],
  closed = false,
  onPtsChange,
  onClosedChange,
  onClearBoundary,
  spaces = [],
  tab = 'boundary',
  onTabChange,
  onApplyBoundary,
  onSpacesChange,
  onEvaluateSpaces,
  onSpacesToBrief,
  onClose,
}) {
  const svgRef = useRef(null);
  const [mode, setMode] = useState('poly'); // boundary sub-mode: 'poly' | 'rect'
  const [spaceType, setSpaceType] = useState('bedroom');
  const [selectedId, setSelectedId] = useState(null);
  const [hover, setHover] = useState(null);
  const [dragStart, setDragStart] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => { setDragStart(null); setErr(null); }, [tab]);

  const canvasW = tab === 'spaces' ? room.width : MAX_W;
  const canvasD = tab === 'spaces' ? room.depth : MAX_D;

  const toGrid = (e) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const loc = pt.matrixTransform(ctm.inverse());
    return { x: snap50(loc.x, 0, canvasW), y: snap50(loc.y, 0, canvasD) };
  };

  const nearFirst = tab === 'boundary' && !closed && mode === 'poly' && pts.length >= 3 && hover
    && Math.hypot(hover.x - pts[0].x, hover.y - pts[0].y) < 0.45;

  const commitBoundary = (candidatePts) => {
    const norm = normalizeBoundary(candidatePts);
    if (!norm) {
      setErr(`Boundary must be at least ${MIN_SIZE} m × ${MIN_SIZE} m and have ≥ 3 distinct corners.`);
      return false;
    }
    setErr(null);
    onPtsChange(norm.points);
    onClosedChange(true);
    onApplyBoundary(norm);
    return true;
  };

  const nextSpaceId = (type) => {
    if (type === 'hall') return 'hall';
    let k = spaces.filter((s) => s.type === type).length + 1;
    while (spaces.some((s) => s.id === `${type}${k}`)) k++;
    return `${type}${k}`;
  };

  const handlePointerDown = (e) => {
    const g = toGrid(e);
    if (!g) return;
    setErr(null);

    if (tab === 'spaces') {
      setDragStart(g);
      setHover(g);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }

    if (mode === 'rect') {
      onClosedChange(false);
      onPtsChange([]);
      setDragStart(g);
      setHover(g);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }

    if (closed) {
      onClosedChange(false);
      onPtsChange([g]);
      return;
    }
    if (pts.length >= 3 && Math.hypot(g.x - pts[0].x, g.y - pts[0].y) < 0.45) {
      commitBoundary(pts);
      return;
    }
    if (pts.length && pts.at(-1).x === g.x && pts.at(-1).y === g.y) return;
    onPtsChange([...pts, g]);
  };

  const handlePointerMove = (e) => {
    const g = toGrid(e);
    if (g) setHover(g);
  };

  const handlePointerUp = (e) => {
    if (!dragStart) return;
    const end = toGrid(e) || hover || dragStart;
    const start = dragStart;
    setDragStart(null);

    if (tab === 'spaces') {
      // Short click without dragging selects a space underneath
      if (Math.hypot(end.x - start.x, end.y - start.y) < 0.25) {
        const hit = [...spaces].reverse().find((s) => end.x >= s.x && end.x <= s.x + s.w && end.y >= s.y && end.y <= s.y + s.d);
        setSelectedId(hit ? hit.id : null);
        return;
      }
      const box = snapSpace(start, end, room.width, room.depth);
      if (!box) {
        setErr('Drag at least 1.0 m × 1.0 m on the 50 cm grid to place a space.');
        return;
      }
      const next = spaceType === 'hall'
        ? [...spaces.filter((s) => s.type !== 'hall'), { id: 'hall', type: 'hall', ...box }]
        : [...spaces, { id: nextSpaceId(spaceType), type: spaceType, ...box }];
      setSelectedId(next.at(-1).id);
      onSpacesChange(next);
      return;
    }

    if (mode === 'rect') {
      const x0 = Math.min(start.x, end.x), x1 = Math.max(start.x, end.x);
      const y0 = Math.min(start.y, end.y), y1 = Math.max(start.y, end.y);
      if (x1 - x0 < MIN_SIZE || y1 - y0 < MIN_SIZE) {
        setErr(`Drag at least ${MIN_SIZE} m × ${MIN_SIZE} m (currently ${(x1 - x0).toFixed(1)} × ${(y1 - y0).toFixed(1)} m).`);
        return;
      }
      commitBoundary([
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ]);
    }
  };

  const undo = () => {
    setErr(null);
    if (tab === 'spaces') {
      if (!spaces.length) return;
      const next = spaces.slice(0, -1);
      if (selectedId && !next.some((s) => s.id === selectedId)) setSelectedId(null);
      onSpacesChange(next);
      return;
    }
    if (closed) { onClosedChange(false); return; }
    onPtsChange(pts.slice(0, -1));
  };

  const removeSelected = () => {
    if (!selectedId) return;
    onSpacesChange(spaces.filter((s) => s.id !== selectedId));
    setSelectedId(null);
  };

  const clear = () => {
    setErr(null);
    setDragStart(null);
    if (tab === 'spaces') {
      setSelectedId(null);
      onSpacesChange([]);
      return;
    }
    onClearBoundary();
  };

  useEffect(() => {
    const onKey = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName)) return;
      if (e.key === 'Escape') { setDragStart(null); if (tab === 'boundary') clear(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && tab === 'spaces' && selectedId) {
        e.preventDefault();
        removeSelected();
        return;
      }
      if (e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        undo();
      }
      if (e.key === 'Enter' && tab === 'boundary' && !closed && pts.length >= 3) {
        e.preventDefault();
        commitBoundary(pts);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const xs = Array.from({ length: Math.floor(canvasW / GRID_STEP) + 1 }, (_, i) => +(i * GRID_STEP).toFixed(2));
  const ys = Array.from({ length: Math.floor(canvasD / GRID_STEP) + 1 }, (_, i) => +(i * GRID_STEP).toFixed(2));

  const dragPreview = dragStart && hover
    ? {
        x: Math.min(dragStart.x, hover.x),
        y: Math.min(dragStart.y, hover.y),
        w: +Math.abs(hover.x - dragStart.x).toFixed(2),
        d: +Math.abs(hover.y - dragStart.y).toFixed(2),
      }
    : null;

  const overlaps = tab === 'spaces' ? findSpaceOverlaps(spaces) : [];
  const overlapIds = new Set(overlaps.flatMap((o) => [o.a, o.b]));
  const nonHallCount = spaces.filter((s) => s.type !== 'hall').length;
  const sr = tab === 'spaces' ? stairRect(room) : null;
  const bPts = boundary?.points?.length >= 3 ? boundary.points.map((p) => `${p.x},${p.y}`).join(' ') : null;

  const activeBounds = tab === 'boundary' && closed ? boundsOfPts(pts) : null;
  const activeArea = tab === 'boundary' && closed ? polygonArea(pts) : (dragPreview ? +(dragPreview.w * dragPreview.d).toFixed(2) : 0);
  const polyPointsStr = (list) => list.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div className="pw-sketch-wrap">
      <div className="pw-sketch-bar">
        <div className="pw-sketch-modes" role="group" aria-label="What to sketch">
          <button type="button" className={tab === 'boundary' ? 'on' : ''} onClick={() => { onTabChange('boundary'); setDragStart(null); setErr(null); }}>Boundary</button>
          <button type="button" className={tab === 'spaces' ? 'on' : ''} onClick={() => { onTabChange('spaces'); setDragStart(null); setErr(null); }}>Spaces</button>
        </div>

        {tab === 'boundary' && (
          <div className="pw-sketch-modes" role="group" aria-label="Boundary tool">
            <button type="button" className={mode === 'poly' ? 'on' : ''} onClick={() => { setMode('poly'); setDragStart(null); }}>Polygon</button>
            <button type="button" className={mode === 'rect' ? 'on' : ''} onClick={() => { setMode('rect'); setDragStart(null); }}>Rect</button>
          </div>
        )}

        <button type="button" onClick={undo} disabled={tab === 'spaces' ? !spaces.length : !pts.length}>Undo</button>
        {tab === 'spaces' && selectedId && (
          <button type="button" onClick={removeSelected}>Delete {selectedId}</button>
        )}
        {tab === 'boundary' && mode === 'poly' && !closed && pts.length >= 3 && (
          <button type="button" className="pw-go" onClick={() => commitBoundary(pts)}>Close &amp; apply</button>
        )}
        {tab === 'spaces' && nonHallCount > 0 && (
          <>
            <button type="button" className="pw-go" onClick={onEvaluateSpaces}>Furnish &amp; check</button>
            <button type="button" onClick={onSpacesToBrief} title="Send these sketched room types and areas to the brief box">To brief</button>
          </>
        )}
        {tab === 'spaces' && plan?.rooms?.length > 0 && spaces.length === 0 && (
          <button
            type="button"
            onClick={() => {
              const imported = plan.rooms.map((r) => ({
                id: r.id,
                type: r.type,
                x: snap50(r.rect[0], 0, room.width),
                y: snap50(r.rect[1], 0, room.depth),
                w: Math.max(0.5, snap50(r.rect[2] - r.rect[0], 0.5, room.width)),
                d: Math.max(0.5, snap50(r.rect[3] - r.rect[1], 0.5, room.depth)),
              }));
              onSpacesChange(imported);
            }}
          >
            Load generated rooms
          </button>
        )}
        <button type="button" onClick={clear} disabled={tab === 'spaces' ? !spaces.length : (!pts.length && !dragStart)}>Clear</button>
        <button type="button" onClick={onClose}>Done</button>
      </div>

      {tab === 'spaces' && (
        <div className="pw-space-palette" role="group" aria-label="Room type to sketch">
          {SPACE_TYPES.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`pw-type-btn${spaceType === id ? ' on' : ''}`}
              style={{ '--tc': ROOM_COLORS[id] || '#555' }}
              onClick={() => setSpaceType(id)}
            >
              <i />{label}
            </button>
          ))}
        </div>
      )}

      <div className="pw-sketch-meta">
        <span className="pw-pill">Snap: 50 cm</span>
        <span>{hover ? `Cursor: ${hover.x.toFixed(1)} m, ${hover.y.toFixed(1)} m` : 'Move over grid to snap'}</span>
        {tab === 'boundary' && activeBounds && <span><b>{activeBounds.width.toFixed(1)} × {activeBounds.depth.toFixed(1)} m</b> · {activeArea.toFixed(1)} m²</span>}
        {tab === 'spaces' && <span><b>{spaces.length}</b> space{spaces.length === 1 ? '' : 's'} · roof {room.width.toFixed(1)} × {room.depth.toFixed(1)} m</span>}
        {dragPreview && <span><b>{dragPreview.w.toFixed(1)} × {dragPreview.d.toFixed(1)} m</b> · {activeArea.toFixed(1)} m²</span>}
      </div>

      {err && <p className="pw-note bad" role="alert">{err}</p>}
      {overlaps.length > 0 && (
        <p className="pw-note bad" role="alert">Overlap: {overlaps.map((o) => `${o.a} & ${o.b} (${o.area} m²)`).join(', ')}.</p>
      )}

      <svg
        ref={svgRef}
        className="pw-svg pw-sketch-svg"
        viewBox={`${-PAD} ${-PAD} ${canvasW + PAD * 1.45} ${canvasD + PAD * 1.45}`}
        role="application"
        aria-label={tab === 'spaces' ? '50 cm snapping grid to sketch room spaces' : '50 cm snapping grid to sketch plan boundary'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => setHover(null)}
      >
        <rect x={0} y={0} width={canvasW} height={canvasD} fill="#ffffff" />

        {/* Current roof footprint ghost reference in boundary mode */}
        {tab === 'boundary' && room && (
          <rect
            x={0}
            y={0}
            width={room.width}
            height={room.depth}
            fill="#3f6fb5"
            fillOpacity="0.06"
            stroke="#3f6fb5"
            strokeWidth="0.04"
            strokeDasharray="0.18 0.14"
          />
        )}

        {/* 50 cm minor & 1.0 m major gridlines */}
        {xs.map((x) => {
          const major = Math.abs(x - Math.round(x)) < 1e-6;
          return (
            <g key={`x${x}`}>
              <line x1={x} y1={0} x2={x} y2={canvasD} stroke={major ? '#c8cdd6' : '#e7eaef'} strokeWidth={major ? 0.035 : 0.018} />
              {major && (canvasW <= 10 || x % 2 === 0) && (
                <text x={x} y={-0.24} textAnchor="middle" className="pw-grid-tick">{x}m</text>
              )}
            </g>
          );
        })}
        {ys.map((y) => {
          const major = Math.abs(y - Math.round(y)) < 1e-6;
          return (
            <g key={`y${y}`}>
              <line x1={0} y1={y} x2={canvasW} y2={y} stroke={major ? '#c8cdd6' : '#e7eaef'} strokeWidth={major ? 0.035 : 0.018} />
              {major && (canvasD <= 10 || y % 2 === 0) && (
                <text x={-0.22} y={y + 0.12} textAnchor="end" className="pw-grid-tick">{y}m</text>
              )}
            </g>
          );
        })}

        {/* Roof ridge, dormers, stair, and custom boundary reference in Spaces mode */}
        {tab === 'spaces' && (
          <g pointerEvents="none">
            <line x1={room.width / 2} y1={0} x2={room.width / 2} y2={room.depth} stroke="#c4504b" strokeWidth="0.04" strokeDasharray="0.22 0.16" opacity="0.7" />
            <text x={room.width / 2} y={room.depth + 0.36} textAnchor="middle" className="pw-grid-tick" style={{ fill: '#c4504b' }}>ridge</text>
            {room.dormers.map((d, i) => {
              const r = dormerRect(room, d);
              return <rect key={`dm${i}`} x={r[0]} y={r[1]} width={r[2] - r[0]} height={r[3] - r[1]} fill="none" stroke="#14161c" strokeWidth="0.04" strokeDasharray="0.16 0.1" />;
            })}
            {sr && (
              <g>
                <rect x={sr[0]} y={sr[1]} width={sr[2] - sr[0]} height={sr[3] - sr[1]} fill="#e8452c" fillOpacity="0.08" stroke="#e8452c" strokeWidth="0.05" />
                <text x={(sr[0] + sr[2]) / 2} y={(sr[1] + sr[3]) / 2 + 0.1} textAnchor="middle" className="pw-edge-lbl hot">stair</text>
              </g>
            )}
            {bPts && !boundary.isRect && (
              <polygon points={bPts} fill="none" stroke="#ff4d2e" strokeWidth="0.08" strokeDasharray="0.22 0.14" strokeLinejoin="round" />
            )}
          </g>
        )}

        {/* Outer canvas frame */}
        <rect x={0} y={0} width={canvasW} height={canvasD} fill="none" stroke="#14161c" strokeWidth="0.06" />

        {/* Faint underlay of generated plan when in Spaces mode and no custom spaces sketched yet */}
        {tab === 'spaces' && spaces.length === 0 && plan?.rooms?.length > 0 && (
          <g pointerEvents="none" opacity="0.45">
            {plan.rooms.map((r) => (
              <g key={`gp-${r.id}`}>
                <rect x={r.rect[0]} y={r.rect[1]} width={r.rect[2] - r.rect[0]} height={r.rect[3] - r.rect[1]} fill={ROOM_COLORS[r.type] || '#888'} fillOpacity="0.22" stroke="#14161c" strokeWidth="0.06" strokeDasharray="0.16 0.1" />
                {r.type !== 'hall' && (
                  <text x={(r.rect[0] + r.rect[2]) / 2} y={(r.rect[1] + r.rect[3]) / 2} textAnchor="middle" className="pw-grid-tick" style={{ fill: '#14161c' }}>
                    {typeOf(r.type).label}
                  </text>
                )}
              </g>
            ))}
          </g>
        )}

        {/* Sketched spaces in Spaces mode */}
        {tab === 'spaces' && spaces.map((s) => {
          const col = ROOM_COLORS[s.type] || '#555';
          const sel = s.id === selectedId;
          const bad = overlapIds.has(s.id);
          const cnt = countedArea(room, [s.x, s.y, s.x + s.w, s.y + s.d]).counted;
          return (
            <g key={s.id}>
              <rect
                x={s.x}
                y={s.y}
                width={s.w}
                height={s.d}
                fill={col}
                fillOpacity={sel ? 0.34 : 0.22}
                stroke={bad ? '#e8452c' : sel ? '#ff4d2e' : '#14161c'}
                strokeWidth={sel || bad ? 0.12 : 0.08}
              />
              <text x={s.x + s.w / 2} y={s.y + s.d / 2 - 0.06} textAnchor="middle" className="pw-edge-lbl">
                {typeOf(s.type).label}
              </text>
              <text x={s.x + s.w / 2} y={s.y + s.d / 2 + 0.34} textAnchor="middle" className="pw-grid-tick" style={{ fill: '#14161c' }}>
                {s.w.toFixed(1)}×{s.d.toFixed(1)}m · {cnt.toFixed(1)} m²
              </text>
            </g>
          );
        })}

        {/* Active space drag preview */}
        {tab === 'spaces' && dragPreview && dragPreview.w >= 0.5 && dragPreview.d >= 0.5 && (
          <g pointerEvents="none">
            <rect
              x={dragPreview.x}
              y={dragPreview.y}
              width={dragPreview.w}
              height={dragPreview.d}
              fill={ROOM_COLORS[spaceType] || '#ff4d2e'}
              fillOpacity="0.25"
              stroke="#ff4d2e"
              strokeWidth="0.1"
              strokeDasharray="0.18 0.12"
            />
            <text x={dragPreview.x + dragPreview.w / 2} y={dragPreview.y + dragPreview.d / 2 + 0.1} textAnchor="middle" className="pw-edge-lbl hot">
              {typeOf(spaceType).label} {dragPreview.w.toFixed(1)}×{dragPreview.d.toFixed(1)}m
            </text>
          </g>
        )}

        {/* Closed polygon boundary */}
        {tab === 'boundary' && closed && pts.length >= 3 && (
          <g>
            <polygon points={polyPointsStr(pts)} fill="#ff4d2e" fillOpacity="0.14" stroke="#14161c" strokeWidth="0.14" strokeLinejoin="round" />
            {pts.map((p, i) => {
              const next = pts[(i + 1) % pts.length];
              const len = edgeLength(p, next);
              const mx = (p.x + next.x) / 2, my = (p.y + next.y) / 2;
              return (
                <g key={`e${i}`}>
                  {len >= 0.5 && <text x={mx} y={my - 0.14} textAnchor="middle" className="pw-edge-lbl">{len.toFixed(1)}m</text>}
                  <circle cx={p.x} cy={p.y} r="0.16" fill="#ff4d2e" stroke="#14161c" strokeWidth="0.05" />
                </g>
              );
            })}
          </g>
        )}

        {/* In-progress polygon polyline + rubber-band segment */}
        {tab === 'boundary' && !closed && mode === 'poly' && pts.length > 0 && (
          <g>
            <polyline points={polyPointsStr(pts)} fill="none" stroke="#14161c" strokeWidth="0.12" strokeLinejoin="round" strokeLinecap="round" />
            {pts.slice(0, -1).map((p, i) => {
              const next = pts[i + 1];
              const len = edgeLength(p, next);
              return <text key={`seg${i}`} x={(p.x + next.x) / 2} y={(p.y + next.y) / 2 - 0.14} textAnchor="middle" className="pw-edge-lbl">{len.toFixed(1)}m</text>;
            })}
            {hover && (
              <g>
                <line
                  x1={pts.at(-1).x}
                  y1={pts.at(-1).y}
                  x2={nearFirst ? pts[0].x : hover.x}
                  y2={nearFirst ? pts[0].y : hover.y}
                  stroke="#ff4d2e"
                  strokeWidth="0.09"
                  strokeDasharray="0.2 0.14"
                />
                {edgeLength(pts.at(-1), nearFirst ? pts[0] : hover) >= 0.5 && (
                  <text
                    x={(pts.at(-1).x + (nearFirst ? pts[0].x : hover.x)) / 2}
                    y={(pts.at(-1).y + (nearFirst ? pts[0].y : hover.y)) / 2 - 0.16}
                    textAnchor="middle"
                    className="pw-edge-lbl hot"
                  >
                    {edgeLength(pts.at(-1), nearFirst ? pts[0] : hover).toFixed(1)}m
                  </text>
                )}
              </g>
            )}
            {pts.map((p, i) => (
              <circle
                key={`v${i}`}
                cx={p.x}
                cy={p.y}
                r={i === 0 && nearFirst ? 0.28 : 0.16}
                fill={i === 0 ? '#2f7d4f' : '#ff4d2e'}
                stroke="#14161c"
                strokeWidth="0.05"
              />
            ))}
          </g>
        )}

        {/* Boundary rectangle drag preview */}
        {tab === 'boundary' && mode === 'rect' && dragPreview && (
          <g>
            <rect
              x={dragPreview.x}
              y={dragPreview.y}
              width={dragPreview.w}
              height={dragPreview.d}
              fill="#ff4d2e"
              fillOpacity="0.16"
              stroke="#ff4d2e"
              strokeWidth="0.12"
            />
            {dragPreview.w >= 1 && (
              <text x={dragPreview.x + dragPreview.w / 2} y={dragPreview.y - 0.18} textAnchor="middle" className="pw-edge-lbl hot">{dragPreview.w.toFixed(1)} m</text>
            )}
            {dragPreview.d >= 1 && (
              <text x={dragPreview.x + dragPreview.w + 0.25} y={dragPreview.y + dragPreview.d / 2} textAnchor="start" className="pw-edge-lbl hot">{dragPreview.d.toFixed(1)} m</text>
            )}
          </g>
        )}

        {/* Live snapped 50 cm cursor dot */}
        {hover && (
          <g pointerEvents="none">
            <line x1={hover.x - 0.28} y1={hover.y} x2={hover.x + 0.28} y2={hover.y} stroke="#ff4d2e" strokeWidth="0.04" />
            <line x1={hover.x} y1={hover.y - 0.28} x2={hover.x} y2={hover.y + 0.28} stroke="#ff4d2e" strokeWidth="0.04" />
            <circle cx={hover.x} cy={hover.y} r="0.11" fill={nearFirst ? '#2f7d4f' : '#ff4d2e'} />
          </g>
        )}
      </svg>

      <p className="pw-hint">
        {tab === 'spaces'
          ? 'Pick a room type above and drag on the 50 cm grid to sketch spaces (counted m² reflects the pitched roof). Click a space to select/delete it, then click Furnish & check.'
          : mode === 'poly'
            ? (closed ? 'Boundary applied. Click anywhere to sketch a new boundary, switch to Spaces to draw rooms, or press Done.' : pts.length < 3 ? 'Click grid intersections (50 cm snap) to draw corners of your plan boundary.' : 'Click the green first corner (or press Enter) to close the boundary.')
            : 'Click and drag across the 50 cm grid to sketch a rectangular boundary.'}
      </p>
    </div>
  );
}
