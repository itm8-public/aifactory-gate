import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BASE_STALE_DAYS, UPSTREAM, baseImageDrift, check, compareVersions, parseImageRef, parseVersion, scannerDrift } from '../scripts/pins-drift.mjs';

const now = new Date('2026-11-30T12:00:00Z');
const rel = (tag, published_at, extra = {}) => ({ tag_name: tag, published_at, draft: false, prerelease: false, ...extra });
const A = `sha256:${'a'.repeat(64)}`;
const B = `sha256:${'b'.repeat(64)}`;

test('versions: only stable MAJOR.MINOR.PATCH tags count, compared as numbers', () => {
  assert.deepEqual(parseVersion('v2.10.0'), [2, 10, 0]);
  assert.equal(parseVersion('v2.0.0-nopython-interfile.alpha.4'), null);
  assert.ok(compareVersions('v2.10.0', '2.9.9') > 0);
  assert.equal(compareVersions('v1.2.3', '1.2.3'), 0);
});

test('a scanner release is due only when it is newer and at least 14 days old', () => {
  const releases = [
    rel('v2.1.0', '2026-11-25T00:00:00Z'),
    rel('v2.0.0', '2026-11-13T00:00:00Z'),
    rel('v2.0.0-nopython-interfile.alpha.4', '2026-10-28T00:00:00Z', { prerelease: true }),
    rel('v1.33.1', '2026-10-29T00:00:00Z'),
  ];
  const r = scannerDrift({ name: 'opengrep', repo: 'opengrep/opengrep', pinned: '1.33.1', releases, now });
  assert.equal(r.due, true);
  assert.match(r.lines[0], /^DUE opengrep 1\.33\.1 -> 2\.0\.0 .*a new major/);
  assert.match(r.lines[1], /^WAIT opengrep 2\.1\.0 .* due on 2026-12-09$/);
  assert.equal(r.lines.length, 2);
});

test('a scanner with only a too-new release waits; one with none is current', () => {
  const waiting = scannerDrift({ name: 'x', repo: 'o/x', pinned: '1.0.0', releases: [rel('v1.0.1', '2026-11-25T00:00:00Z'), rel('v1.0.0', '2026-10-01T00:00:00Z')], now });
  assert.equal(waiting.due, false);
  assert.match(waiting.lines[0], /^WAIT x 1\.0\.1/);
  const current = scannerDrift({ name: 'x', repo: 'o/x', pinned: '1.0.0', releases: [rel('v1.0.0', '2026-10-01T00:00:00Z'), rel('v0.9.0', '2026-09-01T00:00:00Z')], now });
  assert.deepEqual(current, { due: false, lines: ['OK x 1.0.0 is the newest release'] });
});

test('drafts, prereleases and older releases are never due', () => {
  const releases = [rel('v3.0.0', '2026-10-01T00:00:00Z', { draft: true }), rel('v2.0.0', '2026-10-01T00:00:00Z', { prerelease: true }), rel('v0.9.0', '2026-01-01T00:00:00Z')];
  assert.equal(scannerDrift({ name: 'x', repo: 'o/x', pinned: '1.0.0', releases, now }).due, false);
});

test('the base image is due when its tag moved at least 14 days ago', () => {
  const ref = `node:24-bookworm-slim@${A}`;
  assert.equal(baseImageDrift({ ref, current: { digest: A, pushed: '2026-11-01T00:00:00Z' }, now }).due, false);
  const due = baseImageDrift({ ref, current: { digest: B, pushed: '2026-11-10T00:00:00Z' }, now });
  assert.equal(due.due, true);
  assert.match(due.lines[0], new RegExp(`node:24-bookworm-slim@${B}$`));
  const wait = baseImageDrift({ ref, current: { digest: B, pushed: '2026-11-24T00:00:00Z' }, pinnedCreated: '2026-11-11T00:00:00Z', now });
  assert.equal(wait.due, false);
  assert.match(wait.lines[0], /due on 2026-12-08$/);
});

test(`a base image older than ${BASE_STALE_DAYS} days is due even when the tag keeps moving`, () => {
  const r = baseImageDrift({ ref: `node:24-bookworm-slim@${A}`, current: { digest: B, pushed: '2026-11-28T00:00:00Z' }, pinnedCreated: '2026-10-01T00:00:00Z', now });
  assert.equal(r.due, true);
  assert.match(r.lines[0], /rebuilt faster than every 14 days/);
});

test('the base image ref must be an official image with a tag and a digest', () => {
  assert.deepEqual(parseImageRef(`node:24-bookworm-slim@${A}`), { name: 'node', tag: '24-bookworm-slim', digest: A });
  assert.throws(() => parseImageRef('node:24-bookworm-slim'), /digest/);
});

test('check covers every scanner in pins.json and the base image, with no network', async () => {
  const pins = JSON.parse(readFileSync(new URL('../pins.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(UPSTREAM).sort(), Object.keys(pins).filter((k) => !k.startsWith('_') && k !== 'baseImage').sort());
  const { digest } = parseImageRef(pins.baseImage.ref);
  const r = await check({
    pins,
    now,
    fetchReleases: async (repo) => [rel(`v${pins[Object.keys(UPSTREAM).find((k) => UPSTREAM[k] === repo)].version}`, '2026-01-01T00:00:00Z')],
    fetchTag: async () => ({ digest, pushed: '2026-01-01T00:00:00Z' }),
    fetchCreated: async () => assert.fail('not needed when the digest is current'),
  });
  assert.equal(r.due, false);
  assert.equal(r.lines.length, 4);
});
