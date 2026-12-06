/**
 * The vendored DSH runtime.
 *
 * `dsh web` used to be started through `npx`, which keeps the installed tree in
 * `~/.npm/_npx` — outside this checkout and outside the user's control. This
 * module moves the whole payload inside the checkout:
 *
 *   vendor/dsh/<version>/        extracted tree (node_modules, lockfile, manifest)
 *   vendor/dsh/current           relative symlink to the version `start` runs
 *   vendor/cache/                npm's tarball cache, so a reinstall can be offline
 *   vendor/dist/*.tar.gz         optional single-file snapshot of a tree
 *
 * Resolution order, cheapest and most offline first:
 *
 *   1. the active tree matches the pinned version          (no work)
 *   2. the pinned version is installed but inactive         (symlink swap)
 *   3. a snapshot archive exists for the pinned version     (tar, ~2s)
 *   4. install with npm into the checkout                   (~280 MB, first run)
 *
 * Running never needs npm or the network: the launcher executes
 * `node vendor/dsh/current/node_modules/@deepseek-ai/dsh/lib/bin.js` directly.
 * npm is only the installer, and its cache is inside `vendor/` too.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import {
  CACHE_DIR,
  DIST_DIR,
  INSTALL_LOCK_PATH,
  INSTALL_LOG_PATH,
  RUNTIME_CURRENT_PATH,
  RUNTIME_ROOT,
  SCRIPT_DIR,
  VENDOR_DIR,
} from './paths.js';
import { usageName } from './meta.js';
import { tail } from './logfile.js';
import { isPidAlive } from './system.js';

/** The package this checkout boots. */
export const PACKAGE_NAME = '@deepseek-ai/dsh';

/** DSH's own `engines.node`; enforced before an install or a start. */
export const MIN_NODE_VERSION = '24.9.0';

const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** Checkout-relative path when it is inside the project, absolute otherwise. */
function displayPath(target) {
  const relative = path.relative(SCRIPT_DIR, target);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return target;
  return relative;
}

function assertVersion(version) {
  if (typeof version !== 'string' || !VERSION_RE.test(version)) {
    throw new Error(`not an exact version: ${String(version)}`);
  }
}

function parseSemver(text) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(text));
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Error text when Node is older than DSH allows, or null when it is fine. */
export function nodeVersionProblem(version = process.versions.node) {
  const current = parseSemver(version);
  const minimum = parseSemver(MIN_NODE_VERSION);
  if (!current || !minimum) return null;
  for (let index = 0; index < 3; index += 1) {
    if (current[index] > minimum[index]) return null;
    if (current[index] < minimum[index]) {
      return `DSH requires Node.js >= ${MIN_NODE_VERSION}; this process is running ${version}`;
    }
  }
  return null;
}

/** `<root>/<version>`; `root` is injectable for tests. */
export function versionDir(version, { root = RUNTIME_ROOT } = {}) {
  return path.join(root, version);
}

/** The CLI entry inside an extracted tree. */
export function runtimeBin(dir, packageName = PACKAGE_NAME) {
  return path.join(dir, 'node_modules', ...String(packageName).split('/'), 'lib', 'bin.js');
}

export function manifestPath(dir) {
  return path.join(dir, 'manifest.json');
}

/** `dsh-0.2.2-rc.5-linux-x64.tar.gz`; deterministic so restores can find it. */
export function archiveFileName(packageName, version, platform = process.platform, arch = process.arch) {
  const base = packageName.includes('/') ? packageName.split('/').pop() : packageName;
  const safe = String(base).replace(/[^A-Za-z0-9._-]+/g, '-');
  return `${safe}-${version}-${platform}-${arch}.tar.gz`;
}

export function archivePathFor(version, { packageName = PACKAGE_NAME, distDir = DIST_DIR } = {}) {
  return path.join(distDir, archiveFileName(packageName, version));
}

/**
 * Whether a manifest describes a usable tree for this host.
 *
 * The Node major is intentionally not part of the check: DSH's native modules
 * are N-API prebuilds, so a tree survives a Node upgrade. The platform and
 * architecture are checked because a moved tree is not usable across them.
 */
export function manifestUsable(manifest, { version, platform = process.platform, arch = process.arch } = {}) {
  if (manifest === null || typeof manifest !== 'object') return false;
  if (typeof manifest.version !== 'string') return false;
  if (version !== undefined && manifest.version !== version) return false;
  if (manifest.platform !== platform) return false;
  if (manifest.arch !== arch) return false;
  return true;
}

