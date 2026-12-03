import { describe, it, expect } from 'vitest'
import { findRawColors, isExemptFile } from './rawColors'

const f = 'src/views/Pantry/pantry.scss'

describe('findRawColors', () => {
  it('flags raw hex colors', () => {
    expect(findRawColors('.a { color: #10b981; }', f).map((v) => v.match)).toEqual(['#10b981'])
  })
  it('flags rgb, rgba, hsl and hsla functions', () => {
    const src = '.a { color: rgb(1, 2, 3); }\n.b { color: rgba(0,0,0,.5); }\n.c { color: hsl(1 2% 3%); }\n.d { color: hsla(1,2%,3%,.5); }'
    expect(findRawColors(src, f)).toHaveLength(4)
  })
  it('flags named colors in values', () => {
    expect(findRawColors('.a { background: red; }', f).map((v) => v.match)).toEqual(['red'])
  })
  it('reports the line number', () => {
    expect(findRawColors('.a {\n  color: #abc123;\n}', f)[0].line).toBe(2)
  })
  it('ignores var() tokens, transparent, currentColor and class names', () => {
    const src = '.red { color: var(--fork-accent); background: transparent; border-color: currentColor; }'
    expect(findRawColors(src, f)).toEqual([])
  })
  it('ignores colors inside comments', () => {
    expect(findRawColors('// brand #4285f4\n/* #fff rgba(0,0,0,1) */\n.a { color: var(--fork-text); }', f)).toEqual([])
  })
  it('ignores id selectors that are not colors', () => {
    expect(findRawColors('#main { margin: 0; }', f)).toEqual([])
  })
  it('flags white text on solid fills (use --fork-on-solid)', () => {
    expect(findRawColors('.a { color: #ffffff; background: #fff; }', f)).toHaveLength(2)
  })
  it('allows documented per-file exceptions only in that file', () => {
    const brand = '.g { color: #4285f4; }'
    expect(findRawColors(brand, 'src/views/Login/login.scss')).toEqual([])
    expect(findRawColors(brand, f)).toHaveLength(1)
  })
})

describe('findRawColors: shapes the line scanner missed', () => {
  it('flags a color on a continuation line of a multi-line value', () => {
    const src = '.a {\n  box-shadow:\n    0 0 0 1px var(--fork-border),\n    0 2px 4px rgba(0, 0, 0, 0.2);\n}'
    const hits = findRawColors(src, f)
    expect(hits.map((v) => v.match)).toEqual(['rgba(0, 0, 0, 0.2)'])
    expect(hits[0].line).toBe(4)
  })
  it('flags a color passed to a mixin', () => {
    expect(findRawColors('.a { @include foo(#abc123); }', f).map((v) => v.match)).toEqual(['#abc123'])
  })
  it('flags a color in a custom property declaration', () => {
    expect(findRawColors('.a { --x: red; }', f).map((v) => v.match)).toEqual(['red'])
  })
  it('flags a color in a one-line nested rule', () => {
    expect(findRawColors('.a { &:hover { color: red; } }', f).map((v) => v.match)).toEqual(['red'])
  })
  it('flags a Sass variable default holding a color', () => {
    expect(findRawColors('$brand: #123456;', f).map((v) => v.match)).toEqual(['#123456'])
  })
  it('still ignores selectors with hex-like ids and class names', () => {
    expect(findRawColors('#add, .red:hover, .blue { margin: 0; }', f)).toEqual([])
  })
})

describe('isExemptFile', () => {
  it('exempts theme.scss and emails', () => {
    expect(isExemptFile('src/assets/styles/theme.scss')).toBe(true)
    expect(isExemptFile('src/emails/x.scss')).toBe(true)
  })
  it('does not exempt other styles', () => {
    expect(isExemptFile('src/views/Pantry/pantry.scss')).toBe(false)
  })
})
