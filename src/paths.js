/**
 * Filesystem locations.
 *
 * Everything is anchored to the checkout, not to the current working directory:
 * `src/paths.js` lives one level below `dsh-web.js`, and `import.meta.dirname`
 * already resolves symlinks, so a globally linked `dsh-webctl` still finds its
 * own config and runtime files.
 */

import path from 'node:path';

/** Directory holding `dsh-web.js` and `dsh-web.config.json`. */
export const SCRIPT_DIR = path.dirname(import.meta.dirname);

/** Entry point; also the script spawned for the `redirect` subcommand. */
export const ENTRY_PATH = path.join(SCRIPT_DIR, 'dsh-web.js');

/** Optional local config. Gitignored. */
export const CONFIG_PATH = path.join(SCRIPT_DIR, 'dsh-web.config.json');

/** Runtime state directory created with mode 0700. */
export const STATE_DIR = path.join(SCRIPT_DIR, '.dsh-web');

/** Written atomically with mode 0600. Contains the token URL. */
export const STATE_PATH = path.join(STATE_DIR, 'state.json');

/** Append-only DSH output, mode 0600. Also contains token URLs. */
export const LOG_PATH = path.join(STATE_DIR, 'dsh-web.log');
