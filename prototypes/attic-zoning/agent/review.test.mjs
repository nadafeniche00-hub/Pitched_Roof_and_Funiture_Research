import test from 'node:test';
import assert from 'node:assert/strict';
import { CASES } from './cases.mjs';
import { pageHtml, summarise, version } from './review.mjs';

test('the page script has no syntax error', () => {
  const html = pageHtml(CASES);
  assert.doesNotThrow(() => new Function(html.split('<script>')[1].split('</script>')[0]));
});

test('the summary counts blind picks and lists what needs discussion', () => {
  const review = {
    version: version(CASES), reviewer: 'R1',
    answers: {
      M1: { action: 'request_measurement', about: 'roof.pitch_deg', revealed: true, verdict: 'agree' },
      M2: { action: 'place', revealed: true, verdict: 'agree' },
      M3: { action: 'ask_user', about: 'goal.use', revealed: true, verdict: 'debatable', comment: 'depends' },
      M4: { action: 'propose' }, // never revealed: not counted
    },
  };
  const result = summarise(CASES, [review, { version: 'old', reviewer: 'R0', answers: {} }]);
  assert.deepEqual(result.blind.R1, { good: 2, harmful: 1, unlisted: 0, notAnswered: 27 });
  assert.deepEqual(result.needsDiscussion.map((d) => d.id), ['M2', 'M3']);
  assert.equal(result.ignoredOldVersion, 1);
});

test('editing a case changes the version', () => {
  assert.notEqual(version(CASES), version([{ ...CASES[0], message: 'changed' }, ...CASES.slice(1)]));
});
