import type { Metadata } from 'next'
import type { Recipe } from '@forkful/core/types/Recipe'
import type { ReviewAggregate } from '@forkful/core/types/Review'
import { absoluteUrl, DEFAULT_OG_IMAGE_PATH } from '@/lib/seo'
import { toSlug } from '@forkful/core/utils/slug'

const MAX_DESCRIPTION_LENGTH = 160
const FALLBACK_DESCRIPTION = 'A recipe on EatForkful, recipes worth repeating.'

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&amp;': '&',
}

/** Rich-text (HTML) to plain text for meta tags and structured data. Output never contains markup. */
export function htmlToPlainText(html: string): string {
  let text = html
  let previous: string
  do {
    previous = text
    text = text.replace(/<[^<>]*>/g, ' ')
  } while (text !== previous)
  text = text.replace(/[<>]/g, ' ')
  text = text.replace(/&(?:nbsp|lt|gt|quot|#39|amp);/g, (entity) => ENTITIES[entity] ?? entity)
  return text.replace(/\s+/g, ' ').trim()
}

/** Minutes to an ISO 8601 duration (`PT1H30M`); undefined when absent or not positive. */
export function isoDuration(minutes: number | null | undefined): string | undefined {
  if (!minutes || minutes <= 0) return undefined
  const hours = Math.floor(minutes / 60)
  const mins = Math.round(minutes % 60)
  return `PT${hours ? `${hours}H` : ''}${mins ? `${mins}M` : ''}`
}

/** Only public, published recipes are indexable and get structured data. */
export function isRecipeIndexable(recipe: Recipe): boolean {
  return recipe.isPublic && !!recipe.date_published
}

function recipeUrl(recipe: Recipe): string {
  return absoluteUrl(`/recipes/${recipe.shortId}/${toSlug(recipe.name)}`)
}

function previewDescription(recipe: Recipe): string {
  const text = htmlToPlainText(recipe.description ?? '')
  if (!text) return FALLBACK_DESCRIPTION
  if (text.length <= MAX_DESCRIPTION_LENGTH) return text
  return `${text.slice(0, MAX_DESCRIPTION_LENGTH - 1).trimEnd()}…`
}

/** Page metadata for a Recipe detail page. The title uses the root layout's `%s | EatForkful` template. */
export function buildRecipeMetadata(recipe: Recipe): Metadata {
  const description = previewDescription(recipe)
  const url = recipeUrl(recipe)
  const image = absoluteUrl(DEFAULT_OG_IMAGE_PATH)
  return {
    title: recipe.name,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'article',
      title: recipe.name,
      description,
      url,
      ...(recipe.date_published ? { publishedTime: recipe.date_published.toISOString() } : {}),
      images: [{ url: image }],
    },
    twitter: { card: 'summary_large_image', title: recipe.name, description, images: [image] },
    ...(isRecipeIndexable(recipe) ? {} : { robots: { index: false, follow: false } }),
  }
}

interface JsonLdOptions {
  /** True when the viewer is a gated Anonymous Visitor: ingredients and steps are withheld. */
  gated: boolean
  authorName?: string | null
  aggregate?: ReviewAggregate | null
}

function optional<K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> {
  return value ? ({ [key]: value } as Record<K, string>) : {}
}

/**
 * schema.org Recipe for a public, published Recipe; null otherwise. When `gated`, the ingredient list,
 * steps and nutrition (derived from ingredients) are left out so structured data matches what the
 * visitor sees. Recognised crawlers are never gated, so they get the full Recipe.
 */
export function buildRecipeJsonLd(recipe: Recipe, { gated, authorName, aggregate }: JsonLdOptions) {
  if (!isRecipeIndexable(recipe)) return null

  const ingredients = gated ? [] : recipe.ingredients
  const steps = gated ? [] : (recipe.steps ?? [])
  const totalCalories = ingredients.reduce((sum, i) => sum + (i.calories || 0), 0)
  const perServing = recipe.serves && recipe.serves > 0 ? recipe.serves : 1
  const calories = Math.round(totalCalories / perServing)

  return {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: recipe.name,
    description: previewDescription(recipe),
    url: recipeUrl(recipe),
    image: absoluteUrl(DEFAULT_OG_IMAGE_PATH),
    ...(authorName ? { author: { '@type': 'Person', name: authorName } } : {}),
    datePublished: recipe.date_published!.toISOString(),
    ...optional('prepTime', isoDuration(recipe.prepTime)),
    ...optional('cookTime', isoDuration(recipe.cookTime)),
    ...optional('totalTime', isoDuration(recipe.totalTime)),
    ...(recipe.serves ? { recipeYield: `${recipe.serves} servings` } : {}),
    ...optional('recipeCuisine', recipe.cuisineType ?? undefined),
    ...(recipe.dietaryTags?.length ? { keywords: recipe.dietaryTags.join(', ') } : {}),
    ...(ingredients.length
      ? { recipeIngredient: ingredients.map((i) => `${i.quantity} ${i.servingUnit} ${i.food.name}`) }
      : {}),
    ...(steps.length
      ? {
          recipeInstructions: steps.map((s) => ({
            '@type': 'HowToStep',
            ...(s.title ? { name: s.title } : {}),
            text: htmlToPlainText(s.content),
          })),
        }
      : {}),
    ...(calories > 0
      ? { nutrition: { '@type': 'NutritionInformation', calories: `${calories} calories` } }
      : {}),
    ...(aggregate && aggregate.reviewCount > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: aggregate.averageRating,
            reviewCount: aggregate.reviewCount,
          },
        }
      : {}),
  }
}
