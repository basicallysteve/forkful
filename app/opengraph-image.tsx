import { readFileSync } from 'node:fs'
import path from 'node:path'
import { ImageResponse } from 'next/og'

export const alt = 'EatForkful: recipes worth repeating'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

// ImageResponse can't read CSS vars, so this hex value is copied from
// src/assets/styles/theme.scss: --vscode-bg in the dark theme (#061812).
const BACKGROUND = '#061812'

/** Real app icon, inverse variant (white bulb, dark fork), inlined as a data URL for Satori. */
function iconDataUrl() {
  const svg = readFileSync(path.join(process.cwd(), 'public', 'forkful-icon-inverse.svg'))
  return `data:image/svg+xml;base64,${svg.toString('base64')}`
}

/**
 * Default Open Graph image: the real EatForkful icon on the solid dark theme background.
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
          background: BACKGROUND,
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
