import assert from 'node:assert/strict';
import test from 'node:test';

import { buildCommand, resolveNpx } from '../src/launcher.js';
import { LOG_PATH } from '../src/paths.js';
import { shQuote } from '../src/text.js';

const cfg = {
  package: '@deepseek-ai/dsh@1.2.3',
  profile: 'web',
  host: '127.0.0.1',
  port: 3080,
  extraArgs: ['--verbose'],
};

test('buildCommand assembles the documented dsh web invocation', () => {
  const command = buildCommand(cfg, '/usr/bin/npx');

  assert.match(command, /^export PATH='/);
  assert.ok(command.includes(shQuote('/usr/bin/npx')));
  assert.ok(command.includes(shQuote('@deepseek-ai/dsh@1.2.3')));
  assert.ok(command.includes(shQuote('web')));
  assert.ok(command.includes(`'--host' ${shQuote('127.0.0.1')}`));
  assert.ok(command.includes(`'--port' '3080'`));
  assert.ok(command.includes(`'--no-open'`));
  assert.ok(command.includes(`'--verbose'`));
  assert.ok(command.endsWith(`2>&1 | tee -a ${shQuote(LOG_PATH)}`));
});

test('extraArgs are appended after --no-open', () => {
  const command = buildCommand(cfg, '/usr/bin/npx');
  assert.ok(command.indexOf('--no-open') < command.indexOf('--verbose'));
});

test('resolveNpx honors config.npxPath and anchors relative paths', () => {
  assert.equal(resolveNpx({ npxPath: '/bin/sh' }), '/bin/sh');
  assert.throws(() => resolveNpx({ npxPath: './definitely-not-here' }), /does not exist/);
});
