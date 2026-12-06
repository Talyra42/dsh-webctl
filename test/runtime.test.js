import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  activateRuntime,
  activeRuntime,
  archiveFileName,
  archivePathFor,
  dirSize,
  fetchLatestVersion,
  installedVersions,
  isInstalled,
  manifestUsable,
  nodeVersionProblem,
  npmInstallArgs,
  pruneRuntime,
  resolveNpm,
} from '../src/runtime.js';

const PACKAGE = '@deepseek-ai/dsh';

function tempDir(t, prefix = 'dsh-webctl-runtime-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Lay out the minimum a usable tree needs: a manifest and the CLI entry. */
function writeTree(root, version, { installedAt = '2026-01-01T00:00:00.000Z', bytes = 100 } = {}) {
  const dir = path.join(root, version);
  fs.mkdirSync(path.join(dir, 'node_modules', '@deepseek-ai', 'dsh', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'), '');
  fs.writeFileSync(
    path.join(dir, 'manifest.json'),
    JSON.stringify({
      package: PACKAGE,
      version,
      platform: process.platform,
      arch: process.arch,
      node: process.versions.node,
      installedAt,
      bytes,
      archive: null,
    }),
  );
  return dir;
}

test('nodeVersionProblem enforces the DSH engine floor', () => {
  assert.equal(nodeVersionProblem('24.9.0'), null);
  assert.equal(nodeVersionProblem('25.1.0'), null);
  assert.match(nodeVersionProblem('24.8.9') ?? '', />= 24\.9\.0/);
  assert.match(nodeVersionProblem('22.0.0') ?? '', /requires Node\.js/);
});

test('manifestUsable rejects other platforms and versions', () => {
  const manifest = { version: '1.2.3', platform: process.platform, arch: process.arch };
  assert.equal(manifestUsable(manifest), true);
  assert.equal(manifestUsable(manifest, { version: '1.2.3' }), true);
  assert.equal(manifestUsable(manifest, { version: '1.2.4' }), false);
  assert.equal(manifestUsable({ ...manifest, platform: 'darwin' }), false);
  assert.equal(manifestUsable({ ...manifest, arch: 'not-an-arch' }), false);
  assert.equal(manifestUsable(null), false);
});

test('archive names are deterministic and path-safe', () => {
  assert.equal(archiveFileName(PACKAGE, '0.2.2-rc.5', 'linux', 'x64'), 'dsh-0.2.2-rc.5-linux-x64.tar.gz');
  assert.equal(archiveFileName('@scope/weird name!', '1.0.0', 'linux', 'arm64'), 'weird-name--1.0.0-linux-arm64.tar.gz');
  assert.equal(
    archivePathFor('1.0.0', { packageName: PACKAGE, distDir: '/tmp/dist' }),
    path.join('/tmp/dist', 'dsh-1.0.0-linux-x64.tar.gz'),
  );
});

test('activate and resolve the current version through a relative symlink', (t) => {
  const root = tempDir(t);
  const currentPath = path.join(root, 'current');
  writeTree(root, '1.2.3');
  writeTree(root, '1.2.4');

  assert.equal(activeRuntime({ root, currentPath }), null);
  assert.equal(isInstalled('1.2.3', { root }), true);

  activateRuntime('1.2.3', { root, currentPath });
  assert.equal(fs.readlinkSync(currentPath), '1.2.3', 'the symlink stays relative so vendor/ can move');
  assert.equal(activeRuntime({ root, currentPath }).version, '1.2.3');
  assert.equal(activeRuntime({ root, currentPath }).bin, path.join(root, '1.2.3', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));

  activateRuntime('1.2.4', { root, currentPath });
  assert.equal(activeRuntime({ root, currentPath }).version, '1.2.4');

  const versions = installedVersions({ root }).map((item) => item.version);
  assert.deepEqual(versions.sort(), ['1.2.3', '1.2.4']);
});

test('a broken manifest or missing entry is never treated as active', (t) => {
  const root = tempDir(t);
  const currentPath = path.join(root, 'current');
  writeTree(root, '1.2.3');
  activateRuntime('1.2.3', { root, currentPath });
  fs.rmSync(path.join(root, '1.2.3', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));

  assert.equal(isInstalled('1.2.3', { root }), false);
  assert.equal(activeRuntime({ root, currentPath }), null);
});

test('npmInstallArgs pins the version and skips lifecycle scripts', () => {
  const args = npmInstallArgs({
    dir: '/checkout/vendor/dsh/1.2.3.tmp',
    cacheDir: '/checkout/vendor/cache',
    registry: 'https://registry.npmjs.org',
    packageName: PACKAGE,
    version: '1.2.3',
  });

  assert.deepEqual(args.slice(0, 2), ['install', '--prefix']);
  assert.ok(args.includes('--ignore-scripts'));
  assert.ok(args.includes('--save-exact'));
  assert.ok(args.includes('--no-audit'));
  assert.equal(args.at(-1), '@deepseek-ai/dsh@1.2.3');
  assert.ok(!args.includes('--offline'));
});

test('npmInstallArgs appends --offline for cached installs', () => {
  const args = npmInstallArgs({
    dir: '/tmp/x',
    cacheDir: '/tmp/cache',
    registry: 'https://registry.npmjs.org',
    packageName: PACKAGE,
    version: '1.2.3',
    offline: true,
  });
  assert.ok(args.includes('--offline'));
  assert.equal(args.at(-1), '@deepseek-ai/dsh@1.2.3');
});

test('resolveNpm honors config.npmPath and reports a missing override', () => {
  assert.equal(resolveNpm({ npmPath: '/bin/sh' }), '/bin/sh');
  assert.throws(() => resolveNpm({ npmPath: './definitely-not-here' }), /does not exist/);
});

test('dirSize reports a positive size for a real tree', (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'payload'), 'x'.repeat(1024));
  assert.ok(dirSize(dir) > 0);
  assert.equal(dirSize(path.join(dir, 'missing')), 0);
});

test('pruneRuntime keeps the pinned tree and removes older trees and archives', (t) => {
  const root = tempDir(t);
  const distDir = tempDir(t);
  const cacheDir = tempDir(t);
  const currentPath = path.join(root, 'current');

  writeTree(root, '1.0.0', { installedAt: '2026-01-01T00:00:00.000Z', bytes: 10 });
  writeTree(root, '2.0.0', { installedAt: '2026-02-01T00:00:00.000Z', bytes: 20 });
  activateRuntime('2.0.0', { root, currentPath });

  const oldArchive = path.join(distDir, archiveFileName(PACKAGE, '1.0.0'));
  const newArchive = path.join(distDir, archiveFileName(PACKAGE, '2.0.0'));
  fs.writeFileSync(oldArchive, 'old');
  fs.writeFileSync(newArchive, 'new');
  fs.writeFileSync(path.join(cacheDir, 'blob'), 'cache');

  const result = pruneRuntime(
    { version: '2.0.0', package: PACKAGE },
    { keep: 1, cache: true, root, currentPath, distDir, cacheDir },
  );

  assert.deepEqual(result.kept, ['2.0.0']);
  assert.ok(!fs.existsSync(path.join(root, '1.0.0')));
  assert.ok(fs.existsSync(path.join(root, '2.0.0')));
  assert.ok(!fs.existsSync(oldArchive));
  assert.ok(fs.existsSync(newArchive));
  assert.ok(!fs.existsSync(cacheDir));
  assert.ok(result.removed.some((item) => item.kind === 'runtime' && item.version === '1.0.0'));
  assert.ok(result.cacheRemoved);
});

test('fetchLatestVersion resolves a dist-tag through the configured registry', async () => {
  const calls = [];
  const version = await fetchLatestVersion({
    registry: 'https://registry.example/',
    packageName: PACKAGE,
    fetchImpl: async (url) => {
      calls.push(url);
      return { ok: true, json: async () => ({ version: '3.2.1' }) };
    },
  });

  assert.equal(version, '3.2.1');
  assert.equal(calls[0], 'https://registry.example/%40deepseek-ai%2Fdsh/latest');
});

test('fetchLatestVersion rejects HTTP errors and unusable bodies', async () => {
  await assert.rejects(
    fetchLatestVersion({
      registry: 'https://registry.example',
      fetchImpl: async () => ({ ok: false, status: 503 }),
    }),
    /503/,
  );

  await assert.rejects(
    fetchLatestVersion({
      registry: 'https://registry.example',
      fetchImpl: async () => ({ ok: true, json: async () => ({ version: 'latest' }) }),
    }),
    /no usable version/,
  );
});
