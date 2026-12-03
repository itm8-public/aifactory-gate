// Compares pins.json with upstream: a newer scanner release, or a newer base image digest, that is at
// least 14 days old (the repository's rule for pinned versions). Run weekly by
// .github/workflows/pins-drift.yml; nothing is re-pinned automatically. A person reads the release
// notes and the diff, re-pins in a pull request and releases through @v0-next and the canary.
//   node scripts/pins-drift.mjs
// Exit codes: 0 current, 2 cannot check, 3 something is due for a re-pin.
// Reads public GitHub releases (GITHUB_TOKEN raises the rate limit; no write access is needed) and
// the public Docker Hub and registry APIs.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const MIN_AGE_DAYS = 14;
// The base image tag is rebuilt often, sometimes more often than every 14 days. When the pinned image
// is older than this and the tag has moved, it is due even though the newest digest is not 14 days old.
export const BASE_STALE_DAYS = 45;
// The upstream repository of each scanner in pins.json.
export const UPSTREAM = { gitleaks: 'gitleaks/gitleaks', opengrep: 'opengrep/opengrep', osvScanner: 'google/osv-scanner' };

const DAY = 864e5;
const STABLE_TAG = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** [major, minor, patch] of a stable version or tag, or null for anything else (a prerelease, an alpha). */
export function parseVersion(v) {
  const m = String(v).match(STABLE_TAG);
  return m ? m.slice(1).map(Number) : null;
}

export function compareVersions(a, b) {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

const ageDays = (date, now) => (now - new Date(date)) / DAY;
const day = (date) => new Date(date).toISOString().slice(0, 10);
const dueOn = (date) => day(new Date(new Date(date).getTime() + MIN_AGE_DAYS * DAY));

/**
 * Decides for one scanner from its GitHub releases. `due` is the newest stable release that is newer
 * than the pin and at least MIN_AGE_DAYS old; `waiting` is a newer one that is still too new.
 */
export function scannerDrift({ name, repo, pinned, releases, now = new Date() }) {
  const newer = releases
    .filter((r) => !r.draft && !r.prerelease && parseVersion(r.tag_name) && compareVersions(r.tag_name, pinned) > 0)
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name));
  const old = newer.filter((r) => ageDays(r.published_at, now) >= MIN_AGE_DAYS);
  const due = old[0] ?? null;
  const waiting = newer.filter((r) => !old.includes(r) && (!due || compareVersions(r.tag_name, due.tag_name) > 0));
  const lines = [];
  if (due) {
    const v = due.tag_name.replace(/^v/, '');
    const major = parseVersion(v)[0] !== parseVersion(pinned)[0];
    lines.push(
      `DUE ${name} ${pinned} -> ${v} (released ${day(due.published_at)}${major ? ', a new major: read the breaking changes' : ''}): https://github.com/${repo}/releases/tag/${due.tag_name}`,
    );
  }
  for (const r of waiting) lines.push(`WAIT ${name} ${r.tag_name.replace(/^v/, '')} (released ${day(r.published_at)}) is due on ${dueOn(r.published_at)}`);
  if (!due && !waiting.length) lines.push(`OK ${name} ${pinned} is the newest release`);
  return { due: Boolean(due), lines };
}

/** "name:tag@sha256:..." -> { name, tag, digest } for an official Docker Hub image. */
export function parseImageRef(ref) {
  const m = String(ref).match(/^([a-z0-9._-]+):([\w.-]+)@(sha256:[0-9a-f]{64})$/);
  if (!m) throw new Error(`base image ref is not name:tag@sha256:digest: ${ref}`);
  return { name: m[1], tag: m[2], digest: m[3] };
}

/**
 * Decides for the base image. `current` is the tag's digest now and when it was pushed; `pinnedCreated`
 * is when the pinned image was built (null when unknown).
 */
