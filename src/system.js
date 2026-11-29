/**
 * Process and port probing.
 *
 * These helpers answer the questions `start`/`stop`/`status` need: is this pid
 * alive, is it *our* short-link process, is somebody listening, is there
 * already a `dsh web` running, and are we still in the same boot.
 */

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { ENTRY_PATH } from './paths.js';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Boot id changes on reboot, so pids recorded before it are meaningless. */
export function currentBootId() {
  try {
    return fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
  } catch {
    return '';
  }
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * True when `pid` is a `redirect` process running *this* checkout's entry file.
 *
 * Checking the real path (not just the substring `dsh-web.js`) means a redirect
 * from a second clone or an unrelated script of the same name is never killed.
 */
export function isOurRedirect(pid) {
  if (!isPidAlive(pid)) return false;
  try {
    const parts = fs
      .readFileSync(`/proc/${pid}/cmdline`, 'utf8')
      .split('\0')
      .filter(Boolean);
    if (!parts.includes('redirect')) return false;
    const script = parts.find((arg) => arg.endsWith('dsh-web.js'));
    if (!script) return false;
    try {
      return fs.realpathSync(script) === fs.realpathSync(ENTRY_PATH);
    } catch {
      return path.resolve(script) === path.resolve(ENTRY_PATH);
    }
  } catch {
    return false;
  }
}

/** Resolve true when a TCP connect succeeds within `timeoutMs`. */
export function isPortOpen(host, port, timeoutMs = 500) {
  return new Promise((resolve) => {
    let socket;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (socket) socket.destroy();
      resolve(value);
    };
    try {
      socket = net.connect({ host, port });
    } catch {
      resolve(false);
      return;
    }
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

/**
 * Find other `dsh web` processes by scanning `/proc`.
 *
 * The script only manages its own tmux session, so a manually started server
 * must be detected before a second one is launched.
 */
export function scanDshWeb() {
  const self = process.pid;
  const found = [];
  let entries;
  try {
    entries = fs.readdirSync('/proc');
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    if (pid === self) continue;
    let raw;
    try {
      raw = fs.readFileSync(`/proc/${entry}/cmdline`, 'utf8');
    } catch {
      continue;
    }
    const args = raw.split('\0').filter(Boolean);
    if (!args.includes('web')) continue;
    const isDsh = args.some((arg) => arg === 'dsh' || arg.endsWith('/dsh') || arg.includes('@deepseek-ai/dsh'));
    if (!isDsh) continue;
    found.push({ pid, cmd: args.join(' ') });
  }
  return found;
}
