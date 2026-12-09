'use client'

import { useState, useMemo, useRef, useId } from "react"
import { Toast } from 'primereact/toast'
import { Skeleton } from 'primereact/skeleton'
import { useFoodCatalog } from "@/hooks/useFoodCatalog"
import { useSubmitGuard } from "@/hooks/useSubmitGuard"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import type { Recipe, CreateRecipeInput } from "@forkful/core/types/Recipe"
import type { Ingredient } from "@forkful/core/types/Ingredient"
import type { Food } from "@forkful/core/types/Food"
import Autocomplete from "@/components/Autocomplete/Autocomplete"
import QuickAddFoodModal from "@/components/QuickAddFoodModal/QuickAddFoodModal"
import { toRecipeUrl } from "@forkful/core/utils/slug"
import { getAllowedUnits } from "@forkful/core/utils/unitConversion"
import { caloriesFor } from "@forkful/core/utils/foodNutrition"
import { useRecipeStore } from "@forkful/core/stores/recipes"
import { useFoodStore } from "@forkful/core/stores/food"
import { apiCreateRecipe } from "@forkful/core/lib/api/recipes"
import { InputText } from 'primereact/inputtext'
import { InputNumber } from 'primereact/inputnumber'
import QuantityInput from '@/components/QuantityInput/QuantityInput'
import { MAX_QUANTITY } from '@forkful/core/utils/quantity'
import { Dropdown } from 'primereact/dropdown'
import { Button } from 'primereact/button'
import { Tag } from 'primereact/tag'
import { RadioButton } from 'primereact/radiobutton'
import { Editor } from 'primereact/editor'
import MarkdownImport from './MarkdownImport'
import RecipeImporter from './RecipeImporter'
import './markdownImport.scss'
import { getSaveBlockers, type SaveBlockerField } from './saveRequirements'
import { SAVE_FAILURE_LIFE_MS, SAVE_FAILURE_TITLE, recipeSaveFailureMessage } from './saveFailure'

const mealOptions: Recipe["meal"][] = ["Breakfast", "Lunch", "Dinner", "Snack", "Dessert"]
const DEFAULT_SERVING_UNIT = 'g'

