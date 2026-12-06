/**
 * `start`, `stop`, `restart`.
 *
 * The safety properties here are deliberate and unchanged:
 * - never run a second `dsh web` (scan /proc, probe the port);
 * - never touch a tmux session or pane this script did not create;
 * - keep state and short link consistent when a step fails.
 */

import fs from 'node:fs';
import { LOG_PATH } from '../paths.js';
import { usageName } from '../meta.js';
import { ensureStateDir, readState, removeState, writeState } from '../state.js';
import { hasSession, killSession, sendCtrlC, sessionPaneInfo, setSessionOptions, tmux } from '../tmux.js';
import { currentBootId, isPortOpen, isOurRedirect, scanDshWeb, sleep } from '../system.js';
import { shortBindHost, shortUrlOf, startShort, stopShort } from '../shortlink.js';
import { findUrl, readChunk, tail } from '../logfile.js';
import { buildCommand } from '../launcher.js';
import { activeRuntime, ensureRuntime } from '../runtime.js';
import { displayPath, kv, message, note } from '../ui/render.js';
import { theme } from '../ui/theme.js';
import { sym } from '../ui/symbols.js';

/**
 * Print the summary shared by `start` and the "already running" path.
 *
 * Ports are probed here rather than trusted from state so the output reflects
 * reality at the moment it is printed.
 */
async function printRunning(cfg, state, { resumed = false, shortWarning = null, runtime = null } = {}) {
  const pane = sessionPaneInfo(state.session);
  const host = state.host ?? cfg.host;
  const port = state.port ?? cfg.port;
  const endpointOpen = await isPortOpen(host, port);
  const shortUrl = state.shortUrl ?? shortUrlOf(cfg);
  const shortOpen = await isPortOpen(shortBindHost(cfg), cfg.shortPort);
  const ok = theme.success(sym('ok'));
  const bad = theme.warn(sym('warn'));
  const runtimeValue = runtime
    ? `${runtime.version} ${theme.dim(sym('sep'))} ${theme.dim(displayPath(runtime.dir))}`
    : `${cfg.version} ${theme.dim(sym('sep'))} ${theme.dim('not installed')}`;

  const lines = [
    message(
      resumed ? 'idle' : 'success',
      resumed ? `already running: tmux session "${state.session}"` : `started tmux session "${state.session}"`,
    ),
  ];
  if (shortWarning) lines.push(message('warn', `short link not started: ${shortWarning}`));
  lines.push('');
  lines.push(
    kv([
      {
        label: 'session',
        glyph: ok,
        value: `${state.session}${pane?.id ? theme.dim(` ${sym('sep')} pane ${pane.id}`) : ''}`,
      },
      {
        label: 'runtime',
        glyph: runtime ? ok : bad,
        value: runtimeValue,
      },
      {
        label: 'endpoint',
        glyph: endpointOpen ? ok : bad,
        value: `${host}:${port} ${theme.dim(sym('sep'))} ${endpointOpen ? theme.success('open') : theme.warn('closed')}`,
      },
      {
        label: 'short',
        glyph: shortOpen ? ok : bad,
        value: `${theme.url(shortUrl)} ${theme.dim(sym('sep'))} ${shortOpen ? theme.success('open') : theme.warn('closed')}`,
      },
      { label: 'logs', value: theme.cmd(`${usageName()} logs -f`) },
      { label: 'attach', value: theme.cmd(`${usageName()} attach`) },
    ]),
  );
  if (state.url) {
    lines.push('');
    lines.push(`  ${theme.dim('token URL')}`);
    lines.push(`  ${theme.url(state.url)}`);
  }
  if (state.runtimeVersion && state.runtimeVersion !== cfg.version) {
    lines.push('');
    lines.push(message('warn', `running ${state.runtimeVersion}, but config pins ${cfg.version}; restart to apply`));
  }
  lines.push('');
  lines.push(note('Bookmark the short link; it always redirects to the current token URL.'));
  console.log(lines.join('\n'));
}

