import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { DEFAULTS, loadConfig, normalizePackageSpec, setConfigVersion } from '../src/config.js';
import { SCRIPT_DIR } from '../src/paths.js';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));

function tempConfig(t, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-webctl-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'dsh-web.config.json');
  if (content !== undefined) {
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return file;
}

test('defaults apply when the config file is missing', (t) => {
  const file = tempConfig(t);
  const cfg = loadConfig(file);

  assert.equal(cfg.host, DEFAULTS.host);
  assert.equal(cfg.port, DEFAULTS.port);
  assert.equal(cfg.shortPort, DEFAULTS.shortPort);
  assert.equal(cfg.session, DEFAULTS.session);
  assert.equal(cfg.cwd, os.homedir());
  assert.equal(cfg.package, '@deepseek-ai/dsh');
  assert.match(cfg.version, /^\d+\.\d+\.\d+/);
  assert.equal(cfg.autoInstall, true);
  assert.equal(cfg.archive, true);
  assert.deepEqual(cfg.extraArgs, []);
});

test('config values override defaults and extra keys are ignored', (t) => {
  const file = tempConfig(t, {
    _doc: ['comments are allowed'],
    host: ' 192.168.8.1 ',
    port: 4000,
    shortPort: 4001,
    package: '@deepseek-ai/dsh',
    version: '0.9.0',
    shortHost: ' 10.0.0.5 ',
    extraArgs: ['--verbose'],
  });

  const cfg = loadConfig(file);
  assert.equal(cfg.host, '192.168.8.1');
  assert.equal(cfg.port, 4000);
  assert.equal(cfg.shortPort, 4001);
  assert.equal(cfg.package, '@deepseek-ai/dsh');
  assert.equal(cfg.version, '0.9.0');
  assert.equal(cfg.shortHost, '10.0.0.5');
  assert.deepEqual(cfg.extraArgs, ['--verbose']);
});

test('a legacy pinned package spec still works', (t) => {
  const cfg = loadConfig(tempConfig(t, { package: ' @deepseek-ai/dsh@0.9.0 ' }));
  assert.equal(cfg.package, '@deepseek-ai/dsh');
  assert.equal(cfg.version, '0.9.0');
});

test('tags and ranges are rejected because the runtime is a snapshot', (t) => {
  assert.throws(
    () => loadConfig(tempConfig(t, { package: '@deepseek-ai/dsh@latest' })),
    /exact version .*update/,
  );
  assert.throws(() => loadConfig(tempConfig(t, { version: 'latest' })), /exact version/);
  assert.throws(() => loadConfig(tempConfig(t, { version: '^0.2.0' })), /exact version/);
});

test('package may not carry a version when config.version is set', (t) => {
  assert.throws(
    () => loadConfig(tempConfig(t, { package: '@deepseek-ai/dsh@0.9.0', version: '1.0.0' })),
    /bare package name/,
  );
});

test('normalizePackageSpec accepts scoped names and rejects nonsense', () => {
  assert.deepEqual(normalizePackageSpec('@scope/pkg', '1.2.3'), { name: '@scope/pkg', version: '1.2.3' });
  assert.deepEqual(normalizePackageSpec('pkg@1.2.3-rc.1'), { name: 'pkg', version: '1.2.3-rc.1' });
  assert.throws(() => normalizePackageSpec('', undefined), /non-empty/);
  assert.throws(() => normalizePackageSpec('@scope/pkg', ''), /exact DSH version/);
  assert.throws(() => normalizePackageSpec('@scope/pkg', '1.2'), /exact version/);
});

test('cwd expands ~ and resolves relative paths against the checkout', (t) => {
  const home = loadConfig(tempConfig(t, { cwd: '~' }));
  assert.equal(home.cwd, os.homedir());

  const nested = loadConfig(tempConfig(t, { cwd: '~/projects/demo' }));
  assert.equal(nested.cwd, path.join(os.homedir(), 'projects/demo'));

  const relative = loadConfig(tempConfig(t, { cwd: 'fixtures' }));
  assert.equal(relative.cwd, path.resolve(SCRIPT_DIR, 'fixtures'));
});

test('invalid JSON reports the file and the parse error', (t) => {
  const file = tempConfig(t, '{ nope');
  assert.throws(() => loadConfig(file), /invalid JSON in .*dsh-web\.config\.json/);
});

test('non-object config is rejected', (t) => {
  assert.throws(() => loadConfig(tempConfig(t, '[]')), /config must be a JSON object/);
  assert.throws(() => loadConfig(tempConfig(t, 'null')), /config must be a JSON object/);
});

test('invalid fields are rejected with the field name', (t) => {
  const cases = [
    [{ host: '' }, /config\.host/],
    [{ port: 0 }, /config\.port/],
    [{ port: 70000 }, /config\.port/],
    [{ package: '   ' }, /config\.package/],
    [{ registry: 'ftp://example' }, /config\.registry/],
    [{ registry: '' }, /config\.registry/],
    [{ profile: '' }, /config\.profile/],
    [{ session: 'bad name' }, /config\.session/],
    [{ cwd: '' }, /config\.cwd/],
    [{ npmPath: 5 }, /config\.npmPath/],
    [{ shortHost: null }, /config\.shortHost/],
    [{ shortPort: 0 }, /config\.shortPort/],
    [{ port: 5000, shortPort: 5000 }, /config\.shortPort must differ/],
    [{ startTimeoutMs: 10 }, /config\.startTimeoutMs/],
    [{ stopTimeoutMs: 10 }, /config\.stopTimeoutMs/],
    [{ installTimeoutMs: 10 }, /config\.installTimeoutMs/],
    [{ logTailLines: 0 }, /config\.logTailLines/],
    [{ autoInstall: 'yes' }, /config\.autoInstall/],
    [{ archive: 1 }, /config\.archive/],
    [{ extraArgs: [1] }, /config\.extraArgs/],
  ];

  for (const [override, pattern] of cases) {
    const file = tempConfig(t, override);
    assert.throws(() => loadConfig(file), pattern, JSON.stringify(override));
  }
});

test('the example config is valid', () => {
  const example = path.join(TEST_DIR, '..', 'dsh-web.config.example.json');
  const cfg = loadConfig(example);
  assert.equal(cfg.port, 3080);
  assert.equal(cfg.shortPort, 8000);
  assert.equal(cfg.package, '@deepseek-ai/dsh');
  assert.match(cfg.version, /^\d+\.\d+\.\d+/);
});

test('setConfigVersion edits only the pin and keeps the rest of the file', (t) => {
  const file = tempConfig(t, {
    _doc: ['keep me'],
    host: '10.0.0.1',
    package: '@deepseek-ai/dsh',
    version: '0.2.0',
    shortPort: 8000,
  });

  setConfigVersion('0.3.0-rc.1', file);
  const cfg = loadConfig(file);
  assert.equal(cfg.version, '0.3.0-rc.1');
  assert.equal(cfg.host, '10.0.0.1');
  assert.equal(cfg.shortPort, 8000);

  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.includes('keep me'));
  assert.ok(!text.includes('"version": "0.2.0"'));
});

test('setConfigVersion creates a minimal config and rejects ranges', (t) => {
  const file = path.join(path.dirname(tempConfig(t)), 'nested', 'dsh-web.config.json');
  setConfigVersion('1.0.0', file);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).version, '1.0.0');
  assert.throws(() => setConfigVersion('latest', file), /non-exact/);
});
