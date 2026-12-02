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
  it('allows white on solid fills (documented exception)', () => {
    expect(findRawColors('.a { color: #ffffff; background: #fff; }', f)).toEqual([])
  })
  it('allows documented per-file exceptions only in that file', () => {
    const brand = '.g { color: #4285f4; }'
    expect(findRawColors(brand, 'src/views/Login/login.scss')).toEqual([])
    expect(findRawColors(brand, f)).toHaveLength(1)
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
