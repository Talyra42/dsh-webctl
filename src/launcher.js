/**
 * Building the `dsh web` command line.
 *
 * The command runs inside `/bin/bash -c` in a tmux pane, straight from the
 * vendored tree — no npx, no PATH lookup, no network:
 *
 *   node vendor/dsh/current/node_modules/@deepseek-ai/dsh/lib/bin.js web ...
 *
 * PATH is still exported explicitly because tmux may start the pane with a
 * different environment than the shell that launched it (common with nvm, fnm,
 * or volta installs), and tools inside DSH inherit that pane environment.
 */

import path from 'node:path';
import { LOG_PATH } from './paths.js';
import { shQuote } from './text.js';

/** The bash command line run in the tmux pane. */
export function buildCommand(cfg, binPath, { execPath = process.execPath, envPath = process.env.PATH } = {}) {
  const pathValue = [
    ...new Set(
      [
        path.dirname(execPath),
        ...String(envPath || '').split(path.delimiter),
        '/usr/local/bin',
        '/usr/bin',
        '/bin',
      ].filter(Boolean),
    ),
  ].join(path.delimiter);

  const args = [
    execPath,
    binPath,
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
