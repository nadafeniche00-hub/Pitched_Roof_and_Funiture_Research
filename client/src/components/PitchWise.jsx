// The pitchWise screen, the start of the app: the inputs on the left; the floor plan, the 3D view and the exploded axonometric on the right.
// A request goes to the agent on the app server (/api/pitchwise). What the engine measured and what the model says are shown apart.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { sanitizeRoom } from '@shared/engine.js';
import { fitOutline, withOutline } from '@shared/outlineFit.js';
import { furnishPlan } from '@shared/furnish.js';
import { planRoom, typeOf } from '@shared/plans.js';
import { PRESETS } from '@shared/presets.js';
import { evaluateSketchedSpaces, normalizeBoundary, checkBoundaryConstraints } from '@shared/boundary.js';
import { gradeWord, watchPlan } from '@shared/watcher.js';
import { findCreativeSolutions } from '@shared/creativeSolutions.js';
import { buildInitialSessionLibrary, makeIteration, parseSessionJson } from '@shared/testSessions.js';
import { roomActions } from '../store/roomSlice.js';
import { itemsActions } from '../store/itemsSlice.js';
import { layoutActions } from '../store/layoutSlice.js';
import { uiActions } from '../store/uiSlice.js';
import { loadScenario } from '../store/actions.js';
import { FloorPlan, Axo } from './SimpleViews.jsx';
import BoundarySketcher from './BoundarySketcher.jsx';
import SessionSidebar from './SessionSidebar.jsx';
import { Wordmark } from './Wordmark.jsx';
import './pitchwise.css';

const SESSION_STORAGE_KEY = 'pitchwise_session_library_v2';
function loadSessionLibrary() {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.projects?.length) return parsed;
    }
  } catch { /* ignore storage errors */ }
  return buildInitialSessionLibrary();
}
/** ['Neufert p. 28 f. 16', 'Neufert p. 159 f. 1'] -> 'Neufert p. 28, 159' */
const pagesOf = (cites) => `Neufert p. ${[...new Set(cites.flatMap((c) => [...c.matchAll(/p\. (\d+)/g)].map((m) => +m[1])))].sort((a, b) => a - b).join(', ')}`;

function persistSessionLibrary(lib) {
  try { localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(lib)); } catch { /* ignore quota errors */ }
}

const STEP_NAMES = {
  plan_rooms: '1. Planned the rooms',
  make_layouts: '2. Made & watched layouts',
  furnish_and_watch: '3. Furnished & verified (Watcher)',
  repair: 'Repaired the plan by itself',
  creative_solutions: '4. Found creative furniture & storage',
  dino_segment: '1. Re-segmented plan (DINO / walls)',
  qwen_semantic_review: '2. Qwen semantic sense-check',
  set_brief: 'Recorded the rooms',
  update_brief: 'Updated the rooms (follow-up)',
  generate_layouts: 'Made layouts under the roof',
  furnish_layout: 'Placed the furniture',
  repair_furniture: 'Repaired furniture placement',
  suggest_roof_options: 'Checked roof changes',
  check_creative_space: 'Checked eaves storage & mezzanine',
  sketch_spaces: 'Evaluated sketched spaces',
  finish: 'Wrote the explanation',
};
/** A move of the repair loop in plain words. */
function moveText(m, name) {
  if (m.do === 'swap_rooms') return `${name(m.a)} and ${name(m.b)} traded places`;
  if (m.do === 'arrange') return 'all rooms arranged anew';
  if (m.do === 'resize_room') return `${name(m.room)} aimed at ${m.area} m²`;
  if (m.do === 'move_wall') return `wall of ${name(m.room)} moved`;
  if (m.do === 'move_door') return `door of ${name(m.room)} moved`;
  if (m.do === 'change_piece') return !m.into || m.into === 'none' ? `${m.piece.replace('_', ' ')} left out of ${name(m.room)}` : `${m.into.replace('_', ' ')} instead of ${m.piece.replace('_', ' ')} in ${name(m.room)}`;
  return m.do === 'new_layouts' ? 'searched for new layouts' : m.do;
}