export function readManifest(dir) {
  try {
    return JSON.parse(fs.readFileSync(manifestPath(dir), 'utf8'));
  } catch {
    return null;
  }
}

function writeManifest(dir, manifest) {
  fs.writeFileSync(manifestPath(dir), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o644 });
}

/** True when the version has a valid manifest and its CLI entry. */
export function isInstalled(version, { root = RUNTIME_ROOT } = {}) {
  const dir = versionDir(version, { root });
  const manifest = readManifest(dir);
  if (!manifestUsable(manifest, { version })) return false;
  return fs.existsSync(runtimeBin(dir, manifest.package));
}

/** The version `start` would run, or null when nothing is activated. */
export function activeRuntime({ root = RUNTIME_ROOT, currentPath = RUNTIME_CURRENT_PATH } = {}) {
  let target;
  try {
    target = fs.readlinkSync(currentPath);
  } catch {
    return null;
  }
  const version = path.basename(target);
  if (!VERSION_RE.test(version)) return null;
  const dir = versionDir(version, { root });
  const manifest = readManifest(dir);
  if (!manifestUsable(manifest, { version })) return null;
  const bin = runtimeBin(dir, manifest.package);
  if (!fs.existsSync(bin)) return null;
  return { version, dir, manifest, bin };
}

/** Point `current` at a version. The symlink is relative, so `vendor/` moves. */
export function activateRuntime(version, { root = RUNTIME_ROOT, currentPath = RUNTIME_CURRENT_PATH } = {}) {
  const dir = versionDir(version, { root });
  if (!fs.existsSync(dir)) throw new Error(`cannot activate DSH ${version}: ${displayPath(dir)} is missing`);
  fs.mkdirSync(root, { recursive: true });
  const tmp = `${currentPath}.${process.pid}.tmp`;
  try {
    fs.rmSync(tmp, { force: true });
  } catch {}
  fs.symlinkSync(version, tmp);
  fs.renameSync(tmp, currentPath);
}

/** Every installed version, newest install first. */
export function installedVersions({ root = RUNTIME_ROOT } = {}) {
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const versions = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'current' || entry.name.includes('.tmp-')) continue;
    if (!VERSION_RE.test(entry.name)) continue;
    const dir = path.join(root, entry.name);
    const manifest = readManifest(dir);
    if (!manifestUsable(manifest, { version: entry.name })) continue;
    versions.push({ version: entry.name, dir, manifest });
  }
  return versions.sort((left, right) =>
    String(right.manifest.installedAt ?? '').localeCompare(String(left.manifest.installedAt ?? '')),
  );
}

/** Disk usage of a tree in bytes, or 0 when `du` is unavailable. */
export function dirSize(dir) {
  if (!fs.existsSync(dir)) return 0;
  // Block usage, not apparent size: a tree of 94k small files takes ~1.2 GB of
  // disk even though its contents add up to ~950 MB.
  const result = spawnSync('du', ['-s', '--block-size=1', dir], { encoding: 'utf8' });
  if (result.error || result.status !== 0) return 0;
  const bytes = Number(result.stdout.trim().split(/\s+/)[0]);
  return Number.isFinite(bytes) ? bytes : 0;
}

/**
 * Create the install lock, returning its release function.
 *
 * A lock whose pid is gone was left behind by a crash, so it is replaced
 * instead of blocking every future start.
 */
export function acquireInstallLock(lockPath = INSTALL_LOCK_PATH) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
      fs.closeSync(fd);
      return () => {
        try {
          fs.rmSync(lockPath, { force: true });
        } catch {}
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let holder = null;
      try {
        holder = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      } catch {}
      if (Number.isInteger(holder?.pid) && holder.pid !== process.pid && isPidAlive(holder.pid)) {
        throw new Error(
          `another install is running (pid ${holder.pid}); wait for it or remove ${displayPath(lockPath)}`,
        );
      }
      try {
        fs.rmSync(lockPath, { force: true });
      } catch {}
    }
  }
  throw new Error(`cannot acquire ${displayPath(lockPath)}`);
}

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** npm used for installs only; the runtime never calls it. */
export function resolveNpm(cfg = {}, { env = process.env, execPath = process.execPath } = {}) {
  if (cfg.npmPath) {
    // Relative values are anchored to the checkout, like the rest of config.
    const candidate = path.resolve(SCRIPT_DIR, cfg.npmPath);
    if (!fs.existsSync(candidate)) throw new Error(`config.npmPath does not exist: ${candidate}`);
    return candidate;
  }
  for (const dir of String(env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, 'npm');
    if (isExecutable(candidate)) return candidate;
  }
  const besideNode = path.join(path.dirname(execPath), 'npm');
  if (isExecutable(besideNode)) return besideNode;
  throw new Error('npm not found; install npm or set config.npmPath');
}