function IngredientInput({ onAdd, onChange, onRemove, storedIngredient }: { onAdd?: (ingredient: Ingredient) => void, onChange?: (ingredient: Ingredient) => void, onRemove?: () => void, storedIngredient?: Ingredient }) {
  const isStored = !!storedIngredient
  const foods = useFoodStore((state) => state.foods)
  const setFoods = useFoodStore((state) => state.setFoods)
  const { status } = useSession()
  // Add-new is for the blank "new ingredient" row, and only for signed-in users (Food writes need sign-in).
  const canAddFood = !isStored && status === 'authenticated'
  const [addFoodName, setAddFoodName] = useState<string | null>(null)
  const nameFieldRef = useRef<HTMLLabelElement>(null)
  // The modal takes focus away; give it back to the name input when it closes.
  function closeAddFood() {
    setAddFoodName(null)
    setTimeout(() => nameFieldRef.current?.querySelector('input')?.focus(), 0)
  }

  const defaultFood = foods.length > 0 ? foods[0] : null

  // Create initial ingredient state - handle case when no foods are available
  const createInitialIngredient = (): Ingredient | null => {
    if (!defaultFood) return null
    return {
      food: defaultFood,
      quantity: 1,
      calories: defaultFood.calories || 0,
      servingUnit: defaultFood.servingUnit || DEFAULT_SERVING_UNIT,
    }
  }

  // Stored rows render straight from the recipe (no local copy, so they can never go stale);
  // only the blank "new ingredient" row keeps local draft state.
  const [draftIngredient, setIngredient] = useState<Ingredient | null>(createInitialIngredient())
  const ingredient = storedIngredient ?? draftIngredient
  // The add row starts blank: no food is chosen until the user picks one.
  const [draftName, setIngredientName] = useState<string>("")
  const [foodChosen, setFoodChosen] = useState<boolean>(false)
  const blank = !isStored && !foodChosen
  const ingredientName = storedIngredient ? storedIngredient.food.name : draftName
  const [missingFood, setMissingFood] = useState<boolean>(false)

  // Edits to an already-added ingredient must reach the recipe, not just this row's local state.
  function updateIngredient(next: Ingredient) {
    if (isStored) onChange?.(next)
    else setIngredient(next)
  }

  function handleAdd() {
    if (!ingredient || !foodChosen || !ingredient.food?.id || ingredient.quantity <= 0 || missingFood) {
      return
    }
    onAdd?.(ingredient)
    // Reset the add row to blank
    setIngredientName("")
    setFoodChosen(false)
    setMissingFood(false)
    if (defaultFood) {
      setIngredient({ 
        food: defaultFood, 
        quantity: 1, 
        calories: defaultFood.calories || 0,
        servingUnit: defaultFood.servingUnit || DEFAULT_SERVING_UNIT
      })
    }
  }

  /** The quick-add modal saved a Food (or found an existing one with that name): select it in this row. */
  function handleFoodAdded(food: Food) {
    const known = useFoodStore.getState().foods
    if (!known.some(f => f.id === food.id)) setFoods([...known, food])
    closeAddFood()
    setIngredientName(food.name)
    setMissingFood(false)
    handleFoodSelect(food)
  }

  function handleFoodSelect(food: Food) {
    if (!ingredient) return
    setFoodChosen(true)
    setIngredient({
      ...ingredient,
      food: food,
      quantity: food.servingSize || 1,
      calories: (food.calories || 0),
      servingUnit: food.servingUnit || ingredient.servingUnit
    })
  }

  function setIngredientQuantity(value: number | null | undefined) {
    if (!ingredient) return
    const quantity = value ?? 0
    if (quantity < 0) {
      updateIngredient({ ...ingredient, quantity: 0, calories: 0 })
      return
    }
    const food = ingredient.food
    updateIngredient({
      ...ingredient,
      quantity,
      calories: food ? caloriesFor(food, quantity, ingredient.servingUnit) ?? 0 : 0,
    })
  }

  function handleUnitChange(newUnit: string) {
    if (!ingredient || !ingredient.food) return
    
    // An unresolvable unit counts as 0 calories, the same as the server (ADR-0002, ADR-0028)
    const newCalories = caloriesFor(ingredient.food, ingredient.quantity, newUnit) ?? 0

    updateIngredient({
      ...ingredient,
      servingUnit: newUnit,
      calories: newCalories,
    })
  }

  // If no foods available, show a message with link to create food
  if (!ingredient) {
    return (
      <div className="ingredient-input">
        <span className="no-foods-message">No foods available. <Link href="/foods/new">Add a food</Link> first.</span>
      </div>
    )
  }

  // Safety check for null ingredient
  if (!ingredient) return null

  return (
    <div className={`ingredient-input ${isStored ? 'ingredient-input--stored' : 'ingredient-input--new'}`} role="group" aria-label={isStored ? `Ingredient ${ingredient.food.name}` : 'Add an ingredient'}>
      {!isStored && <span className="ingredient-input-title">Add an ingredient</span>}
        <label ref={nameFieldRef} className={`form-field ${missingFood && !canAddFood ? 'has-error' : ''}`}>
        <span className="field-label">Ingredient Name</span>
            <Autocomplete
              value={ingredientName}
              options={foods}
              getOptionLabel={(opt) => opt.name}
              onChange={(next) => {
                if (next !== ingredientName) {
                  setIngredientName(next)
                }
                const food = foods.find(f => f.name.toLowerCase() === next.toLowerCase())
                if (food) {
                  setMissingFood(false)
                  handleFoodSelect(food)
                } else {
                  setFoodChosen(false)
                  setMissingFood(next.trim() !== "")
                }
              }}
              onSelect={(food) => {
                setMissingFood(false)
                setIngredientName(food.name)
                handleFoodSelect(food)
              }}
              placeholder="Select food"
              inputAriaLabel="Ingredient name"
              readOnly={isStored}
              inputClassName={missingFood && !canAddFood ? 'input-error' : ''}
              onAddNew={canAddFood ? setAddFoodName : undefined}
              renderOptionMeta={(opt) => opt.calories ? `${opt.calories} cal/serving` : undefined}
            />
            {missingFood && !canAddFood && (
              <span className="field-error" role="alert">Please select a food from the list.</span>
            )}
        </label>
      {addFoodName !== null && (
        <QuickAddFoodModal
          initialName={addFoodName}
          onHide={closeAddFood}
          onCreated={handleFoodAdded}
          onExisting={handleFoodAdded}
        />
      )}
      <label className="form-field">
        <span className="field-label">Quantity</span>
        <QuantityInput
          className="ingredient-quantity-input"
          value={blank ? null : ingredient.quantity}
          unit={ingredient.servingUnit}
          disabled={blank}
          onChange={setIngredientQuantity}
          max={MAX_QUANTITY}
        />
        </label>
      <label className="form-field">
        <span className="field-label">Unit</span>
        <Dropdown
          className="ingredient-unit-select"
          value={blank ? null : ingredient.servingUnit}
          placeholder="Unit"
          disabled={blank}
          onChange={(e) => handleUnitChange(e.value)}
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
          ariaLabel="Serving unit"
        />
      </label>
      <label className="form-field">
        <span className="field-label">Calories</span>
        <InputNumber
            className="ingredient-calories-input"
            min={0}
            value={blank ? null : ingredient.calories}
            disabled={blank}
            onValueChange={(e) =>
            updateIngredient({ ...ingredient, calories: e.value ?? 0 })
            }
            aria-label="Calories"
        />
        </label>
      {isStored ? (
        <Button type="button" icon="pi pi-trash" severity="danger" outlined className="ingredient-action-button" aria-label={`Remove ${ingredient.food.name}`} tooltip="Remove" tooltipOptions={{ position: 'top' }} onClick={onRemove} />
      ) : (
        <Button type="button" icon="pi pi-plus" label="Add" className="ingredient-action-button" aria-label="Add ingredient" disabled={blank || ingredient.quantity <= 0} onClick={handleAdd} />
      )}
    </div>
  )
}



