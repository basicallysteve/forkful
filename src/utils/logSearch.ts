// A trigram index cannot serve ILIKE '%xy%' for fewer than 3 characters, so shorter searches would scan the
// whole products table (#554). Below this length the Log food search lists only the user's pantry matches.
export const MIN_CATALOG_SEARCH_LENGTH = 3
