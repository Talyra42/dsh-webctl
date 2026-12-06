/**
 * Configuration loading and validation.
 *
 * Config lives next to the script (`dsh-web.config.json`), is optional, and is
 * validated up front so a bad value fails before npm, tmux, or the filesystem
 * is touched. All messages name the field so the fix is obvious.
 *
 * DSH itself is pinned by two fields: `package` (a bare package name) and
 * `version` (an exact version). Ranges are rejected on purpose: the vendored
 * runtime is a snapshot, so `start` must never quietly move to another release.
 * `dsh-webctl update` is the only command that moves the pin.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG_PATH, SCRIPT_DIR } from './paths.js';

export const DEFAULTS = {
  host: '127.0.0.1',
  port: 3080,
  package: '@deepseek-ai/dsh',
  version: '0.2.2-rc.5',
  registry: 'https://registry.npmjs.org',
  profile: 'web',
  cwd: os.homedir(),
  session: 'dsh-web',
  npmPath: '',
  shortHost: '',
  shortPort: 8000,
  startTimeoutMs: 120_000,
  stopTimeoutMs: 15_000,
  installTimeoutMs: 600_000,
  logTailLines: 120,
  extraArgs: [],
  autoInstall: true,
  archive: true,
};

/** `1.2.3` or `1.2.3-rc.4`; deliberately no ranges, tags, or build metadata. */
export const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** Scoped or bare npm package name. */
const PACKAGE_RE = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/i;

