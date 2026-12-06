/**
 * Argument parsing and command dispatch.
 *
 * Global options are stripped anywhere on the line, so `logs -f`, `status
 * --json`, and `--no-color start` all behave as expected. Colors and glyphs are
 * configured before any command runs.
 */

import { loadConfig } from './config.js';
import { NAME, VERSION } from './meta.js';
import { detectColorLevel, setColorLevel } from './ui/style.js';
import { detectUnicode, setUnicode } from './ui/symbols.js';
import { theme } from './ui/theme.js';
import { helpText } from './commands/help.js';
import { restart, start, stop } from './commands/lifecycle.js';
import { attach, logs, short, status, url } from './commands/inspect.js';
import { install, prune, runtime as runtimeInfo, update } from './commands/runtime.js';
import { redirect } from './commands/redirect.js';

function parseArgv(argv) {
  const options = {
    color: undefined,
    unicode: undefined,
    json: false,
    help: false,
    version: false,
    offline: false,
    force: false,
    noArchive: false,
  };
  const positional = [];

  for (const arg of argv) {
    switch (arg) {
      case '--no-color':
      case '--no-colour':
        options.color = 'never';
        break;
      case '--color':
      case '--colour':
        options.color = 'always';
        break;
      case '--ascii':
        options.unicode = false;
        break;
      case '--unicode':
        options.unicode = true;
        break;
      case '--json':
        options.json = true;
        break;
      case '--offline':
        options.offline = true;
        break;
      case '--force':
        options.force = true;
        break;
      case '--no-archive':
        options.noArchive = true;
        break;
      case '-h':
      case '--help':
        options.help = true;
        break;
      case '-v':
      case '--version':
        options.version = true;
        break;
      default:
        positional.push(arg);
        break;
    }
  }

  return { options, positional };
}

export async function main(argv = process.argv.slice(2)) {
  const { options, positional } = parseArgv(argv);
  setColorLevel(detectColorLevel({ override: options.color }));
  setUnicode(options.unicode ?? detectUnicode());

  if (options.version) {
    console.log(`${NAME} ${VERSION}`);
    return 0;
  }

  const command = positional[0];
  if (options.help || command === undefined || command === 'help') {
    console.log(helpText());
    return 0;
  }

  const cfg = loadConfig();
  const rest = positional.slice(1);

  switch (command) {
    case 'start':
      return start(cfg);
    case 'stop':
      return stop(cfg);
    case 'restart':
      return restart(cfg);
    case 'status':
      return status(cfg, { json: options.json });
    case 'install':
      return install(cfg, { offline: options.offline, force: options.force, noArchive: options.noArchive });
    case 'update':
      return update(cfg, { version: rest[0] });
    case 'runtime':
      return runtimeInfo(cfg, { json: options.json });
    case 'prune':
      return prune(cfg, rest);
    case 'url':
      return url();
    case 'short':
      return short(cfg);
    case 'redirect':
      return redirect(cfg);
    case 'logs':
      return logs(cfg, rest);
    case 'attach':
      return attach(cfg);
    default:
      console.log(helpText());
      throw new Error(`unknown command: ${command}`);
  }
}

/** Print a caught error in the same visual language as the rest of the CLI. */
function reportError(error) {
  const text = error && typeof error.message === 'string' ? error.message : String(error);
  console.error(`${theme.error('error:')} ${text}`);
}

/** Entry point wrapper: maps success to exit 0, failure to exit 1. */
export async function run() {
  try {
    const code = await main();
    if (typeof code === 'number') process.exitCode = code;
  } catch (error) {
    reportError(error);
    process.exitCode = 1;
  }
}
