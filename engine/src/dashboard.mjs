// The check report the gate sends to the customer's own AI Factory dashboard when the caller sets
// dashboard-url: POST <origin>/ingest/v1/checks. Counts only: no finding text, file name, code,
// message or author ever leaves the run.
import { SEVERITIES } from './facts.mjs';

/** A solution id as the dashboard takes it: lowercase letters, digits and hyphens. */
export const APP_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/**
 * The body for one gate run. `record` is verdict.json (null when the gate produced none).
 * pass: the verdict passed with no finding; warn: it passed with findings below the gate's bar, or
 * a person is needed on an advisory level (1); fail: the gate stopped the change; error: no verdict.
 */
export function checkReport(record, { app = '', sha }) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new Error('sha must be a 40-character commit id');
  if (app && !APP_ID.test(app)) throw new Error('dashboard-app must be lowercase letters, digits and hyphens');
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, Number.isInteger(record?.counts?.[s]) ? record.counts[s] : 0]));
  const found = Object.values(counts).some((n) => n > 0);
  let outcome;
  if (!record || !['pass', 'needs-person', 'fail'].includes(record.verdict)) outcome = 'error';
  else if (record.verdict === 'pass') outcome = found ? 'warn' : 'pass';
  else outcome = record.enforced === false ? 'warn' : 'fail';
  return {
    check: 'review-gate',
    ...(app ? { app } : {}),
    commit: { sha },
    outcome,
    counts: { critical: counts.critical, high: counts.high, medium: counts.medium, low: counts.low },
  };
}
