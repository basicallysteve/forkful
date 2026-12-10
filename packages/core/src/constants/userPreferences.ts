import type { RecipeSuggestionFrequency, PantryExpirationFrequency } from "../types/User"

export const cuisineOptions = [
  "Caribbean",
  "Italian",
  "Mexican",
  "Asian",
  "American",
  "Mediterranean",
  "Indian",
  "Other",
]

export const dietaryOptions = [
  "Vegetarian",
  "Vegan",
  "Gluten-Free",
  "Dairy-Free",
  "Keto",
  "Low-Carb",
]

// Meal Slots seeded on every new account. Unlike cuisine/dietary options above,
// this is only a starting point — the set is per-User and fully editable in profile.
export const defaultMealSlots = ["Breakfast", "Lunch", "Dinner", "Snack"]

export const RECIPE_FREQUENCY_OPTIONS: { label: string; value: RecipeSuggestionFrequency }[] = [
  { label: "Never", value: "never" },
  { label: "Weekly", value: "weekly" },
  { label: "Monthly", value: "monthly" },
]

export const PANTRY_FREQUENCY_OPTIONS: { label: string; value: PantryExpirationFrequency }[] = [
  { label: "Never", value: "never" },
  { label: "Daily", value: "daily" },
  { label: "Weekly", value: "weekly" },
]
