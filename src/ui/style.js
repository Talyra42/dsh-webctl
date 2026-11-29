/**
 * Minimal ANSI styling with no runtime dependency.
 *
 * The project's promise is that a fresh clone runs with `node dsh-web.js` and
 * nothing else, so colors are hand-rolled instead of pulling in chalk. The
 * surface is deliberately small: one `paint()` call takes one attribute set,
 * which avoids the nested-reset bugs that come with composing wrappers.
 *
 * Color depth is detected once, from `NO_COLOR` / `FORCE_COLOR` / `--color` /
 * `--no-color` and the terminal it writes to. Non-TTY output gets no escapes,
 * so `dsh-webctl status | grep ...` and log files stay clean.
 */

const ESC = '\u001b[';

export const LEVEL = { none: 0, basic: 1, ansi256: 2, truecolor: 3 };

/** Palette tuned for dark terminals. */
const PALETTE = {
  text: '#c0caf5',
  muted: '#565f89',
  accent: '#7aa2f7',
  accent2: '#bb9af7',
  success: '#9ece6a',
  warn: '#e0af68',
  error: '#f7768e',
  url: '#7dcfff',
};

/** Nearest classic ANSI color, for 8/16-color terminals. */
const BASIC_CODES = {
  text: 37,
  muted: 90,
  accent: 34,
  accent2: 35,
  success: 32,
  warn: 33,
  error: 31,
  url: 36,
};

let level = LEVEL.none;

export function setColorLevel(next) {
  level = Number.isInteger(next) ? Math.min(Math.max(next, LEVEL.none), LEVEL.truecolor) : LEVEL.none;
}

/**
 * Pick a color depth.
 *
 * `override` is 'always' or 'never' from the command line and wins over the
 * environment, matching the usual convention that explicit flags beat
 * `NO_COLOR`.
 */
export function detectColorLevel({ env = process.env, stream = process.stdout, override } = {}) {
  if (override === 'never') return LEVEL.none;
  if (override === 'always') return LEVEL.truecolor;

  // FORCE_COLOR is an explicit override and beats NO_COLOR, matching Node and
  // chalk; `--color` above already beat both.
  const forced = env.FORCE_COLOR;
  if (forced !== undefined && forced !== '') {
    if (forced === '0' || forced.toLowerCase() === 'false') return LEVEL.none;
    if (forced === '2') return LEVEL.ansi256;
    if (forced === '3') return LEVEL.truecolor;
    return LEVEL.basic;
  }

  if (env.NO_COLOR !== undefined && env.NO_COLOR !== '') return LEVEL.none;

  if (!stream || !stream.isTTY) return LEVEL.none;
  if (env.TERM === 'dumb') return LEVEL.none;

  const colorterm = (env.COLORTERM || '').toLowerCase();
  if (colorterm === 'truecolor' || colorterm === '24bit') return LEVEL.truecolor;
  if ((env.TERM || '').includes('256color')) return LEVEL.ansi256;
  return LEVEL.basic;
}

function hexToRgb(hex) {
  const value = Number.parseInt(String(hex).replace('#', ''), 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

function rgbToAnsi256({ r, g, b }) {
  if (r === g && g === b) {
    if (r < 8) return 16;
    if (r > 248) return 231;
    return Math.min(255, 232 + Math.round(((r - 8) / 247) * 24));
  }
  const toCube = (channel) => Math.round((channel / 255) * 5);
  return 16 + 36 * toCube(r) + 6 * toCube(g) + toCube(b);
}

function foreground(name) {
  const rgb = hexToRgb(PALETTE[name] ?? PALETTE.text);
  if (level === LEVEL.truecolor) return `38;2;${rgb.r};${rgb.g};${rgb.b}`;
  if (level === LEVEL.ansi256) return `38;5;${rgbToAnsi256(rgb)}`;
  return String(BASIC_CODES[name] ?? 37);
}

/**
 * Wrap `value` in one SGR sequence.
 *
 * `spec`: { fg, bold, dim, italic, underline }.
 */
export function paint(value, spec = {}) {
  const text = String(value);
  if (text === '' || level === LEVEL.none) return text;

  const codes = [];
  if (spec.bold) codes.push('1');
  if (spec.dim) codes.push('2');
  if (spec.italic) codes.push('3');
  if (spec.underline) codes.push('4');
  if (spec.fg) codes.push(foreground(spec.fg));
  if (codes.length === 0) return text;

  return `${ESC}${codes.join(';')}m${text}${ESC}0m`;
}