/**
 * Calculate Jaccard similarity between two sets of ingredient names.
 * Returns a value between 0 and 1, where 1 means identical sets.
 * When both sets are empty, returns 0 (no meaningful similarity for comparison).
 */
function calculateJaccardSimilarity(ingredientsA: string[], ingredientsB: string[]): number {
  const normalizedA = ingredientsA.map(name => name.toLowerCase().trim())
  const normalizedB = ingredientsB.map(name => name.toLowerCase().trim())
  
  const setA = new Set(normalizedA)
  const setB = new Set(normalizedB)
  
  // If either set is empty, there's no meaningful similarity for recipe comparison
  if (setA.size === 0 || setB.size === 0) return 0
  
  const intersection = new Set([...setA].filter(x => setB.has(x)))
  const union = new Set([...setA, ...setB])
  
  return intersection.size / union.size
}

/**
 * The blank add row, shown once the foods have loaded. It seeds its draft from the first food at mount,
 * so it must not mount while the store is still empty. Loading and failed fetches get their own states
 * (Skeleton as on the Foods list, message + Retry as in the log dialog) instead of "No foods available".
 */
function AddIngredientRow({ onAdd }: { onAdd: (ingredient: Ingredient) => void }) {
  const { status, retry } = useFoodCatalog()
  if (status === 'loading') {
    return (
      <div className="form-field-full" role="status" aria-label="Loading foods">
        <Skeleton height="2.5rem" borderRadius="8px" />
        {/* The Skeleton tint is faint on the light theme, so the words carry the state (as Pantry's "Loading pantry..."). */}
        <span className="foods-loading-text">Loading foods…</span>
      </div>
    )
  }
  if (status === 'error') {
    return (
      <div className="foods-load-error" role="alert">
        <span>Could not load foods.</span>
        <button type="button" className="foods-load-retry" onClick={retry}>Retry</button>
      </div>
    )
  }
  return <IngredientInput onAdd={onAdd} />
}

