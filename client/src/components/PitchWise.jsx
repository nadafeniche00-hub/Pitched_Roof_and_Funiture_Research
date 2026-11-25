// The pitchWise screen, the start of the app: the inputs on the left; the floor plan, the 3D view and the exploded axonometric on the right.
// A request goes to the agent on the app server (/api/pitchwise). What the engine measured and what the model says are shown apart.
import { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { sanitizeRoom } from '@shared/engine.js';
import { furnishPlan } from '@shared/furnish.js';
import { typeOf } from '@shared/plans.js';
import { PRESETS } from '@shared/presets.js';
import { roomActions } from '../store/roomSlice.js';
import { itemsActions } from '../store/itemsSlice.js';
import { layoutActions } from '../store/layoutSlice.js';
import { uiActions } from '../store/uiSlice.js';
import { loadScenario } from '../store/actions.js';
import { FloorPlan, Axo } from './SimpleViews.jsx';
import { Wordmark } from './Wordmark.jsx';
import './pitchwise.css';

const STEP_NAMES = { set_brief: 'Recorded the rooms', generate_layouts: 'Made layouts under the roof', furnish_layout: 'Placed the furniture', finish: 'Wrote the explanation' };
const EXAMPLE = 'Two bedrooms, a bathroom next to the main bedroom, and a small study of 6 m2.';
const ROOF = [['width', 'Width', 'm', 2, 12, 0.1], ['depth', 'Length', 'm', 2, 14, 0.1], ['kneeWall', 'Knee wall', 'm', 0, 2.5, 0.1], ['pitch', 'Pitch', '°', 5, 75, 1], ['maxHeight', 'Max. height', 'm', 1, 6, 0.1]];
const NONE = new Set();

export default function PitchWise() {
  const dispatch = useDispatch();
  const roomRaw = useSelector((s) => s.room);
  const live = useMemo(() => sanitizeRoom(roomRaw), [roomRaw]);
  const [text, setText] = useState(EXAMPLE);
  const [busy, setBusy] = useState(null); // null | 'agent' | 'rules'
  const [seconds, setSeconds] = useState(0);
  const [out, setOut] = useState(null);
  const [error, setError] = useState(null);
  const [pick, setPick] = useState(0);
  const [angle, setAngle] = useState(35);

  useEffect(() => {
    if (!busy) return undefined;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const ask = async (kind) => {
    setBusy(kind); setError(null); setOut(null);
    try {
      const r = await fetch('/api/pitchwise', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, room: live, quick: kind === 'rules' }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setOut(j); setPick(Math.max(0, (j.chosen || 1) - 1));
    } catch (e) { setError(e.message); } finally { setBusy(null); }
  };

  // the roof the layouts were made for; when the inputs change afterwards, the drawings show the new roof alone
  const stale = !!out && JSON.stringify(sanitizeRoom(out.room)) !== JSON.stringify(live);
  const plan = out && !stale ? out.plans[pick] : null, facts = plan ? out.layouts[pick] : null;
  const room = plan ? out.room : live;
  const items = useMemo(() => (plan ? furnishPlan(out.room, plan, { seed: out.seed }).items : []), [out, plan]);
  const bad = useMemo(() => {
    if (!facts?.furniture?.problems.length) return NONE;
    const left = [...facts.furniture.problems];
    return new Set(items.filter((it) => { const i = left.findIndex((p) => p.room === it.spec.room && it.id.startsWith(`${p.room}-${p.type}-`)); if (i < 0) return false; left.splice(i, 1); return true; }).map((it) => it.id));
  }, [facts, items]);

  const setRoof = (key, value) => {
    if (!Number.isFinite(value)) return;
    dispatch(roomActions.setParam({ key, value }));
    if (key === 'width' && live.stair) dispatch(roomActions.patchStair({ x: +Math.max(0, value / 2 - live.stair.w / 2).toFixed(2) }));
  };
  const toggleDormer = () => { if (live.dormers.length) for (let i = live.dormers.length - 1; i >= 0; i--) dispatch(roomActions.removeDormer(i)); else dispatch(roomActions.addDormer()); };
  const usePreset = (id) => { const p = PRESETS.find((q) => q.id === id); if (p) dispatch(loadScenario({ name: p.name, note: p.note, room: p.room, items: [] })); };

  const toTools = () => {
    if (plan) { dispatch(itemsActions.setItems(items)); dispatch(layoutActions.setLayout(plan)); dispatch(uiActions.setGuidedStep(1)); }
    dispatch(uiActions.setView('guided'));
  };

  return (
    <div className="pw">
      <header className="pw-top">
        <h1><Wordmark /></h1>
        <span className="pw-sub-head">plans under a pitched roof: the model proposes, the engine measures</span>
        <button onClick={toTools}>{plan ? 'Open this plan in the full tools' : 'Full tools'}</button>
      </header>
      <main className="pw-body">
        <section className="pw-side" aria-label="Inputs">
          <h2>1. The roof</h2>
          <select value="" onChange={(e) => usePreset(e.target.value)} aria-label="Start from an example roof">
            <option value="">Start from an example roof…</option>
            {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <div className="pw-fields">
            {ROOF.map(([key, label, unit, min, max, step]) => (
              <label key={key}>{label} ({unit})<input type="number" min={min} max={max} step={step} value={roomRaw[key]} onChange={(e) => setRoof(key, e.target.value === '' ? NaN : +e.target.value)} /></label>
            ))}
            <label className="pw-check"><input type="checkbox" checked={live.dormers.length > 0} onChange={toggleDormer} />Dormer</label>
          </div>
          <h2>2. The rooms</h2>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Which rooms do you want under this roof? English or German." aria-label="Your request" />
          <button className="pw-go" disabled={!text.trim() || !!busy} onClick={() => ask('agent')}>{busy === 'agent' ? `pitchWise is working… ${seconds} s` : 'Ask pitchWise'}</button>
          <button disabled={!text.trim() || !!busy} onClick={() => ask('rules')} title="No language model: the built-in rules read the request. Instant.">{busy === 'rules' ? 'Working…' : 'Quick layout without the model'}</button>
          {error && <p className="pw-note bad" role="alert">{error}</p>}
          {out && <p className={out.engine === 'agent' ? 'pw-note ok' : 'pw-note bad'}>{out.engine === 'agent' ? `Agent run by ${out.model}` : 'Not an agent run: built-in rules'} · {(out.ms / 1000).toFixed(1)} s{out.note ? ` · ${out.note}` : ''}</p>}
          {stale && <p className="pw-note bad">The roof changed. Ask again to get layouts for it.</p>}
          {out && !out.ok && <p className="pw-note bad">No layout: name the rooms you want.</p>}
          {out && (
            <details>
              <summary>Steps taken ({out.steps.length})</summary>
              <ol className="pw-steps">{out.steps.map((s, i) => <li key={i} className={s.ok ? '' : 'bad'}><b>{STEP_NAMES[s.tool] || s.tool || 'Unreadable reply'}</b><span>{s.by === 'rules' ? 'rules' : 'model'}{s.error ? ` · refused: ${s.error}` : s.why ? ` · ${s.why}` : ''}</span></li>)}</ol>
            </details>
          )}
        </section>

        <section className="pw-main" aria-label="Result">
          <div className="pw-bar">
            {plan ? <nav className="pw-tabs">{out.layouts.map((l, i) => <button key={i} className={i === pick ? 'on' : ''} aria-pressed={i === pick} onClick={() => setPick(i)}>Option {l.option} · {l.score}</button>)}</nav>
              : <span className="pw-hint">{busy === 'agent' ? 'The model takes several steps: about one to two minutes.' : 'The roof as entered. The rooms appear after a request.'}</span>}
            <label className="pw-turn">Turn<input type="range" min="0" max="359" value={angle} onChange={(e) => setAngle(+e.target.value)} /></label>
          </div>
          <div className="pw-views">
            <figure><figcaption>Floor plan</figcaption><FloorPlan room={room} plan={plan} items={items} bad={bad} /></figure>
            <figure><figcaption>3D <small>drag to turn</small></figcaption><Axo room={room} plan={plan} items={items} bad={bad} angle={angle} onAngle={setAngle} /></figure>
            <figure><figcaption>Exploded axonometric</figcaption><Axo room={room} plan={plan} items={items} bad={bad} angle={angle} onAngle={setAngle} exploded /></figure>
          </div>
          {facts && (
            <div className="pw-facts">
              <div>
                <h2>Measured by the engine</h2>
                {out.briefChanged && <p className="pw-note bad">The model changed the room list during the run. Missing rooms are counted against its first list.</p>}
                {facts.missing.map((m) => <p key={m.type} className="pw-note bad">Missing: {typeOf(m.type).label}, asked {m.asked}, delivered {m.delivered}</p>)}
                <table>
                  <thead><tr><th>Room</th><th>Wanted m²</th><th>Counted m²</th><th>Furniture placed</th></tr></thead>
                  <tbody>{facts.rooms.map((r) => <tr key={r.id}><td>{typeOf(r.type).label}</td><td>{r.wantedM2}</td><td>{r.countedM2}</td><td>{facts.furniture?.byRoom[r.id] ? `${facts.furniture.byRoom[r.id].placed} of ${facts.furniture.byRoom[r.id].total}` : 'not checked'}</td></tr>)}</tbody>
                </table>
              </div>
              <div>
                <h2>Checks</h2>
                {facts.furniture ? <p className={facts.furniture.problems.length ? 'pw-note bad' : 'pw-note ok'}>Fit check: {facts.furniture.passed} of {facts.furniture.total} pieces pass without a warning{bad.size ? ' (the others are red in the drawings)' : ''}.</p> : <p className="pw-hint">The fit check was not run for this option; the furniture shown is placed but unchecked.</p>}
                <ul className="pw-warn">
                  {facts.furniture?.problems.map((p, i) => <li key={`p${i}`}>{p.status === 'warn' ? 'Warning' : p.status === 'fail' ? 'Fails' : 'Not placed'}: {p.piece} in {typeOf(p.roomType).label.toLowerCase()}. {p.issue}</li>)}
                  {[...facts.changes, ...facts.warnings].map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
              {out.message && (
                <div>
                  <h2>The model’s explanation (option {out.chosen})</h2>
                  <p className="pw-msg">{out.message}</p>
                  {out.unverified.length > 0 && <p className="pw-note bad">Numbers not found in the request or the tool results: {out.unverified.join(', ')}</p>}
                </div>
              )}
            </div>
          )}
          <p className="pw-limit">Concept layout, not a permit drawing. Thresholds are planning rules of thumb. The 3D views are simple massing: walls cut, windows shown on the plan only.</p>
        </section>
      </main>
    </div>
  );
}
