import { redirect } from 'next/navigation'
import { emailHasAccount } from '@/lib/users'
import { getInviteByEmail, inviteCodeMatchesHash } from '@/lib/invites'
import CreateAccount from '@/views/CreateAccount/CreateAccount'

type SearchParams = Promise<{ email?: string | string[]; code?: string | string[] }>

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined

/** The Invite Email link is /create-account?email=…&code=… (buildInviteLink in src/lib/inviteLink.ts). */
export default async function CreateAccountPage({ searchParams }: { searchParams: SearchParams }) {
  const { email, code } = await searchParams
  const linkEmail = first(email)
  const linkCode = first(code)
  // Links sent before #772 for an email that has since got (or always had) an account can't
  // sign up. Only a link whose code matches its Invite is told so, so this never answers
  // "does this email have an account?" for an arbitrary address.
  if (linkEmail && linkCode) {
    const invite = await getInviteByEmail(linkEmail)
    if (invite && inviteCodeMatchesHash(linkCode, invite.codeHash) && (await emailHasAccount(linkEmail))) {
      redirect('/login?existing-account=1')
    }
  }
  return <CreateAccount email={linkEmail} code={linkCode} />
}
