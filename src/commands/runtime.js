/**
 * Runtime commands: `install`, `update`, `runtime`, `prune`.
 *
 * These are the only commands that fetch or delete payload, and they are the
 * only ones that touch npm. `start` merely consumes what is already here.
 */

import fs from 'node:fs';
import path from 'node:path';

import { CACHE_DIR, CONFIG_PATH } from '../paths.js';
import { setConfigVersion } from '../config.js';
import { NAME, usageName } from '../meta.js';
import {
  activeRuntime,
  archivePathFor,
  dirSize,
  fetchLatestVersion,
  installRuntime,
  installedVersions,
  isInstalled,
  pruneRuntime,
} from '../runtime.js';
import { formatBytes } from '../text.js';
import { displayPath, kv, message, note, title } from '../ui/render.js';
import { theme } from '../ui/theme.js';
import { sym } from '../ui/symbols.js';

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest > 0 ? `${minutes}m ${rest}s` : `${minutes}m`;
}

function printBlock(action, rows, notes = []) {
  const lines = [title(NAME, action), '', kv(rows)];
  if (notes.length > 0) {
    lines.push('');
    for (const item of notes) lines.push(item);
  }
  console.log(lines.join('\n'));
}

/**
 * Materialize the pinned version in `vendor/`.
 *
 * Safe to run repeatedly: an existing tree is reused and only a missing
 * snapshot is rebuilt.
 */
export function install(cfg, { offline = false, force = false, noArchive = false } = {}) {
  const archive = cfg.archive && !noArchive;
  const result = installRuntime(cfg, {
    version: cfg.version,
    offline,
    force,
    archive,
    onStatus: (text) => console.log(message('info', text)),
  });

  const ok = theme.success(sym('ok'));
  const rows = [
    {
      label: 'runtime',
      glyph: ok,
      value: `${result.version}${result.installed ? '' : theme.dim(' already installed')}`,
    },
    { label: 'dir', value: theme.dim(displayPath(result.dir)) },
    { label: 'size', value: theme.dim(formatBytes(result.bytes)) },
  ];
  if (result.archive) {
    rows.push({
      label: 'archive',
      value: `${theme.dim(displayPath(result.archive.path))} ${theme.dim(sym('sep'))} ${theme.dim(formatBytes(result.archive.bytes))}`,
    });
  }
  const elapsed = formatDuration(result.elapsedMs);
  if (elapsed) rows.push({ label: 'time', value: theme.dim(elapsed) });

  printBlock('install', rows, [note('start no longer needs npm or the network; the tree stays in this checkout.')]);
  return 0;
}

/**
 * Move the pin to a newer version.
 *
 * Install happens before the config is rewritten, so a failed download leaves
 * the previous pin intact.
 */
export async function update(cfg, { version } = {}) {
  const ok = theme.success(sym('ok'));
  const target =
    version ??
    (await (async () => {
      console.log(message('info', `checking ${cfg.registry} for the latest ${cfg.package}`));
      return fetchLatestVersion({ registry: cfg.registry, packageName: cfg.package });
    })());

  if (target === cfg.version && isInstalled(target)) {
    printBlock(
      'update',
      [{ label: 'runtime', glyph: theme.dim(sym('idle')), value: `${target} ${theme.dim(sym('sep'))} already up to date` }],
      [note(`the pinned version is ${cfg.version}; nothing changed.`)],
    );
    return 0;
  }

  const result = installRuntime(cfg, {
    version: target,
    archive: cfg.archive,
    onStatus: (text) => console.log(message('info', text)),
  });
  setConfigVersion(target, CONFIG_PATH);

  const rows = [
    { label: 'runtime', glyph: ok, value: `${cfg.version} -> ${result.version}` },
    { label: 'dir', value: theme.dim(displayPath(result.dir)) },
    { label: 'pinned', value: theme.dim(displayPath(CONFIG_PATH)) },
  ];
  if (result.archive) {
    rows.push({
      label: 'archive',
      value: `${theme.dim(displayPath(result.archive.path))} ${theme.dim(sym('sep'))} ${theme.dim(formatBytes(result.archive.bytes))}`,
    });
  }
  const elapsed = formatDuration(result.elapsedMs);
  if (elapsed) rows.push({ label: 'time', value: theme.dim(elapsed) });

  printBlock('update', rows, [note(`${usageName()} restart applies it to the running session.`)]);
  return 0;
}

