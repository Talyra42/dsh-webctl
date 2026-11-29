/**
 * Runtime state: `.dsh-web/state.json`.
 *
 * The file holds the tmux session/pane, the current token URL, the boot id, and
 * the short-link process. It is written atomically (temp file + rename) because
 * the redirect server reads it on every request while `start` writes it.
 *
 * Paths are parameters with production defaults so tests never touch the real
 * runtime directory.
 */

import fs from 'node:fs';
import path from 'node:path';
import { LOG_PATH, STATE_DIR, STATE_PATH } from './paths.js';

/** Create `.dsh-web/` (0700) and an empty log file (0600) when missing. */
export function ensureStateDir(stateDir = STATE_DIR, logPath = LOG_PATH) {
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(stateDir, 0o700);
  } catch {}
  if (!fs.existsSync(logPath)) {
    fs.writeFileSync(logPath, '', { mode: 0o600 });
  }
  try {
    fs.chmodSync(logPath, 0o600);
  } catch {}
}

/**
 * Read state, returning null when the file is missing or empty.
 *
 * Invalid JSON is an error: silently ignoring it would make `status` lie.
 */
export function readState(file = STATE_PATH) {
  if (!fs.existsSync(file)) return null;
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`cannot read ${file}: ${error.message}`);
  }
  if (text.trim() === '') return null;
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`invalid JSON in ${file}: ${error.message}`);
  }
}

/** Atomically replace state with mode 0600. */
export function writeState(state, file = STATE_PATH) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function removeState(file = STATE_PATH) {
  try {
    fs.rmSync(file, { force: true });
  } catch {}
}