/**
 * The npm invocation used to materialize a tree.
 *
 * `--ignore-scripts` is deliberate: DSH's Linux payload needs no lifecycle
 * script (its only postinstall is a chmod for a helper that Linux does not
 * use), and skipping scripts makes an install reproducible on a machine
 * without a compiler. `--save-exact` keeps the generated lockfile pinned.
 */
export function npmInstallArgs({ dir, cacheDir, registry, packageName, version, offline = false }) {
  return [
    'install',
    '--prefix',
    dir,
    '--cache',
    cacheDir,
    '--registry',
    registry,
    '--no-audit',
    '--no-fund',
    '--no-progress',
    '--ignore-scripts',
    '--save-exact',
    '--loglevel=error',
    ...(offline ? ['--offline'] : []),
    `${packageName}@${version}`,
  ];
}

function assertOfflineCache() {
  if (fs.existsSync(CACHE_DIR) && fs.readdirSync(CACHE_DIR).length > 0) return;
  throw new Error(`cannot install offline: ${displayPath(CACHE_DIR)} is empty`);
}

function runNpm(cfg, { dir, version, offline }) {
  const npm = resolveNpm(cfg);
  const args = npmInstallArgs({
    dir,
    cacheDir: CACHE_DIR,
    registry: cfg.registry,
    packageName: cfg.package,
    version,
    offline,
  });

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  if (offline) assertOfflineCache();

  const logFd = fs.openSync(INSTALL_LOG_PATH, 'a', 0o600);
  let result;
  try {
    result = spawnSync(npm, args, { stdio: ['ignore', logFd, logFd], timeout: cfg.installTimeoutMs });
  } finally {
    fs.closeSync(logFd);
  }

  if (result.error) {
    throw new Error(`cannot run ${npm}: ${result.error.message}`);
  }
  if (result.signal === 'SIGTERM') {
    throw new Error(`npm install timed out after ${cfg.installTimeoutMs}ms\n${tail(INSTALL_LOG_PATH, 20)}`);
  }
  if (result.status !== 0) {
    throw new Error(`npm install failed (exit ${result.status})\n${tail(INSTALL_LOG_PATH, 30)}`);
  }
}

/** Verify a freshly installed or restored tree before it is activated. */
function verifyTree(dir, version, packageName = PACKAGE_NAME) {
  const packageFile = path.join(dir, 'node_modules', ...packageName.split('/'), 'package.json');
  let installed = null;
  try {
    installed = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
  } catch {
    throw new Error(`install did not produce ${packageFile}`);
  }
  if (installed.version !== version) {
    throw new Error(`install produced ${packageName}@${installed.version}, expected ${version}`);
  }
  const bin = runtimeBin(dir, packageName);
  if (!fs.existsSync(bin)) {
    throw new Error(`install is missing ${bin}`);
  }
}

/** Pack a tree into one archive; `tar` keeps the tarball's mode bits. */
export function packArchive(dir, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.rmSync(tmp, { force: true });
  const entries = ['node_modules'];
  for (const name of ['package.json', 'package-lock.json', 'manifest.json']) {
    if (fs.existsSync(path.join(dir, name))) entries.push(name);
  }
  const result = spawnSync('tar', ['-czf', tmp, '-C', dir, ...entries], { encoding: 'utf8' });
  if (result.error) {
    fs.rmSync(tmp, { force: true });
    throw new Error(`tar is required to build the vendor archive: ${result.error.message}`);
  }
  if (result.status !== 0) {
    fs.rmSync(tmp, { force: true });
    throw new Error(`tar failed while packing ${displayPath(target)}: ${(result.stderr || '').trim()}`);
  }
  fs.renameSync(tmp, target);
  return { path: target, bytes: fs.statSync(target).size };
}

