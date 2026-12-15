// LCA-inspired Session Mode rail for pitchWise:
// Projects -> Sessions (+ named new session, delete, persist to server SQLite & disk) -> Saved Iterations (+ save, star, delete) + Test Session loader.
import { useEffect, useState } from 'react';

export default function SessionSidebar({
  library,
  activeProjectId,
  activeSessionId,
  activeIterationId,
  saveStatus,
  serverSyncSeq = 0,
  onSelectProject,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
  onLoadIteration,
  onSaveIteration,
  onStarIteration,
  onDeleteIteration,
  onImportSessionJson,
  onExportSession,
  onResetLibrary,
}) {
  const [iterLabel, setIterLabel] = useState('');
  const [creatingSession, setCreatingSession] = useState(false);
  const [newSessName, setNewSessName] = useState('');
  const [serverTests, setServerTests] = useState([]);
  const [statusMsg, setStatusMsg] = useState(null);

  const curProject = library.projects.find((p) => p.id === activeProjectId) || library.projects[0];
  const curSession = curProject.sessions.find((s) => s.id === activeSessionId) || curProject.sessions[0];

  useEffect(() => {
    fetch('/api/sessions/tests')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.sessions) setServerTests(j.sessions); })
      .catch(() => {});
  }, [serverSyncSeq]);

  const handleSave = (e) => {
    e.preventDefault();
    onSaveIteration(iterLabel.trim());
    setIterLabel('');
  };

  const handleCreateSubmit = (e) => {
    e.preventDefault();
    onCreateSession(newSessName.trim());
    setNewSessName('');
    setCreatingSession(false);
  };

  const handleUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        onImportSessionJson(String(reader.result), file.name.replace(/\.json$/i, ''));
        setStatusMsg(`Loaded ${file.name}`);
      } catch (err) {
        setStatusMsg(`Import failed: ${err.message}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleLoadServerTest = (e) => {
    const id = e.target.value;
    if (!id) return;
    const found = serverTests.find((t) => t.id === id);
    if (found) {
      try {
        onImportSessionJson(found.data, found.label);
        setStatusMsg(`Loaded: ${found.label}`);
      } catch (err) {
        setStatusMsg(`Failed: ${err.message}`);
      }
    }
    e.target.value = '';
  };

  const banner = statusMsg || saveStatus;

  return (
    <aside className="pw-rail" aria-label="Session mode: Projects, Test Sessions and Saved Iterations">
      {/* Header + JSON import/export */}
      <div className="pw-rail-head">
        <div>
          <strong className="pw-rail-title">SESSION MODE</strong>
          <small className="pw-rail-sub">saved to server &amp; disk</small>
        </div>
        <div className="pw-rail-tools">
          <label className="pw-mini-btn" title="Import pitchWise session, Qwen run, or benchmark JSON">
            + JSON
            <input type="file" accept=".json" hidden onChange={handleUpload} />
          </label>
          <button type="button" className="pw-mini-btn" onClick={onExportSession} title="Export active session as JSON">
            Export
          </button>
        </div>
      </div>

      {/* Load real test sessions from server/eval, presentation/data, and server/data/sessions */}
      {serverTests.length > 0 && (
        <div className="pw-rail-section">
          <div className="pw-sec-head">
            <span>LOAD TEST / SAVED</span>
            <span>{serverTests.length}</span>
          </div>
          <select className="pw-test-select" value="" onChange={handleLoadServerTest} aria-label="Load server test session">
            <option value="">Load test or saved session…</option>
            {serverTests.map((t) => (
              <option key={t.id} value={t.id}>{t.label} ({t.file})</option>
            ))}
          </select>
        </div>
      )}

      {banner && <p className="pw-rail-msg">{banner}</p>}

      {/* 1. Projects */}
      <div className="pw-rail-section">
        <div className="pw-sec-head">
          <span>PROJECTS</span>
          <span>{library.projects.length}</span>
        </div>
        <div className="pw-proj-list">
          {library.projects.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`pw-proj-item${p.id === curProject.id ? ' active' : ''}`}
              onClick={() => onSelectProject(p.id)}
            >
              <span className="pw-proj-cover" style={{ background: p.color }}>
                {p.name.slice(0, 2).toUpperCase()}
              </span>
              <span className="pw-proj-info">
                <strong>{p.name}</strong>
                <small>{p.sessions.length} session{p.sessions.length === 1 ? '' : 's'} · {p.meta}</small>
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 2. Sessions */}
      <div className="pw-rail-section">
        <div className="pw-sec-head">
          <span>SESSIONS</span>
          <button
            type="button"
            className="pw-link-btn"
            onClick={() => setCreatingSession((v) => !v)}
          >
            {creatingSession ? 'Cancel' : '+ NEW'}
          </button>
        </div>
        {creatingSession && (
          <form className="pw-save-bar" onSubmit={handleCreateSubmit}>
            <input
              className="pw-save-input"
              placeholder="New session name…"
              value={newSessName}
              onChange={(e) => setNewSessName(e.target.value)}
              autoFocus
            />
            <button type="submit" className="pw-go pw-save-btn">Create</button>
          </form>
        )}
        <div className="pw-sess-row">
          {curProject.sessions.map((s) => (
            <span key={s.id} className={`pw-sess-pill${s.id === curSession.id ? ' active' : ''}`}>
              <button
                type="button"
                className="pw-sess-chip-btn"
                onClick={() => onSelectSession(s.id)}
              >
                {s.name}
              </button>
              {curProject.sessions.length > 1 && (
                <button
                  type="button"
                  className="pw-sess-del"
                  title={`Delete session ${s.name}`}
                  onClick={() => onDeleteSession(s.id)}
                >
                  ✕
                </button>
              )}
            </span>
          ))}
        </div>
      </div>

      {/* 3. Iterations tracklist */}
      <div className="pw-rail-section pw-rail-grow">
        <div className="pw-sec-head">
          <span>ITERATIONS</span>
          <span>{curSession.iterations.length} SAVED</span>
        </div>
        <div className="pw-iter-list">
          {curSession.iterations.map((it) => {
            const isActive = it.id === activeIterationId;
            return (
              <div
                key={it.id}
                role="button"
                tabIndex={0}
                className={`pw-iter-card${isActive ? ' active' : ''}${it.isFailed ? ' failed' : ''}${it.isLikely ? ' likely' : ''}`}
                onClick={() => onLoadIteration(it)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onLoadIteration(it); } }}
              >
                <div className="pw-iter-top">
                  <div className="pw-iter-play">
                    <span className={`pw-play-dot${it.isFailed ? ' fail' : isActive ? ' on' : ''}`}>
                      {isActive ? '❚❚' : it.isFailed ? '!' : '▶'}
                    </span>
                    <span className="pw-iter-name">{it.name}</span>
                  </div>
                  <div className="pw-iter-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className={`pw-icon-mini${it.isLikely ? ' starred' : ''}`}
                      title="Mark as Likely baseline"
                      onClick={() => onStarIteration(it.id)}
                    >
                      {it.isLikely ? '★' : '☆'}
                    </button>
                    {curSession.iterations.length > 1 && (
                      <button
                        type="button"
                        className="pw-icon-mini"
                        title="Delete iteration"
                        onClick={() => onDeleteIteration(it.id)}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
                <div className="pw-iter-metrics">
                  {it.isFailed ? (
                    <span className="c-fail">WATCHER FAIL</span>
                  ) : (
                    <span className="c-ok">Score {it.score}{it.grade ? ` · ${it.grade}` : ''}</span>
                  )}
                  <span>{it.passed}/{it.total} fit</span>
                  {it.isFailed ? (
                    <span className="pw-tag-fail">✗ FAIL</span>
                  ) : it.isLikely ? (
                    <span className="pw-tag-likely">LIKELY</span>
                  ) : (
                    <span className="pw-iter-time">{it.savedAt}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Save current state as a new iteration */}
      <form className="pw-save-bar" onSubmit={handleSave}>
        <input
          className="pw-save-input"
          placeholder="Name iteration…"
          value={iterLabel}
          onChange={(e) => setIterLabel(e.target.value)}
        />
        <button type="submit" className="pw-go pw-save-btn">+ Save</button>
      </form>
      <button type="button" className="pw-reset-btn" onClick={onResetLibrary}>Reset default test sessions</button>
    </aside>
  );
}
