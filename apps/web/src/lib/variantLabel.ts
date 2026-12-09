/** From this count up the label reads "10+ variants" instead of the exact number (#574). */
export const VARIANT_LABEL_CAP = 10

/** Label for a collapsed product group's variant count, or null when there is nothing to say (one or none). */
export function variantLabel(count: number | undefined): string | null {
  if (count == null || count <= 1) return null
  return count >= VARIANT_LABEL_CAP ? `${VARIANT_LABEL_CAP}+ variants` : `${count} variants`
}
