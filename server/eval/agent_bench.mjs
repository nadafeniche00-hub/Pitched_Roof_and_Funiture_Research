// 20-request benchmark comparing the fixed 3-step baseline (runFixed) against pitchWise agent tool-use
// (choosing among layout options + calling repair_furniture + suggest_roof_options, or calling live Qwen with --live).
//
//   node server/eval/agent_bench.mjs                        # offline: fixed baseline vs tool-using repair controller (deterministic, reproducible)
//   node --env-file=server/.env server/eval/agent_bench.mjs --live   # live Qwen on GX10 vs fixed baseline
//
// Writes server/eval/agent_bench_results.json with per-request and aggregate metrics.
import { writeFileSync } from 'node:fs';
import { PRESETS } from '../../shared/presets.js';
import { parseBriefText } from '../../shared/briefText.js';
import { runFixed, runPitchWise } from '../pitchwise.js';
import { configured, modelName } from '../ai.js';

const LIVE = process.argv.includes('--live');
const byId = Object.fromEntries(PRESETS.map((p) => [p.id, p.room]));

// 20 diverse requests across English & German, generous/median/typical/shallow roofs, small & large briefs, and tight fits
export const BENCH_CASES = [
  { id: 'b01', roof: 'median', text: 'Two bedrooms, a bathroom next to the main bedroom, and a small study of 6 m2.' },
  { id: 'b02', roof: 'median', text: 'Zwei Schlafzimmer, ein Bad neben dem Schlafzimmer und ein Arbeitszimmer 7 qm.' },
  { id: 'b03', roof: 'median', text: 'One bedroom 14 m2, a living room 20 m2, kitchen 9 m2, and a bathroom 5 m2.' },
  { id: 'b04', roof: 'median', text: 'Three bedrooms (12, 10, 10 m2), one bathroom 5 m2, and a WC.' },
  { id: 'b05', roof: 'median', text: 'A bedroom, a child room, a study 8 m2, a bath 5 m2, and storage 4 m2.' },
  { id: 'b06', roof: 'typical', text: 'Two bedrooms, a bathroom and a study of 8 m2.' },
  { id: 'b07', roof: 'typical', text: 'Wohnzimmer 18 qm, Küche 8 qm, Schlafzimmer 12 qm, Bad 5 qm.' },
  { id: 'b08', roof: 'typical', text: 'A studio attic: living room 18 m2, bedroom 12 m2, kitchen 8 m2, bath 5 m2, storage 3 m2.' },
  { id: 'b09', roof: 'typical', text: 'Two child rooms of 10 m2 each, a bedroom 13 m2, and a bath 5 m2.' },
  { id: 'b10', roof: 'typical', text: 'One bedroom 15 m2, a study 9 m2, a bath 6 m2, and a WC 2.5 m2.' },
  { id: 'b11', roof: 'generous', text: 'One bedroom 12 m2, a bathroom 5 m2, and a study 7 m2.' },
  { id: 'b12', roof: 'generous', text: 'Schlafzimmer 11 qm, Kinderzimmer 10 qm und Bad 4.5 qm.' },
  { id: 'b13', roof: 'generous', text: 'Living room 15 m2, kitchen 7 m2, and a bathroom 4 m2.' },
  { id: 'b14', roof: 'generous', text: 'Two bedrooms and a bath.' },
  { id: 'b15', roof: 'generous', text: 'A bedroom 11 m2, study 7 m2, bath 4.5 m2, storage 3 m2.' },
  { id: 'b16', roof: 'shallow', text: 'One bedroom 10 m2 and a bathroom 4 m2.' },
  { id: 'b17', roof: 'shallow', text: 'A study 8 m2 and storage 4 m2.' },
  { id: 'b18', roof: 'median', text: 'Ein Schlafzimmer 14 qm, Kinderzimmer 11 qm, Wohnzimmer 18 qm, Bad 5 qm.' },
  { id: 'b19', roof: 'typical', text: 'A bedroom 13 m2, kitchen 9 m2, living room 16 m2, bath 5 m2, and study 7 m2.' },
  { id: 'b20', roof: 'median', text: 'Bedroom 12 m2, child room 10 m2, bath 5 m2, kitchen 8 m2, storage 4 m2.' },
];

