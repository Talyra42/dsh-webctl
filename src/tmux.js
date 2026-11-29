/**
 * tmux wrappers.
 *
 * The session name is always matched exactly (`=name`) so a session called
 * `dsh-web` never resolves to `dsh-web-2` through tmux's prefix matching.
 */

import { spawnSync } from 'node:child_process';

/**
 * Run tmux and return the result.
 *
 * A missing tmux binary is reported as such instead of surfacing the raw spawn
 * error, since that is the one failure users hit on a fresh machine.
 */
export function tmux(args) {
  const result = spawnSync('tmux', args, { encoding: 'utf8' });
  if (result.error) {
    if (result.error.code === 'ENOENT') {
      throw new Error('tmux is not installed; install it first (for example: sudo apt install tmux)');
    }
    throw new Error(`tmux: ${result.error.message}`);
  }
  return result;
}

export function hasSession(session) {
  return tmux(['has-session', '-t', `=${session}`]).status === 0;
}

/** First pane of the session: { id, pid, dead }, or null when unavailable. */
export function sessionPaneInfo(session) {
  const result = tmux(['list-panes', '-t', `=${session}`, '-F', '#{pane_id}\t#{pane_pid}\t#{pane_dead}']);
  if (result.status !== 0) return null;
  const line = result.stdout.split('\n').find((item) => item.trim() !== '');
  if (!line) return null;
  const [id, pidText, deadText] = line.split('\t');
  const pid = Number(pidText);
  return {
    id: id || null,
    pid: Number.isInteger(pid) && pid > 0 ? pid : null,
    dead: deadText === '1',
  };
}

/** Best effort: keep the detached session alive and close it when the server exits. */
export function setSessionOptions(session) {
  tmux(['set-option', '-t', session, 'destroy-unattached', 'off']);
  tmux(['set-option', '-t', session, 'remain-on-exit', 'off']);
}

export function sendCtrlC(target) {
  tmux(['send-keys', '-t', target, 'C-c']);
}

export function killSession(session) {
  tmux(['kill-session', '-t', `=${session}`]);
}

/** Attach interactively; inherits the terminal. */
export function attachSession(session) {
  return spawnSync('tmux', ['attach-session', '-t', session], { stdio: 'inherit' });
}