export function baseImageDrift({ ref, current, pinnedCreated, now = new Date() }) {
  const { name, tag, digest } = parseImageRef(ref);
  if (current.digest === digest) return { due: false, lines: [`OK base image ${name}:${tag} is the tag's current digest`] };
  const pushedAge = ageDays(current.pushed, now);
  const next = `${name}:${tag}@${current.digest}`;
  if (pushedAge >= MIN_AGE_DAYS) return { due: true, lines: [`DUE base image ${name}:${tag} moved on ${day(current.pushed)}: ${next}`] };
  const pinnedAge = pinnedCreated ? ageDays(pinnedCreated, now) : null;
  if (pinnedAge !== null && pinnedAge >= BASE_STALE_DAYS) {
    return {
      due: true,
      lines: [
        `DUE base image ${name}:${tag}: the pinned image was built ${day(pinnedCreated)} (${Math.floor(pinnedAge)} days ago), and the tag moved again on ${day(current.pushed)}. ` +
          `It is rebuilt faster than every ${MIN_AGE_DAYS} days, so re-pin to the newest digest you can confirm is at least ${MIN_AGE_DAYS} days old, or record why the pin stays.`,
      ],
    };
  }
  return { due: false, lines: [`WAIT base image ${name}:${tag} moved on ${day(current.pushed)}; its digest is due on ${dueOn(current.pushed)}`] };
}

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { 'user-agent': 'aifactory-gate-pins-drift', ...headers } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

function githubReleases(repo) {
  const headers = { accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return getJson(`https://api.github.com/repos/${repo}/releases?per_page=30`, headers);
}

async function hubTag({ name, tag }) {
  const t = await getJson(`https://hub.docker.com/v2/repositories/library/${name}/tags/${tag}`);
  return { digest: t.digest, pushed: t.tag_last_pushed ?? t.last_updated };
}

/** When the linux/amd64 image of a pinned digest was built, from its config in the registry. */
async function imageCreated({ name, digest }) {
  const { token } = await getJson(`https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/${name}:pull`);
  const reg = `https://registry-1.docker.io/v2/library/${name}`;
  const auth = { authorization: `Bearer ${token}` };
  const accept = [
    'application/vnd.oci.image.index.v1+json',
    'application/vnd.docker.distribution.manifest.list.v2+json',
    'application/vnd.oci.image.manifest.v1+json',
    'application/vnd.docker.distribution.manifest.v2+json',
  ].join(', ');
  let manifest = await getJson(`${reg}/manifests/${digest}`, { ...auth, accept });
  if (manifest.manifests) {
    const amd64 = manifest.manifests.find((m) => m.platform?.os === 'linux' && m.platform?.architecture === 'amd64');
    if (!amd64) throw new Error(`${name}@${digest} has no linux/amd64 image`);
    manifest = await getJson(`${reg}/manifests/${amd64.digest}`, { ...auth, accept });
  }
  return (await getJson(`${reg}/blobs/${manifest.config.digest}`, auth)).created ?? null;
}

export async function check({ pins, now = new Date(), fetchReleases = githubReleases, fetchTag = hubTag, fetchCreated = imageCreated }) {
  const results = [];
  for (const [key, repo] of Object.entries(UPSTREAM)) {
    results.push(scannerDrift({ name: key, repo, pinned: pins[key].version, releases: await fetchReleases(repo), now }));
  }
  const image = parseImageRef(pins.baseImage.ref);
  const current = await fetchTag(image);
  const pinnedCreated = current.digest === image.digest ? null : await fetchCreated(image).catch(() => null);
  results.push(baseImageDrift({ ref: pins.baseImage.ref, current, pinnedCreated, now }));
  return { due: results.some((r) => r.due), lines: results.flatMap((r) => r.lines) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const pins = JSON.parse(readFileSync(path.join(root, 'pins.json'), 'utf8'));
    const { due, lines } = await check({ pins });
    console.log(lines.join('\n'));
    if (due) console.log(`\nRe-pin in a pull request: version, sha256 (and the asset name, if it changed) from the release assets in pins.json, then release through @v0-next and the canary.`);
    process.exitCode = due ? 3 : 0;
  } catch (err) {
    console.error(`Cannot check upstream: ${err.message}`);
    process.exitCode = 2;
  }
}
