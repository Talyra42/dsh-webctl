import assert from 'node:assert/strict';
import test from 'node:test';

import { findUrl } from '../src/logfile.js';

test('findUrl reads the dsh web line', () => {
  const text = 'npm warn something\ndash web: http://192.168.8.1:3080/?token=abc123\n';
  assert.equal(findUrl(text), 'http://192.168.8.1:3080/?token=abc123');
});

test('findUrl tolerates ANSI colors around the line', () => {
  const text = '\u001b[32mdsh web:\u001b[0m http://127.0.0.1:3080/?token=xyz\n';
  assert.equal(findUrl(text), 'http://127.0.0.1:3080/?token=xyz');
});

test('findUrl falls back to any token URL', () => {
  const text = 'listening...\nopen http://127.0.0.1:3080/?token=fallback to continue\n';
  assert.equal(findUrl(text), 'http://127.0.0.1:3080/?token=fallback');
});

test('findUrl returns null when there is no URL yet', () => {
  assert.equal(findUrl(''), null);
  assert.equal(findUrl('starting dsh web...\n'), null);
  assert.equal(findUrl('dsh web: not-a-url\n'), null);
});
