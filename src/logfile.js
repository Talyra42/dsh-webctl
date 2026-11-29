/**
 * DSH log reading: find the token URL, read new bytes, tail for errors.
 *
 * `dsh web` prints `dsh web: <url>`; the regex tolerates ANSI colors, which
 * npx/npm occasionally emit, and falls back to any `?token=` URL.
 */

import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { LOG_PATH } from './paths.js';
import { stripAnsi } from './text.js';

/** Extract the DSH Web UI URL from a chunk of log text. */
export function findUrl(text) {
  const clean = stripAnsi(text);
  const line = clean.match(/(?:^|\n)dsh web:\s*(https?:\/\/\S+)/);
  if (line) return line[1];
  const fallback = clean.match(/(https?:\/\/[^\s]+\?token=[^\s]+)/);
  return fallback ? fallback[1] : null;
}

/** Read log bytes past `offset`; resets to 0 if the log was truncated. */
export function readChunk(offset, file = LOG_PATH) {
  const buffer = fs.readFileSync(file);
  const start = offset > buffer.length ? 0 : offset;
  return { text: buffer.subarray(start).toString('utf8'), size: buffer.length };
}

/** Last `lines` lines, or '' when tail is unavailable. */
export function tail(file, lines) {
  const result = spawnSync('tail', ['-n', String(lines), file], { encoding: 'utf8' });
  if (result.error || result.status !== 0) return '';
  return result.stdout;
}