/** Read-only description of what is vendored, active, and cached. */
export function runtime(cfg, { json = false } = {}) {
  const active = activeRuntime();
  const installed = installedVersions();
  const configured = cfg.version;
  const archivePath = archivePathFor(configured, { packageName: cfg.package });
  const archiveExists = fs.existsSync(archivePath);
  const cacheBytes = dirSize(CACHE_DIR);

  if (json) {
    const report = {
      package: cfg.package,
      configured,
      active: active ? active.version : null,
      dir: active ? active.dir : null,
      bin: active ? active.bin : null,
      bytes: active?.manifest?.bytes ?? (active ? dirSize(active.dir) : 0),
      archive: { path: archivePath, present: archiveExists, bytes: archiveExists ? fs.statSync(archivePath).size : 0 },
      cache: { path: CACHE_DIR, bytes: cacheBytes },
      installed: installed.map((item) => ({
        version: item.version,
        dir: item.dir,
        bytes: item.manifest.bytes ?? 0,
        installedAt: item.manifest.installedAt ?? null,
      })),
    };
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }

  const ok = theme.success(sym('ok'));
  const idle = theme.dim(sym('idle'));
  const size = active?.manifest?.bytes ?? (active ? dirSize(active.dir) : 0);
  const rows = [
    { label: 'package', glyph: active ? ok : idle, value: cfg.package },
    {
      label: 'version',
      glyph: active ? ok : idle,
      value: active
        ? `${active.version}${active.version === configured ? theme.dim(' (pinned)') : theme.dim(` ${sym('sep')} pinned ${configured}`)}`
        : `${theme.dim('not installed')} ${theme.dim(sym('sep'))} pinned ${configured}`,
    },
  ];
  if (active) {
    rows.push({ label: 'dir', value: theme.dim(displayPath(active.dir)) });
    rows.push({ label: 'bin', value: theme.dim(displayPath(active.bin)) });
    rows.push({ label: 'size', value: theme.dim(formatBytes(size)) });
  }
  rows.push({
    label: 'archive',
    value: archiveExists
      ? `${theme.dim(displayPath(archivePath))} ${theme.dim(sym('sep'))} ${theme.dim(formatBytes(fs.statSync(archivePath).size))}`
      : theme.dim('none'),
  });
  rows.push({
    label: 'cache',
    value: `${theme.dim(displayPath(CACHE_DIR))} ${theme.dim(sym('sep'))} ${theme.dim(formatBytes(cacheBytes))}`,
  });
  rows.push({
    label: 'installed',
    value: installed.length > 0 ? theme.dim(installed.map((item) => item.version).join(', ')) : theme.dim('none'),
  });

  const notes = [note('start runs the active tree directly; npm is only used by install and update.')];
  if (active && active.version !== configured) {
    notes.push(message('warn', `active ${active.version} differs from pinned ${configured}; run "${usageName()} install"`));
  }

  printBlock('runtime', rows, notes);
  return 0;
}

function parseKeep(args, fallback = 2) {
  const index = args.indexOf('--keep');
  if (index === -1) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value < 1) throw new Error('--keep needs a positive integer');
  return value;
}

/** Delete old trees, orphan snapshots, and optionally npm's tarball cache. */
export function prune(cfg, args = []) {
  const keep = parseKeep(args);
  const withCache = args.includes('--cache');
  const all = args.includes('--all');
  const result = pruneRuntime(cfg, { keep, cache: withCache, all });

  const ok = theme.success(sym('ok'));
  const rows = [];
  for (const item of result.removed) {
    const label = item.kind === 'archive' ? 'snapshot' : 'runtime';
    const name = item.version ?? path.basename(item.path);
    rows.push({
      label,
      glyph: ok,
      value: `${name} ${theme.dim(sym('sep'))} ${theme.dim(formatBytes(item.bytes))}`,
    });
  }
  if (result.cacheRemoved) {
    rows.push({ label: 'cache', glyph: ok, value: theme.dim(formatBytes(result.cacheBytes)) });
  }

  if (rows.length === 0) {
    printBlock('prune', [{ label: 'runtime', glyph: theme.dim(sym('idle')), value: theme.dim('nothing to prune') }]);
    return 0;
  }

  rows.push({ label: 'kept', value: theme.dim(result.kept.join(', ') || 'none') });
  printBlock('prune', rows, [note(`freed ${formatBytes(result.freed)}.`)]);
  return 0;
}
