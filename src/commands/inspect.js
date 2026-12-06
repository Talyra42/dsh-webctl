/**
 * Read-only commands: `status`, `url`, `short`, `logs`, `attach`.
 *
 * `status` gathers everything once into a snapshot and then renders it, so the
 * human-readable output and `--json` cannot drift apart. `url` and `short`
 * print a bare URL on purpose: they are meant for `$(...)`.
 */

import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { CONFIG_PATH, LOG_PATH, STATE_PATH } from '../paths.js';
import { configExists } from '../config.js';
import { NAME, VERSION, usageName } from '../meta.js';
import { readState } from '../state.js';
import { attachSession, hasSession, sessionPaneInfo } from '../tmux.js';
import { currentBootId, isOurRedirect, isPortOpen } from '../system.js';
import { activeRuntime } from '../runtime.js';
import { shortBindHost, shortUrlOf } from '../shortlink.js';
import { formatAge, formatBytes } from '../text.js';
import { displayPath, kv, message, title } from '../ui/render.js';
import { theme } from '../ui/theme.js';
import { sym } from '../ui/symbols.js';

function fileSize(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

/**
 * Map a snapshot to one of: running, degraded, stale, unmanaged, stopped.
 *
 * Pure so it can be unit-tested without tmux or sockets.
 */
export function classifyStatus({ state, sessionExists, pane, bootChanged, endpointOpen, shortAlive, shortOpen }) {
  if (!state) return sessionExists ? 'unmanaged' : 'stopped';
  if (!sessionExists) return 'stale';
  if (bootChanged) return 'stale';
  if (!pane || pane.dead) return 'degraded';
  if (!endpointOpen) return 'degraded';
  if (!shortAlive || !shortOpen) return 'degraded';
  return 'running';
}

/** Collect the full status snapshot, probing ports once. */
async function buildStatus(cfg) {
  const state = readState();
  const session = state?.session || cfg.session;
  const sessionExists = hasSession(session);
  const pane = sessionExists ? sessionPaneInfo(session) : null;
  const host = state?.host || cfg.host;
  const port = state?.port || cfg.port;
  const bootChanged = Boolean(state?.bootId && state.bootId !== currentBootId());
  const shortAlive = Boolean(
    state?.shortPid && isOurRedirect(state.shortPid) && (!state.bootId || state.bootId === currentBootId()),
  );
  const active = activeRuntime();

  const [endpointOpen, shortOpen] = await Promise.all([
    isPortOpen(host, port),
    isPortOpen(shortBindHost(cfg), cfg.shortPort),
  ]);

  const health = classifyStatus({ state, sessionExists, pane, bootChanged, endpointOpen, shortAlive, shortOpen });

  return {
    state,
    session,
    sessionExists,
    pane,
    host,
    port,
    bootChanged,
    paneChanged: Boolean(state?.panePid && pane?.pid && state.panePid !== pane.pid),
    endpointOpen,
    shortAlive,
    shortOpen,
    shortUrl: state?.shortUrl || shortUrlOf(cfg),
    runtime: {
      active,
      configured: cfg.version,
      running: state?.runtimeVersion ?? null,
    },
    health,
  };
}

const HEALTH_TONE = {
  running: theme.success,
  degraded: theme.warn,
  stale: theme.warn,
  unmanaged: theme.warn,
  stopped: theme.dim,
};

function nextCommand(info) {
  switch (info.health) {
    case 'stopped':
      return `${usageName()} start`;
    case 'stale':
      return `${usageName()} stop`;
    case 'unmanaged':
      return `${usageName()} attach`;
    case 'degraded':
      return info.endpointOpen ? `${usageName()} start` : `${usageName()} logs -f`;
    default:
      return null;
  }
}

function warningsFor(info) {
  const warnings = [];
  if (info.bootChanged) warnings.push('state is from a previous boot; it will be treated as stale');
  if (info.paneChanged) warnings.push(`pane pid changed from ${info.state.panePid} to ${info.pane.pid}`);
  if (info.runtime.running && info.runtime.running !== info.runtime.configured) {
    warnings.push(
      `running DSH ${info.runtime.running}, but the config pins ${info.runtime.configured}; run "restart" to apply`,
    );
  }
  return warnings;
}

export async function status(cfg, { json = false } = {}) {
  const info = await buildStatus(cfg);
  const { state } = info;
  const logSize = fileSize(LOG_PATH);
  const warnings = warningsFor(info);

  if (json) {
    const report = {
      version: VERSION,
      status: info.health,
      session: { name: info.session, exists: info.sessionExists },
      pane: info.pane ? { id: info.pane.id, pid: info.pane.pid, dead: info.pane.dead } : null,
      state: {
        path: STATE_PATH,
        present: Boolean(state),
        startedAt: state?.startedAt ?? null,
        bootChanged: info.bootChanged,
      },
      endpoint: { host: info.host, port: info.port, open: info.endpointOpen },
      short: {
        url: info.shortUrl,
        pid: state?.shortPid ?? null,
        alive: info.shortAlive,
        open: info.shortOpen,
      },
      runtime: {
        package: cfg.package,
        configured: info.runtime.configured,
        active: info.runtime.active ? info.runtime.active.version : null,
        running: info.runtime.running,
        dir: info.runtime.active ? info.runtime.active.dir : null,
        bin: info.runtime.active ? info.runtime.active.bin : null,
      },
      url: state?.url ?? null,
      log: { path: LOG_PATH, size: logSize },
      config: { path: CONFIG_PATH, present: configExists() },
      warnings,
    };
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }

  const ok = theme.success(sym('ok'));
  const idle = theme.dim(sym('idle'));
  const started = state?.startedAt ? theme.dim(` ${sym('sep')} started ${formatAge(state.startedAt)}`) : '';
  const shortOpen = info.shortAlive && info.shortOpen;
  const next = nextCommand(info);

  const lines = [title(NAME, 'status'), ''];
  const rows = [
      {
        label: 'session',
        glyph: info.sessionExists ? ok : idle,
        value: `${info.session}${
          info.pane
            ? theme.dim(
                ` ${sym('sep')} pane ${info.pane.id ?? '?'} (pid ${info.pane.pid ?? '?'}${info.pane.dead ? ', dead' : ''})`,
              )
            : ''
        }`,
      },
      {
        label: 'runtime',
        glyph: info.runtime.active ? ok : idle,
        value: info.runtime.active
          ? `${info.runtime.active.version} ${theme.dim(sym('sep'))} ${theme.dim(displayPath(info.runtime.active.dir))}${
              info.runtime.active.version !== info.runtime.configured
                ? theme.dim(` ${sym('sep')} pinned ${info.runtime.configured}`)
                : ''
            }`
          : `${theme.dim('not installed')} ${theme.dim(sym('sep'))} pinned ${info.runtime.configured}`,
      },
      {
        label: 'endpoint',
        glyph: info.endpointOpen ? ok : idle,
        value: `${info.host}:${info.port} ${theme.dim(sym('sep'))} ${
          info.endpointOpen ? theme.success('open') : theme.dim('closed')
        }`,
      },
      {
        label: 'short',
        glyph: shortOpen ? ok : idle,
        value: `${theme.url(info.shortUrl)} ${theme.dim(sym('sep'))} ${
          shortOpen ? theme.success('open') : theme.dim('closed')
        }${state?.shortPid ? theme.dim(` (pid ${state.shortPid})`) : ''}`,
      },
      {
        label: 'state',
        glyph: state ? ok : idle,
        value: `${theme.dim(displayPath(STATE_PATH))}${started}`,
      },
      {
        label: 'log',
        value: `${theme.dim(displayPath(LOG_PATH))} ${theme.dim(sym('sep'))} ${theme.dim(formatBytes(logSize))}`,
      },
    {
      label: 'config',
      glyph: configExists() ? ok : idle,
      value: theme.dim(displayPath(CONFIG_PATH)),
    },
  ];
  const labelWidth = Math.max(...rows.map((row) => row.label.length));
  lines.push(kv(rows));

  lines.push('');
  // The blank glyph keeps these labels aligned with the block above.
  const footnote = [{ label: 'url', glyph: ' ', value: state?.url ? theme.url(state.url) : theme.dim('none') }];
  if (next) footnote.push({ label: 'next', glyph: ' ', value: theme.cmd(next) });
  lines.push(kv(footnote, { labelWidth }));

  if (warnings.length > 0) {
    lines.push('');
    for (const warning of warnings) lines.push(message('warn', warning));
  }

  lines.push('');
  lines.push(`status: ${(HEALTH_TONE[info.health] ?? theme.dim)(info.health)}`);
  console.log(lines.join('\n'));
  return 0;
}

export function url() {
  const state = readState();
  if (!state?.url) throw new Error('no running instance with a recorded URL; start it first');
  console.log(state.url);
  return 0;
}

export function short(cfg) {
  console.log(shortUrlOf(cfg));
  return 0;
}

export async function logs(cfg, args = []) {
  const follow = args.includes('-f') || args.includes('--follow');
  const numeric = args.find((arg) => /^\d+$/.test(arg));
  const lines = numeric ? Number(numeric) : cfg.logTailLines;

  if (!fs.existsSync(LOG_PATH)) {
    console.log(message('idle', `no log yet: ${displayPath(LOG_PATH)}`));
    return 0;
  }

  if (follow) {
    return await new Promise((resolve) => {
      // `-F` keeps following if the log is rotated or truncated.
      const child = spawn('tail', ['-n', String(lines), '-F', LOG_PATH], { stdio: 'inherit' });
      child.once('error', (error) => {
        console.error(message('error', `tail: ${error.message}`));
        resolve(1);
      });
      child.once('exit', (code) => resolve(code ?? 0));
    });
  }

  const result = spawnSync('tail', ['-n', String(lines), LOG_PATH], { encoding: 'utf8' });
  if (result.error) throw new Error(`tail: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`tail failed: ${(result.stderr || '').trim()}`);
  process.stdout.write(result.stdout);
  return 0;
}

export function attach(cfg) {
  const state = readState();
  const session = state?.session || cfg.session;
  if (!hasSession(session)) throw new Error(`no tmux session "${session}"; start it first`);
  const result = attachSession(session);
  if (result.error) throw new Error(`tmux attach: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`tmux attach exited with ${result.status}`);
  return 0;
}