/** Session exists and state says it is ours: ensure the short link and report. */
async function resume(cfg, state) {
  const pane = sessionPaneInfo(cfg.session);
  if (state.panePid && pane?.pid && state.panePid !== pane.pid) {
    throw new Error(
      `tmux session "${cfg.session}" exists but its pane changed (${state.panePid} -> ${pane.pid}); refusing to treat it as ours`,
    );
  }

  if (!state.bootId) state.bootId = currentBootId();

  let shortWarning = null;
  try {
    const short = await startShort(cfg, state);
    state.shortPid = short.pid;
    state.shortUrl = short.url;
    writeState(state);
  } catch (error) {
    shortWarning = error.message;
  }

  await printRunning(cfg, state, { resumed: true, shortWarning, runtime: activeRuntime() });
  return 0;
}

export async function start(cfg) {
  ensureStateDir();
  const previousState = readState();

  if (previousState?.session && previousState.session !== cfg.session && hasSession(previousState.session)) {
    throw new Error(
      `state belongs to tmux session "${previousState.session}", but config.session is "${cfg.session}"; stop the old session first`,
    );
  }

  if (hasSession(cfg.session)) {
    if (previousState?.session === cfg.session) return await resume(cfg, previousState);
    throw new Error(
      `tmux session "${cfg.session}" already exists but is not managed by this script; attach or kill it first`,
    );
  }

  const others = scanDshWeb();
  if (others.length > 0) {
    const list = others
      .slice(0, 5)
      .map((item) => `  PID ${item.pid}: ${item.cmd}`)
      .join('\n');
    throw new Error(`another dsh web process is already running:\n${list}\nstop it first; this script only manages its own tmux session`);
  }

  if (await isPortOpen(cfg.host, cfg.port)) {
    throw new Error(`${cfg.host}:${cfg.port} is already listening; stop whatever owns it first`);
  }

  const shortHost = shortBindHost(cfg);
  const sameBoot = !previousState?.bootId || previousState.bootId === currentBootId();
  const shortReusable = Boolean(previousState?.shortPid && sameBoot && isOurRedirect(previousState.shortPid));
  if (!shortReusable && (await isPortOpen(shortHost, cfg.shortPort))) {
    throw new Error(`short port ${shortHost}:${cfg.shortPort} is already in use; stop it or change config.shortPort`);
  }

  if (!fs.existsSync(cfg.cwd) || !fs.statSync(cfg.cwd).isDirectory()) {
    throw new Error(`config.cwd is not a directory: ${cfg.cwd}`);
  }

  const runtime = ensureRuntime(cfg, {
    onStatus: (text) => console.log(message('info', text)),
  });
  const command = buildCommand(cfg, runtime.bin);
  const offset = fs.statSync(LOG_PATH).size;

  const launched = tmux(['new-session', '-d', '-s', cfg.session, '-c', cfg.cwd, '--', '/bin/bash', '-c', command]);
  if (launched.status !== 0) {
    throw new Error(`tmux new-session failed: ${(launched.stderr || '').trim() || `exit ${launched.status}`}`);
  }

  setSessionOptions(cfg.session);
  const pane = sessionPaneInfo(cfg.session);

  let interrupted = false;
  const onSigint = () => {
    interrupted = true;
    try {
      killSession(cfg.session);
    } catch {}
    process.exit(130);
  };
  process.once('SIGINT', onSigint);

  let shortWarning = null;
  let nextState = null;

  try {
    let url = null;
    const deadline = Date.now() + cfg.startTimeoutMs;
    while (Date.now() < deadline) {
      const chunk = readChunk(offset);
      url = findUrl(chunk.text);
      if (url) break;

      const current = sessionPaneInfo(cfg.session);
      if (!current) throw new Error(`dsh web exited during startup\n${tail(LOG_PATH, 40)}`);
      if (current.dead) throw new Error(`dsh web exited during startup (dead pane)\n${tail(LOG_PATH, 40)}`);
      await sleep(200);
    }
    if (!url) throw new Error(`timed out after ${cfg.startTimeoutMs}ms waiting for the URL\n${tail(LOG_PATH, 40)}`);

    nextState = {
      session: cfg.session,
      paneId: pane?.id ?? null,
      panePid: pane?.pid ?? null,
      url,
      host: cfg.host,
      port: cfg.port,
      cwd: cfg.cwd,
      package: cfg.package,
      runtimeVersion: runtime.version,
      bootId: currentBootId(),
      startedAt: new Date().toISOString(),
    };
    if (shortReusable) nextState.shortPid = previousState.shortPid;
    writeState(nextState);

    try {
      const short = await startShort(cfg, nextState);
      nextState.shortPid = short.pid;
      nextState.shortUrl = short.url;
      try {
        writeState(nextState);
      } catch (error) {
        await stopShort(nextState);
        throw error;
      }
    } catch (error) {
      shortWarning = error.message;
    }
  } catch (error) {
    if (!interrupted) {
      try {
        if (hasSession(cfg.session)) killSession(cfg.session);
      } catch {}
    }
    throw error;
  } finally {
    process.removeListener('SIGINT', onSigint);
  }

  // Printing happens after the cleanup window so a rendering bug can never
  // tear down a session that is already running.
  await printRunning(cfg, nextState, { resumed: false, shortWarning, runtime });
  return 0;
}