/** Extract a snapshot into `vendor/dsh/<version>`, verifying it first. */
export function restoreArchive(version, { archivePath = archivePathFor(version), root = RUNTIME_ROOT } = {}) {
  assertVersion(version);
  if (!fs.existsSync(archivePath)) throw new Error(`archive not found: ${archivePath}`);

  const dir = versionDir(version, { root });
  const tmp = `${dir}.tmp-${process.pid}`;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });

  try {
    const result = spawnSync('tar', ['-xzf', archivePath, '-C', tmp], { encoding: 'utf8' });
    if (result.error) throw new Error(`tar is required to restore the vendor archive: ${result.error.message}`);
    if (result.status !== 0) {
      throw new Error(`tar failed while restoring ${displayPath(archivePath)}: ${(result.stderr || '').trim()}`);
    }
    const manifest = readManifest(tmp);
    if (!manifestUsable(manifest, { version })) {
      throw new Error(`${displayPath(archivePath)} does not contain a usable DSH ${version} tree for this host`);
    }
    if (!fs.existsSync(runtimeBin(tmp, manifest.package))) {
      throw new Error(`${displayPath(archivePath)} is missing the DSH CLI entry`);
    }

    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(tmp, dir);
  } catch (error) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw error;
  }

  const manifest = readManifest(dir);
  return { version, dir, bin: runtimeBin(dir, manifest.package), manifest };
}

/**
 * Install a version into `vendor/dsh/<version>`.
 *
 * The tree is built in `<version>.tmp-<pid>` and renamed into place, so an
 * interrupted install can never leave a half-usable runtime behind.
 */
export function installRuntime(
  cfg,
  { version = cfg.version, offline = false, force = false, archive = cfg.archive, onStatus = () => {} } = {},
) {
  assertVersion(version);
  if (offline) assertOfflineCache();
  fs.mkdirSync(VENDOR_DIR, { recursive: true });
  fs.mkdirSync(RUNTIME_ROOT, { recursive: true });

  const release = acquireInstallLock();
  try {
    const dir = versionDir(version);

    if (!force && isInstalled(version)) {
      activateRuntime(version);
      const manifest = readManifest(dir);
      const snapshot = archive ? ensureArchive(dir, version, cfg.package, onStatus) : null;
      return {
        version,
        dir,
        bin: runtimeBin(dir, cfg.package),
        manifest,
        installed: false,
        archive: snapshot,
        bytes: manifest?.bytes ?? dirSize(dir),
        elapsedMs: 0,
      };
    }

    const tmp = `${dir}.tmp-${process.pid}`;
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });

    const archivePath = archive ? archivePathFor(version, { packageName: cfg.package }) : null;
    const startedAt = Date.now();
    let snapshot = null;

    try {
      onStatus(
        offline
          ? `running npm install from ${displayPath(CACHE_DIR)}`
          : 'running npm install (the first run downloads about 280 MB)',
      );
      runNpm(cfg, { dir: tmp, version, offline });
      verifyTree(tmp, version, cfg.package);

      const manifest = {
        package: cfg.package,
        version,
        platform: process.platform,
        arch: process.arch,
        node: process.versions.node,
        source: 'npm',
        installedAt: new Date().toISOString(),
        archive: archivePath ? path.basename(archivePath) : null,
        bytes: 0,
      };

      fs.rmSync(dir, { recursive: true, force: true });
      fs.renameSync(tmp, dir);

      manifest.bytes = dirSize(dir);
      writeManifest(dir, manifest);
      activateRuntime(version);

      if (archive) {
        onStatus(`packing ${displayPath(archivePath)}`);
        snapshot = packArchive(dir, archivePath);
      }

      return {
        version,
        dir,
        bin: runtimeBin(dir, cfg.package),
        manifest,
        installed: true,
        archive: snapshot,
        bytes: manifest.bytes,
        elapsedMs: Date.now() - startedAt,
      };
    } catch (error) {
      fs.rmSync(tmp, { recursive: true, force: true });
      throw error;
    }
  } finally {
    release();
  }
}

/** Recreate a missing snapshot for an already installed tree. */
function ensureArchive(dir, version, packageName, onStatus) {
  const target = archivePathFor(version, { packageName });
  if (fs.existsSync(target)) return { path: target, bytes: fs.statSync(target).size };
  onStatus(`packing ${displayPath(target)}`);
  return packArchive(dir, target);
}

/**
 * Make sure the pinned runtime is in place, and return what `start` should run.
 *
 * Never touches the network when a tree or snapshot already exists.
 */
