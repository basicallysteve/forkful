export const dynamic = 'force-dynamic'

import type { Metadata, Viewport } from 'next'
import ClientLayout from './ClientLayout'
import { getSessionUser } from '@/lib/auth'
import { toSeedSession } from '@/lib/seedSession'
import { isInviteOnly } from '@/lib/inviteOnly'
import { getSiteUrl } from '@/lib/seo'
import 'primereact/resources/themes/lara-dark-blue/theme.css'
import 'primereact/resources/primereact.min.css'
import '@/assets/styles/primereactBase.scss'
import 'primeicons/primeicons.css';
import './globals.scss'


export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: {
    template: '%s | EatForkful',
    default: 'EatForkful',
  },
  description: 'Recipes worth repeating',
  icons: {
    icon: '/forkful-favicon.svg',
    // Explicit `icons` in metadata override the apple-icon file convention, so point at it here.
    apple: '/apple-icon.png',
  },
}

// Tells the browser (Safari's adaptive dark mode in particular) that the page themes itself
export const viewport: Viewport = {
  colorScheme: 'light dark',
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // getSessionUser (not auth()) so a signed-in user without an Invite gets the signed-out nav (ADR-0032).
  // Decided here, on the server, and handed down as a prop (no client-side flag fetch). The two reads
  // are independent, so they run together instead of one round trip after the other (#625).
  const [session, inviteOnly] = await Promise.all([getSessionUser(), isInviteOnly()])
  const isLoggedIn = !!session
  const username = session?.username ?? null
  const avatarUrl = session?.avatarUrl ?? null

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Prevents flash of wrong theme by applying stored preference before first paint */}
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t}catch(_){}` }} />
      </head>
      <body>
        <ClientLayout isLoggedIn={isLoggedIn} username={username} avatarUrl={avatarUrl} inviteOnly={inviteOnly} session={toSeedSession(session)}>{children}</ClientLayout>
      </body>
    </html>
  )
}
