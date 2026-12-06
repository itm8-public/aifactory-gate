import { SEVERITIES } from './facts.mjs';

export const APP_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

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