export function ensureRuntime(cfg, { offline = false, force = false, onStatus = () => {} } = {}) {
  const nodeProblem = nodeVersionProblem();
  if (nodeProblem) throw new Error(nodeProblem);

  const version = cfg.version;
  assertVersion(version);

  const active = activeRuntime();
  if (!force && active?.version === version) {
    return { ...active, source: 'active' };
  }

  if (!force && isInstalled(version)) {
    activateRuntime(version);
    return { ...activeRuntime(), source: 'installed' };
  }

  const archivePath = archivePathFor(version, { packageName: cfg.package });
  if (!force && fs.existsSync(archivePath)) {
    onStatus(`restoring DSH ${version} from ${displayPath(archivePath)}`);
    restoreArchive(version, { archivePath });
    activateRuntime(version);
    return { ...activeRuntime(), source: 'archive' };
  }

  if (!cfg.autoInstall) {
    throw new Error(
      `DSH ${version} is not installed in ${displayPath(VENDOR_DIR)}; run "${usageName()} install" or set config.autoInstall`,
    );
  }

  const result = installRuntime(cfg, { version, offline, force, archive: cfg.archive, onStatus });
  const current = activeRuntime();
  if (!current) throw new Error(`DSH ${version} was installed but could not be activated`);
  return { ...current, source: 'install', install: result };
}

/**
 * Delete old runtimes and snapshots.
 *
 * `keep` counts trees, protected versions included; the pinned version and the
 * active one always survive. `cache` also drops npm's tarball cache.
 */
export function pruneRuntime(
  cfg,
  {
    keep = 2,
    cache = false,
    all = false,
    root = RUNTIME_ROOT,
    currentPath = RUNTIME_CURRENT_PATH,
    distDir = DIST_DIR,
    cacheDir = CACHE_DIR,
  } = {},
) {
  const protectedVersions = new Set([cfg.version, activeRuntime({ root, currentPath })?.version].filter(Boolean));
  const installed = installedVersions({ root });
  const keepVersions = new Set(protectedVersions);

  if (!all) {
    for (const item of installed) {
      if (keepVersions.size >= Math.max(keep, protectedVersions.size)) break;
      keepVersions.add(item.version);
    }
  }

  const removed = [];
  let freed = 0;

  for (const item of installed) {
    if (keepVersions.has(item.version)) continue;
    const bytes = item.manifest.bytes ?? dirSize(item.dir);
    fs.rmSync(item.dir, { recursive: true, force: true });
    removed.push({ kind: 'runtime', version: item.version, path: item.dir, bytes });
    freed += bytes;
  }

  const keepArchives = new Set();
  for (const item of installed) {
    if (keepVersions.has(item.version) && item.manifest.archive) keepArchives.add(item.manifest.archive);
  }
  const pinnedArchive = archivePathFor(cfg.version, { packageName: cfg.package, distDir });
  keepArchives.add(path.basename(pinnedArchive));

  let snapshots = [];
  try {
    snapshots = fs.readdirSync(distDir).filter((name) => name.endsWith('.tar.gz'));
  } catch {}
  for (const name of snapshots) {
    if (keepArchives.has(name)) continue;
    const file = path.join(distDir, name);
    let bytes = 0;
    try {
      bytes = fs.statSync(file).size;
    } catch {}
    fs.rmSync(file, { force: true });
    removed.push({ kind: 'archive', path: file, bytes });
    freed += bytes;
  }

  let cacheBytes = 0;
  if (cache) {
    cacheBytes = dirSize(cacheDir);
    fs.rmSync(cacheDir, { recursive: true, force: true });
    freed += cacheBytes;
  }

  return { removed, freed, cacheRemoved: cache, cacheBytes, kept: [...keepVersions].sort() };
}

/** Resolve a dist-tag (default `latest`) without npm or a local install. */
export async function fetchLatestVersion({
  registry = 'https://registry.npmjs.org',
  packageName = PACKAGE_NAME,
  tag = 'latest',
  fetchImpl = globalThis.fetch,
  timeoutMs = 15_000,
} = {}) {
  const base = String(registry).replace(/\/+$/, '');
  const url = `${base}/${encodeURIComponent(packageName)}/${encodeURIComponent(tag)}`;

  let response;
  try {
    response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new Error(`cannot reach ${base}: ${error.message}`);
  }
  if (!response.ok) {
    throw new Error(`registry returned ${response.status} for ${url}`);
  }
  const body = await response.json();
  if (typeof body?.version !== 'string' || !VERSION_RE.test(body.version)) {
    throw new Error(`registry returned no usable version for ${packageName} (dist-tag ${tag})`);
  }
  return body.version;
}
