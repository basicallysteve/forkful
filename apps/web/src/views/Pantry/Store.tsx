'use client'

import { useState, useEffect, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { usePantryStore } from '@forkful/core/stores/pantry'
import { useFoodStore } from '@forkful/core/stores/food'
import { apiFetchFoods } from '@forkful/core/lib/api/foods'
import { apiCreatePantryItem, apiUpdatePantryItemWithCleared } from '@forkful/core/lib/api/pantry'
import type { FillLevel, PantryItem } from '@forkful/core/types/PantryItem'
import type { Food } from '@forkful/core/types/Food'
import type { Product } from '@forkful/core/types/Product'
import FoodSearch from '@/components/FoodSearch/FoodSearch'
import ProductSearch from '@/components/ProductSearch/ProductSearch'
import { estimateForLevel, suggestLevelForSizes } from '@forkful/core/utils/fillLevel'
import { getTodayDateString, formatUtcDateForInput } from '@forkful/core/utils/dateHelpers'
import { canConvert, getAllowedUnits, MASS_UNITS, VOLUME_UNITS, CUSTOM_UNITS } from '@forkful/core/utils/unitConversion'
import QuantityInput from '@/components/QuantityInput/QuantityInput'
import FillLevelPicker from '@/components/FillLevelPicker/FillLevelPicker'
import { Dropdown } from 'primereact/dropdown'
import { SelectButton } from 'primereact/selectbutton'

interface PantryStoreProps {
  existingItem?: PantryItem
}

type SourceMode = 'food' | 'product'
type TrackBy = 'exact' | 'level'
// Empty uses an existing item up, so it is only offered when editing (a new item is never added Empty).
type FormLevel = FillLevel | 'empty'

// Clicking a size heading focuses that box's amount input, as the old <label htmlFor> did.
function focusSizeInput(event: React.MouseEvent<HTMLElement>) {
  event.currentTarget.closest('.form-section')?.querySelector('input')?.focus()
}

export default function PantryStore({ existingItem }: PantryStoreProps) {
  const router = useRouter()
  const foods = useFoodStore((state) => state.foods)
  const setFoods = useFoodStore((state) => state.setFoods)
  const addItem = usePantryStore((state) => state.addItem)
  const updateItem = usePantryStore((state) => state.updateItem)
  const deleteItem = usePantryStore((state) => state.deleteItem)
  const setUsedUpNotice = usePantryStore((state) => state.setUsedUpNotice)
  const calculateItemStatus = usePantryStore((state) => state.calculateItemStatus)

  // Determine initial source mode from existing item
  const initialSourceMode: SourceMode = existingItem?.sourceType === 'product' ? 'product' : 'food'

  const [sourceMode, setSourceMode] = useState<SourceMode>(initialSourceMode)
  const [selectedFood, setSelectedFood] = useState<Food | null>(existingItem?.food ?? null)
  const [foodName, setFoodName] = useState<string>(existingItem?.food?.name || '')
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(existingItem?.product ?? null)
  const [productSearchValue, setProductSearchValue] = useState<string>(existingItem?.product?.name || '')
  const [originalSize, setOriginalSize] = useState<number | null>(existingItem?.originalSize.size || 1)
  const [originalUnit, setOriginalUnit] = useState<string>(existingItem?.originalSize.unit || 'oz')
  const [currentSize, setCurrentSize] = useState<number | null>(existingItem?.currentSize.size ?? existingItem?.originalSize.size ?? 1)
  const [currentUnit, setCurrentUnit] = useState<string>(existingItem?.currentSize.unit || existingItem?.originalSize.unit || 'oz')
  const [expirationDate, setExpirationDate] = useState<string>(
    existingItem?.expirationDate
      ? formatUtcDateForInput(existingItem.expirationDate)
      : ''
  )
  const isPreparedMeal = existingItem?.sourceType === 'recipe'
  const [trackBy, setTrackBy] = useState<TrackBy>(existingItem?.fillLevel ? 'level' : 'exact')
  const [level, setLevel] = useState<FormLevel>(existingItem?.fillLevel ?? 'full')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const isEditing = !!existingItem

  useEffect(() => {
    apiFetchFoods().then(setFoods)
  }, [setFoods])

  // Measurements come from the selected food or product.
  // When density is set, cross-category standard units are appended at runtime.
  const unitOptions = useMemo(() => {
    const source = sourceMode === 'food' ? selectedFood : selectedProduct
    if (!source) {
      return [...MASS_UNITS, ...VOLUME_UNITS, ...CUSTOM_UNITS].map((u) => ({ label: u, value: u }))
    }
    const stored = source.measurements.map(m => m.unit)
    const crossCategory = getAllowedUnits(source.servingUnit, source.density)
      .filter(u => !stored.includes(u))
    const all = [...stored, ...crossCategory]
    return all.map(u => ({ label: u, value: u }))
  }, [selectedFood, selectedProduct, sourceMode])

  function handleFoodSelected(food: Food) {
    setSelectedFood(food)
    setFoodName(food.name)
    if (food.servingUnit) {
      setOriginalUnit(food.servingUnit)
      setCurrentUnit(food.servingUnit)
    }
  }

  function handleProductInputChange(text: string) {
    setProductSearchValue(text)
    // Editing or clearing the text invalidates the selected product, so Add stays disabled until one is re-selected.
    if (selectedProduct && text !== selectedProduct.name) setSelectedProduct(null)
  }

  function handleProductSelected(product: Product) {
    setSelectedProduct(product)
    setProductSearchValue(product.name)
    // Default units to product's serving unit
    if (product.servingUnit) {
      setOriginalUnit(product.servingUnit)
      setCurrentUnit(product.servingUnit)
    }
  }

  const sizeChanged = !existingItem
    || currentSize !== existingItem.currentSize.size
    || currentUnit !== existingItem.currentSize.unit

  const originalChanged = !!existingItem
    && (originalSize !== existingItem.originalSize.size || originalUnit !== existingItem.originalSize.unit)

  // What an edit sends about tracking. Fill level -> Exact needs an amount; Exact -> Fill level keeps a valid
  // typed amount. A Fill level item only gets a level when it changed (a level resets the estimate), and then
  // its unit is the original's so the reset amount is in that unit.
  function trackingUpdate(item: PantryItem) {
    if (trackBy === 'exact') {
      return item.fillLevel ? { fillLevel: null, currentSizeAmount: currentSize!, currentSizeUnit: currentUnit } : null
    }
    if (!item.fillLevel) {
      // Keep the typed amount only when it passes the Exact checks; otherwise the level sets it from the original.
      return hasValidCurrentSize && sizeValid
        ? { fillLevel: level, currentSizeAmount: currentSize!, currentSizeUnit: currentUnit }
        : { fillLevel: level, currentSizeUnit: originalUnit }
    }
    if (level === item.fillLevel && !originalChanged) return {}
    return { fillLevel: level, currentSizeUnit: originalUnit }
  }

  // Exact -> Fill level suggests the level from the share left (same rule as the list's "Track by fill level").
  // Fill level -> Exact prefills the amount with the estimate, unless the item's own amount still applies.
  function handleTrackBy(next: TrackBy | null) {
    if (!next || next === trackBy) return
    if (next === 'level') {
      const suggested = originalSize
        ? suggestLevelForSizes({ size: currentSize ?? 0, unit: currentUnit }, { size: originalSize, unit: originalUnit })
        : 'full'
      setLevel(suggested === 'empty' ? 'almost_empty' : suggested)
    } else if (!(existingItem?.fillLevel === level && !originalChanged)) {
      setCurrentSize(level === 'empty' ? 0 : estimateForLevel(originalSize ?? 0, level))
      setCurrentUnit(originalUnit)
    }
    setTrackBy(next)
  }

  async function handleSave() {
    const hasFood = sourceMode === 'food' && selectedFood
    const hasProduct = sourceMode === 'product' && selectedProduct
    if (!hasFood && !hasProduct) return

    setSaving(true)
    setSaveError(null)
    try {
      if (isEditing) {
        const tracking = isPreparedMeal ? null : trackingUpdate(existingItem)
        const { item: updated, clearedPantryItems } = await apiUpdatePantryItemWithCleared(existingItem.id, {
          originalSizeAmount: originalSize!,
          originalSizeUnit: originalUnit,
          // Only a size the user changed is written, so saving another field of an item at 0 leaves it listed (#555).
          ...(tracking ?? (sizeChanged ? { currentSizeAmount: currentSize!, currentSizeUnit: currentUnit } : {})),
          expirationDate: expirationDate || null,
        })
        // Size 0 means used up: the server removed it, so drop it here and let the Pantry page offer Undo.
        if (clearedPantryItems.length > 0) {
          deleteItem(existingItem.id)
          setUsedUpNotice(clearedPantryItems)
        } else if (updated) updateItem(updated)
      } else {
        const created = await apiCreatePantryItem({
          sourceType: sourceMode,
          foodId: sourceMode === 'food' ? selectedFood!.id : undefined,
          productId: sourceMode === 'product' ? selectedProduct!.id : undefined,
          originalSizeAmount: originalSize!,
          originalSizeUnit: originalUnit,
          ...(trackBy === 'level' && level !== 'empty'
            ? { fillLevel: level, currentSizeAmount: estimateForLevel(originalSize!, level), currentSizeUnit: originalUnit }
            : { currentSizeAmount: currentSize!, currentSizeUnit: currentUnit }),
          expirationDate: expirationDate || null,
        })
        addItem(created)
      }
      router.push('/pantry')
    } catch {
      setSaveError('Failed to save pantry item. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  function handleCancel() {
    router.push('/pantry')
  }

  function syncSizes(value: number | null) {
    const currentSizeEqualsOriginal = currentSize === originalSize && currentUnit === originalUnit

    setOriginalSize(value)
    if (currentSizeEqualsOriginal) {
      setCurrentSize(value)
    }
  }

  function syncUnits(unit: string) {
    const currentSizeEqualsOriginal = currentSize === originalSize && currentUnit === originalUnit
    setOriginalUnit(unit)
    if (currentSizeEqualsOriginal) {
      setCurrentUnit(unit)
    }
  }

  const hasValidSelection = sourceMode === 'food' ? !!selectedFood : !!selectedProduct
  const hasValidOriginalSize = originalSize !== null && originalSize > 0
  const hasValidCurrentSize = currentSize !== null && currentSize >= 0
  const activeDensity = (sourceMode === 'food' ? selectedFood : selectedProduct)?.density
  const sizeValid = canConvert(currentUnit, originalUnit, activeDensity) ? currentSize !== null && originalSize !== null && currentSize <= originalSize : true
  const byLevel = trackBy === 'level'
  const isSaveDisabled = saving || !hasValidSelection || !hasValidOriginalSize || (!byLevel && (!hasValidCurrentSize || !sizeValid))

  return (
    <div className="pantry-store-page">
      <div className="pantry-content">
        <h1>{isEditing ? 'Edit Pantry Item' : 'Add Pantry Item'}</h1>

        <div className="form-container">
          {/* Source mode toggle (only shown when creating) */}
          {!isEditing && (
            <div className="form-section">
              <label>Item type</label>
              <SelectButton
                value={sourceMode}
                onChange={(e) => {
                  const next = e.value as SourceMode
                  if (!next) return
                  setSourceMode(next)
                  if (next === 'food') { setSelectedProduct(null); setProductSearchValue('') }
                  if (next === 'product') { setFoodName('') }
                }}
                options={[
                  { label: 'Generic food', value: 'food' },
                  { label: 'Specific product', value: 'product' },
                ]}
                optionLabel="label"
                optionValue="value"
              />
              <small>
                {sourceMode === 'food'
                  ? 'Track a generic item like "Banana" or "Chicken Breast"'
                  : 'Track a branded product — search by name or scan a barcode'}
              </small>
            </div>
          )}

          <div className="form-section">
            <label htmlFor="food-select">
              {sourceMode === 'food' ? 'Food Item' : 'Product'} <span className="required">*</span>
            </label>
            {sourceMode === 'food' ? (
              <FoodSearch
                value={foodName}
                localFoods={foods}
                onChange={handleFoodSelected}
                placeholder="Select a food item"
                inputAriaLabel="Food item"
              />
            ) : (
              <ProductSearch
                value={productSearchValue}
                onChange={handleProductSelected}
                onInputChange={handleProductInputChange}
                placeholder="Search or scan a product"
                inputAriaLabel="Product"
              />
            )}
          </div>

          {!isPreparedMeal && (
            <div className="form-section" role="group" aria-labelledby="track-by-heading">
              <span className="field-heading" id="track-by-heading">Track by</span>
              <SelectButton
                value={trackBy}
                onChange={(e) => handleTrackBy(e.value as TrackBy | null)}
                options={[
                  { label: 'Exact', value: 'exact' },
                  { label: 'Fill level', value: 'level' },
                ]}
                optionLabel="label"
                optionValue="value"
                allowEmpty={false}
              />
            </div>
          )}

          <div className="form-section" role="group" aria-labelledby="original-size-heading">
            <span className="field-heading">
              <span id="original-size-heading" onClick={focusSizeInput}>Original Size</span>{' '}
              <span className="required" aria-hidden="true">*</span>
            </span>
            <div className="size-input-group">
              <label className="size-number">
                <QuantityInput ariaLabel="Original Size *" value={originalSize} unit={originalUnit} onChange={syncSizes} />
              </label>
              <Dropdown
                inputId="original-unit"
                value={originalUnit}
                onChange={(e) => syncUnits(e.value)}
                className="size-unit"
                ariaLabel="Original size unit"
                options={unitOptions}
              />
            </div>
            <small>Original size of each item (e.g., 16 oz box)</small>
          </div>

          {byLevel && (
            <div className="form-section" role="group" aria-labelledby="level-heading">
              <span className="field-heading" id="level-heading">Level</span>
              <FillLevelPicker label="Level" value={level} onChange={(l) => setLevel(l as FormLevel)} includeEmpty={isEditing} />
              {level === 'empty' && <small>Empty uses the item up and removes it. You can undo it.</small>}
              {!hasValidOriginalSize && <small className="form-error" role="alert">Enter the original size to track by fill level.</small>}
            </div>
          )}

          {!byLevel && (
          <div className="form-section" role="group" aria-labelledby="current-size-heading">
            <span className="field-heading">
              <span id="current-size-heading" onClick={focusSizeInput}>Current Size</span>{' '}
              <span className="required" aria-hidden="true">*</span>
            </span>
            <div className="size-input-group">
              <label className="size-number">
                <QuantityInput ariaLabel="Current Size *" value={currentSize} unit={currentUnit} onChange={setCurrentSize} allowZero />
              </label>
              <Dropdown
                inputId="current-unit"
                value={currentUnit}
                onChange={(e) => setCurrentUnit(e.value)}
                className="size-unit"
                ariaLabel="Current size unit"
                options={unitOptions}
              />
            </div>
            <small>Remaining size of each item (e.g., 8 oz left)</small>
          </div>
          )}

          <div className="form-section">
            <label htmlFor="expiration-date">
              Expiration Date
            </label>
            <input
              id="expiration-date"
              type="date"
              value={expirationDate}
              onChange={(e) => setExpirationDate(e.target.value)}
              min={getTodayDateString()}
            />
            {expirationDate && (
              <div className="date-preview">
                Status: <strong>{calculateItemStatus(new Date(expirationDate))}</strong>
              </div>
            )}
            <small>Optional - leave blank if no expiration date</small>
          </div>

          {saveError && <p className="form-error">{saveError}</p>}

          <div className="form-actions">
            <button
              onClick={handleSave}
              disabled={isSaveDisabled}
              className="btn btn-primary"
            >
              {saving ? 'Saving...' : isEditing ? 'Update Item' : 'Add Item'}
            </button>
            <button onClick={handleCancel} className="btn btn-secondary">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
