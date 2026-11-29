/**
 * Building and resolving the `dsh web` command.
 *
 * The command runs inside `/bin/bash -c` in a tmux pane. PATH is exported
 * explicitly because tmux may start the pane with a different environment than
 * the shell that launched it (common with nvm/fnm/volta installs).
 */

import fs from 'node:fs';
import path from 'node:path';
import { LOG_PATH, SCRIPT_DIR } from './paths.js';
import { shQuote } from './text.js';

/** Absolute npx path from config or PATH. */
export function resolveNpx(cfg) {
  if (cfg.npxPath) {
    // Relative values are anchored to the checkout, like the rest of config.
    const candidate = path.resolve(SCRIPT_DIR, cfg.npxPath);
    if (!fs.existsSync(candidate)) throw new Error(`config.npxPath does not exist: ${candidate}`);
    return candidate;
  }
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, 'npx');
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {}
  }
  throw new Error('npx not found in PATH; set config.npxPath');
}

/** The bash command line run in the tmux pane. */
export function buildCommand(cfg, npx) {
  // tmux panes do not always inherit the launching shell's PATH (nvm, fnm,
  // volta, ...), so build one explicitly and drop duplicate entries.
  const pathValue = [
    ...new Set(
      [
        path.dirname(process.execPath),
        path.dirname(npx),
        ...(process.env.PATH || '').split(path.delimiter),
        '/usr/local/bin',
        '/usr/bin',
        '/bin',
      ].filter(Boolean),
    ),
  ].join(path.delimiter);

  const args = [
    npx,
    '--yes',
    cfg.package,
    cfg.profile,
    '--host',
    cfg.host,
    '--port',
    String(cfg.port),
    '--no-open',
    ...cfg.extraArgs,
  ];

  return `export PATH=${shQuote(pathValue)}; ${args.map(shQuote).join(' ')} 2>&1 | tee -a ${shQuote(LOG_PATH)}`;
}