function readConfigFile(configPath) {
  if (!fs.existsSync(configPath)) return {};
  let text;
  try {
    text = fs.readFileSync(configPath, 'utf8');
  } catch (error) {
    throw new Error(`cannot read ${configPath}: ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`invalid JSON in ${configPath}: ${error.message}`);
  }
}

function resolveCwd(value) {
  let cwd = value;
  if (cwd === '~' || cwd.startsWith('~/')) cwd = path.join(os.homedir(), cwd.slice(1));
  return path.resolve(SCRIPT_DIR, cwd);
}

/**
 * Split `@scope/name@1.2.3` into name and version.
 *
 * The old configs used a full npx spec such as `@deepseek-ai/dsh@latest`.
 * A pinned version is adopted for backward compatibility; a tag or range is
 * rejected with an explanation, because a vendored runtime cannot follow one.
 */
export function normalizePackageSpec(packageField, explicitVersion) {
  const raw = typeof packageField === 'string' ? packageField.trim() : packageField;
  if (typeof raw !== 'string' || raw === '') {
    throw new Error('config.package must be a non-empty string');
  }

  let name = raw;
  let embedded = '';
  const at = name.lastIndexOf('@');
  if (at > 0) {
    embedded = name.slice(at + 1).trim();
    name = name.slice(0, at);
  }

  if (explicitVersion !== undefined && embedded !== '') {
    throw new Error('config.package must be a bare package name when config.version is set');
  }

  const version = explicitVersion !== undefined ? String(explicitVersion).trim() : embedded;
  if (version === '') {
    throw new Error('config.version must pin an exact DSH version (for example "0.2.2-rc.5")');
  }
  if (!VERSION_RE.test(version)) {
    const hint =
      version === 'latest' || /^[~^*]|^[<>=]/.test(version) || version === 'next'
        ? '; pin an exact version and use "dsh-webctl update" to move it'
        : '';
    throw new Error(`config.version must be an exact version such as "0.2.2-rc.5" (got "${version}")${hint}`);
  }
  if (!PACKAGE_RE.test(name)) {
    throw new Error(`config.package must be an npm package name (got "${name}")`);
  }

  return { name, version };
}

/** Normalize a registry URL: http(s), no trailing slash. */
function normalizeRegistry(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('config.registry must be a non-empty URL');
  }
  const registry = value.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s]+$/i.test(registry)) {
    throw new Error(`config.registry must be an http(s) URL (got "${value}")`);
  }
  return registry;
}

/**
 * Load `dsh-web.config.json`, merge it over the defaults, and validate.
 *
 * `configPath` is a parameter so tests can point at a temporary file.
 */
export function loadConfig(configPath = CONFIG_PATH) {
  const raw = readConfigFile(configPath);

  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`config must be a JSON object: ${configPath}`);
  }

  const cfg = { ...DEFAULTS, ...raw };

  if (typeof cfg.host !== 'string' || cfg.host.trim() === '') throw new Error('config.host must be a non-empty string');
  if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535) throw new Error('config.port must be an integer in 1..65535');
  if (typeof cfg.profile !== 'string' || cfg.profile.trim() === '') throw new Error('config.profile must be a non-empty string');
  if (typeof cfg.session !== 'string' || !/^[A-Za-z0-9_-]+$/.test(cfg.session)) throw new Error('config.session must match [A-Za-z0-9_-]+');
  if (typeof cfg.cwd !== 'string' || cfg.cwd.trim() === '') throw new Error('config.cwd must be a non-empty string');
  if (typeof cfg.npmPath !== 'string') throw new Error('config.npmPath must be a string');
  if (typeof cfg.shortHost !== 'string') throw new Error('config.shortHost must be a string');
  if (!Number.isInteger(cfg.shortPort) || cfg.shortPort < 1 || cfg.shortPort > 65535) throw new Error('config.shortPort must be an integer in 1..65535');
  if (cfg.shortPort === cfg.port) throw new Error('config.shortPort must differ from config.port');
  if (!Number.isInteger(cfg.startTimeoutMs) || cfg.startTimeoutMs < 1000) throw new Error('config.startTimeoutMs must be an integer >= 1000');
  if (!Number.isInteger(cfg.stopTimeoutMs) || cfg.stopTimeoutMs < 1000) throw new Error('config.stopTimeoutMs must be an integer >= 1000');
  if (!Number.isInteger(cfg.installTimeoutMs) || cfg.installTimeoutMs < 1000) throw new Error('config.installTimeoutMs must be an integer >= 1000');
  if (!Number.isInteger(cfg.logTailLines) || cfg.logTailLines < 1) throw new Error('config.logTailLines must be a positive integer');
  if (typeof cfg.autoInstall !== 'boolean') throw new Error('config.autoInstall must be a boolean');
  if (typeof cfg.archive !== 'boolean') throw new Error('config.archive must be a boolean');
  if (!Array.isArray(cfg.extraArgs) || cfg.extraArgs.some((item) => typeof item !== 'string')) {
    throw new Error('config.extraArgs must be an array of strings');
  }

  // Version precedence: an explicit `version` wins; otherwise a pinned legacy
  // `package@x.y.z` spec is adopted; otherwise the built-in default applies.
  const hasVersionKey = Object.hasOwn(raw, 'version');
  const hasLegacyVersion = typeof raw.package === 'string' && raw.package.trim().lastIndexOf('@') > 0;
  const explicitVersion = hasVersionKey ? raw.version : hasLegacyVersion ? undefined : DEFAULTS.version;
  const { name, version } = normalizePackageSpec(cfg.package, explicitVersion);

  cfg.package = name;
  cfg.version = version;
  cfg.registry = normalizeRegistry(cfg.registry);
  cfg.host = cfg.host.trim();
  cfg.profile = cfg.profile.trim();
  cfg.shortHost = cfg.shortHost.trim();
  cfg.cwd = resolveCwd(cfg.cwd);

  return cfg;
}

/** Whether a config file exists, without loading it. */
export function configExists(configPath = CONFIG_PATH) {
  try {
    return fs.statSync(configPath).isFile();
  } catch {
    return false;
  }
}

/**
 * Move the pin in the config file to `version`, preserving the rest of the
 * file byte-for-byte when possible.
 *
 * `update` is the only caller. Rewriting one scalar keeps `_doc` comments and
 * the user's formatting intact; the JSON fallback only runs when the key is
 * missing (a very old or empty config).
 */
export function setConfigVersion(version, configPath = CONFIG_PATH) {
  if (!VERSION_RE.test(version)) {
    throw new Error(`refusing to pin a non-exact version: ${version}`);
  }

  if (!fs.existsSync(configPath)) {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, `${JSON.stringify({ version }, null, 2)}\n`, { mode: 0o600 });
    return;
  }

  const text = fs.readFileSync(configPath, 'utf8');
  const pattern = /("version"\s*:\s*")[^"]*(")/;
  let next;
  if (pattern.test(text)) {
    next = text.replace(pattern, `$1${version}$2`);
  } else {
    const parsed = JSON.parse(text);
    parsed.version = version;
    next = `${JSON.stringify(parsed, null, 2)}\n`;
  }

  const mode = fs.statSync(configPath).mode & 0o777;
  const tmp = `${configPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, next, { mode });
  fs.renameSync(tmp, configPath);
}
