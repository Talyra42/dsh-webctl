import assert from 'node:assert/strict';
import test from 'node:test';

import { buildCommand } from '../src/launcher.js';
import { LOG_PATH } from '../src/paths.js';
import { shQuote } from '../src/text.js';

const cfg = {
  profile: 'web',
  host: '127.0.0.1',
  port: 3080,
  extraArgs: ['--verbose'],
};

const BIN = '/checkout/vendor/dsh/1.2.3/node_modules/@deepseek-ai/dsh/lib/bin.js';
const NODE = '/usr/local/bin/node';

test('buildCommand runs the vendored CLI directly, without npx', () => {
  const command = buildCommand(cfg, BIN, { execPath: NODE, envPath: '/usr/local/bin:/usr/bin' });

  assert.match(command, /^export PATH='/);
  assert.ok(command.includes(shQuote(NODE)));
  assert.ok(command.includes(shQuote(BIN)));
  assert.ok(!command.includes('npx'));
  assert.ok(!command.includes('npm'));
  assert.ok(command.includes(shQuote('web')));
  assert.ok(command.includes(`'--host' ${shQuote('127.0.0.1')}`));
  assert.ok(command.includes(`'--port' '3080'`));
  assert.ok(command.includes(`'--no-open'`));
  assert.ok(command.includes(`'--verbose'`));
  assert.ok(command.endsWith(`2>&1 | tee -a ${shQuote(LOG_PATH)}`));
});

test('extraArgs are appended after --no-open', () => {
  const command = buildCommand(cfg, BIN, { execPath: NODE, envPath: '/usr/bin' });
  assert.ok(command.indexOf('--no-open') < command.indexOf('--verbose'));
});

test('the pane PATH starts with the running node and does not duplicate entries', () => {
  const command = buildCommand(cfg, BIN, { execPath: '/opt/node/bin/node', envPath: '/opt/node/bin:/usr/bin:/usr/bin' });
  const exported = command.match(/^export PATH='([^']*)'/)[1];
  const entries = exported.split(':');
  assert.equal(entries[0], '/opt/node/bin');
  assert.equal(new Set(entries).size, entries.length);
  assert.ok(entries.includes('/usr/bin'));
});
