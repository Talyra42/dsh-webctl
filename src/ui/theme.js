/**
 * Semantic style tokens.
 *
 * Commands talk in intent (`theme.success`, `theme.url`) instead of raw colors,
 * so retheming happens in one place. Tokens are solid wrappers: never nest a
 * token inside another token's text, because the inner reset would end the
 * outer style early. Use `paint()` with a combined spec when both are needed.
 */

import { paint } from './style.js';

export const theme = {
  /** Bold body text, for headings and product names. */
  title: (text) => paint(text, { bold: true, fg: 'text' }),
  /** Secondary text: descriptions, paths, timestamps. */
  dim: (text) => paint(text, { fg: 'muted' }),
  accent: (text) => paint(text, { fg: 'accent' }),
  success: (text) => paint(text, { fg: 'success' }),
  warn: (text) => paint(text, { fg: 'warn' }),
  error: (text) => paint(text, { bold: true, fg: 'error' }),
  /** Clickable-looking URL. */
  url: (text) => paint(text, { fg: 'url', underline: true }),
  /** Commands the user can copy and run. */
  cmd: (text) => paint(text, { fg: 'accent2' }),
};
