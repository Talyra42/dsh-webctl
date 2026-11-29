/**
 * The token-free short link.
 *
 * A small detached Node process (`node dsh-web.js redirect`) binds
 * `shortHost:shortPort` and answers every request with a 302 to the token URL
 * currently recorded in state. It is not a proxy: after the redirect the
 * browser talks to DSH directly, and this process leaves the request path.
 */

import fs from 'node:fs';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { ENTRY_PATH, LOG_PATH, SCRIPT_DIR } from './paths.js';
import { tail } from './logfile.js';
import { ensureStateDir, readState } from './state.js';
import { currentBootId, isOurRedirect, isPidAlive, isPortOpen, sleep } from './system.js';

/** Short link listen address; empty `shortHost` follows `host`. */
export function shortBindHost(cfg) {
  return cfg.shortHost || cfg.host;
}

export function shortUrlOf(cfg) {
  return `http://${shortBindHost(cfg)}:${cfg.shortPort}/`;
}

/**
 * Stop the redirect recorded in state.
 *
 * Returns true when there is nothing left to stop. The pid is only signalled
 * when it still belongs to this checkout and the same boot.
 */
export async function stopShort(state) {
  const pid = state?.shortPid;
  if (!Number.isInteger(pid) || pid <= 0) return true;
  if (state?.bootId && state.bootId !== currentBootId()) return true;
  if (!isOurRedirect(pid)) return true;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return true;
  }
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return true;
    await sleep(100);
  }
  try {
    process.kill(pid, 'SIGKILL');
  } catch {}
  return !isPidAlive(pid);
}

/**
 * Ensure the redirect is listening, reusing the recorded process when possible.
 *
 * Returns `{ pid, url, reused }` or throws when the port cannot be claimed.
 */
export async function startShort(cfg, state) {
  ensureStateDir();
  const host = shortBindHost(cfg);
  const port = cfg.shortPort;
  const url = shortUrlOf(cfg);
  const sameBoot = !state?.bootId || state.bootId === currentBootId();

  if (state?.shortPid && sameBoot && isOurRedirect(state.shortPid)) {
    if (await isPortOpen(host, port)) {
      return { pid: state.shortPid, url, reused: true };
    }
    await stopShort(state);
  }

  if (await isPortOpen(host, port)) {
    throw new Error(`short port ${host}:${port} is already in use; stop it or change config.shortPort`);
  }

  const logFd = fs.openSync(LOG_PATH, 'a');
  const child = spawn(process.execPath, [ENTRY_PATH, 'redirect'], {
    detached: true,
    stdio: ['ignore', logFd, logFd],
    cwd: SCRIPT_DIR,
  });
  fs.closeSync(logFd);
  child.unref();

  let spawnError = null;
  child.once('error', (error) => {
    spawnError = error;
  });

  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (await isPortOpen(host, port)) {
      return { pid: child.pid, url, reused: false };
    }
    if (spawnError || child.exitCode !== null) break;
    await sleep(100);
  }

  try {
    process.kill(child.pid, 'SIGTERM');
  } catch {}
  throw new Error(`short redirect failed to start; check ${LOG_PATH}\n${tail(LOG_PATH, 20)}`);
}

/** The 302 server. Reads state per request so restarts need no config change. */
export function createRedirectServer() {
  return http.createServer((req, res) => {
    let state = null;
    try {
      state = readState();
    } catch {}
    if (!state?.url) {
      res.writeHead(503, {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end('DSH is not ready yet; retry in a few seconds.\n');
      return;
    }
    res.writeHead(302, {
      Location: state.url,
      'Cache-Control': 'no-store',
    });
    res.end();
  });
}