/** Deterministic tool-using policy: uses the exact runPitchWise JSON tool protocol to inspect options and repair furniture. */
function policyAgent(request) {
  let stage = 'brief';
  let options = [];
  let optIdx = 0;
  const scores = new Map();
  let repairedBest = false;
  let checkedRoof = false;

  return async (messages) => {
    const last = messages.at(-1)?.content || '';
    const obsMatch = last.match(/^Result of (\w+): ([\s\S]+)$/);
    const tool = obsMatch?.[1];
    const obs = obsMatch ? JSON.parse(obsMatch[2]) : null;

    if (stage === 'brief') {
      stage = 'gen';
      return JSON.stringify({ tool: 'set_brief', args: parseBriefText(request).brief, why: 'record brief' });
    }
    if (stage === 'gen') {
      stage = 'furnish';
      return JSON.stringify({ tool: 'generate_layouts', args: { seed: 1 }, why: 'generate candidates' });
    }
    if (tool === 'generate_layouts' && obs?.layouts) {
      options = obs.layouts.map((l) => ({ option: l.option, score: l.score, missing: l.missing.length }));
      optIdx = 0;
    }
    if (tool === 'furnish_layout' && obs && !obs.error) {
      scores.set(obs.option, { passed: obs.passedFitCheck, total: obs.total, problems: obs.problems.length });
      optIdx++;
    }
    if (tool === 'repair_furniture' && obs && !obs.error) {
      scores.set(obs.option, { passed: obs.afterPassed, total: obs.total, problems: obs.remainingProblems.length });
      repairedBest = true;
    }
    if (tool === 'suggest_roof_options') checkedRoof = true;

    // Furnish up to 3 options so the agent compares real fit-check results instead of blindly taking option 1
    if (optIdx < Math.min(options.length, 3)) {
      const o = options[optIdx].option;
      return JSON.stringify({ tool: 'furnish_layout', args: { option: o }, why: `check furniture fit on option ${o}` });
    }
    // Rank furnished options by: fewest missing rooms -> highest pass rate -> highest layout score
    const ranked = options
      .filter((o) => scores.has(o.option))
      .sort((a, b) => {
        const sa = scores.get(a.option), sb = scores.get(b.option);
        const pa = sa.total ? sa.passed / sa.total : 1, pb = sb.total ? sb.passed / sb.total : 1;
        return a.missing - b.missing || pb - pa || b.score - a.score;
      });
    const best = ranked[0] || { option: 1, score: 0, missing: 0 };
    const bestFit = scores.get(best.option) || { passed: 0, total: 0, problems: 0 };
    if (!repairedBest && bestFit.problems > 0) {
      return JSON.stringify({ tool: 'repair_furniture', args: { option: best.option, attempts: 10 }, why: 'repair fit-check failures' });
    }
    if (!checkedRoof && (best.missing > 0 || bestFit.problems > 0)) {
      return JSON.stringify({ tool: 'suggest_roof_options', args: {}, why: 'measure roof changes that improve fit' });
    }
    return JSON.stringify({
      tool: 'finish',
      args: { option: best.option, message: `Selected option ${best.option} (score ${best.score}) with ${bestFit.passed} of ${bestFit.total} furniture pieces passing.` },
      why: 'return best checked option',
    });
  };
}

function summarizeRun(res) {
  if (!res.ok) return { ok: false, score: 0, passed: 0, total: 0, passRate: 0, problems: 0, missing: 0, steps: res.steps.length, ms: res.ms };
  const l = res.layouts[(res.chosen || 1) - 1];
  const f = l.furniture || { passed: 0, total: 0, problems: [] };
  return {
    ok: true,
    chosen: res.chosen,
    score: l.score,
    passed: f.passed,
    total: f.total,
    passRate: f.total ? +(f.passed / f.total).toFixed(4) : 1,
    problems: f.problems.length,
    missing: l.missing.reduce((a, m) => a + (m.asked - m.delivered), 0),
    steps: res.steps.length,
    ms: res.ms,
    roofSuggested: !!res.roofSuggestions,
  };
}

if (LIVE && !configured()) {
  console.error('LIVE mode needs LLM_URL, LLM_API_KEY and LLM_MODEL in server/.env');
  process.exit(2);
}

const rows = [];
for (const c of BENCH_CASES) {
  const room = byId[c.roof];
  const fixed = summarizeRun(runFixed(c.text, room));
  const agentRes = LIVE
    ? await runPitchWise(c.text, room)
    : await runPitchWise(c.text, room, { ask: policyAgent(c.text) });
  const agent = summarizeRun(agentRes);
  rows.push({ id: c.id, roof: c.roof, text: c.text, fixed, agent, deltaPassed: agent.passed - fixed.passed, deltaScore: agent.score - fixed.score });
  console.log(`${c.id} (${c.roof.padEnd(8)}): fixed score=${fixed.score} fit=${fixed.passed}/${fixed.total} | agent opt=${agent.chosen} score=${agent.score} fit=${agent.passed}/${agent.total} (${agent.passed - fixed.passed >= 0 ? '+' : ''}${agent.passed - fixed.passed} fit)`);
}

const agg = (key) => {
  const ok = rows.filter((r) => r[key].ok);
  const totPass = ok.reduce((a, r) => a + r[key].passed, 0);
  const totAll = ok.reduce((a, r) => a + r[key].total, 0);
  const zeroProb = ok.filter((r) => r[key].problems === 0).length;
  return {
    solved: ok.length,
    meanScore: +(ok.reduce((a, r) => a + r[key].score, 0) / Math.max(ok.length, 1)).toFixed(2),
    passedPieces: totPass,
    totalPieces: totAll,
    piecePassRate: +(totPass / Math.max(totAll, 1)).toFixed(4),
    zeroProblemPlans: zeroProb,
    meanMs: Math.round(ok.reduce((a, r) => a + r[key].ms, 0) / Math.max(ok.length, 1)),
  };
};

const report = {
  mode: LIVE ? `live (${modelName()})` : 'offline-policy (deterministic tool-using agent)',
  cases: rows.length,
  at: new Date().toISOString(),
  fixed: agg('fixed'),
  agent: agg('agent'),
  improvedFitCount: rows.filter((r) => r.deltaPassed > 0).length,
  worseFitCount: rows.filter((r) => r.deltaPassed < 0).length,
  rows,
};

writeFileSync(new URL('./agent_bench_results.json', import.meta.url), JSON.stringify(report, null, 1));
console.log('\nSUMMARY:\n' + JSON.stringify({ mode: report.mode, fixed: report.fixed, agent: report.agent, improvedFitCount: report.improvedFitCount, worseFitCount: report.worseFitCount }, null, 2));
