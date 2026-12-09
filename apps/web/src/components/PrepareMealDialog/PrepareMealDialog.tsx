'use client'

import { useState, useEffect, useCallback } from 'react'
import Modal from '@/components/Modal/Modal'
import PantrySearch from '@/components/PantrySearch/PantrySearch'
import './prepare-meal-dialog.scss'
import { Checkbox } from 'primereact/checkbox'
import type { Recipe } from '@forkful/core/types/Recipe'
import type { IngredientMatch, PantryMatchOption } from '@forkful/core/types/PantryItem'
import { apiFetchIngredientPantryMatches, apiPrepareMeal } from '@forkful/core/lib/api/pantry'
import { apiLinkProductToFood } from '@forkful/core/lib/api/products'
import type { PantryItem, ClearedPantryItem, FillLevelChange } from '@forkful/core/types/PantryItem'
import { fillLevelLabel } from '@forkful/core/utils/fillLevel'

interface Props {
  recipe: Recipe
  visible: boolean
  onHide: () => void
  onCreated: (item: PantryItem & { clearedPantryItems: ClearedPantryItem[]; levelChanges: FillLevelChange[] }) => void
}

type SubstituteState = {
  pantryItemId: number
  itemName: string
  currentSize: { size: number; unit?: string }
  isUnlinkedProduct: boolean
  productSlug?: string
  linkPromptDismissed: boolean
}

type DeductionState = {
  [ingredientFoodId: number]: {
    selectedPantryItemId: number | null
    amount: string
    canAutoConvert: boolean
    substitute: SubstituteState | null
  }
}

const DEFAULT_EXPIRY_DAYS = 4