function Store() {
  // Which create request is in flight (blocks re-entry before React re-renders, e.g. a double-click).
  const { busy: saving, tryStart, reset: resetSaving } = useSubmitGuard<'save' | 'publish'>()
  const saveToast = useRef<Toast>(null)
  const router = useRouter()
  const recipes = useRecipeStore((state) => state.recipes)
  const addRecipeToStore = useRecipeStore((state) => state.addRecipe)

  const [inputMode, setInputMode] = useState<'guided' | 'markdown' | 'import'>('guided')

  const [recipe, setRecipe] = useState<Partial<Recipe>>({
    name: "",
    meal: undefined,
    description: "",
    ingredients: [],
  })
  
  const ingredientCount = useMemo(() => {
    return recipe.ingredients ? recipe.ingredients.length : 0
  }, [recipe])

  // Find similar recipes based on ingredient overlap using Jaccard similarity
  const similarRecipe = useMemo(() => {
    if (!recipe.ingredients || recipe.ingredients.length === 0) return null
    
    const currentIngredients = recipe.ingredients.map(ing => ing.food.name)
    let bestMatch: { recipe: Recipe; similarity: number } | null = null
    
    for (const existingRecipe of recipes) {
      const existingIngredients = existingRecipe.ingredients.map(ing => ing.food.name)
      const similarity = calculateJaccardSimilarity(currentIngredients, existingIngredients)
      
      // Only suggest if similarity is above 30%
      if (similarity >= 0.3 && (!bestMatch || similarity > bestMatch.similarity)) {
        bestMatch = { recipe: existingRecipe, similarity }
      }
    }
    
    return bestMatch
  }, [recipe.ingredients, recipes])

  const saveBlockers = useMemo(() => getSaveBlockers(recipe), [recipe])
  const canSave = saveBlockers.length === 0

  // Hints stay hidden on a brand-new empty form; they appear once the user has edited a required field.
  const [touched, setTouched] = useState(false)
  const hintId = useId()
  const hintFor = (field: SaveBlockerField) =>
    touched ? saveBlockers.find((b) => b.field === field) : undefined
  const hintIdFor = (field: SaveBlockerField) => (hintFor(field) ? `${hintId}-${field}` : undefined)
  const renderHint = (field: SaveBlockerField) => {
    const blocker = hintFor(field)
    return blocker ? (
      <span id={`${hintId}-${field}`} className="save-hint">{blocker.hint}</span>
    ) : null
  }
  const requiredMark = (
    <>
      <span className="required-mark" aria-hidden="true"> *</span>
      <span className="visually-hidden"> (required)</span>
    </>
  )

    const canPublish = useMemo(() => {
        return !!(canSave && ingredientCount > 0)
    }, [canSave, ingredientCount])


  const [activeTab, setActiveTab] = useState<"details" | "ingredients">("details")
  
  // Stable client-side row keys, parallel to recipe.ingredients (never sent to the API).
  const [ingredientRowIds, setIngredientRowIds] = useState<string[]>([])

  function handleAddIngredient(ingredient: Ingredient) {
    setIngredientRowIds((ids) => [...ids, crypto.randomUUID()])
    setRecipe({
        ...recipe,
        ingredients: [...(recipe.ingredients || []), ingredient],
    })
  }

  function handleUpdateIngredient(index: number, updated: Ingredient) {
    setRecipe((prev) => ({
      ...prev,
      ingredients: (prev.ingredients || []).map((ing, i) => (i === index ? updated : ing)),
    }))
  }

  function handleRemoveIngredient(index: number) {
    if (!recipe.ingredients) return
    const updatedIngredients = [...recipe.ingredients]
    updatedIngredients.splice(index, 1)
    setIngredientRowIds((ids) => ids.filter((_, i) => i !== index))
    setRecipe({
        ...recipe,
        ingredients: updatedIngredients,
    })
  }

  function createRecipe(publish: boolean): CreateRecipeInput {
    return {
      name: recipe.name!.trim(),
      meal: recipe.meal,
      description: recipe.description!,
      ingredients: recipe.ingredients || [],
      serves: recipe.serves ?? null,
      date_added: new Date(),
      date_published: publish ? new Date() : null,
      isPublic: publish,
    }
  }

  // A new failure replaces the previous save-error toast; this Toast only holds save errors, so other toasts are untouched.
  function showSaveFailure(err: unknown) {
    saveToast.current?.clear()
    saveToast.current?.show({ severity: 'error', summary: SAVE_FAILURE_TITLE, detail: recipeSaveFailureMessage(err), life: SAVE_FAILURE_LIFE_MS })
  }

  async function handleSaveRecipe() {
    if (!canSave || !tryStart('save')) return
    try {
      const newRecipe = createRecipe(false)
      const created = await apiCreateRecipe(newRecipe)
      addRecipeToStore(created)
      router.push(toRecipeUrl(created.shortId, created.name))
    } catch (err) {
      console.error('Failed to persist new recipe:', err)
      showSaveFailure(err)
      resetSaving()
    }
    // On success stay busy: the page is navigating away and a second click must not create again.
  }

  async function handlePublishRecipe() {
    if (!canPublish || !tryStart('publish')) return
    try {
      const newRecipe = createRecipe(true)
      const created = await apiCreateRecipe(newRecipe)
      addRecipeToStore(created)
      router.push(toRecipeUrl(created.shortId, created.name))
    } catch (err) {
      console.error('Failed to persist published recipe:', err)
      showSaveFailure(err)
      resetSaving()
    }
  }

  const detailsTabContent = (<form className="store-form">
              <div className="form-grid">
                <label className="form-field">
                  <span className="field-label">Name{requiredMark}</span>
                  <InputText
                    type="text"
                    value={recipe.name}
                    placeholder="e.g. Smoky chipotle chili"
                    required
                    aria-describedby={hintIdFor('name')}
                    onChange={(e) => {
                      setTouched(true)
                      setRecipe({ ...recipe, name: e.target.value })
                    }}
                  />
                  {renderHint('name')}
                  <span className="field-hint">Give your recipe a clear, inviting title.</span>
                </label>

                <div className="form-field">
                  <span className="field-label" id={`${hintId}-meal-label`}>Meal{requiredMark}</span>
                  <div
                    className="radio-group"
                    role="radiogroup"
                    aria-labelledby={`${hintId}-meal-label`}
                    aria-required="true"
                    aria-describedby={hintIdFor('meal')}
                  >
                    {mealOptions.map((option) => (
                      <label
                        key={option}
                        className={`radio-option ${recipe.meal === option ? "is-active" : ""}`}
                      >
                        <RadioButton
                          name="meal"
                          value={option}
                          checked={recipe.meal === option}
                          onChange={(e) => {
                            setTouched(true)
                            setRecipe({ ...recipe, meal: e.value as Recipe["meal"] })
                          }}
                        />
                        <span className="radio-dot" />
                        {option}
                      </label>
                    ))}
                  </div>
                  {renderHint('meal')}
                  <span className="field-hint">Pick where this dish fits best.</span>
                </div>

                <div className="form-field form-field-full">
                  <span className="field-label" id={`${hintId}-description-label`}>Description{requiredMark}</span>
                  {/* Quill does not forward aria props to its editable area, so the group carries the wiring. */}
                  <div role="group" aria-labelledby={`${hintId}-description-label`} aria-describedby={hintIdFor('description')}>
                    <Editor
                      className="recipe-editor"
                      value={recipe.description}
                      onTextChange={(e) => {
                        setTouched(true)
                        setRecipe({ ...recipe, description: e.htmlValue ?? '' })
                      }}
                      placeholder="Describe flavors, prep time, or serving ideas."
                      style={{ height: '160px' }}
                      aria-label="Recipe description"
                    />
                  </div>
                  {renderHint('description')}
                  <span className="field-hint">Keep it short—add detailed steps later.</span>
                </div>

                <label className="form-field">
                  <span className="field-label">Serves</span>
                  <InputNumber
                    className="serves-input"
                    min={1}
                    value={recipe.serves ?? null}
                    onValueChange={(e) => setRecipe({ ...recipe, serves: e.value ?? null })}
                    placeholder="e.g. 4"
                    aria-label="Serves"
                  />
                  <span className="field-hint">How many portions does this recipe make?</span>
                </label>
              </div>

              <div className="form-footer">
                {renderHint('quantities')}
                <div className="footer-actions">
                  <button type="button" className="ghost-button" disabled={!canSave || saving !== null} aria-describedby={hintIdFor('quantities')} aria-busy={saving === 'save'} onClick={handleSaveRecipe}>
                    <span>{saving === 'save' ? 'Saving…' : 'Save Recipe'}</span>
                    <span className="label-sizer" aria-hidden="true">{saving === 'save' ? 'Save Recipe' : 'Saving…'}</span>
                  </button>
                  <button type="button" className="primary-button" disabled={!canPublish || saving !== null} aria-busy={saving === 'publish'} onClick={handlePublishRecipe}>
                    <span>{saving === 'publish' ? 'Publishing…' : 'Publish'}</span>
                    <span className="label-sizer" aria-hidden="true">{saving === 'publish' ? 'Publish' : 'Publishing…'}</span>
                  </button>
                </div>
              </div>
            </form>);

    const ingredientsTabContent = (
    <form className="store-form">
      <div className="form-grid">
        <h3 className="ingredients-heading form-field-full">Ingredients</h3>
        {ingredientCount === 0 && <p className="no-ingredients-text">No ingredients added yet.</p>}
        
        <AddIngredientRow onAdd={handleAddIngredient} />
        {ingredientCount > 0 && recipe.ingredients?.map((ingredient, index) => (
          <IngredientInput storedIngredient={ingredient} key={ingredientRowIds[index] ?? index} onChange={(updated) => handleUpdateIngredient(index, updated)} onRemove={() => handleRemoveIngredient(index)} />
        ))}
        
        {similarRecipe && (
          <div className="similar-recipe-suggestion" role="alert">
            <span className="suggestion-icon">💡</span>
            <span className="suggestion-text">
              Similar recipe found: <Link href={toRecipeUrl(similarRecipe.recipe.shortId, similarRecipe.recipe.name)} className="suggestion-link">{similarRecipe.recipe.name}</Link> ({Math.round(similarRecipe.similarity * 100)}% ingredient match)
            </span>
          </div>
        )}
      </div>
    </form>
  )
  let panelContent: React.ReactNode
  if (inputMode === 'guided') {
    panelContent = activeTab === "details" ? detailsTabContent : ingredientsTabContent
  } else if (inputMode === 'markdown') {
    panelContent = <MarkdownImport />
  } else if (inputMode === 'import') {
    panelContent = <RecipeImporter />
  }
  
  return (
    <div className="recipe-store">
      <Toast ref={saveToast} position="top-right" className="recipe-save-toast" />
      <div className="store-content">
        <header className="store-header">
          <div>
            <p className="store-label">Recipe Builder</p>
            <h2 className="store-name">Add New Recipe</h2>
            <p className="store-helper">
              Capture the basics now; you can return to add ingredients and directions later.
            </p>
          </div>
          <div className="store-meta">
            <Tag rounded value="Draft" />
            <Tag rounded className="tag-ghost" value={`${ingredientCount} ${ingredientCount === 1 ? "ingredient" : "ingredients"}`} />
          </div>
        </header>

        <section className="store-panel">
          <div className="panel-toolbar">
            <div className="toolbar-tabs">
              {inputMode === 'guided' && (
                <>
                  <span className={`tab ${activeTab === "details" ? "is-active" : ""}`} onClick={() => setActiveTab("details")} role="button" aria-label="Details Tab" aria-selected={activeTab === "details"}>Details</span>
                  <span className={`tab ${activeTab === "ingredients" ? "is-active" : ""}`} onClick={() => setActiveTab("ingredients")} role="button" aria-label="Ingredients Tab" aria-selected={activeTab === "ingredients"}>Ingredients</span>
                </>
              )}
            </div>
            <div className="toolbar-mode-toggle">
              <span
                className={`tab ${inputMode === 'guided' ? 'is-active' : ''}`}
                onClick={() => setInputMode('guided')}
                role="button"
                aria-label="Guided mode"
                aria-selected={inputMode === 'guided'}
              >
                Guided
              </span>
              <span
                className={`tab ${inputMode === 'import' ? 'is-active' : ''}`}
                onClick={() => setInputMode('import')}
                role="button"
                aria-label="Import mode"
                aria-selected={inputMode === 'import'}
              >
                Import
              </span>
              <span
                className={`tab ${inputMode === 'markdown' ? 'is-active' : ''}`}
                onClick={() => setInputMode('markdown')}
                role="button"
                aria-label="Advanced mode"
                aria-selected={inputMode === 'markdown'}
              >
                Advanced
              </span>
            </div>
          </div>

          <div className="panel-content">
            { panelContent}
          </div>
        </section>
      </div>
    </div>
  )
}

export default Store
