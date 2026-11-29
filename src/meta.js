/**
 * Package identity and how the CLI was invoked.
 *
 * `process.argv[1]` keeps the name the user typed, so the same binary can be
 * run as `node dsh-web.js` or through the `npm link` symlink `dsh-webctl`.
 * Hints and help text follow whichever one is in use.
 */

import fs from 'node:fs';
import path from 'node:path';
import { SCRIPT_DIR } from './paths.js';

function readPackage() {
  try {
    return JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, 'package.json'), 'utf8'));
  } catch {
    return {};
  }
}

const pkg = readPackage();

export const NAME = typeof pkg.name === 'string' && pkg.name !== '' ? pkg.name : 'dsh-webctl';
export const VERSION = typeof pkg.version === 'string' && pkg.version !== '' ? pkg.version : '0.0.0';

/** Basename the user invoked: `dsh-web.js`, `dsh-webctl`, ... */
function invokedAs() {
  const arg = process.argv[1];
  return arg ? path.basename(arg) : 'dsh-web.js';
}

/** Ready-to-paste prefix for usage and command hints. */
export function usageName() {
  const name = invokedAs();
  return name === 'dsh-web.js' ? 'node dsh-web.js' : name;
}
