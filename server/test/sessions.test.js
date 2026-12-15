import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildInitialSessionLibrary, parseSessionJson } from '../../shared/testSessions.js';

test('buildInitialSessionLibrary preloads projects, sessions, and valid + failing test iterations', () => {
  const lib = buildInitialSessionLibrary();
  assert.ok(lib.projects.length >= 2);
  const core = lib.projects[0].sessions.find((s) => s.id === 'sess_core');
  assert.ok(core && core.iterations.length === 4);
  assert.ok(core.iterations.some((it) => it.isLikely));
  assert.ok(core.iterations.some((it) => it.isFailed), 'includes a shallow-roof failure test case');
  assert.ok(core.iterations.some((it) => it.snapshot.boundary && !it.snapshot.boundary.isRect && it.snapshot.spaces.length >= 3));
  assert.ok(core.iterations.some((it) => it.mezzM2 > 0), 'includes a steep roof with feasible mezzanine');
  // Every non-roof-limit design iteration and every offered option (Option 1..3) must pass Watcher with zero walk-throughs
  for (const p of lib.projects) {
    for (const s of p.sessions) {
      for (const it of s.iterations) {
        if (it.id === 'it_shallow_fail') continue;
        assert.equal(it.isFailed, false, `${it.name} should pass Watcher`);
        const lays = it.snapshot?.out?.layouts || [];
        assert.ok(lays.length >= 1, `${it.name} should have at least 1 layout`);
        for (const l of lays) {
          assert.equal(l.watch?.ok, true, `${it.name} Option ${l.option} must pass Watcher (got ${l.watch?.grade})`);
          assert.equal(l.watch?.walkthroughs, 0, `${it.name} Option ${l.option} must have 0 walk-throughs`);
        }
      }
    }
  }
});

test('parseSessionJson loads sample_test_session.json, recorded pitchwise_run.json, and agent_bench_results.json', () => {
  const sampleRaw = fs.readFileSync(new URL('../eval/sample_test_session.json', import.meta.url), 'utf8');
  const s1 = parseSessionJson(sampleRaw, 'Sample');
  assert.equal(s1.iterations.length, 3);
  assert.ok(s1.iterations[0].score > 0);
  assert.equal(s1.iterations[1].snapshot.spaces.length, 3);

  const runRaw = fs.readFileSync(new URL('../../presentation/data/pitchwise_run.json', import.meta.url), 'utf8');
  const s2 = parseSessionJson(runRaw, 'Qwen Run');
  assert.equal(s2.iterations.length, 1);
  assert.equal(s2.iterations[0].score, 73);
  assert.equal(s2.iterations[0].snapshot.out.model, 'qwen3.8-27b');

  const benchRaw = fs.readFileSync(new URL('../eval/agent_bench_results.json', import.meta.url), 'utf8');
  const s3 = parseSessionJson(benchRaw, 'Bench');
  assert.equal(s3.iterations.length, 8);
  assert.ok(s3.iterations.every((it) => it.snapshot.out.ok));
});

test('sessionsStore persists new sessions and iterations to SQLite + disk JSON and deletes cleanly', async () => {
  const { saveSessionRecord, getSavedSession, listSavedSessions, deleteSavedSession, sessionsDir } = await import('../sessionsStore.js');
  const id = `test_sess_${Date.now()}`;
  const saved = saveSessionRecord({
    id,
    projectId: 'proj_custom',
    name: 'Test Persistent Session',
    iterations: [{ id: 'it1', name: 'Iter 1', score: 80, passed: 8, total: 9 }],
  });
  assert.equal(saved.id, id);
  assert.equal(getSavedSession(id).iterations.length, 1);
  assert.ok(listSavedSessions().some((s) => s.id === id));
  assert.equal(fs.existsSync(new URL(`file:///${sessionsDir().replace(/\\/g, '/')}/${id}.json`)), true);

  // Add a second iteration (upsert)
  saveSessionRecord({
    id,
    projectId: 'proj_custom',
    name: 'Test Persistent Session',
    iterations: [
      { id: 'it2', name: 'Iter 2', score: 86, passed: 9, total: 9 },
      { id: 'it1', name: 'Iter 1', score: 80, passed: 8, total: 9 },
    ],
  });
  assert.equal(getSavedSession(id).iterations.length, 2);

  // Clean up test row & file
  assert.equal(deleteSavedSession(id), true);
  assert.equal(getSavedSession(id), null);
});
