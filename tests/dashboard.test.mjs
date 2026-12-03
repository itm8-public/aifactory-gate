// The check report for the customer's own dashboard (dashboard-url): outcome and counts only.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { dashboardCommand, parseArgs } from '../engine/bin/aifactory-review.mjs';
import { checkReport } from '../engine/src/dashboard.mjs';

const sha = 'a'.repeat(40);
const counts = (c = {}) => ({ critical: 0, high: 0, medium: 0, low: 0, ...c });
const record = (verdict, c, enforced = true) => ({ verdict, enforced, counts: counts(c), findings: [{ file: 'src/secret.ts', message: 'a finding' }] });

test('dashboard: the outcome follows the verdict, the level and the findings', () => {
  assert.equal(checkReport(record('pass'), { sha }).outcome, 'pass');
  assert.equal(checkReport(record('pass', { low: 2 }), { sha }).outcome, 'warn');
  assert.equal(checkReport(record('needs-person', { high: 1 }), { sha }).outcome, 'fail');
  assert.equal(checkReport(record('fail', { critical: 1 }), { sha }).outcome, 'fail');
  assert.equal(checkReport(record('needs-person', { high: 1 }, false), { sha }).outcome, 'warn', 'advisory level 1 never stops a change');
  assert.equal(checkReport(null, { sha }).outcome, 'error');
  assert.equal(checkReport({ verdict: 'odd' }, { sha }).outcome, 'error');
});

test('dashboard: counts only, never finding text or file names', () => {
  const body = checkReport(record('fail', { critical: 1, medium: 3 }), { sha, app: 'claims' });
  assert.deepEqual(body, { check: 'review-gate', app: 'claims', commit: { sha }, outcome: 'fail', counts: counts({ critical: 1, medium: 3 }) });
  assert.doesNotMatch(JSON.stringify(body), /secret\.ts|a finding/);
  assert.equal('app' in checkReport(record('pass'), { sha }), false, 'no app without dashboard-app');
});

test('dashboard: refuses a malformed commit or solution id', () => {
  assert.throws(() => checkReport(null, { sha: 'abc' }), /sha/);
  assert.throws(() => checkReport(null, { sha, app: 'Claims Portal' }), /dashboard-app/);
  assert.throws(() => parseArgs(['dashboard-check', '--out', '/out', '--sha', 'abc']), /sha/);
  assert.equal(parseArgs(['dashboard-check', '--out', '/out', '--sha', sha, '--app', '']).command, 'dashboard-check');
});

test('dashboard: reads verdict.json, and reports error without one', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gate-dash-'));
  try {
    const lines = [];
    dashboardCommand({ out: dir, sha, app: 'claims' }, { out: (s) => lines.push(s) });
    assert.equal(JSON.parse(lines[0]).outcome, 'error');
    writeFileSync(path.join(dir, 'verdict.json'), JSON.stringify(record('pass')));
    dashboardCommand({ out: dir, sha, app: 'claims' }, { out: (s) => lines.push(s) });
    assert.equal(JSON.parse(lines[1]).outcome, 'pass');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
