import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';

import { classifyStatus } from '../src/commands/inspect.js';
import { currentBootId, isOurRedirect, isPidAlive, isPortOpen, scanDshWeb } from '../src/system.js';

const running = {
  state: { session: 'dsh-web' },
  sessionExists: true,
  pane: { id: '%0', pid: 100, dead: false },
  bootChanged: false,
  endpointOpen: true,
  shortAlive: true,
  shortOpen: true,
};

test('classifyStatus covers every lifecycle state', () => {
  assert.equal(classifyStatus({ ...running, state: null, sessionExists: false }), 'stopped');
  assert.equal(classifyStatus({ ...running, state: null }), 'unmanaged');
  assert.equal(classifyStatus({ ...running, sessionExists: false }), 'stale');
  assert.equal(classifyStatus({ ...running, bootChanged: true }), 'stale');
  assert.equal(classifyStatus({ ...running, pane: null }), 'degraded');
  assert.equal(classifyStatus({ ...running, pane: { ...running.pane, dead: true } }), 'degraded');
  assert.equal(classifyStatus({ ...running, endpointOpen: false }), 'degraded');
  assert.equal(classifyStatus({ ...running, shortAlive: false }), 'degraded');
  assert.equal(classifyStatus({ ...running, shortOpen: false }), 'degraded');
  assert.equal(classifyStatus(running), 'running');
});

test('isPortOpen follows a real listener', async (t) => {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  t.after(() => server.close());

  assert.equal(await isPortOpen('127.0.0.1', port), true);
  assert.equal(await isPortOpen('127.0.0.1', port, 100), true);

  await new Promise((resolve) => server.close(resolve));
  assert.equal(await isPortOpen('127.0.0.1', port, 100), false);
});

test('pid helpers reject nonsense and never claim the test process is a redirect', () => {
  assert.equal(isPidAlive(process.pid), true);
  assert.equal(isPidAlive(0), false);
  assert.equal(isPidAlive(-1), false);
  assert.equal(isPidAlive(undefined), false);
  assert.equal(isOurRedirect(process.pid), false);
  assert.equal(isOurRedirect(undefined), false);
});

test('boot id and the /proc scan are usable on this host', () => {
  assert.match(currentBootId(), /^[0-9a-f-]{36}$/i);
  assert.ok(Array.isArray(scanDshWeb()));
});
