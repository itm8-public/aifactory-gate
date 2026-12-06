import { SEVERITIES } from './facts.mjs';

export const ZONES = ['green', 'yellow', 'red'];
const STRENGTH = { none: 0, pass: 0, 'needs-person': 1, fail: 2 };
const MAX_WHERE = 5;

export function decide({ policy, zone, files, checks, tools, findings, aiReview = { requested: false } }) {
  if (!ZONES.includes(zone)) throw new Error(`unknown zone "${zone}"`);
  const reasons = [];
  const add = (action, id, text, where) => {
    if (action && action !== 'none') reasons.push({ action, id, text, ...(where?.length ? { where } : {}) });
  };

  for (const [name, state] of Object.entries(tools)) {
    if (!state.ran) add(policy.missingTool, 'tool-not-run', `${name} did not produce a result${state.error ? ` (${state.error})` : ''}`);
  }

  for (const [name, outcome] of Object.entries(checks)) {
    if (name === 'tests' && outcome === 'not-configured') add(policy.testsNotConfigured[zone], 'tests-not-configured', 'No tests are configured');
    else if (outcome === 'failure') add(policy.failedCheck, 'check-failed', `The check "${name}" failed`);
    else if (outcome !== 'success') add(policy.checkNotRun, 'check-not-run', `The check "${name}" did not run (${outcome || 'no result'})`);
  }

  const secrets = findings.filter((f) => f.tool === 'gitleaks');
  if (secrets.length) add(policy.secrets, 'secrets', `${secrets.length} possible secret(s) in the code`, places(secrets));

  const floor = SEVERITIES.indexOf(policy.failAtSeverity[zone]);
  const facts = findings.filter((f) => f.tool !== 'ai-review');
  const serious = facts.filter((f) => f.tool !== 'gitleaks' && SEVERITIES.indexOf(f.severity) >= floor);
  if (serious.length) add('fail', 'scanner-findings', `${serious.length} finding(s) at ${policy.failAtSeverity[zone]} severity or above`, places(serious));

  if (aiReview.requested) {
    const ai = policy.aiReview;
    if (aiReview.missing?.length) add(ai.notCompleted, 'ai-values-missing', aiValuesMissing(aiReview.missing));
    else if (aiReview.error) add(ai.notCompleted, 'ai-not-completed', `The AI review did not complete (${aiReview.error})`);
    const fromAi = findings.filter((f) => f.tool === 'ai-review');
    const steering = fromAi.filter((f) => f.rule === 'reviewer-steering');
    if (steering.length) add(ai.reviewerSteering, 'ai-steering', `Text in the change tries to steer the AI review (${placesText(steering)})`, places(steering));
    const critical = fromAi.filter((f) => f.severity === 'critical' && f.rule !== 'reviewer-steering');
    if (critical.length) add(ai.critical, 'ai-critical', `The AI review confirmed ${critical.length} critical finding(s)`, places(critical));
    const high = fromAi.filter((f) => f.severity === 'high' && f.rule !== 'reviewer-steering');
    if (high.length) add(ai.high[zone], 'ai-high', `The AI review confirmed ${high.length} high finding(s)`, places(high));
  }

  if (files === null) add(policy.unreadableChanges, 'changes-unreadable', 'The changed files could not be read, so nothing is ruled out');
  else {
    for (const area of policy.areas) {
      const re = new RegExp(area.pattern, area.flags);
      const hit = files.filter((f) => re.test(f));
      if (hit.length) add(area.action[zone], `area:${area.id}`, area.reason, hit.slice(0, MAX_WHERE));
    }
  }

  const top = reasons.reduce((max, r) => Math.max(max, STRENGTH[r.action] ?? 1), 0);
  const verdict = top === 2 ? 'fail' : top === 1 ? 'needs-person' : 'pass';
  return { verdict, reasons };
}

function places(findings) {
  const seen = [...new Set(findings.filter((f) => f.file).map((f) => (f.line ? `${f.file}:${f.line}` : f.file)))];
  return seen.slice(0, MAX_WHERE);
}

function placesText(findings) {
  const [first] = findings;
  const rest = findings.length - 1;
  return `${first.file}${first.line ? ` line ${first.line}` : ''}${rest ? ` and ${rest} more` : ''}`;
}

export function aiValuesMissing(missing) {
  const one = missing.length === 1;
  return (
    `AI review is on, but ${one ? 'its value' : 'its values'} ${missing.join(', ')} ${one ? 'is' : 'are'} missing in .github/workflows/aifactory-gate.yml. ` +
    `${one ? 'It comes' : 'They come'} from the outputs of the AI review add-on in your own Azure: set ${one ? 'it' : 'them'} with setup-repo.mjs --ai-review, or set ai-review: false until ${one ? 'it is' : 'they are'} there`
  );
}

export function countBySeverity(findings) {
  return Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length]));
}
