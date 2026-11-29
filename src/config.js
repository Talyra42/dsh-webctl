/**
 * Configuration loading and validation.
 *
 * Config lives next to the script (`dsh-web.config.json`), is optional, and is
 * validated up front so a bad value fails before tmux or npx is touched. All
 * messages name the field so the fix is obvious.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG_PATH, SCRIPT_DIR } from './paths.js';

export const DEFAULTS = {
  host: '127.0.0.1',
  port: 3080,
  package: '@deepseek-ai/dsh@latest',
  profile: 'web',
  cwd: os.homedir(),
  session: 'dsh-web',
  npxPath: '',
  shortHost: '',
  shortPort: 8000,
  startTimeoutMs: 120_000,
  stopTimeoutMs: 15_000,
  logTailLines: 120,
  extraArgs: [],
};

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
  if (typeof cfg.package !== 'string' || cfg.package.trim() === '') throw new Error('config.package must be a non-empty string');
  if (typeof cfg.profile !== 'string' || cfg.profile.trim() === '') throw new Error('config.profile must be a non-empty string');
  if (typeof cfg.session !== 'string' || !/^[A-Za-z0-9_-]+$/.test(cfg.session)) throw new Error('config.session must match [A-Za-z0-9_-]+');
  if (typeof cfg.cwd !== 'string' || cfg.cwd.trim() === '') throw new Error('config.cwd must be a non-empty string');
  if (typeof cfg.npxPath !== 'string') throw new Error('config.npxPath must be a string');
  if (typeof cfg.shortHost !== 'string') throw new Error('config.shortHost must be a string');
  if (!Number.isInteger(cfg.shortPort) || cfg.shortPort < 1 || cfg.shortPort > 65535) throw new Error('config.shortPort must be an integer in 1..65535');
  if (cfg.shortPort === cfg.port) throw new Error('config.shortPort must differ from config.port');
  if (!Number.isInteger(cfg.startTimeoutMs) || cfg.startTimeoutMs < 1000) throw new Error('config.startTimeoutMs must be an integer >= 1000');
  if (!Number.isInteger(cfg.stopTimeoutMs) || cfg.stopTimeoutMs < 1000) throw new Error('config.stopTimeoutMs must be an integer >= 1000');
  if (!Number.isInteger(cfg.logTailLines) || cfg.logTailLines < 1) throw new Error('config.logTailLines must be a positive integer');
  if (!Array.isArray(cfg.extraArgs) || cfg.extraArgs.some((item) => typeof item !== 'string')) {
    throw new Error('config.extraArgs must be an array of strings');
  }

  cfg.host = cfg.host.trim();
  cfg.package = cfg.package.trim();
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
