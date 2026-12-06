/**
 * Filesystem locations.
 *
 * Everything is anchored to the checkout, not to the current working directory:
 * `src/paths.js` lives one level below `dsh-web.js`, and `import.meta.dirname`
 * already resolves symlinks, so a globally linked `dsh-webctl` still finds its
 * own config, runtime files, and vendor directory.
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

/**
 * Vendored DSH payload. Gitignored: it is a cache, not source.
 *
 * `runtime/` holds one extracted tree per installed version, `cache/` keeps
 * npm's tarball cache so a reinstall can run offline, and `dist/` holds the
 * optional single-file snapshot of a tree.
 */
export const VENDOR_DIR = path.join(SCRIPT_DIR, 'vendor');

/** One directory per installed DSH version. */
export const RUNTIME_ROOT = path.join(VENDOR_DIR, 'dsh');

/** Symlink (relative) pointing at the version `start` runs. */
export const RUNTIME_CURRENT_PATH = path.join(RUNTIME_ROOT, 'current');

/** npm's content-addressable cache, kept inside the checkout. */
export const CACHE_DIR = path.join(VENDOR_DIR, 'cache');

/** Single-file runtime snapshots, so a tree can be restored without npm. */
export const DIST_DIR = path.join(VENDOR_DIR, 'dist');

/** npm install output; kept next to the runtime it describes. */
export const INSTALL_LOG_PATH = path.join(VENDOR_DIR, 'install.log');

/** Held while an install runs, so two `start` calls cannot race. */
export const INSTALL_LOCK_PATH = path.join(VENDOR_DIR, 'install.lock');
