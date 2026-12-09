'use client'

import { describeSaveFailure } from '@forkful/core/lib/api/errors'
import { useState, useRef, useEffect } from 'react'
import Link from 'next/link'
import { Toast } from 'primereact/toast'
import { useUsedUpToast } from '@/hooks/useUsedUpToast'
import { useLevelCheck } from '@/hooks/useLevelCheck'
import { Tag } from 'primereact/tag'
import { Dropdown } from 'primereact/dropdown'
import Autocomplete from '@/components/Autocomplete/Autocomplete'
import RecipeStepList from '@/components/RecipeStepBlock/RecipeStepList'
import { type Recipe } from '@forkful/core/types/Recipe'
import type { RecipeStep } from '@forkful/core/types/RecipeStep'
import type { Ingredient } from '@forkful/core/types/Ingredient'
import type { Food } from '@forkful/core/types/Food'
import { useRecipeStore } from '@forkful/core/stores/recipes'
import {
  apiUpdateRecipe, apiSaveRecipe, apiUnsaveRecipe,
  apiCreateRecipeStep, apiUpdateRecipeStep, apiDeleteRecipeStep,
  apiReorderRecipeSteps, apiUploadImage,
} from '@forkful/core/lib/api/recipes'
import { apiFetchFoods } from '@forkful/core/lib/api/foods'
import { Editor } from 'primereact/editor'
import FoodSearch from '@/components/FoodSearch/FoodSearch'
import QuantityInput from '@/components/QuantityInput/QuantityInput'
import { MAX_QUANTITY } from '@forkful/core/utils/quantity'
import { getQuantitiesBlocker } from '@/views/Recipe/saveRequirements'
import { getAllowedUnits } from "@forkful/core/utils/unitConversion"
import { caloriesFor, macrosFor } from "@forkful/core/utils/foodNutrition"
import { sanitizeRichText } from '@/lib/sanitize'
import { cuisineOptions, dietaryOptions } from '@/constants/userPreferences'
import ReviewsTab from '@/views/Recipe/ReviewsTab'
import GapFillCheckDialog from '@/components/GapFillCheckDialog/GapFillCheckDialog'
import PrepareMealDialog from '@/components/PrepareMealDialog/PrepareMealDialog'
import { apiFillPantryGapFromRecipe, type GapFillCheck } from '@forkful/core/lib/api/shoppingList'
import SignupWall from '@/components/SignupWall/SignupWall'
import ServingsScaler from '@/components/ServingsScaler/ServingsScaler'
import { scaleFactor, scaleIngredients, formatScaledQuantity, formatScaleLabel } from '@forkful/core/utils/scaleIngredients'

const mealOptions: Recipe["meal"][] = ["Breakfast", "Lunch", "Dinner", "Snack", "Dessert"]
const DEFAULT_SERVING_UNIT = 'g'

