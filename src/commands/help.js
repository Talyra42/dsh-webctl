/**
 * `--help` output.
 *
 * Built at runtime instead of a template so paths and the invocation name
 * (`node dsh-web.js` vs a linked `dsh-webctl`) stay accurate.
 */

import { CONFIG_PATH, LOG_PATH, STATE_PATH, VENDOR_DIR } from '../paths.js';
import { NAME, VERSION, usageName } from '../meta.js';
import { padVisible } from '../text.js';
import { displayPath } from '../ui/render.js';
import { theme } from '../ui/theme.js';

const COMMANDS = [
  ['start', 'start DSH and the short link'],
  ['stop', 'stop DSH and the short link'],
  ['restart', 'stop, then start'],
  ['status', 'show session, ports, URL and short-link state'],
  ['install', 'build the pinned DSH runtime under vendor/'],
  ['update [version]', 'install a newer DSH and move the pin in the config'],
  ['runtime', 'show the active runtime, snapshot and cache'],
  ['prune [--keep n] [--cache]', 'delete old runtimes and optionally the npm cache'],
  ['url', 'print the current token URL (treat it as a secret)'],
  ['short', 'print the token-free short URL'],
  ['logs [-f] [lines]', 'show the DSH log; -f follows it'],
  ['attach', 'attach to the tmux session (Ctrl+B, D to detach)'],
];

const OPTIONS = [
  ['--no-color', 'disable ANSI colors'],
  ['--color', 'force ANSI colors, even when piped'],
  ['--ascii', 'use ASCII symbols instead of Unicode'],
  ['--json', 'machine-readable output (status, runtime)'],
  ['--offline', 'install from vendor/cache only (install)'],
  ['--force', 'reinstall even when the version is present (install)'],
  ['--no-archive', 'skip the single-file snapshot (install)'],
  ['-h, --help', 'show this help'],
  ['-v, --version', 'show the version'],
];

function table(rows) {
  const width = Math.max(...rows.map(([name]) => name.length));
  return rows.map(([name, description]) => `    ${theme.accent(padVisible(name, width))}  ${theme.dim(description)}`);
}

export function helpText() {
  const cmd = usageName();
  const lines = [];

  lines.push(`  ${theme.title(NAME)} ${theme.dim(VERSION)}`);
  lines.push(`  ${theme.dim('Run the DSH Web UI in a detached tmux session, with a stable short link.')}`);
  lines.push('');

  lines.push(`  ${theme.dim('Usage')}`);
  lines.push(`    ${theme.cmd(`${cmd} <command> [options]`)}`);
  lines.push('');

  lines.push(`  ${theme.dim('Commands')}`);
  lines.push(...table(COMMANDS));
  lines.push('');

  lines.push(`  ${theme.dim('Options')}`);
  lines.push(...table(OPTIONS));
  lines.push('');

  lines.push(`  ${theme.dim('Files')}`);
  lines.push(...table([
    ['config', displayPath(CONFIG_PATH)],
    ['state', displayPath(STATE_PATH)],
    ['log', displayPath(LOG_PATH)],
    ['vendor', displayPath(VENDOR_DIR)],
  ]));
  lines.push('');

  lines.push(`  ${theme.dim('Environment')}`);
  lines.push(...table([
    ['NO_COLOR', 'disable colors when set'],
    ['FORCE_COLOR', 'force colors: 1 basic, 2 256-color, 3 truecolor'],
    ['DSH_WEBCTL_ASCII', 'set to 1 to force ASCII symbols'],
  ]));
  lines.push('');
  lines.push(`  ${theme.dim('The short URL is token-free and 302s to the current token URL. The DSH runtime')}`);
  lines.push(`  ${theme.dim('and its npm cache live under vendor/ in this checkout; DSH keeps its profile')}`);
  lines.push(`  ${theme.dim('and session data in ~/.dsh.')}`);

  return lines.join('\n');
}
