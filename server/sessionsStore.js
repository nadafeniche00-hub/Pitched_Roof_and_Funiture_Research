// SQLite + JSON-file persistence for pitchWise Session Mode (saved sessions & iterations).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';

const SESSIONS_DIR = process.env.SESSIONS_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'sessions');
fs.mkdirSync(SESSIONS_DIR, { recursive: true });

const safeFile = (id) => `${String(id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}.json`;

const qList = db.prepare('SELECT id, project_id AS projectId, name, data, updated_at AS updatedAt FROM pitchwise_sessions ORDER BY updated_at DESC');
const qGet = db.prepare('SELECT id, project_id AS projectId, name, data, updated_at AS updatedAt FROM pitchwise_sessions WHERE id = ?');
const qUpsert = db.prepare(`
  INSERT INTO pitchwise_sessions (id, project_id, name, data, updated_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    project_id = excluded.project_id,
    name = excluded.name,
    data = excluded.data,
    updated_at = excluded.updated_at
`);
const qDel = db.prepare('DELETE FROM pitchwise_sessions WHERE id = ?');

const inflate = (row) => {
  if (!row) return null;
  const parsed = JSON.parse(row.data);
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    iterations: Array.isArray(parsed.iterations) ? parsed.iterations : [],
    updatedAt: row.updatedAt,
  };
};

export function listSavedSessions() {
  return qList.all().map(inflate);
}

export function getSavedSession(id) {
  return inflate(qGet.get(String(id)));
}

export function saveSessionRecord(input) {
  if (!input || typeof input !== 'object') throw new Error('session body required');
  const id = String(input.id || `sess_${Date.now()}`).slice(0, 64);
  const projectId = String(input.projectId || 'proj_custom').slice(0, 64);
  const name = String(input.name || 'Untitled Session').trim().slice(0, 60) || 'Untitled Session';
  const iterations = Array.isArray(input.iterations) ? input.iterations.slice(0, 50) : [];
  const now = new Date().toISOString();
  qUpsert.run(id, projectId, name, JSON.stringify({ iterations }), now);

  // Also keep a human-readable JSON copy on disk in server/data/sessions/
  const record = { id, projectId, name, updatedAt: now, iterations };
  try {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
    fs.writeFileSync(path.join(SESSIONS_DIR, safeFile(id)), JSON.stringify(record, null, 2));
  } catch (e) { console.error('session json backup failed', e); }
  return record;
}

export function deleteSavedSession(id) {
  const sid = String(id);
  const { changes } = qDel.run(sid);
  const fp = path.join(SESSIONS_DIR, safeFile(sid));
  if (fs.existsSync(fp)) {
    try { fs.unlinkSync(fp); } catch { /* ignore */ }
  }
  return changes > 0;
}

export function sessionsDir() {
  return SESSIONS_DIR;
}