// Attribution link back to the original recipe for URL-imported recipes.
function RecipeSource({ recipe }: { recipe: Recipe }) {
  if (!recipe.sourceUrl) return null
  let label = recipe.sourceName
  if (!label) {
    try { label = new URL(recipe.sourceUrl).hostname.replace(/^www\./, '') } catch { label = recipe.sourceUrl }
  }
  return (
    <p className="recipe-source">
      Source:{' '}
      <a href={recipe.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="recipe-source-link">
        {label} ↗
      </a>
    </p>
  )
}

interface RecipeProps {
  recipe: Recipe
  foods?: Food[]
  isEditing?: boolean
  canEdit?: boolean
  canSave?: boolean
  initialSaved?: boolean
  isLoggedIn?: boolean
  gated?: boolean
}

export default function Recipe({ recipe, foods = [], isEditing = false, canEdit = true, canSave = false, initialSaved = false, isLoggedIn = false, gated = false }: RecipeProps) {
  const updateRecipeInStore = useRecipeStore((state) => state.updateRecipe)
  const toast = useRef<Toast>(null)
  const { showUsedUp } = useUsedUpToast({ toast })
  const { levelCheckDialog, showLevelCheck } = useLevelCheck()

  const [editMode, setEditMode] = useState(isEditing && canEdit)
  const [saved, setSaved] = useState(initialSaved)
  const [savePending, setSavePending] = useState(false)
  const [prepareMealVisible, setPrepareMealVisible] = useState(false)
  const [gapFillPending, setGapFillPending] = useState(false)
  const [gapFillCheck, setGapFillCheck] = useState<GapFillCheck | null>(null)
  const [currentRecipe, setCurrentRecipe] = useState<Recipe>({ ...recipe })
  const [editedRecipe, setEditedRecipe] = useState<Recipe>({ ...recipe })
  const [localFoods, setLocalFoods] = useState<Food[]>(foods)
  const [steps, setSteps] = useState<RecipeStep[]>(recipe.steps ?? [])
  const [perServing, setPerServing] = useState(true)
  // View-only servings override (null = the recipe's own). Never saved, so it resets on each visit.
  const [scaledServings, setScaledServings] = useState<number | null>(null)
  const [activePanel, setActivePanel] = useState<'ingredients' | 'reviews'>('ingredients')
  const stepSaveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const pendingStepSavesRef = useRef(0)
  const confirmedStepOrderRef = useRef<number[]>((recipe.steps ?? []).map((s) => s.id))
  const stepDebounceTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  // Tracks whether the lazy catalog fetch has been kicked off. A ref (not `localFoods.length`) so that
  // FoodSearch appending a picked food to `localFoods` can't re-run the effect and cancel the in-flight
  // request. Starts "loaded" when a caller already supplied foods.
  const catalogFetchStartedRef = useRef(foods.length > 0)

  // The food catalog only powers ingredient editing, so fetch it lazily the first time the user enters
  // edit mode rather than shipping it with every (read-only, often anonymous) recipe view. FoodSearch
  // queries the server per keystroke regardless, so this only warms instant local suggestions.
  useEffect(() => {
    if (!editMode || catalogFetchStartedRef.current) return
    catalogFetchStartedRef.current = true
    let cancelled = false
    apiFetchFoods()
      .then((fetched) => {
        if (cancelled || fetched.length === 0) return
        // Merge rather than replace so a food the user picked while the fetch was in flight survives.
        setLocalFoods((prev) => {
          const fetchedIds = new Set(fetched.map((food) => food.id))
          return [...fetched, ...prev.filter((food) => !fetchedIds.has(food.id))]
        })
      })
      .catch(() => { catalogFetchStartedRef.current = false })
    return () => { cancelled = true }
  }, [editMode])

  let publishedText = "Unpublished"
  let isPublished = false
  if (currentRecipe.date_published && currentRecipe.date_published instanceof Date) {
    isPublished = true
    const now = new Date()
    const diffTime = currentRecipe.date_published?  Math.abs(now.getTime() - currentRecipe.date_published.getTime()) : 0
    const daysSincePublished = Math.ceil(diffTime / (1000 * 60 * 60 * 24))
    publishedText = daysSincePublished > 1 ? `Published ${daysSincePublished} days ago` : "Published today"
  }

  const quantitiesBlocker = getQuantitiesBlocker(editedRecipe.ingredients)
  const baseServes = currentRecipe.serves != null && currentRecipe.serves > 0 ? currentRecipe.serves : null
  const servings = baseServes != null ? (scaledServings ?? baseServes) : null
  const factor = scaleFactor(servings ?? 1, baseServes)
  const isScaled = !editMode && factor !== 1
  const displayRecipe = editMode
    ? editedRecipe
    : { ...currentRecipe, ingredients: scaleIngredients(currentRecipe.ingredients, factor), serves: servings ?? currentRecipe.serves }

  const totalCalories = Math.round(displayRecipe.ingredients.reduce((total, ingredient) => {
    return total + (ingredient.calories || 0)
  }, 0))

  // Macros scale through macrosFor so the ingredient's unit counts (3 slice is not 3 g); an
  // unresolvable unit contributes nothing, as it does for calories (ADR-0028, ADR-0002).
  const nutritionTotals = displayRecipe.ingredients.reduce(
    (totals, i) => {
      const m = macrosFor(i.food, i.quantity, i.servingUnit)
      return m
        ? { ...totals, protein: totals.protein + m.protein, carbs: totals.carbs + m.carbs, fat: totals.fat + m.fat, fiber: totals.fiber + m.fiber }
        : totals
    },
    { calories: totalCalories, protein: 0, carbs: 0, fat: 0, fiber: 0 },
  )

  const serves = displayRecipe.serves ?? null
  const showPerServing = perServing && serves != null && serves > 0
  const divisor = showPerServing ? serves : 1

  const displayNutrition = {
    calories: Math.round(nutritionTotals.calories / divisor),
    protein: Math.round(nutritionTotals.protein / divisor),
    carbs: Math.round(nutritionTotals.carbs / divisor),
    fat: Math.round(nutritionTotals.fat / divisor),
    fiber: Math.round(nutritionTotals.fiber / divisor),
  }

  async function handleSave() {
    const sanitizedIngredients = editedRecipe.ingredients.filter(
      ing => ing.food && ing.calories !== undefined && !Number.isNaN(ing.calories)
    )

    const updatedRecipe = { ...editedRecipe, ingredients: sanitizedIngredients }
    try {
      const result = await apiUpdateRecipe(updatedRecipe)
      updateRecipeInStore(result)
      setCurrentRecipe({
        ...result,
        date_published: result.date_published ? new Date(result.date_published) : null,
      })
      setEditedRecipe({
        ...result,
        date_published: result.date_published ? new Date(result.date_published) : null,
      })
      setEditMode(false)
    } catch (err) {
      console.error('Failed to persist recipe update:', err)
      toast.current?.show({ severity: 'error', summary: 'Could not save changes', detail: describeSaveFailure(err), life: 4000 })
    }
  }

  function handleCancel() {
    setEditedRecipe({ ...currentRecipe })
    setEditMode(false)
  }

  function handleCopyRecipe() {
    // Placeholder for copy recipe functionality
    console.log('Copy recipe clicked:', recipe.name)
  }

  // Pantry-Gap Fill: add only the ingredients this recipe is short on to the active shopping list. When
  // some pantry stock needs a check (Partially used / Almost empty, ADR-0038) the first call writes
  // nothing and the Gap-Fill Check prompt opens; its second call carries the chosen Food ids.
  async function handleFillPantryGap(include?: number[]) {
    setGapFillPending(true)
    try {
      const result = include === undefined ? await apiFillPantryGapFromRecipe(currentRecipe.shortId) : await apiFillPantryGapFromRecipe(currentRecipe.shortId, include)
      if ('needsCheck' in result) {
        setGapFillCheck(result)
        return
      }
      setGapFillCheck(null)
      const { items, skippedFullyStocked } = result
      if (items.length === 0) {
        toast.current?.show({
          severity: 'info',
          summary: 'Nothing to add',
          detail: skippedFullyStocked > 0
            ? 'Your pantry already covers every ingredient.'
            : 'This recipe has no ingredients to add.',
          life: 3500,
        })
      } else {
        const added = `Added ${items.length} missing ${items.length === 1 ? 'ingredient' : 'ingredients'} to your shopping list.`
        const skipped = skippedFullyStocked > 0
          ? ` ${skippedFullyStocked} already in stock.`
          : ''
        toast.current?.show({ severity: 'success', summary: 'Shopping list updated', detail: added + skipped, life: 4000 })
      }
    } catch {
      toast.current?.show({ severity: 'error', summary: 'Could not update shopping list', detail: 'Please try again.', life: 4000 })
    } finally {
      setGapFillPending(false)
    }
  }

  // Helper: calories for a given quantity + unit, falling back to 0 if unconvertible
  function computeIngredientCalories(food: Food, quantity: number, servingUnit: string): number {
    const raw = caloriesFor(food, quantity, servingUnit) ?? 0
    return Math.round(raw)
  }

  function handleIngredientChange(index: number, field: keyof Ingredient, value: string | number | null) {
    setEditedRecipe(prev => {
      const updatedIngredients = [...prev.ingredients]
      const ing = updatedIngredients[index]
      if (field === 'quantity') {
        // QuantityInput reports null for blank or invalid text; treat it as 0.
        const newQuantity = value === null || value === '' || isNaN(Number(value)) ? 0 : Number(value)
        updatedIngredients[index] = {
          ...ing,
          quantity: newQuantity,
          calories: computeIngredientCalories(ing.food, newQuantity, ing.servingUnit),
        }
      } else if (field === 'calories') {
        const numValue = Number(value)
        const nextCalories = value === '' || isNaN(numValue) ? 0 : Math.max(0, numValue)
        updatedIngredients[index] = { ...ing, calories: nextCalories }
      } else if (field === 'servingUnit') {
        const newUnit = value as string
        updatedIngredients[index] = {
          ...ing,
          servingUnit: newUnit,
          calories: computeIngredientCalories(ing.food, ing.quantity, newUnit),
        }
      }
      return { ...prev, ingredients: updatedIngredients }
    })
  }

  function handleRemoveIngredient(index: number) {
    setEditedRecipe(prev => ({
      ...prev,
      ingredients: prev.ingredients.filter((_, i) => i !== index),
    }))
  }

  function handleAddIngredient() {
    // Block adding if any ingredient has missing calories
    const hasIncompleteCalories = editedRecipe.ingredients.some(
      ing => ing.calories === undefined || Number.isNaN(ing.calories)
    )
    if (hasIncompleteCalories) {
      return
    }

    // A freshly-added row carries the placeholder Food (id 0) until the user picks one via FoodSearch.
    // `Ingredient.food` is always set, so detect that sentinel — not a falsy food — to avoid stacking
    // multiple unpicked rows.
    const hasEmptyIngredient = editedRecipe.ingredients.some(ing => ing.food.id === 0)
    if (hasEmptyIngredient) {
      return // Don't add another empty ingredient if one already exists
    }

    // Add an empty placeholder row; its Food is chosen via FoodSearch (server-backed), so this does
    // not depend on the local catalog being loaded yet.
    const defaultFood = {
      id: 0,
      name: '',
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      fiber: 0,
      servingSize: 1,
      servingUnit: DEFAULT_SERVING_UNIT,
      measurements: [],
    }
    const newIngredient: Ingredient = {
      food: defaultFood,
      quantity: defaultFood.servingSize || 1,
      calories: defaultFood.calories || 0,
      servingUnit: defaultFood.servingUnit || DEFAULT_SERVING_UNIT,
    }
    setEditedRecipe(prev => ({ ...prev, ingredients: [...prev.ingredients, newIngredient] }))
  }

  function handleIngredientFoodChange(index: number, food: Food) {
    setEditedRecipe(prev => {
      const updatedIngredients = [...prev.ingredients]
      const quantity = food.servingSize || 1
      const servingUnit = food.servingUnit || updatedIngredients[index].servingUnit
      updatedIngredients[index] = {
        ...updatedIngredients[index],
        food,
        quantity,
        servingUnit,
        calories: computeIngredientCalories(food, quantity, servingUnit),
      }
      return { ...prev, ingredients: updatedIngredients }
    })
  }

  async function handleAddStep() {
    try {
      const step = await apiCreateRecipeStep(recipe.shortId, { content: '' })
      setSteps((prev) => [...prev, step])
    } catch (err) {
      console.error('Failed to add step:', err)
      toast.current?.show({ severity: 'error', summary: 'Could not add step', life: 3000 })
    }
  }

  function handleStepChange(stepId: number, field: 'title' | 'content', value: string) {
    setSteps((prev) => prev.map((s) => s.id === stepId ? { ...s, [field]: value } : s))
    const key = `${stepId}:${field}`
    const existing = stepDebounceTimers.current.get(key)
    if (existing) clearTimeout(existing)
    stepDebounceTimers.current.set(key, setTimeout(async () => {
      try {
        await apiUpdateRecipeStep({ shortId: recipe.shortId, stepId, data: { [field]: value } })
      } catch (err) {
        console.error('Failed to update step:', err)
      }
    }, 500))
  }

  async function handleDeleteStep(stepId: number) {
    setSteps((prev) => prev.filter((s) => s.id !== stepId))
    try {
      await apiDeleteRecipeStep(recipe.shortId, stepId)
    } catch (err) {
      console.error('Failed to delete step:', err)
    }
  }

  // Applies a new step order optimistically and saves it. Saves run one at a time, in drop
  // order, so they can't commit out of order. On failure only the order is rolled back (to the
  // last order the server confirmed), never the rest of the step data, and only once no later
  // save is still queued (that one carries its own full order).
  function persistStepOrder(next: RecipeStep[]) {
    const ids = next.map((s) => s.id)
    setSteps(next)
    pendingStepSavesRef.current += 1
    stepSaveQueueRef.current = stepSaveQueueRef.current.then(async () => {
      try {
        await apiReorderRecipeSteps(recipe.shortId, ids)
        confirmedStepOrderRef.current = ids
      } catch (err) {
        console.error('Failed to reorder steps:', err)
        toast.current?.show({ severity: 'error', summary: 'Could not reorder steps', life: 3000 })
        if (pendingStepSavesRef.current === 1) {
          const confirmed = confirmedStepOrderRef.current
          const rank = (id: number) => {
            const i = confirmed.indexOf(id)
            return i === -1 ? confirmed.length : i
          }
          setSteps((prev) => [...prev].sort((x, y) => rank(x.id) - rank(y.id)))
        }
      } finally {
        pendingStepSavesRef.current -= 1
      }
    })
    return stepSaveQueueRef.current
  }

  function handleMoveStep(stepId: number, direction: 'up' | 'down') {
    const idx = steps.findIndex((s) => s.id === stepId)
    if (direction === 'up' && idx === 0) return
    if (direction === 'down' && idx === steps.length - 1) return
    const next = [...steps]
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1
    ;[next[idx], next[swapIdx]] = [next[swapIdx], next[idx]]
    return persistStepOrder(next)
  }

  function handleReorderSteps(orderedIds: number[]) {
    const byId = new Map(steps.map((s) => [s.id, s]))
    const next = orderedIds.map((id) => byId.get(id)).filter((s): s is RecipeStep => !!s)
    if (next.length !== steps.length) return
    return persistStepOrder(next)
  }

  async function handleStepImageUpload(stepId: number, file: File) {
    try {
      const url = await apiUploadImage(file)
      const step = steps.find((s) => s.id === stepId)
      if (!step) return
      const newContent = step.content + `<img src="${url}" alt="Step image" />`
      await handleStepChange(stepId, 'content', newContent)
    } catch (err) {
      console.error('Failed to upload step image:', err)
      toast.current?.show({ severity: 'error', summary: 'Could not upload image', life: 3000 })
    }
  }

  async function publishRecipe() {
    const updatedRecipe = { ...currentRecipe, date_published: new Date() }
    updateRecipeInStore(updatedRecipe)
    setCurrentRecipe(updatedRecipe)
    setEditedRecipe(updatedRecipe)
    try {
      await apiUpdateRecipe(updatedRecipe)
    } catch (err) {
      console.error('Failed to persist recipe publish:', err)
      updateRecipeInStore(currentRecipe)
      setCurrentRecipe(currentRecipe)
      setEditedRecipe(currentRecipe)
      toast.current?.show({ severity: 'error', summary: 'Could not publish recipe', detail: describeSaveFailure(err), life: 4000 })
    }
  }

  async function unpublishRecipe() {
    const updatedRecipe = { ...currentRecipe, date_published: null }
    updateRecipeInStore(updatedRecipe)
    setCurrentRecipe(updatedRecipe)
    setEditedRecipe(updatedRecipe)
    try {
      await apiUpdateRecipe(updatedRecipe)
    } catch (err) {
      console.error('Failed to persist recipe unpublish:', err)
      updateRecipeInStore(currentRecipe)
      setCurrentRecipe(currentRecipe)
      setEditedRecipe(currentRecipe)
      toast.current?.show({ severity: 'error', summary: 'Could not unpublish recipe', detail: describeSaveFailure(err), life: 4000 })
    }
  }

  async function togglePublic() {
    const updatedRecipe = { ...currentRecipe, isPublic: !currentRecipe.isPublic }
    updateRecipeInStore(updatedRecipe)
    setCurrentRecipe(updatedRecipe)
    setEditedRecipe(updatedRecipe)
    try {
      await apiUpdateRecipe(updatedRecipe)
    } catch (err) {
      console.error('Failed to toggle recipe visibility:', err)
      updateRecipeInStore(currentRecipe)
      setCurrentRecipe(currentRecipe)
      setEditedRecipe(currentRecipe)
      toast.current?.show({ severity: 'error', summary: 'Could not change visibility', detail: describeSaveFailure(err), life: 4000 })
    }
  }

  async function toggleSaved() {
    if (savePending) return
    setSavePending(true)
    try {
      if (saved) {
        await apiUnsaveRecipe(recipe.shortId)
        setSaved(false)
      } else {
        await apiSaveRecipe(recipe.shortId)
        setSaved(true)
      }
    } catch (err) {
      console.error('Failed to toggle saved state:', err)
    } finally {
      setSavePending(false)
    }
  }

  const publishedButton = canEdit && (!isPublished ? (
    <button onClick={publishRecipe} type="button" className="ghost-button" disabled={displayRecipe.ingredients.length === 0}>
      Publish
    </button>
  ) : (
    <button onClick={unpublishRecipe} type="button" className="ghost-button">
      Unpublish
    </button>
  ))

  const visibilityButton = canEdit && (
    <button onClick={togglePublic} type="button" className="ghost-button">
      {displayRecipe.isPublic ? 'Make Private' : 'Make Public'}
    </button>
  )

  if (gated) {
    const hasMeta =
      recipe.prepTime != null || recipe.cookTime != null || recipe.totalTime != null ||
      !!recipe.cuisineType || (recipe.dietaryTags ?? []).length > 0
    return (
      <div className="recipe-view">
        <div className="recipe-content">
          <header className="recipe-header">
            <div className="recipe-header-container">
              <Link href="/recipes" className="back-link">← All Recipes</Link>
              <p className="recipe-label">Recipe</p>
              <h2 className="recipe-name">{recipe.name}</h2>
            </div>
            <div className="recipe-meta">
              <Tag rounded className="tag-ghost" value={`${recipe.ingredientCount ?? 0} ingredients`} />
            </div>
          </header>

          <div
            className="recipe-description"
            dangerouslySetInnerHTML={{ __html: sanitizeRichText(recipe.description) }}
          />

          <RecipeSource recipe={recipe} />

          {hasMeta && (
            <section className="recipe-meta-display">
              <div className="meta-pills">
                {recipe.cuisineType && <Tag rounded className="tag-ghost" value={recipe.cuisineType} />}
                {recipe.prepTime != null && <Tag rounded className="tag-ghost" value={`Prep: ${recipe.prepTime}m`} />}
                {recipe.cookTime != null && <Tag rounded className="tag-ghost" value={`Cook: ${recipe.cookTime}m`} />}
                {recipe.totalTime != null && <Tag rounded className="tag-ghost" value={`Total: ${recipe.totalTime}m`} />}
                {(recipe.dietaryTags ?? []).map((tag) => (
                  <Tag key={tag} rounded value={tag} />
                ))}
              </div>
            </section>
          )}

          <SignupWall />
        </div>
      </div>
    )
  }

  return (
    <div className="recipe-view">
      <Toast ref={toast} position="bottom-right" className="recipe-toast" />
      <div className="recipe-content">
        <header className="recipe-header">
          <div className="recipe-header-container">
            <Link href="/recipes" className="back-link">← All Recipes</Link>
            <p className="recipe-label">Recipe</p>
            {editMode ? (
              <input
                type="text"
                className="recipe-name-input"
                value={editedRecipe.name}
                onChange={(e) => setEditedRecipe({ ...editedRecipe, name: e.target.value.slice(0, 35) })}
                maxLength={45}
                aria-label="Recipe name"
              />
            ) : (
              <h2 className="recipe-name">{displayRecipe.name}</h2>
            )}
          </div>
          <div className="recipe-meta">
            <Tag rounded value={publishedText} />
            <Tag rounded className="tag-ghost" value={`${displayRecipe.ingredients.length} ingredients`} />
            {displayRecipe.isPublic && (displayRecipe.viewCount ?? 0) > 0 && (
              <Tag
                rounded
                className="tag-ghost"
                value={`${displayRecipe.viewCount} ${displayRecipe.viewCount === 1 ? 'view' : 'views'}`}
              />
            )}
          </div>
        </header>

        {editMode ? (
          <Editor
            className="recipe-editor"
            value={editedRecipe.description}
            onTextChange={(e) => setEditedRecipe({ ...editedRecipe, description: e.htmlValue ?? '' })}
            aria-label="Recipe description"
            style={{ height: '140px' }}
          />
        ) : (
          <div
            className="recipe-description"
            dangerouslySetInnerHTML={{ __html: sanitizeRichText(displayRecipe.description) }}
          />
        )}

        {!editMode && <RecipeSource recipe={displayRecipe} />}

        {editMode && (
          <section className="recipe-meta-fields">
            <div className="meta-row">
              <label className="meta-field">
                <span className="meta-label">Prep time (min)</span>
                <input
                  type="number"
                  className="meta-input"
                  min={0}
                  value={editedRecipe.prepTime ?? ''}
                  onChange={(e) => setEditedRecipe({ ...editedRecipe, prepTime: e.target.value ? Number(e.target.value) : null })}
                  aria-label="Prep time in minutes"
                />
              </label>
              <label className="meta-field">
                <span className="meta-label">Cook time (min)</span>
                <input
                  type="number"
                  className="meta-input"
                  min={0}
                  value={editedRecipe.cookTime ?? ''}
                  onChange={(e) => setEditedRecipe({ ...editedRecipe, cookTime: e.target.value ? Number(e.target.value) : null })}
                  aria-label="Cook time in minutes"
                />
              </label>
              <label className="meta-field">
                <span className="meta-label">Total time (min)</span>
                <input
                  type="number"
                  className="meta-input"
                  min={0}
                  value={editedRecipe.totalTime ?? ''}
                  onChange={(e) => setEditedRecipe({ ...editedRecipe, totalTime: e.target.value ? Number(e.target.value) : null })}
                  aria-label="Total time in minutes"
                />
              </label>
            </div>
            <div className="meta-row">
              <label className="meta-field">
                <span className="meta-label">Cuisine</span>
                <select
                  className="meta-select"
                  value={editedRecipe.cuisineType ?? ''}
                  onChange={(e) => setEditedRecipe({ ...editedRecipe, cuisineType: e.target.value || null })}
                  aria-label="Cuisine type"
                >
                  <option value="">No cuisine</option>
                  {cuisineOptions.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <fieldset className="meta-field meta-checkboxes">
                <legend className="meta-label">Dietary tags</legend>
                <div className="dietary-options">
                  {dietaryOptions.map((tag) => (
                    <label key={tag} className="dietary-option">
                      <input
                        type="checkbox"
                        checked={(editedRecipe.dietaryTags ?? []).includes(tag)}
                        onChange={(e) => {
                          const current = editedRecipe.dietaryTags ?? []
                          const next = e.target.checked
                            ? [...current, tag]
                            : current.filter((t) => t !== tag)
                          setEditedRecipe({ ...editedRecipe, dietaryTags: next })
                        }}
                        aria-label={tag}
                      />
                      {tag}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </section>
        )}

        {!editMode && (displayRecipe.prepTime != null || displayRecipe.cookTime != null || displayRecipe.totalTime != null || displayRecipe.cuisineType || (displayRecipe.dietaryTags ?? []).length > 0) && (
          <section className="recipe-meta-display">
            <div className="meta-pills">
              {displayRecipe.cuisineType && <Tag rounded className="tag-ghost" value={displayRecipe.cuisineType} />}
              {displayRecipe.prepTime != null && <Tag rounded className="tag-ghost" value={`Prep: ${displayRecipe.prepTime}m`} />}
              {displayRecipe.cookTime != null && <Tag rounded className="tag-ghost" value={`Cook: ${displayRecipe.cookTime}m`} />}
              {displayRecipe.totalTime != null && <Tag rounded className="tag-ghost" value={`Total: ${displayRecipe.totalTime}m`} />}
              {(displayRecipe.dietaryTags ?? []).map((tag) => (
                <Tag key={tag} rounded value={tag} />
              ))}
            </div>
          </section>
        )}

        <section className="recipe-steps">
          <h3 className="steps-heading">Steps</h3>
          {steps.length === 0 && !editMode && (
            <p className="steps-empty">No steps added yet.</p>
          )}
          <RecipeStepList
            steps={steps}
            editMode={editMode}
            onChange={handleStepChange}
            onMove={handleMoveStep}
            onDelete={handleDeleteStep}
            onImageUpload={handleStepImageUpload}
            onReorder={handleReorderSteps}
          />
          {editMode && (
            <button type="button" className="ghost-button add-step-button" onClick={handleAddStep}>
              + Add Step
            </button>
          )}
        </section>

        <section className="recipe-panel">
          <div className="panel-toolbar">
            <div className="toolbar-tabs">
              {editMode ? (
                <Autocomplete
                  value={editedRecipe.meal ?? ''}
                  options={mealOptions}
                  onChange={(e) => setEditedRecipe({ ...editedRecipe, meal: e as Recipe['meal'] })}
                  getOptionLabel={(opt) => opt ?? ''}
                  placeholder="Select meal type"
                  inputAriaLabel="Meal type"
                />
              ) : (
                <span className="tab is-active">{displayRecipe.meal}</span>
              )}
              <span className="tab">{totalCalories} calories</span>
              {currentRecipe.isPublic && !editMode && (
                <button
                  type="button"
                  className={`tab-btn${activePanel === 'reviews' ? ' is-active' : ''}`}
                  onClick={() => setActivePanel(activePanel === 'reviews' ? 'ingredients' : 'reviews')}
                >
                  Reviews
                </button>
              )}
            </div>
            <div className={editMode ? 'toolbar-actions edit-actions' : 'toolbar-actions'}>
              {editMode ? (
                <>
                  <button type="button" className="ghost-button" onClick={handleCancel}>
                    Cancel
                  </button>
                  {quantitiesBlocker && <span id="recipe-save-hint" className="save-hint">{quantitiesBlocker.hint}</span>}
                  <button type="button" className="primary-button" onClick={handleSave} disabled={!!quantitiesBlocker} aria-describedby={quantitiesBlocker ? 'recipe-save-hint' : undefined}>
                    Save
                  </button>
                </>
              ) : (
                <>
                  {canSave && (
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={toggleSaved}
                      disabled={savePending}
                      aria-label={saved ? 'Remove from saved recipes' : 'Save recipe'}
                    >
                      {saved ? '★ Saved' : '☆ Save'}
                    </button>
                  )}
                  {isLoggedIn && (
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => setPrepareMealVisible(true)}
                      aria-label="Prepare this meal and save to pantry"
                    >
                      Prepare Meal
                    </button>
                  )}
                  {isLoggedIn && (
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => handleFillPantryGap()}
                      disabled={gapFillPending}
                      aria-label="Add missing ingredients to your shopping list"
                    >
                      {gapFillPending ? 'Adding…' : 'Add Missing to List'}
                    </button>
                  )}
                  {visibilityButton}
                  {publishedButton}
                  <button type="button" className="ghost-button" onClick={handleCopyRecipe}>
                    Copy Recipe
                  </button>
                  {canEdit && (
                    <button type="button" className="primary-button" onClick={() => setEditMode(true)}>
                      Edit
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="panel-content">
            {activePanel === 'reviews' && (
              <ReviewsTab
                recipeShortId={currentRecipe.shortId}
                isLoggedIn={isLoggedIn}
                isOwner={canEdit ?? false}
              />
            )}
            {!editMode && baseServes != null && servings != null && activePanel !== 'reviews' && (
              <div className="recipe-scale">
                <ServingsScaler recipeServes={baseServes} servings={servings} onChange={setScaledServings} />
                <h3 className="recipe-scale-heading">Ingredients{isScaled && <span className="recipe-scale-label"> {formatScaleLabel(factor)}</span>}</h3>
              </div>
            )}
            <div className="ingredient-list" role="list" style={activePanel === 'reviews' ? { display: 'none' } : undefined}>
              {displayRecipe.ingredients.length === 0 && (
                <p className="ingredient-empty">No ingredients added yet.</p>
              )}
              {displayRecipe.ingredients.map((ingredient: Ingredient, i: number) =>
                editMode ? (
                  <div key={i} className="ingredient-card">
                    <div className="ingredient-card-fields">
                      <label className="ingredient-field ingredient-field-name">
                        <span className="ingredient-field-label">Ingredient</span>
                        <FoodSearch
                          value={ingredient.food.name}
                          localFoods={localFoods}
                          onChange={(food) => {
                            if (!localFoods.some(f => f.id === food.id)) {
                              setLocalFoods(prev => [...prev, food])
                            }
                            handleIngredientFoodChange(i, food)
                          }}
                          placeholder="Search foods…"
                          inputAriaLabel={`Ingredient ${i + 1} name`}
                        />
                      </label>
                      <label className="ingredient-field ingredient-field-qty">
                        <span className="ingredient-field-label">Qty</span>
                        <QuantityInput
                          className="ingredient-qty-input"
                          value={ingredient.quantity}
                          unit={ingredient.servingUnit}
                          onChange={(q) => handleIngredientChange(i, 'quantity', q)}
                          ariaLabel={`Ingredient ${i + 1} quantity`}
                          max={MAX_QUANTITY}
                        />
                      </label>
                      <label className="ingredient-field ingredient-field-unit">
                        <span className="ingredient-field-label">Unit</span>
                        <Dropdown
                          className="ingredient-unit-select"
                          value={ingredient.servingUnit}
                          onChange={(e) => handleIngredientChange(i, 'servingUnit', e.value)}
                          options={(() => {
                            const food = ingredient.food
                            const stored = (food?.measurements || []).map((m) => m.unit)
                            const allowed = food
                              ? getAllowedUnits(food.servingUnit, food.density).filter(u => !stored.includes(u))
                              : []
                            const all = [...stored, ...allowed]
                            const extra = ingredient.servingUnit && !all.includes(ingredient.servingUnit)
                              ? [ingredient.servingUnit]
                              : []
                            return [...all, ...extra].map((unit) => ({ label: unit, value: unit }))
                          })()}
                          ariaLabel={`Ingredient ${i + 1} unit`}
                        />
                      </label>
                      <div className="ingredient-field ingredient-field-cal">
                        <span className="ingredient-field-label">Calories</span>
                        <span className="ingredient-cal-value">{Math.round(ingredient.calories ?? 0)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="danger-button ingredient-remove-btn"
                      onClick={() => handleRemoveIngredient(i)}
                      aria-label={`Remove ${ingredient.food.name}`}
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <div key={i} className="ingredient-row" role="listitem">
                    <span className="ingredient-row-name">{ingredient.food.name}</span>
                    <span className="ingredient-row-meta">
                      <span className="ingredient-row-qty">{isScaled && ingredient.quantity > 0 ? formatScaledQuantity(ingredient.quantity, ingredient.servingUnit) : ingredient.quantity} {ingredient.servingUnit}</span>
                      <span className="ingredient-row-sep">·</span>
                      <span className="ingredient-row-cal">{Math.round(ingredient.calories ?? 0)} cal</span>
                    </span>
                  </div>
                )
              )}
            </div>
            {editMode && (
              <div className="ingredient-actions">
                <button type="button" className="ghost-button add-ingredient-button" onClick={handleAddIngredient}>
                  + Add Ingredient
                </button>
              </div>
            )}

            <div className="nutrition-panel" style={activePanel === 'reviews' ? { display: 'none' } : undefined}>
              <div className="nutrition-panel-header">
                <div className="nutrition-serves">
                  <span className="nutrition-serves-label">Serves</span>
                  {editMode ? (
                    <input
                      type="number"
                      className="nutrition-serves-input"
                      min={1}
                      value={editedRecipe.serves ?? ''}
                      placeholder="—"
                      onChange={(e) => {
                        const val = e.target.value === '' ? null : Math.max(1, parseInt(e.target.value, 10))
                        setEditedRecipe({ ...editedRecipe, serves: isNaN(val as number) ? null : val })
                      }}
                      aria-label="Serves"
                    />
                  ) : (
                    <span className="nutrition-serves-value">{serves ?? '—'}</span>
                  )}
                </div>
                {serves != null && serves > 0 && (
                  <div className="nutrition-toggle">
                    <button
                      type="button"
                      className={`nutrition-toggle-btn ${!showPerServing ? 'is-active' : ''}`}
                      onClick={() => setPerServing(false)}
                    >
                      Total
                    </button>
                    <button
                      type="button"
                      className={`nutrition-toggle-btn ${showPerServing ? 'is-active' : ''}`}
                      onClick={() => setPerServing(true)}
                    >
                      Per serving
                    </button>
                  </div>
                )}
              </div>
              <dl className="nutrition-list">
                <div className="nutrition-row"><dt className="nutrition-label">Calories</dt><dd className="nutrition-value">{displayNutrition.calories}</dd></div>
                <div className="nutrition-row"><dt className="nutrition-label">Protein</dt><dd className="nutrition-value">{displayNutrition.protein}g</dd></div>
                <div className="nutrition-row"><dt className="nutrition-label">Carbs</dt><dd className="nutrition-value">{displayNutrition.carbs}g</dd></div>
                <div className="nutrition-row"><dt className="nutrition-label">Fat</dt><dd className="nutrition-value">{displayNutrition.fat}g</dd></div>
                <div className="nutrition-row"><dt className="nutrition-label">Fiber</dt><dd className="nutrition-value">{displayNutrition.fiber}g</dd></div>
              </dl>
            </div>
          </div>
        </section>
      </div>

      {gapFillCheck && (
        <GapFillCheckDialog
          visible
          check={gapFillCheck.check}
          missingCount={gapFillCheck.missingCount}
          submitting={gapFillPending}
          onAdd={(ids) => handleFillPantryGap(ids)}
          onSkip={() => handleFillPantryGap([])}
          onHide={() => setGapFillCheck(null)}
        />
      )}

      {isLoggedIn && (
        <PrepareMealDialog
          recipe={currentRecipe}
          visible={prepareMealVisible}
          onHide={() => setPrepareMealVisible(false)}
          onCreated={(item) => {
            toast.current?.show({ severity: 'success', summary: 'Saved to pantry', detail: 'Prepared meal added to your pantry.', life: 3000 })
            showUsedUp(item.clearedPantryItems)
            showLevelCheck(item.levelChanges)
          }}
        />
      )}
      {levelCheckDialog}
    </div>
  )
}
