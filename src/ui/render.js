/**
 * Output primitives shared by every command.
 *
 * The layout is a two-space gutter with `glyph label   value` rows, which keeps
 * `status` and `start` visually consistent without any box drawing (and
 * therefore without wrapping fragility on narrow terminals).
 */

import path from 'node:path';
import { SCRIPT_DIR } from '../paths.js';
import { padVisible } from '../text.js';
import { theme } from './theme.js';
import { sym } from './symbols.js';

const GLYPH_FOR_KIND = {
  success: 'ok',
  error: 'fail',
  warn: 'warn',
  info: 'info',
  idle: 'idle',
};

const TONE_FOR_KIND = {
  success: theme.success,
  error: theme.error,
  warn: theme.warn,
  info: theme.accent,
  idle: theme.dim,
};

/**
 * One status line, indented to the standard gutter.
 *
 * `kind` is success | error | warn | info | idle.
 */
export function message(kind, text) {
  const glyph = sym(GLYPH_FOR_KIND[kind] ?? 'info');
  const tone = TONE_FOR_KIND[kind] ?? theme.accent;
  return `  ${tone(glyph)} ${text}`;
}

/**
 * Aligned label/value block.
 *
 * Rows are `{ label, value, glyph? }` or `[label, value]`. Provide a glyph for
 * every row or none; when any row has one, a blank glyph column is reserved so
 * labels stay aligned. `labelWidth` lets a follow-up block line up with an
 * earlier one.
 */
export function kv(rows, { indent = 2, gap = 3, labelWidth } = {}) {
  const items = rows
    .filter(Boolean)
    .map((row) => (Array.isArray(row) ? { label: row[0], value: row[1] } : row));
  const width = Number.isInteger(labelWidth) ? labelWidth : Math.max(0, ...items.map((item) => item.label.length));
  const withGlyphs = items.some((item) => item.glyph);

  return items
    .map((item) => {
      const lead = withGlyphs ? `${item.glyph ?? ' '} ` : '';
      return `${' '.repeat(indent)}${lead}${theme.dim(padVisible(item.label, width))}${' '.repeat(gap)}${item.value}`;
    })
    .join('\n');
}

/** `  dsh-webctl · status` */
export function title(name, action) {
  const head = `  ${theme.title(name)}`;
  if (!action) return head;
  return `${head} ${theme.dim(sym('sep'))} ${theme.dim(action)}`;
}

/** Advice or context line. */
export function note(text) {
  return `  ${theme.dim(sym('bullet'))} ${theme.dim(text)}`;
}

/** Checkout-relative path when it is inside the project, absolute otherwise. */
export function displayPath(target) {
  const relative = path.relative(SCRIPT_DIR, target);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return target;
  return relative;
}