/** What pitchWise repaired by itself: who proposed it, what it solved, what no layout under this roof can solve. */
function RepairLog({ log, plan }) {
  const name = (id) => { const r = plan?.rooms.find((q) => q.id === id), same = r ? plan.rooms.filter((q) => q.type === r.type) : []; return r ? `${typeOf(r.type).label.toLowerCase()}${same.length > 1 ? ` ${same.indexOf(r) + 1}` : ''}` : id; };
  const kept = log.rounds.flatMap((r) => r.report.filter((q) => q.kept)), tries = log.rounds.reduce((s, r) => s + r.report.length + (r.searched || 0), 0);
  return (
    <div className={log.changed ? 'pw-note ok' : 'pw-note'}>
      <b>Self-repair:</b> {log.changed ? `score ${log.before.score} to ${log.after.score}, ${tries} tries` : log.rounds.length ? `${tries} tries, none was better than this plan` : 'nothing to repair'}{log.eyes ? ', drawing checked by DINO' : ''}.
      {kept.length > 0 && <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{kept.map((q, i) => <li key={i}>{q.by === 'model' ? 'Qwen' : 'Search'}: {q.moves.map((m) => moveText(m, name)).join(', ')}{q.solved.length ? `. Solved: ${q.solved.slice(0, 3).join('; ')}` : ''}</li>)}</ul>}
      {log.unavoidable.length > 0 && ` No layout under this roof can avoid this: ${log.unavoidable.join('; ')}.`}
    </div>
  );
}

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
  const [followUp, setFollowUp] = useState(false);
  const [sketchTab, setSketchTab] = useState(null); // null | 'boundary' | 'spaces'
  const [boundary, setBoundary] = useState(null);
  const [draftPts, setDraftPts] = useState([]);
  const [draftClosed, setDraftClosed] = useState(false);
  const [spaces, setSpaces] = useState([]);
  const [sessionMode, setSessionMode] = useState(true);
  const [library, setLibrary] = useState(() => loadSessionLibrary());
  const [activeProjectId, setActiveProjectId] = useState(() => library.projects[0].id);
  const [activeSessionId, setActiveSessionId] = useState(() => library.projects[0].sessions[0].id);
  const [activeIterationId, setActiveIterationId] = useState(() => library.projects[0].sessions[0].iterations[0]?.id || null);
  const [saveStatus, setSaveStatus] = useState(null);
  const [serverSyncSeq, setServerSyncSeq] = useState(0);
  const [creativeGoal, setCreativeGoal] = useState('');
  const [creativeAdvice, setCreativeAdvice] = useState(null);
  const [creativeBusy, setCreativeBusy] = useState(false);
  const [planBusy, setPlanBusy] = useState(false);
  const planFileRef = useRef(null);
  const sketching = sketchTab !== null;

  useEffect(() => { persistSessionLibrary(library); }, [library]);

  // Hydrate any sessions persisted on the server (SQLite) on mount so sessions & iterations survive browser resets
  useEffect(() => {
    fetch('/api/sessions')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!Array.isArray(j?.sessions) || !j.sessions.length) return;
        setLibrary((prev) => {
          const projects = prev.projects.map((p) => ({ ...p, sessions: [...p.sessions] }));
          for (const saved of j.sessions) {
            const target = projects.find((p) => p.id === saved.projectId) || projects[projects.length - 1];
            const idx = target.sessions.findIndex((s) => s.id === saved.id);
            const sessObj = { id: saved.id, name: saved.name, iterations: saved.iterations };
            if (idx >= 0) target.sessions[idx] = sessObj;
            else target.sessions.unshift(sessObj);
          }
          return { ...prev, projects };
        });
      })
      .catch(() => {});
  }, []);

  const persistSessionToServer = async (projectId, sess, label) => {
    try {
      const r = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: sess.id, projectId, name: sess.name, iterations: sess.iterations }),
      });
      if (!r.ok) throw new Error((await r.json()).error || 'save failed');
      setSaveStatus(`${label} · saved to server`);
      setServerSyncSeq((n) => n + 1);
    } catch (e) {
      setSaveStatus(`${label} · saved locally (${e.message})`);
    }
  };

  const curProject = library.projects.find((p) => p.id === activeProjectId) || library.projects[0];
  const curSession = curProject.sessions.find((s) => s.id === activeSessionId) || curProject.sessions[0];

  const loadIterationState = (it) => {
    if (!it?.snapshot) return;
    const snap = it.snapshot;
    setActiveIterationId(it.id);
    setError(null);
    setSketchTab(null);
    setText(snap.text || '');
    setBoundary(snap.boundary || null);
    setDraftPts(snap.boundary?.points || []);
    setDraftClosed(!!(snap.boundary?.points?.length >= 3));
    setSpaces(snap.spaces || []);
    dispatch(loadScenario({ name: it.name, note: '', room: snap.room, items: [] }));
    setOut(snap.out || null);
    setPick(Math.max(0, (snap.out?.chosen || 1) - 1));
  };

  const handleSelectProject = (pid) => {
    const p = library.projects.find((x) => x.id === pid);
    if (!p) return;
    setActiveProjectId(p.id);
    const s = p.sessions[0];
    setActiveSessionId(s.id);
    if (s.iterations[0]) loadIterationState(s.iterations[0]);
  };

  const handleSelectSession = (sid) => {
    const s = curProject.sessions.find((x) => x.id === sid);
    if (!s) return;
    setActiveSessionId(s.id);
    if (s.iterations[0]) loadIterationState(s.iterations[0]);
  };

  const handleCreateSession = (customName) => {
    const name = (customName || `Session ${curProject.sessions.length + 1}`).trim();
    const existing = curProject.sessions.find((s) => s.name.toLowerCase() === name.toLowerCase());
    const id = existing ? existing.id : `sess_${Date.now()}`;
    const it = makeIteration({
      id: `it_${Date.now()}`,
      name: existing ? `Snapshot ${existing.iterations.length + 1}` : 'Snapshot 1',
      room: live,
      text,
      boundary,
      spaces,
      out: out && !stale ? out : null,
      isLikely: true,
      savedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
    const newSess = existing
      ? { ...existing, iterations: [it, ...existing.iterations.map((x) => ({ ...x, isLikely: false }))] }
      : { id, name, iterations: [it] };
    setLibrary((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => (p.id !== curProject.id ? p : {
        ...p,
        sessions: existing
          ? p.sessions.map((s) => (s.id === existing.id ? newSess : s))
          : [newSess, ...p.sessions],
      })),
    }));
    setActiveSessionId(id);
    setActiveIterationId(it.id);
    persistSessionToServer(curProject.id, newSess, existing ? `Updated "${name}"` : `Created "${name}"`);
  };

  const handleDeleteSession = (sid) => {
    if (curProject.sessions.length <= 1) return;
    const remaining = curProject.sessions.filter((s) => s.id !== sid);
    setLibrary((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => (p.id === curProject.id ? { ...p, sessions: remaining } : p)),
    }));
    if (activeSessionId === sid && remaining[0]) {
      setActiveSessionId(remaining[0].id);
      if (remaining[0].iterations[0]) loadIterationState(remaining[0].iterations[0]);
    }
    fetch(`/api/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE' })
      .then(() => { setSaveStatus('Deleted session'); setServerSyncSeq((n) => n + 1); })
      .catch(() => {});
  };

  const handleSaveIteration = (label) => {
    const name = label || `Iter ${curSession.iterations.length + 1} (${live.width.toFixed(1)}×${live.depth.toFixed(1)}m)`;
    const it = makeIteration({
      id: `it_${Date.now()}`,
      name,
      room: live,
      text,
      boundary,
      spaces,
      out: out && !stale ? out : null,
      savedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
    const updatedSess = { ...curSession, iterations: [it, ...curSession.iterations] };
    setLibrary((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => (p.id !== curProject.id ? p : {
        ...p,
        sessions: p.sessions.map((s) => (s.id !== curSession.id ? s : updatedSess)),
      })),
    }));
    setActiveIterationId(it.id);
    persistSessionToServer(curProject.id, updatedSess, `Saved "${name}"`);
  };

  const handleStarIteration = (iid) => {
    const updatedSess = {
      ...curSession,
      iterations: curSession.iterations.map((it) => ({ ...it, isLikely: it.id === iid })),
    };
    setLibrary((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => (p.id !== curProject.id ? p : {
        ...p,
        sessions: p.sessions.map((s) => (s.id !== curSession.id ? s : updatedSess)),
      })),
    }));
    persistSessionToServer(curProject.id, updatedSess, 'Updated Likely');
  };

  const handleDeleteIteration = (iid) => {
    if (curSession.iterations.length <= 1) return;
    const updatedSess = { ...curSession, iterations: curSession.iterations.filter((it) => it.id !== iid) };
    setLibrary((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => (p.id !== curProject.id ? p : {
        ...p,
        sessions: p.sessions.map((s) => (s.id !== curSession.id ? s : updatedSess)),
      })),
    }));
    persistSessionToServer(curProject.id, updatedSess, 'Deleted iteration');
  };

  const handleImportSessionJson = (raw, fallbackName) => {
    const sess = parseSessionJson(raw, fallbackName);
    setLibrary((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => (p.id === curProject.id ? { ...p, sessions: [sess, ...p.sessions] } : p)),
    }));
    setActiveSessionId(sess.id);
    if (sess.iterations[0]) loadIterationState(sess.iterations[0]);
    persistSessionToServer(curProject.id, sess, `Imported "${sess.name}"`);
  };

  const handleExportSession = () => {
    const payload = { name: curSession.name, exportedAt: new Date().toISOString(), iterations: curSession.iterations };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${curSession.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_session.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleResetLibrary = () => {
    const fresh = buildInitialSessionLibrary();
    setLibrary(fresh);
    setActiveProjectId(fresh.projects[0].id);
    setActiveSessionId(fresh.projects[0].sessions[0].id);
    if (fresh.projects[0].sessions[0].iterations[0]) loadIterationState(fresh.projects[0].sessions[0].iterations[0]);
  };

  useEffect(() => {
    if (!busy) return undefined;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const ask = async (kind) => {
    setBusy(kind); setError(null); setCreativeAdvice(null);
    const prev = followUp && out?.state ? out.state : null;
    if (!prev) setOut(null);
    try {
      const r = await fetch('/api/pitchwise', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, room: live, boundary, quick: kind === 'rules', prev }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setOut(j); setPick(Math.max(0, (j.chosen || 1) - 1)); setSketchTab(null);
    } catch (e) { setError(e.message); } finally { setBusy(null); }
  };

  const uploadProvidedPlan = async (file) => {
    if (!file) return;
    setPlanBusy(true); setError(null); setCreativeAdvice(null);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read the selected image file.'));
        reader.readAsDataURL(file);
      });
      const r = await fetch('/api/pitchwise/analyze-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: dataUrl, room: live, boundary }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Plan analysis failed');
      setOut(j); setPick(0); setSketchTab(null);
    } catch (e) { setError(e.message); } finally { setPlanBusy(false); if (planFileRef.current) planFileRef.current.value = ''; }
  };

  /** Decoder stage of the Encoder -> Watcher -> Decoder loop: takes the encoded room brief (from DINO->Qwen upload or 50 cm sketch) and reconstructs a Watcher-verified pitched-roof plan. */
  const decodeCurrentPlan = async (kind = 'rules') => {
    const nonHallSpaces = spaces.filter((s) => s.type !== 'hall');
    const briefFromSpaces = nonHallSpaces.length
      ? nonHallSpaces.map((s) => `${typeOf(s.type).label.toLowerCase()} ${(s.w * s.d).toFixed(1)} m2`).join(', ')
      : '';
    const briefFromOut = out?.brief?.rooms?.length
      ? out.brief.rooms.map((r) => `${typeOf(r.type).label.toLowerCase()} ${Number(r.area || 8).toFixed(1)} m2`).join(', ')
      : '';
    const encodedText = (out?.architecture?.encodedBriefText || briefFromSpaces || briefFromOut || text || '').trim();
    if (!encodedText) { setError('No encoded rooms found to decode.'); return; }
    const sourceLabel = out?.semanticReview
      ? `uploaded plan (${out.semanticReview.verdict})`
      : facts?.topology === 'sketched-spaces'
        ? '50 cm sketched spaces'
        : 'current brief';
    setText(encodedText);
    setSpaces([]);
    setBusy(kind); setError(null); setCreativeAdvice(null);
    try {
      const r = await fetch('/api/pitchwise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: encodedText, room: live, boundary, quick: kind === 'rules', prev: null }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Decoder failed');
      setOut({
        ...j,
        decodedFrom: {
          source: sourceLabel,
          encodedBriefText: encodedText,
          previousVerdict: out?.semanticReview?.verdict || activeWatch?.grade || null,
        },
        note: `Encoder → Decoder reconstructed valid plan from ${sourceLabel}.`,
      });
      setPick(Math.max(0, (j.chosen || 1) - 1));
      setSketchTab(null);
    } catch (e) { setError(e.message); } finally { setBusy(null); }
  };

  const askCreative = async () => {
    setCreativeBusy(true); setError(null);
    try {
      const r = await fetch('/api/pitchwise/creative', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room, plan, items, boundary, goal: creativeGoal.trim() }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Creative step failed');
      setCreativeAdvice(j);
      if (out && j.creative) setOut((prev) => (prev ? { ...prev, creative: j.creative } : prev));
    } catch (e) { setError(e.message); } finally { setCreativeBusy(false); }
  };

  // the roof the layouts were made for; when the inputs change afterwards, the drawings show the new roof alone
  const onOutline = useMemo(() => fitOutline(live, boundary), [live, boundary]); // the roof cut to the sketched outline, with its windows, dormers and stair moved to where a wall or floor is
  const sameRoof = (r) => JSON.stringify(sanitizeRoom(withOutline(sanitizeRoom(r), boundary)));
  const stale = !!out && sameRoof(out.room) !== sameRoof(live);
  const plan = out && !stale ? out.plans[pick] : null, facts = plan ? out.layouts[pick] : null;
  const room = useMemo(() => (plan ? planRoom(withOutline(out.room, boundary), plan) : onOutline.room), [plan, out, onOutline, boundary]); // with the windows the plan adds or moves
  const items = useMemo(() => {
    if (!plan) return [];
    if (out.furnitureItems && pick === (out.chosen || 1) - 1) return out.furnitureItems;
    return furnishPlan(room, plan, { seed: facts?.furniture?.seed ?? out.seed }).items;
  }, [out, plan, pick, facts, room]);
  const boundaryCheck = useMemo(() => checkBoundaryConstraints(room, boundary, plan, items), [room, boundary, plan, items]);
  // Universal Watcher: always runs even on older saved sessions or when switching options
  const activeWatch = useMemo(() => {
    if (facts?.watch) return facts.watch;
    if (!plan?.rooms?.length) return null;
    const w = watchPlan(room, plan, { items, boundary });
    return {
      ok: w.ok, grade: w.grade, compositeScore: Math.round(w.compositeScore * 100),
      walkthroughs: w.metrics.walkthroughs, furniturePassed: w.metrics.furniturePassed,
      furnitureTotal: w.metrics.furnitureTotal, blockers: w.blockers, compromises: w.compromises,
    };
  }, [facts, room, plan, items, boundary]);
  const activeCreative = useMemo(() => {
    if (creativeAdvice?.creative) return creativeAdvice.creative;
    if (out?.creative?.solutions?.length) return out.creative;
    if (!plan?.rooms?.length) return out?.creative || null;
    return findCreativeSolutions(room, plan, items, { boundary });
  }, [creativeAdvice, out, room, plan, items, boundary]);
  const bad = useMemo(() => {
    const outSet = new Set(boundaryCheck.outsideItemIds);
    if (!facts?.furniture?.problems.length) return outSet.size ? outSet : NONE;
    const left = [...facts.furniture.problems];
    items.forEach((it) => {
      const i = left.findIndex((p) => p.room === it.spec.room && it.id.startsWith(`${p.room}-${p.type}-`));
      if (i >= 0) { left.splice(i, 1); outSet.add(it.id); }
    });
    return outSet;
  }, [facts, items, boundaryCheck]);

  const setRoof = (key, value) => {
    if (!Number.isFinite(value)) return;
    if (key === 'width' || key === 'depth') { setBoundary(null); setDraftPts([]); setDraftClosed(false); setSpaces([]); }
    dispatch(roomActions.setParam({ key, value }));
    if (key === 'width' && live.stair) dispatch(roomActions.patchStair({ x: +Math.max(0, value / 2 - live.stair.w / 2).toFixed(2) }));
  };
  const applyBoundary = (b) => {
    setBoundary(b);
    setDraftPts(b.points);
    setDraftClosed(true);
    setSpaces([]);
    dispatch(roomActions.setParam({ key: 'width', value: b.width }));
    dispatch(roomActions.setParam({ key: 'depth', value: b.depth }));
    if (live.stair) dispatch(roomActions.patchStair({ x: +Math.max(0, b.width / 2 - live.stair.w / 2).toFixed(2) }));
  };
  const clearBoundary = () => {
    setBoundary(null);
    setDraftPts([]);
    setDraftClosed(false);
  };
  /** Auto-commit any valid unclosed boundary (≥ 3 corners) whenever the user closes or leaves the boundary grid. */
  const switchSketchTab = (nextTab) => {
    if (sketchTab === 'boundary' && nextTab !== 'boundary' && !draftClosed && draftPts.length >= 3) {
      const norm = normalizeBoundary(draftPts);
      if (norm) applyBoundary(norm);
    }
    setSketchTab(nextTab);
  };
  const evaluateSpacesNow = (list = spaces) => {
    const res = evaluateSketchedSpaces(live, list, { boundary });
    if (!res.ok) { setError(res.error); return; }
    setError(null);
    setOut(res);
    setPick(0);
  };
  const handleSpacesChange = (next) => {
    setSpaces(next);
    if (next.some((s) => s.type !== 'hall')) {
      const res = evaluateSketchedSpaces(live, next, { boundary });
      if (res.ok) { setOut(res); setPick(0); setError(null); }
    } else if (out?.engine === 'sketch') {
      setOut(null);
    }
  };
  const spacesToBrief = () => {
    const nonHall = spaces.filter((s) => s.type !== 'hall');
    if (!nonHall.length) return;
    const desc = nonHall.map((s) => `${typeOf(s.type).label.toLowerCase()} ${(s.w * s.d).toFixed(1)} m2`).join(', ');
    setText(desc);
    setSketchTab(null);
  };
  const toggleDormer = () => { if (live.dormers.length) for (let i = live.dormers.length - 1; i >= 0; i--) dispatch(roomActions.removeDormer(i)); else dispatch(roomActions.addDormer()); };
  const usePreset = (id) => { const p = PRESETS.find((q) => q.id === id); if (p) { setBoundary(null); setDraftPts([]); setDraftClosed(false); setSpaces([]); dispatch(loadScenario({ name: p.name, note: p.note, room: p.room, items: [] })); } };

  const toTools = () => {
    if (plan && !room.outline) { dispatch(itemsActions.setItems(items)); dispatch(layoutActions.setLayout(plan)); dispatch(uiActions.setGuidedStep(1)); }
    dispatch(uiActions.setView('guided'));
  };

  return (
    <div className="pw">
      <header className="pw-top">
        <h1><Wordmark /></h1>
        <span className="pw-sub-head">plans under a pitched roof: the model proposes, the engine measures</span>
        <div className="pw-top-actions">
          <button type="button" className={sessionMode ? 'on' : ''} onClick={() => setSessionMode((v) => !v)}>
            {sessionMode ? `Sessions · ${curSession.name}` : 'Session mode'}
          </button>
          <button onClick={toTools} title={plan && room.outline ? 'The full tools draw rectangular storeys only, so a plan on a sketched outline stays here.' : undefined}>{plan && !room.outline ? 'Open this plan in the full tools' : 'Full tools'}</button>
        </div>
      </header>
      <main className={`pw-body${sessionMode ? ' with-rail' : ''}`}>
        {sessionMode && (
          <SessionSidebar
            library={library}
            activeProjectId={activeProjectId}
            activeSessionId={activeSessionId}
            activeIterationId={activeIterationId}
            saveStatus={saveStatus}
            serverSyncSeq={serverSyncSeq}
            onSelectProject={handleSelectProject}
            onSelectSession={handleSelectSession}
            onCreateSession={handleCreateSession}
            onDeleteSession={handleDeleteSession}
            onLoadIteration={loadIterationState}
            onSaveIteration={handleSaveIteration}
            onStarIteration={handleStarIteration}
            onDeleteIteration={handleDeleteIteration}
            onImportSessionJson={handleImportSessionJson}
            onExportSession={handleExportSession}
            onResetLibrary={handleResetLibrary}
          />
        )}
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
          <div className="pw-sketch-btns">
            <button type="button" className={sketchTab === 'boundary' ? 'pw-go' : ''} onClick={() => switchSketchTab(sketchTab === 'boundary' ? null : 'boundary')}>
              {sketchTab === 'boundary' ? 'Close boundary grid' : 'Sketch boundary (50 cm)'}
            </button>
            <button type="button" className={sketchTab === 'spaces' ? 'pw-go' : ''} onClick={() => switchSketchTab(sketchTab === 'spaces' ? null : 'spaces')}>
              {sketchTab === 'spaces' ? 'Close space sketcher' : 'Sketch spaces (50 cm)'}
            </button>
          </div>
          <input
            ref={planFileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            style={{ display: 'none' }}
            onChange={(e) => uploadProvidedPlan(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={planBusy || !!busy}
            onClick={() => planFileRef.current?.click()}
            title="Encoder stage: upload a floor plan image so DINO + SAM / walls re-segment it, Qwen semantically checks if it makes sense, and the Decoder can reconstruct a valid pitched-roof plan."
          >
            {planBusy ? 'Encoding: DINO → Qwen…' : 'Upload plan image (DINO → Qwen)'}
          </button>
          {boundary && (
            <p className={boundaryCheck.warnings.length ? 'pw-note bad' : 'pw-note ok'}>
              Sketched boundary: {boundary.width.toFixed(1)} × {boundary.depth.toFixed(1)} m ({boundary.area.toFixed(1)} m²{boundary.isRect ? '' : ', walls follow polygon'}).
              {boundaryCheck.warnings.length > 0 && ` ${boundaryCheck.warnings.length} boundary warning${boundaryCheck.warnings.length === 1 ? '' : 's'}.`}
            </p>
          )}
          {boundary && !boundary.isRect && (
            <p className="pw-note">
              The rooms are planned inside this outline, under one gable roof over its full width and length.
              {onOutline.notes.map((n, i) => <span key={i}> {n}</span>)}
            </p>
          )}
          {spaces.length > 0 && (
            <p className="pw-note ok">
              Sketched {spaces.length} space{spaces.length === 1 ? '' : 's'} on the 50 cm grid (live 3D &amp; fit check active).
            </p>
          )}
          <h2>2. The rooms</h2>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={followUp ? 'Follow-up change, e.g. Make the bathroom 8 m2 or Add a study of 6 m2.' : 'Which rooms do you want under this roof? English or German.'} aria-label="Your request" />
          {out?.state && !stale && (
            <label className="pw-check"><input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} />Follow up on current plan</label>
          )}
          <button className="pw-go" disabled={!text.trim() || !!busy} onClick={() => ask('agent')}>{busy === 'agent' ? `pitchWise is working… ${seconds} s` : followUp && out?.state ? 'Update plan with pitchWise' : 'Ask pitchWise'}</button>
          <button disabled={!text.trim() || !!busy} onClick={() => ask('rules')} title="No language model: the built-in rules read the request. Instant.">{busy === 'rules' ? 'Working…' : 'Quick layout without the model'}</button>
          {error && <p className="pw-note bad" role="alert">{error}</p>}
          {out && <p className={out.engine === 'agent' || out.engine === 'sketch' ? 'pw-note ok' : 'pw-note bad'}>{out.engine === 'agent' ? `Agent run by ${out.model}` : out.engine === 'sketch' ? 'Sketched spaces evaluated by engine' : 'Not an agent run: built-in rules'} · {(out.ms / 1000).toFixed(1)} s{out.note ? ` · ${out.note}` : ''}</p>}
          {stale && <p className="pw-note bad">The roof changed. Ask again to get layouts for it.</p>}
          {out && !out.ok && <p className="pw-note bad">No layout: name the rooms you want.</p>}
          {out && (
            <details>
              <summary>Steps taken ({out.steps.length})</summary>
              <ol className="pw-steps">{out.steps.map((s, i) => <li key={i} className={s.ok ? '' : 'bad'}><b>{STEP_NAMES[s.tool] || s.tool || 'Unreadable reply'}</b><span>{s.by === 'rules' ? 'rules' : 'model'}{s.error ? ` · refused: ${s.error}` : s.why ? ` · ${s.why}` : ''}</span></li>)}</ol>
            </details>
          )}
          <h2>3. Creative furniture &amp; storage</h2>
          <input
            type="text"
            value={creativeGoal}
            onChange={(e) => setCreativeGoal(e.target.value)}
            placeholder="Optional focus (e.g. hidden wardrobe, loft, dormer desk)…"
            aria-label="Creative storage or furniture focus"
            style={{ width: '100%', padding: '6px 8px', border: '1.5px solid #14161c', fontSize: 12, fontFamily: 'inherit', marginBottom: 6 }}
          />
          <button
            type="button"
            disabled={creativeBusy || !!busy}
            onClick={askCreative}
            title="Ask Qwen LLM + geometry engine for sloped-roof furniture, eaves cabinets, dormer nooks, under-stair cupboards, and ridge mezzanines."
          >
            {creativeBusy ? 'Finding creative solutions…' : 'Find creative solutions (Qwen)'}
          </button>
          {creativeAdvice && (
            <p className={creativeAdvice.engine === 'agent' ? 'pw-note ok' : 'pw-note'}>
              {creativeAdvice.engine === 'agent' ? `Creative step by ${creativeAdvice.model}` : 'Engine-measured creative solutions'} · {(creativeAdvice.ms / 1000).toFixed(1)} s
            </p>
          )}
        </section>

        <section className="pw-main" aria-label="Result">
          <div className="pw-bar">
            {plan ? <nav className="pw-tabs">{out.layouts.map((l, i) => <button key={i} className={i === pick ? 'on' : ''} aria-pressed={i === pick} onClick={() => setPick(i)}>Option {l.option} · {l.score}{l.watch?.grade ? ` · ${l.watch.grade}` : ''}</button>)}</nav>
              : <span className="pw-hint">{busy === 'agent' ? 'The model takes several steps: about one to two minutes.' : 'The roof as entered. The rooms appear after a request.'}</span>}
            <label className="pw-turn">Turn<input type="range" min="0" max="359" value={angle} onChange={(e) => setAngle(+e.target.value)} /></label>
          </div>
          <div className="pw-views">
            <figure className={sketching ? 'pw-sketch-fig' : ''}>
              <figcaption className="pw-fig-head">
                <span>{sketchTab === 'spaces' ? 'Sketch spaces (50 cm snap)' : sketchTab === 'boundary' ? 'Sketch boundary (50 cm snap)' : 'Floor plan'}</span>
                <div className="pw-head-actions">
                  <button type="button" className={!sketching ? 'on' : ''} onClick={() => switchSketchTab(null)}>
                    Floor plan
                  </button>
                  <button type="button" className={sketchTab === 'boundary' ? 'on' : ''} onClick={() => switchSketchTab(sketchTab === 'boundary' ? null : 'boundary')}>
                    Boundary
                  </button>
                  <button type="button" className={sketchTab === 'spaces' ? 'on' : ''} onClick={() => switchSketchTab(sketchTab === 'spaces' ? null : 'spaces')}>
                    Spaces
                  </button>
                </div>
              </figcaption>
              {sketching
                ? (
                  <BoundarySketcher
                    room={sketchTab === 'spaces' ? onOutline.room : live}
                    plan={plan}
                    boundary={boundary}
                    pts={draftPts}
                    closed={draftClosed}
                    onPtsChange={setDraftPts}
                    onClosedChange={setDraftClosed}
                    onClearBoundary={clearBoundary}
                    spaces={spaces}
                    tab={sketchTab}
                    onTabChange={switchSketchTab}
                    onApplyBoundary={applyBoundary}
                    onSpacesChange={handleSpacesChange}
                    onEvaluateSpaces={() => { evaluateSpacesNow(); switchSketchTab(null); }}
                    onSpacesToBrief={spacesToBrief}
                    onClose={() => switchSketchTab(null)}
                  />
                )
                : <FloorPlan room={room} plan={plan} items={items} bad={bad} boundary={boundary} showGrid />}
            </figure>
            <figure><figcaption>3D <small>drag to turn</small></figcaption><Axo room={room} plan={plan} items={items} bad={bad} angle={angle} onAngle={setAngle} boundary={boundary} /></figure>
            <figure><figcaption>Exploded axonometric</figcaption><Axo room={room} plan={plan} items={items} bad={bad} angle={angle} onAngle={setAngle} exploded boundary={boundary} /></figure>
          </div>
          {!facts && boundaryCheck.warnings.length > 0 && (
            <div className="pw-facts">
              <div>
                <h2>Boundary warnings ({boundaryCheck.warnings.length})</h2>
                <p className="pw-note bad">Outer walls follow your sketched polygon; check the issues below:</p>
                <ul className="pw-warn">
                  {boundaryCheck.warnings.map((w, i) => <li key={`bw${i}`}>{w}</li>)}
                </ul>
              </div>
            </div>
          )}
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
                <h2>Checks (Architectural Watcher)</h2>
                {activeWatch && (
                  <p className={activeWatch.ok && activeWatch.grade === 'A' ? 'pw-note ok' : activeWatch.ok && activeWatch.grade === 'B' ? 'pw-note part' : 'pw-note bad'}>
                    Watcher grade {activeWatch.grade} ({gradeWord(activeWatch)}) · {facts.topology === 'polygon-fit' ? 'polygon-fit layout' : facts.topology === 'ridge-spine' ? 'ridge-spine corridor' : facts.topology === 'sketched-spaces' ? 'sketched spaces' : facts.topology === 'uploaded-plan' ? 'uploaded plan (DINO → Qwen)' : facts.topology === 'arranged' ? 'arranged during the repair' : 'slicing layout'} · {activeWatch.walkthroughs} walk-through{activeWatch.walkthroughs === 1 ? '' : 's'}.
                    {activeWatch.blockers?.length > 0 && ` Blockers: ${activeWatch.blockers.join('; ')}.`}
                    {activeWatch.compromises?.length > 0 && ` Compromises: ${activeWatch.compromises.join('; ')}.`}
                  </p>
                )}
                {out?.repair && pick === (out.chosen || 1) - 1 && <RepairLog log={out.repair} plan={plan} />}
                {out?.decodedFrom && (
                  <p className="pw-note ok">
                    <b>Encoder → Decoder:</b> Reconstructed from {out.decodedFrom.source} ({out.decodedFrom.encodedBriefText}).
                  </p>
                )}
                {activeWatch && !activeWatch.ok && facts?.topology === 'sketched-spaces' && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '6px 0' }}>
                    <button type="button" className="pw-go" disabled={!!busy} onClick={() => decodeCurrentPlan('rules')}>
                      {busy === 'rules' ? 'Decoding…' : 'Decode sketches into valid plan (Decoder)'}
                    </button>
                    <button type="button" disabled={!!busy} onClick={() => decodeCurrentPlan('agent')}>
                      {busy === 'agent' ? `Qwen Decoder… ${seconds} s` : 'Ask Qwen Decoder'}
                    </button>
                  </div>
                )}
                {boundaryCheck.warnings.length > 0 && (
                  <p className="pw-note bad">Boundary check: {boundaryCheck.warnings.length} warning{boundaryCheck.warnings.length === 1 ? '' : 's'} (walls follow polygon; red pieces breach the boundary).</p>
                )}
                {facts.furniture ? <p className={facts.furniture.problems.length ? 'pw-note bad' : 'pw-note ok'}>Fit check: {facts.furniture.passed} of {facts.furniture.total} pieces pass without a warning{bad.size ? ' (the others are red in the drawings)' : ''}.</p> : <p className="pw-hint">The fit check was not run for this option; the furniture shown is placed but unchecked.</p>}
                <ul className="pw-warn">
                  {boundaryCheck.warnings.map((w, i) => <li key={`b${i}`}><b>Boundary:</b> {w}</li>)}
                  {facts.furniture?.problems.map((p, i) => <li key={`p${i}`}>{p.status === 'warn' ? 'Warning' : p.status === 'fail' ? 'Fails' : 'Not placed'}: {p.piece} in {typeOf(p.roomType).label.toLowerCase()}. {p.issue}</li>)}
                  {[...facts.changes, ...facts.warnings].map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
              {out.semanticReview && (
                <div>
                  <h2>Encoder: Semantic plan review (DINO → Qwen)</h2>
                  <p className={out.semanticReview.verdict === 'SENSIBLE' ? 'pw-note ok' : 'pw-note bad'}>
                    <b>{out.semanticReview.verdict}</b> · {out.semanticReview.makesSense ? 'Plan makes architectural sense' : 'Plan needs architectural fixes'} ({out.semanticReview.engine === 'qwen' ? out.semanticReview.model : 'rule fallback'}).
                  </p>
                  {out.segmentation && (
                    <p className="pw-hint">Segmentation: {out.segmentation.engine} ({out.segmentation.roomsSegmented} rooms · {out.segmentation.note})</p>
                  )}
                  {out.architecture?.encodedBriefText && (
                    <p className="pw-hint"><b>Encoded brief:</b> {out.architecture.encodedBriefText}</p>
                  )}
                  {out.semanticReview.summary && <p className="pw-msg">{out.semanticReview.summary}</p>}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0' }}>
                    <button type="button" className="pw-go" disabled={!!busy} onClick={() => decodeCurrentPlan('rules')}>
                      {busy === 'rules' ? 'Decoding…' : 'Decode into valid pitched-roof plan (Decoder)'}
                    </button>
                    <button type="button" disabled={!!busy} onClick={() => decodeCurrentPlan('agent')}>
                      {busy === 'agent' ? `Qwen Decoder… ${seconds} s` : 'Decode with Qwen LLM'}
                    </button>
                  </div>
                  {out.semanticReview.strengths?.length > 0 && (
                    <ul className="pw-warn">
                      {out.semanticReview.strengths.map((s, i) => <li key={`st${i}`}><b>Good:</b> {s}</li>)}
                      {out.semanticReview.semanticIssues?.map((s, i) => <li key={`si${i}`}><b>Issue:</b> {s}</li>)}
                      {out.semanticReview.suggestedFixes?.map((s, i) => <li key={`sf${i}`}><b>Fix:</b> {s}</li>)}
                    </ul>
                  )}
                  {!out.semanticReview.strengths?.length && (out.semanticReview.semanticIssues?.length > 0 || out.semanticReview.suggestedFixes?.length > 0) && (
                    <ul className="pw-warn">
                      {out.semanticReview.semanticIssues?.map((s, i) => <li key={`si${i}`}><b>Issue:</b> {s}</li>)}
                      {out.semanticReview.suggestedFixes?.map((s, i) => <li key={`sf${i}`}><b>Fix:</b> {s}</li>)}
                    </ul>
                  )}
                </div>
              )}
              {out.message && !out.semanticReview && (
                <div>
                  <h2>The model’s explanation (option {out.chosen})</h2>
                  <p className="pw-msg">{out.message}</p>
                  {out.unverified.length > 0 && <p className="pw-note bad">Numbers not found in the request or the tool results: {out.unverified.join(', ')}</p>}
                </div>
              )}
              {activeCreative && (
                <div>
                  <h2>Creative furniture &amp; storage</h2>
                  <p className="pw-note ok">
                    Custom eaves &amp; built-in storage: <b>{activeCreative.customStorageM3 ?? activeCreative.storageM3} m³</b> ({activeCreative.customStorageM2 ?? activeCreative.storageM2} m² across {(activeCreative.solutions || []).length} measured ideas).
                  </p>
                  {creativeAdvice?.message && (
                    <p className="pw-msg" style={{ marginTop: 6 }}>{creativeAdvice.message}</p>
                  )}
                  {creativeAdvice?.unverified?.length > 0 && (
                    <p className="pw-note bad">Unverified numbers in creative note: {creativeAdvice.unverified.join(', ')}</p>
                  )}
                  {!activeCreative.neufert && (
                    <p className={activeCreative.mezzanine ? 'pw-note ok' : 'pw-hint'}>
                      {activeCreative.mezzanine ? `Ridge mezzanine: ${activeCreative.mezzM2} m² at deck ${activeCreative.mezzanine.deckHeight} m (${activeCreative.mezzanine.freeAbove} m free above), without counting a way up.` : 'Roof too low for a ridge mezzanine (needs ≥ 2.1 m deck + ≥ 1.0 m above).'}
                    </p>
                  )}
                  {activeCreative.neufert && (
                    <div className="pw-neufert">
                      <p className="pw-note ok">Checked with Neufert: <b>{activeCreative.neufert.storageM3} m³</b> of eaves storage that a person can reach, clear of the beds, desks and fixtures in the plan.</p>
                      <ul className="pw-warn">
                        {activeCreative.neufert.storage.map((u) => (
                          <li key={`${u.side}${u.y0}`}><b>{u.roomLabel} · {u.use}</b>, {u.side} eaves: {(u.y1 - u.y0).toFixed(2)} m long, {u.depth.toFixed(2)} m deep, {u.height.toFixed(2)} m high, {u.m3.toFixed(1)} m³{u.replaces?.length ? `, in place of the ${u.replaces.join(' and ')} drawn there` : ''} ({pagesOf(u.cites)}).</li>
                        ))}
                        {activeCreative.neufert.mezzanine ? (
                          <li><b>Mezzanine for {{ sleep: 'sleeping', work: 'working', storage: 'storage' }[activeCreative.neufert.mezzanine.use]}</b>: {activeCreative.neufert.mezzM2} m², deck at {activeCreative.neufert.mezzanine.deckHeight.toFixed(2)} m, {activeCreative.neufert.mezzanine.ridgeFree.toFixed(2)} m free under the ridge. Way up: {activeCreative.neufert.mezzanine.wayLabel}, {activeCreative.neufert.mezzanine.wayWide.toFixed(2)} × {activeCreative.neufert.mezzanine.wayRun.toFixed(2)} m, {activeCreative.neufert.mezzanine.roomLabel}. Guard rail {activeCreative.neufert.mezzanine.guard?.height.toFixed(2)} m ({pagesOf(activeCreative.neufert.mezzanine.cites)}).</li>
                        ) : <li><b>Mezzanine</b>: no deck with a way up fits this roof and this plan.</li>}
                      </ul>
                    </div>
                  )}
                  {activeCreative.solutions?.length > 0 && (
                    <ul className="pw-warn">
                      {activeCreative.solutions.slice(0, 6).map((sol) => (
                        <li key={sol.id}><b>{sol.roomLabel} · {sol.title}</b> — {sol.measured}.</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {out.roofSuggestions && (
                <div>
                  <h2>Roof change options</h2>
                  <p className="pw-hint">Now: {Math.round(out.roofSuggestions.base.share * 100)}% usable floor.</p>
                  <ul className="pw-warn">
                    {out.roofSuggestions.options.map((o) => (
                      <li key={o.id}><b>{o.label}</b>{o.id === out.roofSuggestions.bestOption ? ' (best)' : ''}: {Math.round(o.share * 100)}% floor ({o.dShare >= 0 ? '+' : ''}{Math.round(o.dShare * 100)} pts){o.score != null ? `, score ${Math.round(o.score * 100)}` : ''}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          <p className="pw-limit">Concept layout, not a permit drawing. Thresholds are planning rules of thumb. The 3D views are simple massing: walls cut, windows shown on the plan only.{plan?.newWindows ? ' Orange windows are new: the plan needs them.' : ''}</p>
        </section>
      </main>
    </div>
  );
}
