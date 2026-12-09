'use client'

import { useState, useMemo, useEffect, useRef } from 'react'
import Link from 'next/link'
import { Tag } from 'primereact/tag'
import { Toast } from 'primereact/toast'
import { Card } from 'primereact/card'
import { Skeleton } from 'primereact/skeleton'
import { useFoodStore } from '@forkful/core/stores/food'
import { useRecipeStore } from '@forkful/core/stores/recipes'
import { apiDeleteFood, apiFetchFoods } from '@forkful/core/lib/api/foods'
import { errorMessageFor } from '@forkful/core/lib/api/errors'
import { DELETE_FAILURE_LIFE_MS, DELETE_FAILURE_TITLE } from './deleteFailure'
import type { Food } from '@forkful/core/types/Food'
import { toSlug } from '@forkful/core/utils/slug'
import { InputText } from 'primereact/inputtext'
import { Dropdown } from 'primereact/dropdown'
import { Checkbox } from 'primereact/checkbox'
import OpenFoodFactsImport from '@/components/OpenFoodFactsImport/OpenFoodFactsImport'
import StatusDot from '@/components/StatusLegend/StatusDot'
import StatusLegend from '@/components/StatusLegend/StatusLegend'

type SortOption = 'name' | 'calories' | 'protein'
type SortDirection = 'asc' | 'desc'