function defaultExpiryDate(): string {
  const d = new Date()
  d.setDate(d.getDate() + DEFAULT_EXPIRY_DAYS)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export default function PrepareMealDialog({ recipe, visible, onHide, onCreated }: Props) {
  const [step, setStep] = useState<'config' | 'deductions'>('config')
  const [servings, setServings] = useState<string>(String(recipe.serves ?? ''))
  const [expirationDate, setExpirationDate] = useState<string>(defaultExpiryDate())
  const [deductFromPantry, setDeductFromPantry] = useState(true)
  const [matches, setMatches] = useState<IngredientMatch[]>([])
  const [deductions, setDeductions] = useState<DeductionState>({})
  const [pickerOpenForId, setPickerOpenForId] = useState<number | null>(null)
  const [loadingMatches, setLoadingMatches] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const servingsNum = parseInt(servings, 10)
  const servingsValid = !isNaN(servingsNum) && servingsNum >= 1

  useEffect(() => {
    if (visible) {
      setStep('config')
      setServings(String(recipe.serves ?? ''))
      setExpirationDate(defaultExpiryDate())
      setDeductFromPantry(true)
      setMatches([])
      setDeductions({})
      setPickerOpenForId(null)
      setError(null)
    }
  }, [visible, recipe.serves])

  const loadMatches = useCallback(async () => {
    setLoadingMatches(true)
    setError(null)
    try {
      const result = await apiFetchIngredientPantryMatches(recipe.shortId)
      setMatches(result)
      const initial: DeductionState = {}
      for (const ing of result) {
        const first = ing.pantryMatches[0] ?? null
        initial[ing.ingredientFoodId] = {
          selectedPantryItemId: first?.pantryItemId ?? null,
          amount: first?.canAutoConvert && first.suggestedDeductAmount != null
            ? String(first.suggestedDeductAmount.toFixed(2))
            : '',
          canAutoConvert: first?.canAutoConvert ?? false,
          substitute: null,
        }
      }
      setDeductions(initial)
    } catch {
      setError('Failed to load pantry matches. You can still proceed without deduction.')
    } finally {
      setLoadingMatches(false)
    }
  }, [recipe.shortId])

  async function handleNext() {
    if (!servingsValid) return
    if (!deductFromPantry) {
      await submit([])
      return
    }
    await loadMatches()
    setStep('deductions')
  }

  function handleSelectPantryItem(ingredientFoodId: number, option: PantryMatchOption) {
    setDeductions(prev => ({
      ...prev,
      [ingredientFoodId]: {
        selectedPantryItemId: option.pantryItemId,
        amount: option.canAutoConvert && option.suggestedDeductAmount != null
          ? String(option.suggestedDeductAmount.toFixed(2))
          : '',
        canAutoConvert: option.canAutoConvert,
        substitute: null,
      },
    }))
  }

  function handleSubstituteSelected(item: PantryItem, ingredientFoodId: number) {
    const isUnlinkedProduct = item.sourceType === 'product' && !item.product?.parentFoodId
    const itemName = item.sourceType === 'food'
      ? (item.food?.name ?? 'Pantry item')
      : item.sourceType === 'product'
        ? (item.product?.name ?? 'Pantry item')
        : (item.recipeNameSnapshot ?? 'Prepared meal')

    setDeductions(prev => ({
      ...prev,
      [ingredientFoodId]: {
        ...prev[ingredientFoodId],
        substitute: {
          pantryItemId: item.id,
          itemName,
          currentSize: item.currentSize,
          isUnlinkedProduct,
          productSlug: item.product?.slug,
          linkPromptDismissed: false,
        },
        amount: '',
      },
    }))
    setPickerOpenForId(null)
  }

  function clearSubstitute(ingredientFoodId: number) {
    setDeductions(prev => ({
      ...prev,
      [ingredientFoodId]: { ...prev[ingredientFoodId], substitute: null, amount: '' },
    }))
  }

  async function handleLinkAndUse(ingredientFoodId: number) {
    const sub = deductions[ingredientFoodId]?.substitute
    if (!sub?.productSlug) return
    try {
      await apiLinkProductToFood(sub.productSlug, ingredientFoodId)
      // Refresh matches so the newly-linked product appears as a confirmed match
      const updated = await apiFetchIngredientPantryMatches(recipe.shortId)
      setMatches(updated)
      const updatedIng = updated.find(m => m.ingredientFoodId === ingredientFoodId)
      const linkedMatch = updatedIng?.pantryMatches.find(m => m.pantryItemId === sub.pantryItemId)
      if (linkedMatch) {
        setDeductions(prev => ({
          ...prev,
          [ingredientFoodId]: {
            selectedPantryItemId: linkedMatch.pantryItemId,
            amount: linkedMatch.canAutoConvert && linkedMatch.suggestedDeductAmount != null
              ? String(linkedMatch.suggestedDeductAmount.toFixed(2))
              : '',
            canAutoConvert: linkedMatch.canAutoConvert,
            substitute: null,
          },
        }))
      }
    } catch {
      setError('Failed to link product. You can still use it as a substitute.')
      setDeductions(prev => ({
        ...prev,
        [ingredientFoodId]: {
          ...prev[ingredientFoodId],
          substitute: prev[ingredientFoodId].substitute
            ? { ...prev[ingredientFoodId].substitute!, linkPromptDismissed: true }
            : null,
        },
      }))
    }
  }

  function dismissLinkPrompt(ingredientFoodId: number) {
    setDeductions(prev => ({
      ...prev,
      [ingredientFoodId]: {
        ...prev[ingredientFoodId],
        substitute: prev[ingredientFoodId].substitute
          ? { ...prev[ingredientFoodId].substitute!, linkPromptDismissed: true }
          : null,
      },
    }))
  }

  async function submit(deductionList: { pantryItemId: number; amount: number }[], levelOnlyPantryItemIds: number[] = []) {
    setSubmitting(true)
    setError(null)
    try {
      const item = await apiPrepareMeal({
        recipeShortId: recipe.shortId,
        servings: servingsNum,
        expirationDate: expirationDate || null,
        skipDeduction: !deductFromPantry,
        deductions: deductionList,
        levelOnlyPantryItemIds,
      })
      onCreated(item)
      onHide()
    } catch {
      setError('Failed to save prepared meal. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleConfirmDeductions() {
    const deductionList = Object.entries(deductions)
      .map(([, state]) => {
        // Substitute takes priority over a matched selection
        if (state.substitute && state.substitute.linkPromptDismissed) {
          const amount = parseFloat(state.amount)
          if (isNaN(amount) || amount <= 0) return null
          return { pantryItemId: state.substitute.pantryItemId, amount }
        }
        if (!state.selectedPantryItemId) return null
        const amount = parseFloat(state.amount)
        if (isNaN(amount) || amount <= 0) return null
        return { pantryItemId: state.selectedPantryItemId, amount }
      })
      .filter((d): d is { pantryItemId: number; amount: number } => d !== null)

    await submit(deductionList, levelOnlyIds())
  }

  // A Fill Level item whose unit doesn't convert to the recipe line's is re-levelled in the Level Check, not measured here (#611).
  function isLevelOnly(opt: PantryMatchOption | undefined): boolean {
    return !!opt?.fillLevel && !opt.canAutoConvert
  }

  function levelOnlyIds(): number[] {
    return matches.flatMap(ing => {
      const state = deductions[ing.ingredientFoodId]
      if (state?.substitute) return []
      const selected = ing.pantryMatches.find(o => o.pantryItemId === state?.selectedPantryItemId)
      return selected && isLevelOnly(selected) ? [selected.pantryItemId] : []
    })
  }

  const hasAnyMatches = matches.some(m => m.pantryMatches.length > 0)

  const footer = step === 'config' ? (
    <div className="dialog-footer">
      <button type="button" className="ghost-button" onClick={onHide}>Cancel</button>
      <button
        type="button"
        className="primary-button"
        onClick={handleNext}
        disabled={!servingsValid || submitting || loadingMatches}
      >
        {loadingMatches ? 'Checking…' : deductFromPantry ? 'Next' : 'Save to Pantry'}
      </button>
    </div>
  ) : (
    <div className="dialog-footer">
      <button type="button" className="ghost-button" onClick={() => setStep('config')}>Back</button>
      <button
        type="button"
        className="primary-button"
        onClick={handleConfirmDeductions}
        disabled={submitting || loadingMatches}
      >
        {submitting ? 'Saving…' : 'Save to Pantry'}
      </button>
    </div>
  )

  return (
    <Modal
      header={`Prepare: ${recipe.name}`}
      visible={visible}
      onHide={onHide}
      footer={footer}
      className="prepare-meal-dialog"
      style={{ width: '520px' }}
    >
      {step === 'config' && (
        <div className="prepare-config">
          <div className="prepare-field">
            <label className="prepare-label" htmlFor="prepare-servings">
              Servings
              {!recipe.serves && <span className="prepare-required"> (required)</span>}
            </label>
            <input
              id="prepare-servings"
              type="number"
              className="prepare-input"
              min={1}
              value={servings}
              onChange={e => setServings(e.target.value)}
              placeholder={recipe.serves ? String(recipe.serves) : 'Enter serving count'}
            />
            {!servingsValid && servings !== '' && (
              <span className="prepare-field-error">Must be at least 1</span>
            )}
          </div>

          <div className="prepare-field">
            <label className="prepare-label" htmlFor="prepare-expiry">
              Use by date <span className="prepare-optional">(optional)</span>
            </label>
            <input
              id="prepare-expiry"
              type="date"
              className="prepare-input"
              value={expirationDate}
              onChange={e => setExpirationDate(e.target.value)}
            />
          </div>

          <div className="prepare-field prepare-field-checkbox">
            <Checkbox
              inputId="prepare-deduct"
              checked={deductFromPantry}
              onChange={e => setDeductFromPantry(!!e.checked)}
            />
            <label htmlFor="prepare-deduct" className="prepare-checkbox-label">
              Deduct ingredients from pantry
            </label>
          </div>
        </div>
      )}

      {step === 'deductions' && (
        <div className="prepare-deductions">
          {loadingMatches && <p className="prepare-loading">Checking your pantry…</p>}

          {!loadingMatches && !hasAnyMatches && (
            <div className="prepare-no-matches">
              <p>None of this recipe&apos;s ingredients were found in your pantry.</p>
              <p className="prepare-hint">The meal will still be saved — no deductions will be made.</p>
            </div>
          )}

          {!loadingMatches && matches.map(ing => {
            const state = deductions[ing.ingredientFoodId]
            const sub = state?.substitute
            const showLinkPrompt = sub?.isUnlinkedProduct && !sub.linkPromptDismissed
            const showSubstituteRow = sub && (!sub.isUnlinkedProduct || sub.linkPromptDismissed)
            const matchedIds = ing.pantryMatches.map(m => m.pantryItemId)

            return (
              <div key={ing.ingredientFoodId} className="deduction-row">
                <div className="deduction-ingredient">
                  <span className="deduction-food-name">{ing.ingredientFoodName}</span>
                  <span className="deduction-recipe-qty">
                    Recipe needs: {ing.ingredientQuantity} {ing.ingredientUnit}
                  </span>
                </div>

                {ing.pantryMatches.length === 0 && !sub && (
                  <p className="deduction-no-stock">Not in pantry — no deduction</p>
                )}

                {ing.pantryMatches.length > 0 && !sub && (
                  <div className="deduction-options">
                    {ing.pantryMatches.map(opt => {
                      const isSelected = state?.selectedPantryItemId === opt.pantryItemId
                      return (
                        <label
                          key={opt.pantryItemId}
                          className={`deduction-option${isSelected ? ' is-selected' : ''}`}
                        >
                          <input
                            type="radio"
                            name={`deduct-${ing.ingredientFoodId}`}
                            checked={isSelected}
                            onChange={() => handleSelectPantryItem(ing.ingredientFoodId, opt)}
                          />
                          <div className="deduction-option-body">
                            <span className="deduction-option-name">
                              {opt.itemName}
                              {opt.isExpiringSoon && (
                                <span className="deduction-expiry-badge">Expiring soon</span>
                              )}
                            </span>
                            <span className="deduction-option-stock">
                              {opt.fillLevel ? fillLevelLabel(opt.fillLevel) : `${opt.currentSize.size.toFixed(2)} ${opt.currentSize.unit} available`}
                            </span>
                          </div>
                        </label>
                      )
                    })}

                    {(() => {
                      if (!state?.selectedPantryItemId) return null
                      const selected = ing.pantryMatches.find(o => o.pantryItemId === state.selectedPantryItemId)
                      if (!selected) return null
                      if (isLevelOnly(selected)) {
                        return (
                          <p className="deduction-hint">
                            {`Recipe needs ${ing.ingredientQuantity} ${ing.ingredientUnit} \u2014 we'll ask you to set its level next`}
                          </p>
                        )
                      }
                      return (
                        <div className="deduction-amount">
                          <label className="deduction-amount-label">
                            Amount to deduct ({selected.currentSize.unit})
                          </label>
                          {!state.canAutoConvert && (
                            <p className="deduction-hint">
                              Recipe needs {ing.ingredientQuantity} {ing.ingredientUnit} — enter equivalent in {selected.currentSize.unit}
                            </p>
                          )}
                          <input
                            type="number"
                            className="prepare-input"
                            min={0}
                            step="0.01"
                            value={state.amount}
                            onChange={e => setDeductions(prev => ({
                              ...prev,
                              [ing.ingredientFoodId]: { ...prev[ing.ingredientFoodId], amount: e.target.value },
                            }))}
                          />
                        </div>
                      )
                    })()}
                  </div>
                )}

                {/* Link prompt — unlinked product selected, awaiting Link/Use-once decision */}
                {showLinkPrompt && sub && (
                  <div className="deduction-substitute deduction-substitute--prompt">
                    <p className="deduction-substitute-prompt-text">
                      Link <strong>{sub.itemName}</strong> to {ing.ingredientFoodName} permanently?
                    </p>
                    <div className="deduction-substitute-prompt-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => handleLinkAndUse(ing.ingredientFoodId)}
                      >
                        Link &amp; use
                      </button>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => dismissLinkPrompt(ing.ingredientFoodId)}
                      >
                        Use once
                      </button>
                    </div>
                  </div>
                )}

                {/* Confirmed substitute row */}
                {showSubstituteRow && sub && (
                  <div className="deduction-substitute">
                    <div className="deduction-substitute-header">
                      <span className="deduction-substitute-label">Substituting with:</span>
                      <span className="deduction-substitute-name">{sub.itemName}</span>
                      <button
                        type="button"
                        className="deduction-substitute-remove"
                        onClick={() => clearSubstitute(ing.ingredientFoodId)}
                        aria-label="Remove substitution"
                      >
                        ×
                      </button>
                    </div>
                    <div className="deduction-amount">
                      <label className="deduction-amount-label">
                        Amount to deduct ({sub.currentSize.unit ?? ''})
                      </label>
                      <p className="deduction-hint">
                        Recipe needs {ing.ingredientQuantity} {ing.ingredientUnit} — enter equivalent in {sub.currentSize.unit ?? 'your unit'}
                      </p>
                      <input
                        type="number"
                        className="prepare-input"
                        min={0}
                        step="0.01"
                        value={state?.amount ?? ''}
                        onChange={e => setDeductions(prev => ({
                          ...prev,
                          [ing.ingredientFoodId]: { ...prev[ing.ingredientFoodId], amount: e.target.value },
                        }))}
                      />
                    </div>
                  </div>
                )}

                {/* Substitute picker trigger */}
                {!sub && (
                  <div className="deduction-substitute-trigger">
                    {pickerOpenForId === ing.ingredientFoodId ? (
                      <div className="deduction-substitute-picker">
                        <PantrySearch
                          excludeIds={matchedIds}
                          onSelect={item => handleSubstituteSelected(item, ing.ingredientFoodId)}
                          placeholder="Search your pantry products…"
                        />
                        <button
                          type="button"
                          className="deduction-link-toggle"
                          onClick={() => setPickerOpenForId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="deduction-link-toggle"
                        onClick={() => setPickerOpenForId(ing.ingredientFoodId)}
                      >
                        Use a substitute
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })}

          {error && <p className="prepare-error">{error}</p>}
        </div>
      )}
    </Modal>
  )
}
