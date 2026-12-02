import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { inflateSync } from 'node:zlib'
import { describe, it, expect, vi } from 'vitest'

const captured: { element: unknown } = { element: null }
vi.mock('next/og', () => ({
  ImageResponse: class {
    constructor(element: unknown) {
      captured.element = element
    }
  },
}))

type Node = { type?: unknown; props?: { src?: string; children?: unknown; style?: Record<string, unknown> } }

function findImgSrcs(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== 'object') return out
  const n = node as Node
  if (n.type === 'img' && typeof n.props?.src === 'string') out.push(n.props.src)
  const children = n.props?.children
  for (const c of Array.isArray(children) ? children : [children]) findImgSrcs(c, out)
  return out
}

describe('opengraph-image', () => {
  it('renders the real inverse icon, not the old hand-drawn mark', async () => {
    const mod = await import('./opengraph-image')
    mod.default()
    const srcs = findImgSrcs(captured.element)
    expect(srcs).toHaveLength(1)
    const prefix = 'data:image/svg+xml;base64,'
    expect(srcs[0].startsWith(prefix)).toBe(true)
    const decoded = Buffer.from(srcs[0].slice(prefix.length), 'base64').toString('utf8')
    const inverse = readFileSync(path.join(process.cwd(), 'public/forkful-icon-inverse.svg'), 'utf8')
    expect(decoded).toBe(inverse)
  })

  it('uses the solid dark theme background #061812, no gradient', async () => {
    const mod = await import('./opengraph-image')
    mod.default()
    const root = captured.element as Node
    expect(root.props?.style?.background).toBe('#061812')
  })

  it('keeps the 1200x630 size and alt text', async () => {
    const mod = await import('./opengraph-image')
    expect(mod.size).toEqual({ width: 1200, height: 630 })
    expect(mod.alt).toBe('EatForkful: recipes worth repeating')
  })
})

describe('apple-icon', () => {
  it('exists as a 180x180 PNG for the Next.js file convention', () => {
    const file = path.join(process.cwd(), 'app/apple-icon.png')
    expect(existsSync(file)).toBe(true)
    const buf = readFileSync(file)
    expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG')
    expect(buf.readUInt32BE(16)).toBe(180)
    expect(buf.readUInt32BE(20)).toBe(180)
  })

  it('has the solid #061812 background (top-left pixel)', () => {
    const buf = readFileSync(path.join(process.cwd(), 'app/apple-icon.png'))
    const idat: Buffer[] = []
    for (let o = 8; o < buf.length; ) {
      const len = buf.readUInt32BE(o)
      if (buf.subarray(o + 4, o + 8).toString('ascii') === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len))
      o += 12 + len
    }
    const raw = inflateSync(Buffer.concat(idat))
    // first scanline: 1 filter byte, then RGBA; the first pixel is stored raw whatever the filter
    expect([raw[1], raw[2], raw[3], raw[4]]).toEqual([0x06, 0x18, 0x12, 255])
  })
})