export default function Foods() {
  const foods = useFoodStore((state) => state.foods)
  const setFoods = useFoodStore((state) => state.setFoods)
  const addFood = useFoodStore((state) => state.addFood)
  const deleteFood = useFoodStore((state) => state.deleteFood)
  const isFoodUsedInRecipe = useFoodStore((state) => state.isFoodUsedInRecipe)
  const recipes = useRecipeStore((state) => state.recipes)
  // true when store is pre-populated (e.g. back-navigation) — skips redundant fetch
  const [hasFetched, setHasFetched] = useState(foods.length > 0)
  const [showSkeleton, setShowSkeleton] = useState(false)
  const [selectedFoods, setSelectedFoods] = useState<Set<number>>(new Set())
  const [sortBy, setSortBy] = useState<SortOption>('name')
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const deleteToast = useRef<Toast>(null)
  const [showImportDialog, setShowImportDialog] = useState(false)

  useEffect(() => {
    if (hasFetched) return
    let cancelled = false
    const timer = setTimeout(() => {
      if (!cancelled) setShowSkeleton(true)
    }, 150)

    apiFetchFoods()
      .then((data) => {
        if (!cancelled) {
          setFoods(data)
          setHasFetched(true)
          setShowSkeleton(false)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setShowSkeleton(false)
          setHasFetched(true)
        }
      })
      .finally(() => clearTimeout(timer))

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [hasFetched, setFoods, setHasFetched, setShowSkeleton])

  const filteredAndSortedFoods = useMemo(() => {
    let filtered = foods
    if (searchTerm) {
      filtered = filtered.filter(
        (food) =>
          food.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
          food.measurements?.some((m) => m.unit.toLowerCase().includes(searchTerm.toLowerCase()))
      )
    }

    return filtered.sort((a, b) => {
      let comparison = 0
      switch (sortBy) {
        case 'name':
          comparison = a.name.localeCompare(b.name)
          break
        case 'calories':
          comparison = (a.calories ?? 0) - (b.calories ?? 0)
          break
        case 'protein':
          comparison = (a.protein || 0) - (b.protein || 0)
          break
      }
      return sortDirection === 'asc' ? comparison : -comparison
    })
  }, [foods, sortBy, sortDirection, searchTerm])

  function handleSelectFood(foodId: number) {
    const newSelected = new Set(selectedFoods)
    if (newSelected.has(foodId)) {
      newSelected.delete(foodId)
    } else {
      newSelected.add(foodId)
    }
    setSelectedFoods(newSelected)
    setDeleteError(null)
  }

  function handleSelectAll() {
    if (selectedFoods.size === filteredAndSortedFoods.length) {
      setSelectedFoods(new Set())
    } else {
      setSelectedFoods(new Set(filteredAndSortedFoods.map((f) => f.id)))
    }
    setDeleteError(null)
  }

  async function handleDeleteSelected() {
    if (selectedFoods.size === 0) return
    setDeleteError(null)

    const foodsInUse: string[] = []
    const foodsToDelete: Food[] = []

    selectedFoods.forEach((id) => {
      const food = foods.find((f) => f.id === id)
      if (food && isFoodUsedInRecipe(id, recipes)) {
        foodsInUse.push(food.name)
      } else if (food) {
        foodsToDelete.push(food)
      }
    })

    try {
      await Promise.all(foodsToDelete.map(food => apiDeleteFood(toSlug(food.name))))
    } catch (err) {
      // Nothing was deleted server-side; keep the foods and the selection.
      deleteToast.current?.clear()
      deleteToast.current?.show({
        severity: 'error',
        summary: DELETE_FAILURE_TITLE,
        detail: errorMessageFor(err, foodsToDelete.length > 1 ? 'delete these foods' : 'delete this food'),
        life: DELETE_FAILURE_LIFE_MS,
      })
      return
    }
    foodsToDelete.forEach(food => deleteFood(food.id))

    if (foodsInUse.length > 0) {
      setDeleteError(
        `Cannot delete "${foodsInUse.join('", "')}" because ${
          foodsInUse.length === 1 ? "it's" : "they're"
        } used in recipes.`
      )
    }

    const newSelected = new Set(selectedFoods)
    foodsToDelete.forEach((food) => newSelected.delete(food.id))
    setSelectedFoods(newSelected)
  }

  function formatMacros(food: Food): string {
    const parts: string[] = []
    if (food.protein) parts.push(`P: ${food.protein}g`)
    if (food.carbs) parts.push(`C: ${food.carbs}g`)
    if (food.fat) parts.push(`F: ${food.fat}g`)
    return parts.length > 0 ? parts.join(' | ') : '-'
  }

  if (!hasFetched) {
    if (!showSkeleton) return null
    return (
      <div className="foods-list">
        <div className="foods-content">
          <header className="foods-header">
            <div>
              <Skeleton width="4rem" height="1rem" className="mb-2" />
              <Skeleton width="6rem" height="1.5rem" />
            </div>
          </header>
          <section className="foods-panel">
            <div className="panel-content">
              <div className="food-cards">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} height="8rem" borderRadius="8px" />
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>
    )
  }

  return (
    <div className="foods-list">
      <Toast ref={deleteToast} position="top-right" className="foods-delete-toast" />
      <div className="foods-content">
        <header className="foods-header">
          <div>
            <p className="foods-label">Browse</p>
            <h2 className="foods-name">All Foods</h2>
          </div>
          <div className="foods-meta">
            <Tag rounded value={`${foods.length} foods`} />
            {selectedFoods.size > 0 && (
              <Tag rounded value={`${selectedFoods.size} selected`} />
            )}
          </div>
        </header>

        <StatusLegend items={[{ variant: 'in-use', label: 'In use' }]} />

        <section className="foods-panel">
          <div className="panel-toolbar">
            <div className="toolbar-filters">
              <label className="filter-group">
                <span className="filter-label">Search:</span>
                <InputText
                  className="filter-input"
                  placeholder="Search foods..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </label>

              <label className="filter-group">
                <span className="filter-label">Sort by:</span>
                <Dropdown
                  className="filter-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.value as SortOption)}
                  options={[
                    { label: 'Name', value: 'name' },
                    { label: 'Calories', value: 'calories' },
                    { label: 'Protein', value: 'protein' },
                  ]}
                  ariaLabel="Sort by"
                />
              </label>

              <button
                type="button"
                className="sort-direction-button"
                onClick={() => setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')}
                aria-label={`Sort ${sortDirection === 'asc' ? 'descending' : 'ascending'}`}
              >
                {sortDirection === 'asc' ? '↑' : '↓'}
              </button>
            </div>
            <div className="toolbar-actions">
              <button
                type="button"
                className="ghost-button"
                onClick={() => setShowImportDialog(true)}
              >
                Import Food
              </button>
              <Link href="/foods/new" className="primary-button">
                + Add Food
              </Link>
              {selectedFoods.size > 0 && (
                <button type="button" className="danger-button" onClick={handleDeleteSelected}>
                  Delete
                </button>
              )}
            </div>
          </div>

          {deleteError && (
            <div className="delete-error" role="alert">
              {deleteError}
            </div>
          )}

          <div className="panel-content">
            {filteredAndSortedFoods.length === 0 ? (
              <p className="no-foods-text">
                No foods found. Start by adding a new food item!
              </p>
            ) : (
              <>
                <div className="select-all-row">
                  <label className="checkbox-label">
                    <Checkbox
                      className="food-checkbox"
                      checked={
                        selectedFoods.size === filteredAndSortedFoods.length &&
                        filteredAndSortedFoods.length > 0
                      }
                      onChange={handleSelectAll}
                      aria-label="Select all"
                    />
                    <span className="checkbox-text">Select all</span>
                  </label>
                </div>
                <div className="food-cards">
                  {filteredAndSortedFoods.map((food) => (
                    <Card
                      key={food.id}
                      className={`food-card ${selectedFoods.has(food.id) ? 'is-selected' : ''} ${
                        isFoodUsedInRecipe(food.id, recipes) ? 'is-used' : ''
                      }`}
                    >
                      <div className="card-checkbox">
                        <Checkbox
                          className="food-checkbox"
                          checked={selectedFoods.has(food.id)}
                          onChange={() => handleSelectFood(food.id)}
                          aria-label={`Select ${food.name}`}
                        />
                      </div>
                      <Link href={`/foods/${toSlug(food.name)}`} className="card-content">
                        <div className="card-header">
                          <h3 className="card-title">{food.name}</h3>
                          <div className="card-badges">
                            <Tag rounded value={`${food.calories} cal`} />
                            {isFoodUsedInRecipe(food.id, recipes) && (
                              <StatusDot variant="in-use" label="In use" />
                            )}
                          </div>
                        </div>
                        <p className="card-macros">{formatMacros(food)}</p>
                        <div className="card-footer">
                          <span className="card-meta">
                            {food.servingSize} {food.servingUnit} per serving
                          </span>
                          {food.measurements && food.measurements.length > 0 && (
                            <span className="card-meta">
                              {food.measurements.slice(0, 3).map((m) => m.unit).join(', ')}
                              {food.measurements.length > 3 && '...'}
                            </span>
                          )}
                        </div>
                      </Link>
                    </Card>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>
      </div>

      <OpenFoodFactsImport
        visible={showImportDialog}
        onHide={() => setShowImportDialog(false)}
        onImport={addFood}
      />
    </div>
  )
}
