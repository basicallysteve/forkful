import { cache } from 'react'
import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { headers } from 'next/headers'
import { getRecipeByShortId, getRecipeSummaryByShortId, isSaved } from '@/lib/recipes'
import { getSessionUser } from '@/lib/auth'
import { getReviewAggregate } from '@/lib/reviews'
import { getUser } from '@/lib/users'
import { buildRecipeJsonLd, buildRecipeMetadata } from '@/lib/recipeSeo'
import { serializeJsonLd } from '@/lib/seo'
import { toSlug } from '@forkful/core/utils/slug'
import RecipeIndex from '@/views/Recipe/Index'
import RecipeViewBeacon from '@/components/RecipeViewBeacon/RecipeViewBeacon'

type Props = { params: Promise<{ id: string; slug: string }> }

/**
 * Loads the Recipe exactly as this viewer may see it; shared by the page and its metadata
 * (React `cache` makes the second call free).
 *
 * The Signup Wall applies only to Anonymous Visitors; the meter decision is set authoritatively by
 * the proxy in the `x-recipe-gated` header (never set for recognised crawlers, which get the full
 * Recipe: Crawler Exemption, ADR-0032). Gating a logged-in user is impossible here even if the
 * header were forged, since `gated` also requires no session.
 */
const loadRecipe = cache(async (id: string) => {
  const [session, requestHeaders] = await Promise.all([getSessionUser(), headers()])
  const gated = requestHeaders.get('x-recipe-gated') === '1' && session === null
  const viewerId = session?.userId
  const recipe = gated
    ? await getRecipeSummaryByShortId(id, viewerId)
    : await getRecipeByShortId(id, viewerId)
  return { recipe, gated, session }
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const { recipe } = await loadRecipe(id)
  return recipe ? buildRecipeMetadata(recipe) : {}
}

export default async function RecipePage({ params }: Props) {
  const { id, slug } = await params
  // The food catalog only powers ingredient editing, so it's loaded lazily on the client (see
  // RecipeIndex) rather than shipped with every — mostly read-only, often anonymous — recipe view.
  const { recipe, gated, session } = await loadRecipe(id)

  if (!recipe) notFound()

  const canonicalSlug = toSlug(recipe.name)
  if (slug !== canonicalSlug) {
    permanentRedirect(`/recipes/${id}/${canonicalSlug}`)
  }

  const isOwner = session !== null && recipe.userId === session.userId
  const canSave = session !== null && recipe.isPublic && !isOwner
  const initialSaved = canSave ? await isSaved(session!.userId, recipe.id) : false

  // Built from the same recipe object the viewer gets (the summary when gated), and only for
  // public, published recipes, so structured data never exceeds what is on screen.
  const [aggregate, author] = await Promise.all([
    getReviewAggregate(recipe.id),
    recipe.userId ? getUser(recipe.userId) : null,
  ])
  const jsonLd = buildRecipeJsonLd(recipe, { gated, aggregate, authorName: author?.username })

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
        />
      )}
      <RecipeViewBeacon shortId={recipe.shortId} />
      <RecipeIndex
        recipe={recipe}
        canEdit={isOwner}
        canSave={canSave}
        initialSaved={initialSaved}
        isLoggedIn={session !== null}
        gated={gated}
      />
    </>
  )
}
