/**
 * Fails on raw colours in apps/app source (hex, rgb()/hsl(), quoted CSS names, Tailwind palette classes
 * such as `bg-white` or `text-neutral-600`). Use a fork-* token class instead (ADR-0039, #657). The only
 * file allowed to hold raw colours is the generated token file.
 *
 * Run: bun scripts/rawColors.ts (wired into `bun run lint`).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export type RawColor = { line: number; match: string };

const EXEMPT_FILES = new Set(['src/theme/tokens.generated.js', 'src/theme/tokens.generated.ts']);

const NAMED = 'white|black|red|green|blue|gray|grey|orange|yellow|purple|pink|silver|navy|teal|maroon|cyan|magenta';
const PALETTE =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const UTILITY = 'bg|text|border|ring|fill|stroke|divide|outline|shadow|from|via|to|placeholder|decoration|accent|caret';

const PATTERNS: RegExp[] = [
  /(?<![\w&-])#[0-9a-fA-F]{3,8}(?![\w-])/g,
  /\b(?:rgba?|hsla?)\([^)]*\)/gi,
  new RegExp(`(['"\`])(?:${NAMED})\\1`, 'gi'),
  new RegExp(`(?<![\\w-])(?:${UTILITY})-(?:(?:${PALETTE})-\\d{2,3}|white|black)(?![\\w-])`, 'g'),
];

/** Blanks out line and block comments (keeping newlines) so `// see #659` is not read as a colour. Strings are left alone. */
function stripComments(src: string): string {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && !(src[j] === '\n' && c !== '`')) j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && (next === '/' || next === '*')) {
      const close = next === '/' ? src.indexOf('\n', i) : src.indexOf('*/', i + 2);
      const stop = close === -1 ? src.length : close + (next === '/' ? 0 : 2);
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

export function findRawColors(raw: string, path: string): RawColor[] {
  if (EXEMPT_FILES.has(path.replace(/\\/g, '/'))) return [];
  const source = stripComments(raw);
  const found: RawColor[] = [];
  for (const re of PATTERNS) {
    for (const m of source.matchAll(re)) {
      found.push({ line: source.slice(0, m.index).split('\n').length, match: m[0] });
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx?|jsx?)$/.test(name)) out.push(full);
  }
}

function main(): void {
  const root = join(__dirname, '..');
  const files: string[] = [];
  walk(join(root, 'src'), files);
  let bad = 0;
  for (const file of files) {
    const rel = relative(root, file).replace(/\\/g, '/');
    for (const v of findRawColors(readFileSync(file, 'utf8'), rel)) {
      console.error(`${rel}:${v.line}: raw colour ${v.match}; use a fork-* token class (src/theme/tokens.generated.js)`);
      bad++;
    }
  }
  if (bad > 0) {
    console.error(`\n${bad} raw colour(s) found.`);
    process.exit(1);
  }
  console.log('No raw colours in apps/app.');
}

if (process.argv[1]?.endsWith('rawColors.ts')) main();
