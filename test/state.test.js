import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { LOG_PATH, STATE_DIR } from '../src/paths.js';
import { ensureStateDir, readState, removeState, writeState } from '../src/state.js';

function tempRuntime(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-webctl-state-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, file: path.join(dir, 'state.json'), log: path.join(dir, 'dsh-web.log') };
}

test('state round-trips and is written 0600', (t) => {
  const runtime = tempRuntime(t);
  const state = { session: 'dsh-web', url: 'http://127.0.0.1:3080/?token=abc', shortPid: 42 };

  writeState(state, runtime.file);
  assert.deepEqual(readState(runtime.file), state);
  assert.equal(fs.statSync(runtime.file).mode & 0o777, 0o600);

  const leftovers = fs.readdirSync(runtime.dir).filter((name) => name.endsWith('.tmp'));
  assert.deepEqual(leftovers, [], 'atomic write left no temp file behind');
});

test('missing or empty state reads as null', (t) => {
  const runtime = tempRuntime(t);
  assert.equal(readState(runtime.file), null);

  fs.writeFileSync(runtime.file, '  \n');
  assert.equal(readState(runtime.file), null);
});

test('corrupt state is an error, not a silent reset', (t) => {
  const runtime = tempRuntime(t);
  fs.writeFileSync(runtime.file, '{ broken');
  assert.throws(() => readState(runtime.file), /invalid JSON/);
});

test('removeState deletes the file and tolerates repetition', (t) => {
  const runtime = tempRuntime(t);
  writeState({ session: 'x' }, runtime.file);
  removeState(runtime.file);
  assert.equal(readState(runtime.file), null);
  removeState(runtime.file);
});

test('ensureStateDir creates 0700 runtime files and an empty log', (t) => {
  const dir = path.join(tempRuntime(t).dir, '.dsh-web');
  const log = path.join(dir, 'dsh-web.log');

  ensureStateDir(dir, log);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(log).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(log, 'utf8'), '');

  // Idempotent: an existing log is not truncated or recreated.
  fs.writeFileSync(log, 'keep me');
  ensureStateDir(dir, log);
  assert.equal(fs.readFileSync(log, 'utf8'), 'keep me');
});

test('production paths stay next to the entry script', () => {
  assert.equal(STATE_DIR, path.join(path.dirname(STATE_DIR), '.dsh-web'));
  assert.equal(LOG_PATH, path.join(STATE_DIR, 'dsh-web.log'));
});
