import assert from 'node:assert/strict';
import test from 'node:test';

import { LEVEL, detectColorLevel, paint, setColorLevel } from '../src/ui/style.js';

const TTY = { isTTY: true };
const PIPE = { isTTY: false };

test('detectColorLevel honors the terminal and the environment', () => {
  assert.equal(detectColorLevel({ env: {}, stream: PIPE }), LEVEL.none);
  assert.equal(detectColorLevel({ env: { TERM: 'xterm' }, stream: TTY }), LEVEL.basic);
  assert.equal(detectColorLevel({ env: { TERM: 'xterm-256color' }, stream: TTY }), LEVEL.ansi256);
  assert.equal(
    detectColorLevel({ env: { TERM: 'xterm', COLORTERM: 'truecolor' }, stream: TTY }),
    LEVEL.truecolor,
  );
  assert.equal(detectColorLevel({ env: { TERM: 'dumb' }, stream: TTY }), LEVEL.none);
  assert.equal(detectColorLevel({ env: { TERM: 'xterm', NO_COLOR: '1' }, stream: TTY }), LEVEL.none);
});

test('FORCE_COLOR beats NO_COLOR, and flags beat both', () => {
  const both = { TERM: 'xterm', NO_COLOR: '1', FORCE_COLOR: '3' };
  assert.equal(detectColorLevel({ env: both, stream: PIPE }), LEVEL.truecolor);
  assert.equal(detectColorLevel({ env: both, stream: PIPE, override: 'never' }), LEVEL.none);
  assert.equal(detectColorLevel({ env: { FORCE_COLOR: '0' }, stream: TTY }), LEVEL.none);
  assert.equal(detectColorLevel({ env: { FORCE_COLOR: '2' }, stream: PIPE }), LEVEL.ansi256);
  assert.equal(detectColorLevel({ env: {}, stream: PIPE, override: 'always' }), LEVEL.truecolor);
});

test('paint is a no-op without color', () => {
  setColorLevel(LEVEL.none);
  assert.equal(paint('plain', { fg: 'error', bold: true }), 'plain');
  assert.equal(paint('', { fg: 'error' }), '');
});

test('paint emits the right depth for each level', () => {
  try {
    setColorLevel(LEVEL.basic);
    assert.equal(paint('x', { fg: 'accent' }), '\u001b[34mx\u001b[0m');

    setColorLevel(LEVEL.ansi256);
    assert.match(paint('x', { fg: 'success' }), /^\u001b\[38;5;\d+mx\u001b\[0m$/);

    setColorLevel(LEVEL.truecolor);
    assert.equal(paint('x', { fg: 'error', bold: true }), '\u001b[1;38;2;247;118;142mx\u001b[0m');
    assert.match(paint('x', { underline: true, fg: 'url' }), /^\u001b\[4;38;2;\d+;\d+;\d+mx\u001b\[0m$/);
  } finally {
    setColorLevel(LEVEL.none);
  }
});
