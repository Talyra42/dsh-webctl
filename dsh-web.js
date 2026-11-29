#!/usr/bin/env node
/**
 * dsh-web — run the DSH Web UI in a detached tmux session.
 *
 * This file is only the entry point; the implementation lives in `src/`:
 *   src/cli.js              argument parsing and dispatch
 *   src/config.js           dsh-web.config.json loading/validation
 *   src/commands/           start/stop/status/logs/attach/redirect
 *   src/ui/                 colors, symbols, layout helpers
 *
 * Runtime files stay next to this script:
 *   .dsh-web/state.json     session/pane/url/start metadata
 *   .dsh-web/dsh-web.log    stdout+stderr of `dsh web`
 *
 * Commands: start, stop, restart, status, url, short, logs [-f] [lines], attach
 */

import { run } from './src/cli.js';

run();
