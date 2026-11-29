/**
 * Status glyphs with an ASCII fallback.
 *
 * Unicode check marks look better but break in `C`/`POSIX` locales and dumb
 * terminals, so the fallback table uses single characters to keep the label
 * column aligned either way.
 */

const UNICODE = {
  ok: '✔',
  fail: '✖',
  warn: '⚠',
  info: '●',
  idle: '○',
  bullet: '•',
  sep: '·',
};

const ASCII = {
  ok: '+',
  fail: 'x',
  warn: '!',
  info: '*',
  idle: '-',
  bullet: '-',
  sep: '|',
};

let unicode = true;

/** Locale/environment based default; `DSH_WEBCTL_ASCII=1` forces ASCII. */
export function detectUnicode(env = process.env) {
  if (env.DSH_WEBCTL_ASCII === '1') return false;
  const locale = env.LC_ALL || env.LC_CTYPE || env.LANG || '';
  if (locale !== '' && !/utf-?8/i.test(locale)) return false;
  return true;
}

export function setUnicode(value) {
  unicode = Boolean(value);
}

/** Look up a glyph by name; unknown names render as an empty string. */
export function sym(name) {
  return (unicode ? UNICODE : ASCII)[name] ?? '';
}
