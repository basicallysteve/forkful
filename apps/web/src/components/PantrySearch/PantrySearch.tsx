'use client'

import { useRef, useState } from 'react'
import { AutoComplete } from 'primereact/autocomplete'
import type { AutoCompleteCompleteEvent, AutoCompleteSelectEvent, AutoCompleteChangeEvent } from 'primereact/autocomplete'
import AutocompleteStatus, { resultsMessage } from '@/components/Autocomplete/AutocompleteStatus'
import { useActiveDescendant } from '@/components/Autocomplete/useActiveDescendant'
import { useAutocompleteList } from '@/components/Autocomplete/useAutocompleteList'
import { apiFetchPantryItems } from '@forkful/core/lib/api/pantry'
import type { PantryItem } from '@forkful/core/types/PantryItem'
import { fillLevelLabel } from '@forkful/core/utils/fillLevel'
import './pantry-search.scss'

type SuggestionGroup = {
  label: string
  items: PantryItem[]
}

function itemDisplayName(item: PantryItem): string {
  if (item.sourceType === 'food') return item.food?.name ?? 'Pantry item'
  if (item.sourceType === 'product') return item.product?.name ?? 'Pantry item'
  return item.recipeNameSnapshot ?? 'Prepared meal'
}

function itemMeta(item: PantryItem): string {
  const size = item.fillLevel ? fillLevelLabel(item.fillLevel) : `${item.currentSize.size} ${item.currentSize.unit ?? ''}`
  if (item.expirationDate) {
    const exp = item.expirationDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
    return `${size} · expires ${exp}`
  }
  return size
}

interface PantrySearchProps {
  onSelect: (item: PantryItem) => void
  sourceType?: 'food' | 'product' | 'recipe'
  excludeIds?: number[]
  placeholder?: string
  inputAriaLabel?: string
}

export default function PantrySearch({ onSelect, placeholder, inputAriaLabel = 'Search your pantry' }: PantrySearchProps) {
  const [inputValue, setInputValue] = useState('')
  const [suggestions, setSuggestions] = useState<SuggestionGroup[]>([])
  const [noResults, setNoResults] = useState(false)
  const [searching, setSearching] = useState(false)
  // Set when the list closes (Escape, blur, select) so the live region stops reporting it.
  const [dismissed, setDismissed] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  useActiveDescendant(containerRef)
  const list = useAutocompleteList()
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestQueryRef = useRef<string>('')
  const acRef = useRef<AutoComplete>(null)

  async function handleComplete(e: AutoCompleteCompleteEvent) {
    const query = e.query.trim()
    latestQueryRef.current = query
    setNoResults(false)
    setSearching(true)
    setDismissed(false)

    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      if (latestQueryRef.current !== query) return
      try {
        const items = await apiFetchPantryItems({ search: query || undefined })
        if (latestQueryRef.current !== query) return

        setSuggestions(items.length > 0 ? [{ label: 'Your pantry', items }] : [])
        setSearching(false)
        setNoResults(items.length === 0 && query !== '')
      } catch {
        if (latestQueryRef.current !== query) return
        setSuggestions([])
        setSearching(false)
      }
    }, 300)
  }

  function handleSelect(e: AutoCompleteSelectEvent) {
    const item = e.value as PantryItem
    setDismissed(true)
    list.markSelected()
    setInputValue(itemDisplayName(item))
    onSelect(item)
  }

  function handleChange(e: AutoCompleteChangeEvent<PantryItem>) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const val = e.value as any
    if (typeof val === 'string') {
      setInputValue(val)
      if (!val.trim()) {
        latestQueryRef.current = ''
        setSuggestions([])
        setNoResults(false)
        setSearching(false)
      }
    }
  }

  function handleFocus(e: React.FocusEvent<HTMLInputElement>) {
    if (list.isRefocusAfterSelect()) return
    acRef.current?.search(e, inputValue)
  }

  const resultCount = suggestions.reduce((n, g) => n + g.items.length, 0)

  const itemTemplate = (item: PantryItem) => (
    <div className="pantry-search-item">
      <span className="pantry-search-item-name">{itemDisplayName(item)}</span>
      <span className="pantry-search-item-meta">{itemMeta(item)}</span>
    </div>
  )

  const groupTemplate = (group: SuggestionGroup) => (
    <div className="pantry-search-group-label">{group.label}</div>
  )

  return (
    <div className="pantry-search" ref={containerRef}>
      <AutoComplete
        ref={acRef}
        value={inputValue}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        suggestions={suggestions as any[]}
        completeMethod={handleComplete}
        onSelect={handleSelect}
        onFocus={handleFocus}
        {...list.listProps}
        onBlur={() => setDismissed(true)}
        onKeyUp={e => { if (e.key === 'Escape') setDismissed(true) }}
        onChange={handleChange}
        field="id"
        optionGroupLabel="label"
        optionGroupChildren="items"
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        optionGroupTemplate={groupTemplate as any}
        itemTemplate={itemTemplate}
        placeholder={placeholder ?? 'Search your pantry…'}
        delay={0}
        inputClassName="text-input"
        aria-label={inputAriaLabel}
      />
      <AutocompleteStatus
        className="pantry-search-empty"
        visible={noResults}
        message={
          noResults
            ? 'Nothing in your pantry matches'
            : dismissed
              ? ''
              : searching
              ? 'Searching…'
              : resultCount > 0 && list.open
                ? resultsMessage(resultCount)
                : ''
        }
      />
    </div>
  )
}
