import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import { getTopRecipes, getSavedRecipes } from '@/lib/recipes'
import { getExpiringPantryItems } from '@/lib/pantry'
import { optionalSection } from '@/lib/optionalSection'
import Home from '@/views/Home'

export default async function HomePage() {
  const session = await getSessionUser()

  if (session?.needsOnboarding) redirect('/welcome')

  if (session) {
    // Not awaited: Home streams these in behind Suspense so the heading (the LCP element) isn't held back (#625).
    const recipes = optionalSection(getSavedRecipes(session.userId, 3), [], 'home')
    const expiringItems = optionalSection(getExpiringPantryItems(session.userId), [], 'home')
    return (
      <Home
        isAuthenticated
        username={session.username}
        recipes={recipes}
        expiringItems={expiringItems}
      />
    )
  }

  return <Home isAuthenticated={false} recipes={optionalSection(getTopRecipes(3), [], 'home')} />
}