/** One line per completed stop, shared by the normal and forced paths. */
function reportStopped(session, shortOk, { killed = false } = {}) {
  const detail = shortOk ? ` ${sym('sep')} short link closed` : ` ${sym('sep')} warning: short redirect may still be running`;
  console.log(
    message(shortOk ? 'success' : 'warn', `stopped tmux session "${session}"${killed ? ' (killed)' : ''}${detail}`),
  );
}

/** State without a session: remove it and report; this is not an error. */
function reportStale(shortOk) {
  console.log(
    message(
      shortOk ? 'idle' : 'warn',
      shortOk
        ? 'not running (removed stale state)'
        : 'not running (removed stale state; warning: short redirect may still be running)',
    ),
  );
}

export async function stop(cfg) {
  const state = readState();

  if (!state) {
    if (hasSession(cfg.session)) {
      throw new Error(
        `tmux session "${cfg.session}" exists but there is no state file; not managed by this script. Attach or kill it manually.`,
      );
    }
    console.log(message('idle', 'not running'));
    return 0;
  }

  const session = state.session || cfg.session;
  if (!hasSession(session)) {
    const shortOk = await stopShort(state);
    removeState();
    reportStale(shortOk);
    return 0;
  }

  const pane = sessionPaneInfo(session);
  if (state.panePid && pane?.pid && state.panePid !== pane.pid) {
    throw new Error(`tmux session "${session}" now has pane ${pane.pid}, expected ${state.panePid}; refusing to stop it`);
  }

  if (pane?.dead) {
    killSession(session);
  } else {
    sendCtrlC(pane?.id || state.paneId || session);
  }

  const deadline = Date.now() + cfg.stopTimeoutMs;
  while (Date.now() < deadline) {
    if (!hasSession(session)) {
      const shortOk = await stopShort(state);
      removeState();
      reportStopped(session, shortOk);
      return 0;
    }
    await sleep(200);
  }

  killSession(session);
  const killDeadline = Date.now() + 5000;
  while (Date.now() < killDeadline) {
    if (!hasSession(session)) {
      const shortOk = await stopShort(state);
      removeState();
      reportStopped(session, shortOk, { killed: true });
      return 0;
    }
    await sleep(200);
  }

  throw new Error(`could not stop tmux session "${session}"`);
}

export async function restart(cfg) {
  await stop(cfg);
  return start(cfg);
}
