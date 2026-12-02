import { readFileSync } from 'node:fs'
import path from 'node:path'
import { ImageResponse } from 'next/og'

export const alt = 'EatForkful: recipes worth repeating'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

// ImageResponse can't read CSS vars, so these hex values are copied from
// src/assets/styles/theme.scss: --primary-color (#10b981) and --toggle-active-bg (#047857).
const GREEN_LIGHT = '#10b981'
const GREEN_DARK = '#047857'

/** Real app icon, inverse variant (white bulb, dark fork), inlined as a data URL for Satori. */
function iconDataUrl() {
  const svg = readFileSync(path.join(process.cwd(), 'public', 'forkful-icon-inverse.svg'))
  return `data:image/svg+xml;base64,${svg.toString('base64')}`
}

/**
 * Default Open Graph image: the real EatForkful icon on the brand green gradient.
 */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 56,
          background: `linear-gradient(135deg, ${GREEN_LIGHT}, ${GREEN_DARK})`,
          color: '#ffffff',
        }}
      >
        <img src={iconDataUrl()} width={300} height={300} alt="" />
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 120, fontWeight: 700, lineHeight: 1 }}>EatForkful</div>
          <div style={{ fontSize: 48, marginTop: 20, color: '#d1fae5' }}>Recipes worth repeating</div>
        </div>
      </div>
    ),
    size,
  )
}
