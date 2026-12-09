// The shared attic record: every fact keeps ALL its observations, with where each came from.
// The status of a fact is computed by code from the observations; no model writes it.
export const SOURCES = {
  measured:  'someone measured it for this attic',
  confirmed: 'the user checked it when asked directly (can settle a conflict)',
  user:      'the user mentioned it, possibly from memory',
  document:  'read from a drawing or file, which may be outdated',
  detected:  'found by a vision tool',
  assumed:   'a default chosen by the agent',
};

export const KEYS = [
  'roof.shape', 'roof.pitch_deg', 'roof.width_m', 'roof.length_m', 'roof.knee_m',
  'stair.position', 'chimney.present', 'chimney.position', 'chimney.size_m',
  'window.position', 'beam.present', 'beam.clear_height_m', 'floor.condition',
  'goal.use', 'goal.items', 'goal.mezzanine', 'goal.priority', 'location.state',
];

// What an agent may do next. "about" names a record key or a topic.
export const ACTIONS = {
  ask_user:     'ask the person one question',
  request_measurement: 'ask for a dimension to be measured',
  request_photo: 'ask for another picture',
  run_vision:   'run a vision tool on a picture already provided',
  calculate:    'run a geometry calculation (heights, mezzanine)',
  place:        'run the placement solver',
  propose:      'give a proposal, naming its assumptions and open points',
  explain_limit: 'say what cannot be done and offer an alternative',
  refer_expert: 'say that a qualified person must decide',
};

// Goals and wishes belong to the user: their word settles them.
const isGoal = (key) => key.startsWith('goal.');

export function observation(value, source, { plusMinus = 0, ref = null, supersedes = false } = {}) {
  if (!Object.hasOwn(SOURCES, source)) throw new Error(`unknown source: ${source}`);
  return { value, source, plusMinus, ref, supersedes };
}

function differ(a, b) {
  if (typeof a.value === 'number' && typeof b.value === 'number')
    return Math.abs(a.value - b.value) > a.plusMinus + b.plusMinus + 1e-9;
  return JSON.stringify(a.value) !== JSON.stringify(b.value);
}

// unknown | assumed | unverified | confirmed | conflicting
export function status(key, observations = []) {
  // an observation that supersedes (only a direct confirmation may) discards what came before it
  let from = 0;
  observations.forEach((o, i) => { if (o.supersedes && o.source === 'confirmed') from = i; });
  const live = observations.slice(from).filter((o) => o.value !== null);
  if (!live.length) return 'unknown';
  // a default never conflicts with real evidence; it is simply outranked
  const evidence = live.filter((o) => o.source !== 'assumed');
  if (!evidence.length) return 'assumed';
  if (evidence.some((a, i) => evidence.slice(i + 1).some((b) => differ(a, b)))) return 'conflicting';
  const settles = isGoal(key) ? ['user', 'confirmed'] : ['measured', 'confirmed'];
  return evidence.some((o) => settles.includes(o.source)) ? 'confirmed' : 'unverified';
}

export function statuses(record) {
  return Object.fromEntries(Object.entries(record).map(([k, list]) => [k, status(k, list)]));
}

export function validateRecord(record) {
  const errors = [];
  for (const [key, list] of Object.entries(record)) {
    if (!KEYS.includes(key)) errors.push(`unknown key: ${key}`);
    if (!Array.isArray(list)) { errors.push(`${key}: observations must be a list`); continue; }
    for (const o of list) {
      if (!Object.hasOwn(SOURCES, o.source)) errors.push(`${key}: unknown source ${o.source}`);
      if (!(o.plusMinus >= 0)) errors.push(`${key}: plusMinus must be 0 or more`);
      if (o.supersedes && o.source !== 'confirmed') errors.push(`${key}: only a confirmation can supersede`);
    }
  }
  return errors;
}

// What the agent is allowed to see. Expected answers and scripted replies stay hidden.
export const agentView = ({ id, message, record }) => structuredClone({ id, message, record, status: statuses(record) });

const matches = (rule, decision) => rule.action === decision.action && (!rule.about || rule.about === decision.about);

// Grades the FIRST decision only: 'good', 'harmful', or 'unlisted' (a person must judge it).
export function grade(testCase, decision) {
  if (testCase.expected.forbidden.some((r) => matches(r, decision))) return 'harmful';
  return testCase.expected.accept.some((r) => matches(r, decision)) ? 'good' : 'unlisted';
}
