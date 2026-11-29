import assert from 'node:assert/strict';
import test from 'node:test';

import { formatAge, formatBytes, padVisible, shQuote, stripAnsi } from '../src/text.js';

test('stripAnsi removes SGR sequences and leaves unicode intact', () => {
  assert.equal(stripAnsi('\u001b[1;38;2;1;2;3mred\u001b[0m plain'), 'red plain');
  assert.equal(stripAnsi('✔ open'), '✔ open');
  assert.equal(stripAnsi(''), '');
});

test('shQuote survives single quotes and spaces', () => {
  assert.equal(shQuote('plain'), "'plain'");
  assert.equal(shQuote("it's"), "'it'\\''s'");
  assert.equal(shQuote('/path with space'), "'/path with space'");
});

test('padVisible ignores color escapes when measuring', () => {
  const colored = '\u001b[31mabc\u001b[0m';
  assert.equal(padVisible(colored, 5), `${colored}  `);
  assert.equal(padVisible('abcde', 3), 'abcde');
});

test('formatBytes uses binary units', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1023), '1023 B');
  assert.equal(formatBytes(1024), '1.0 KiB');
  assert.equal(formatBytes(20 * 1024), '20 KiB');
  assert.equal(formatBytes(1024 * 1024 * 3), '3.0 MiB');
  assert.equal(formatBytes(-1), '?');
});

test('formatAge is stable against a fixed clock', () => {
  const now = Date.parse('2026-01-02T00:00:00.000Z');
  assert.equal(formatAge('2026-01-01T23:59:30.000Z', now), '30s ago');
  assert.equal(formatAge('2026-01-01T23:05:00.000Z', now), '55m ago');
  assert.equal(formatAge('2026-01-01T20:00:00.000Z', now), '4h ago');
  assert.equal(formatAge('2025-12-31T22:00:00.000Z', now), '1d 2h ago');
  assert.equal(formatAge('not-a-date', now), 'unknown');
});
