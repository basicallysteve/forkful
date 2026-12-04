/**
 * Converts a string to a URL-friendly slug.
 * @param text - The text to convert to a slug
 * @returns A lowercase, hyphenated slug
 */
export function toSlug(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '') // Remove special characters
    .replace(/\s+/g, '-') // Replace spaces with hyphens
    .replace(/-+/g, '-') // Replace multiple hyphens with single hyphen
    .replace(/^-|-$/g, '') // Remove leading/trailing hyphens
}

export function toRecipeUrl(shortId: string, name: string): string {
  return `/recipes/${shortId}/${toSlug(name)}`
}
