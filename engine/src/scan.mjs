import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const RULES_DIR = process.env.AIFACTORY_RULES_DIR ?? '/opt/aifactory/rules/opengrep';

export const MAX_ATTEMPTS = 3;
const BACKOFF_MS = [500, 1500];

export function scannerCommands({ repo, out, rulesDir = RULES_DIR }) {
  const env = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: repo };
  return {
    gitleaks: {
      cmd: 'gitleaks',
      env,
      args: ['dir', repo, '--redact', '--no-banner', '--exit-code', '0', '--report-format', 'json', '--report-path', path.join(out, 'gitleaks.json')],
      ok: [0],
    },
    opengrep: {
      cmd: 'opengrep',
      env,
      args: ['scan', '--config', rulesDir, '--sarif', '--output', path.join(out, 'opengrep.sarif'), '--quiet', repo],
      ok: [0],
    },
    'osv-scanner': {
      cmd: 'osv-scanner',
      env,
      args: ['scan', 'source', '--recursive', '--format', 'json', '--output', path.join(out, 'osv.json'), repo],
      ok: [0, 1, 128],
      emptyOn: { 128: { results: [] } },
    },
  };
}

function sleep(ms) {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function runOnce(c) {
  const r = spawnSync(c.cmd, c.args, { encoding: 'utf8', env: { ...process.env, HOME: '/tmp', ...c.env }, timeout: 10 * 60 * 1000 });
  return { status: r.status, error: r.error, stderr: r.stderr };
}

export function runScanner(c, { run = runOnce, attempts = MAX_ATTEMPTS, sleep: wait = sleep } = {}) {
  let last;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const r = run(c);
    if (!r.error && c.ok.includes(r.status)) return { ran: true, status: r.status };
    last = { ran: false, error: r.error ? (r.error.code ?? r.error.message) : `exit ${r.status}`, stderr: r.stderr };
    if (attempt < attempts) wait(BACKOFF_MS[attempt - 1] ?? BACKOFF_MS[BACKOFF_MS.length - 1]);
  }
  return last;
}

export function runScanners({ repo, out, rulesDir }, options) {
  const tools = {};
  for (const [name, c] of Object.entries(scannerCommands({ repo, out, rulesDir }))) {
    const outcome = runScanner(c, options);
    if (!outcome.ran) {
      tools[name] = { ran: false, error: outcome.error };
      process.stderr.write(`${name}: ${outcome.error}\n${(outcome.stderr ?? '').slice(-2000)}\n`);
      continue;
    }
    const empty = c.emptyOn?.[outcome.status];
    const file = path.join(out, scannerFile(name));
    if (empty && !existsSync(file)) writeFileSync(file, JSON.stringify(empty));
    tools[name] = { ran: true };
  }
  writeFileSync(path.join(out, 'tools.json'), JSON.stringify(tools, null, 2));
  return tools;
}

function scannerFile(name) {
  return { gitleaks: 'gitleaks.json', opengrep: 'opengrep.sarif', 'osv-scanner': 'osv.json' }[name];
}
