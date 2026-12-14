import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import Login from '@/views/Login/Login'

type SearchParams = Promise<{ 'existing-account'?: string | string[] }>

/** /login?existing-account=1 is where a create-account invite link lands for an email that already has an account (#772). */
export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  // A signed-in user has nothing to do here (#774), with or without the flag; the flag's note is for people who are signed out.
  if (await getSessionUser()) redirect('/')
  const params = await searchParams
  return <Login existingAccount={params['existing-account'] === '1'} />
}
