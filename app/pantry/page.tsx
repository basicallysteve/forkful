import { getSessionUser } from '@/lib/auth'
import { getUser } from '@/lib/users'
import { defaultMealSlots } from '@/constants/userPreferences'
import PantryList from '@/views/Pantry/Index'

export default async function PantryPage() {
  // The User's Meal Slots feed the Log dialog opened by "I ate this".
  const sessionUser = await getSessionUser()
  const user = sessionUser ? await getUser(sessionUser.userId) : null
  return <PantryList mealSlots={user?.mealSlots ?? [...defaultMealSlots]} />
}
