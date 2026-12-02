/**
 * Fails on raw colors (hex, rgb/rgba/hsl/hsla, named colors) in SCSS/CSS outside
 * src/assets/styles/theme.scss. Use a --fork-* token instead. See #514.
 *
 * Run: bun scripts/rawColors.ts (wired into `bun lint` and CI).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

export type RawColor = { line: number; match: string }

/** Files that may hold raw colors, each with a reason. */
const EXEMPT_FILES: Record<string, string> = {
  'src/assets/styles/theme.scss': 'the single place raw colors are defined',
}
const EXEMPT_PREFIXES: Record<string, string> = {
  'src/emails/': 'email clients do not support CSS variables',
}

/** Values allowed in any file. Lowercased, whitespace removed. */
const ALLOWED_EVERYWHERE: Record<string, string> = {
  '#fff': 'white text on solid accent/danger fills (PR #516 exception; follow-up: --fork-on-solid)',
  '#ffffff': 'white text on solid accent/danger fills (PR #516 exception; follow-up: --fork-on-solid)',
}

/** Values allowed only in one file. Lowercased, whitespace removed. */
const ALLOWED_IN_FILE: Record<string, Record<string, string>> = {
  'src/components/BarcodeScanner/barcode-scanner.scss': {
    '#000': 'camera video background',
    'rgba(255,255,255,0.7)': 'camera overlay text',
  },
  'src/components/OpenFoodFactsImport/off-import.scss': {
    '#000': 'camera video background',
    'rgba(255,255,255,0.75)': 'camera overlay hint',
  },
  'src/components/FoodSearch/food-search.scss': {
    '#e5e7eb': 'text on the fixed slate PrimeReact group header',
  },
  'src/views/Login/login.scss': {
    '#000000': 'Apple brand button',
    '#3a3a3a': 'Apple brand button hover',
    '#4285f4': 'Google brand blue',
    'rgba(66,133,244,0.45)': 'Google brand glow',
  },
  'src/views/Recipe/recipe.scss': {
    'rgba(255,255,255,0.1)': 'accent-gradient border',
  },
  'src/views/Recipe/store.scss': {
    '#04281c': '--on-accent text on the accent fill',
  },
}

const NAMED = 'white|black|red|green|blue|gray|grey|orange|yellow|purple|pink|silver|navy|teal|maroon|cyan|magenta'
const COLOR_PROP = /(color|background|border|outline|fill|stroke|shadow|gradient)[a-z-]*$/i

export function isExemptFile(path: string): boolean {
  const p = path.replace(/\\/g, '/')
  return p in EXEMPT_FILES || Object.keys(EXEMPT_PREFIXES).some((prefix) => p.startsWith(prefix))
}

function stripComments(src: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, ' ')
  return src.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + blank(m.slice(p1.length)))
}

export function findRawColors(source: string, path: string): RawColor[] {
  const p = path.replace(/\\/g, '/')
  if (isExemptFile(p)) return []
  const fileAllow = ALLOWED_IN_FILE[p] ?? {}
  const found: RawColor[] = []
  stripComments(source).split('\n').forEach((text, i) => {
    const colon = text.indexOf(':')
    // Selectors and at-rules have no value to check.
    if (colon === -1 || /[{,]\s*$/.test(text)) return
    const value = text.slice(colon + 1)
    const patterns: RegExp[] = [
      /(?<![\w&-])#[0-9a-fA-F]{3,8}(?![\w-])/g,
      /\b(?:rgba?|hsla?)\([^)]*\)/gi,
    ]
    if (COLOR_PROP.test(text.slice(0, colon))) patterns.push(new RegExp(`(?<![\\w$#.-])(?:${NAMED})(?![\\w-])`, 'gi'))
    for (const re of patterns) {
      for (const m of value.matchAll(re)) {
        const key = m[0].toLowerCase().replace(/\s+/g, '')
        if (key in ALLOWED_EVERYWHERE || key in fileAllow) continue
        found.push({ line: i + 1, match: m[0] })
      }
    }
  })
  return found
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.scss$/.test(name)) out.push(full)
  }
}

function main(): void {
  const root = process.cwd()
  const files: string[] = []
  for (const dir of ['src', 'app']) walk(join(root, dir), files)
  let bad = 0
  for (const file of files) {
    const rel = relative(root, file).replace(/\\/g, '/')
    for (const v of findRawColors(readFileSync(file, 'utf8'), rel)) {
      console.error(`${rel}:${v.line}: raw color ${v.match}; use a --fork-* token from src/assets/styles/theme.scss`)
      bad++
    }
  }
  if (bad > 0) {
    console.error(`\n${bad} raw color(s) found. Add a token to theme.scss, or an allowlist entry with a reason in scripts/rawColors.ts.`)
    process.exit(1)
  }
  console.log('No raw colors outside theme.scss.')
}

if (process.argv[1]?.endsWith('rawColors.ts')) main()
