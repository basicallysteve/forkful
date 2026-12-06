'use client'

import { useRef, useState, useEffect, useCallback } from 'react'
import { AutoComplete } from 'primereact/autocomplete'
import type { AutoCompleteCompleteEvent, AutoCompleteSelectEvent } from 'primereact/autocomplete'
import { useSession } from 'next-auth/react'
import { SelectButton } from 'primereact/selectbutton'
import { apiFetchProducts, apiFetchProductByBarcode, apiCreateProduct } from '@/lib/api/products'
import { apiSearchOpenFoodFacts, mapOFFProductToProduct } from '@/lib/api/openFoodFacts'
import { mapUSDABrandedToProduct, importUSDABrandedProduct } from '@/lib/usda'
import type { Product } from '@/types/Product'
import type { USDABrandedItem } from '@/lib/usda'
import type { OFFProduct } from '@/types/OpenFoodFacts'
import AutocompleteStatus, { resultsMessage } from '@/components/Autocomplete/AutocompleteStatus'
import { useActiveDescendant } from '@/components/Autocomplete/useActiveDescendant'
import { useAutocompleteList } from '@/components/Autocomplete/useAutocompleteList'
import BarcodeScanner from '@/components/BarcodeScanner/BarcodeScanner'
import BarcodeCreationModal from '@/components/BarcodeCreationModal/BarcodeCreationModal'
import { variantLabel } from '@/lib/variantLabel'
import LinkFoodModal from '@/components/BarcodeCreationModal/LinkFoodModal'
import './product-search.scss'

type Tab = 'search' | 'barcode'

type SuggestionGroup = {
  label: string
  items: SuggestionItem[]
}

/** Label for the online group when the USDA route reports it has no API key. */
export const ONLINE_UNAVAILABLE_LABEL = 'Online search is unavailable'

type SuggestionItem =
  | { kind: 'local'; product: Product }
  | { kind: 'usda'; item: USDABrandedItem }
  | { kind: 'off'; product: OFFProduct }
  | { kind: 'add'; name: string }
  | { kind: 'scan' }

function itemName(s: SuggestionItem): string {
  if (s.kind === 'add') return `Add "${s.name}" as a new product`
  if (s.kind === 'scan') return 'Scan a barcode instead'
  if (s.kind === 'local') return s.product.name
  if (s.kind === 'usda') return s.item.description
  return s.product.product_name
}

function itemMacros(s: SuggestionItem): string {
  if (s.kind === 'add') return 'Fill in macros manually'
  if (s.kind === 'scan') return 'Look the product up by its code'
  if (s.kind === 'local') {
    return `${s.product.calories} cal · P ${s.product.protein}g · C ${s.product.carbs}g · F ${s.product.fat}g`
  }
  if (s.kind === 'usda') {
    const p = mapUSDABrandedToProduct(s.item)
    return `${p.calories} cal · P ${p.protein}g · C ${p.carbs}g · F ${p.fat}g`
  }
  const p = mapOFFProductToProduct(s.product)
  return `${p.calories} cal · P ${p.protein}g · C ${p.carbs}g · F ${p.fat}g`
}

interface ProductSearchProps {
  value: string
  onChange: (product: Product) => void
  placeholder?: string
  inputAriaLabel?: string
}

export default function ProductSearch({ value, onChange, placeholder, inputAriaLabel }: ProductSearchProps) {
  const [inputValue, setInputValue] = useState(value)
  const [activeTab, setActiveTab] = useState<Tab>('search')
  const [suggestions, setSuggestions] = useState<SuggestionGroup[]>([])
  const [noResults, setNoResults] = useState(false)
  const [searching, setSearching] = useState(false)
  // The product search itself failed (#579); "add new" is hidden then, it could duplicate a product.
  const [searchError, setSearchError] = useState(false)
  const [addName, setAddName] = useState<string | null>(null)
  const { status } = useSession()
  // Set when the list closes (Escape, blur, select) so the live region stops reporting it.
  const [dismissed, setDismissed] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  useActiveDescendant(containerRef)
  const list = useAutocompleteList()
  const [importing, setImporting] = useState(false)
  const [barcodeLoading, setBarcodeLoading] = useState(false)
  const [pendingBarcode, setPendingBarcode] = useState<string | null>(null)
  const [productPendingFoodLink, setUnlinkProduct] = useState<Product | null>(null)
  const [detectingCode, setDetectingCode] = useState<string | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestQueryRef = useRef<string>('')
  const acRef = useRef<AutoComplete>(null)
  const barcodePanelRef = useRef<HTMLDivElement>(null)
  const focusBarcodePanelRef = useRef(false)

  useEffect(() => {
    if (activeTab === 'barcode' && focusBarcodePanelRef.current) {
      focusBarcodePanelRef.current = false
      barcodePanelRef.current?.focus()
    }
  }, [activeTab])

  useEffect(() => {
    setInputValue(value)
  }, [value])

  async function handleComplete(e: AutoCompleteCompleteEvent) {
    const query = e.query.trim()
    setNoResults(false)
    setSearchError(false)
    setDismissed(false)
    if (!query) {
      latestQueryRef.current = ''
      setSuggestions([])
      setSearching(false)
      return
    }
    setSearching(true)

    latestQueryRef.current = query
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      if (latestQueryRef.current !== query) return

      try {
        // Fetch local, USDA branded, and OFF in parallel — USDA shown before OFF
        const [localResult, usdaResult, offResult] = await Promise.allSettled([
          apiFetchProducts({ search: query }),
          fetch(`/api/usda/search?q=${encodeURIComponent(query)}&type=branded`).then(async r => {
            if (r.ok) return r.json()
            // 503 + { unavailable: true } means no API key; any other failure stays silent
            if (r.status === 503) {
              const body = await r.json().catch(() => null)
              if (body?.unavailable) return { products: [], unavailable: true }
            }
            return { products: [] }
          }),
          apiSearchOpenFoodFacts(query),
        ])

        if (latestQueryRef.current !== query) return

        if (localResult.status === 'rejected') {
          setSuggestions([])
          setSearchError(true)
          setSearching(false)
          return
        }

        const localItems = localResult.value.slice(0, 6)
        const usdaItems: USDABrandedItem[] = usdaResult.status === 'fulfilled'
          ? ((usdaResult.value.products ?? []) as USDABrandedItem[]).slice(0, 8)
          : []
        const usdaUnavailable = usdaResult.status === 'fulfilled' && usdaResult.value.unavailable === true
        const offItems: OFFProduct[] = offResult.status === 'fulfilled' ? offResult.value : []

        const localNames = new Set(localItems.map(p => p.name.toLowerCase()))
        const filteredUSDA = usdaItems.filter(i => !localNames.has(i.description.toLowerCase()))
        const takenNames = new Set([...localNames, ...filteredUSDA.map(i => i.description.toLowerCase())])
        const filteredOFF = offItems
          .filter(p => p.product_name && !takenNames.has(p.product_name.toLowerCase()))
          .slice(0, 4)

        // USDA results first, then OFF, merged under a single "Online" group
        const onlineItems: SuggestionItem[] = [
          ...filteredUSDA.map(i => ({ kind: 'usda' as const, item: i })),
          ...filteredOFF.map(p => ({ kind: 'off' as const, product: p })),
        ]

        const groups: SuggestionGroup[] = []
        const canAdd = status !== 'unauthenticated' && !localItems.some(p => p.name.trim().toLowerCase() === query.toLowerCase())
        if (localItems.length > 0) {
          groups.push({ label: 'In your library', items: localItems.map(p => ({ kind: 'local' as const, product: p })) })
        }
        // An item-less label is only shown next to the add row, never alone
        if (onlineItems.length > 0 || (usdaUnavailable && canAdd)) {
          groups.push({ label: usdaUnavailable ? ONLINE_UNAVAILABLE_LABEL : 'Online', items: onlineItems })
        }
        const empty = localItems.length === 0 && onlineItems.length === 0
        if (canAdd) {
          groups.push({
            label: 'Not found?',
            items: [{ kind: 'add', name: query }, ...(empty ? [{ kind: 'scan' as const }] : [])],
          })
        }

        setSuggestions(groups)
        setNoResults(empty)
        setSearching(false)
      } catch {
        if (latestQueryRef.current !== query) return
        setSuggestions([])
        setSearchError(true)
        setSearching(false)
      }
    }, 400)
  }

  async function handleSelect(e: AutoCompleteSelectEvent) {
    const item = e.value as SuggestionItem
    setDismissed(true)
    list.markSelected()
    if (item.kind === 'add') {
      setAddName(item.name)
      return
    }
    if (item.kind === 'scan') {
      focusBarcodePanelRef.current = true
      setActiveTab('barcode')
      setNoResults(false)
      return
    }
    if (item.kind === 'local') {
      setInputValue(item.product.name)
      onChange(item.product)
      return
    }

    setImporting(true)
    try {
      const productData: Omit<Product, 'id'> = item.kind === 'usda'
        ? await importUSDABrandedProduct(item.item)
        : mapOFFProductToProduct(item.product)
      const created = await apiCreateProduct(productData)
      setInputValue(created.name)
      onChange(created)
    } catch {
      // Import failed — no-op
    } finally {
      setImporting(false)
    }
  }

  const handleBarcodeDetected = useCallback(async (code: string) => {
    setBarcodeLoading(true)
    setDetectingCode(code)
    try {
      // Single server call: checks local DB, falls back to OFF, auto-creates if needed
      const product = await apiFetchProductByBarcode(code)
      if (!product) {
        setPendingBarcode(code)
        return
      }
      if (!product.parentFoodId) {
        setUnlinkProduct(product)
        return
      }
      onChange(product)
    } catch {
      // Any non-404 lookup failure: fall back to the add-product prompt rather than a dead-end error.
      setPendingBarcode(code)
    } finally {
      setBarcodeLoading(false)
      setDetectingCode(null)
    }
  }, [onChange])

  function handleFocus(e: React.FocusEvent<HTMLInputElement>) {
    if (list.isRefocusAfterSelect()) return
    acRef.current?.search(e, inputValue)
  }

  const resultCount = suggestions.reduce((n, g) => n + g.items.filter(i => i.kind !== 'add' && i.kind !== 'scan').length, 0)

  const itemTemplate = (item: SuggestionItem) => (
    <div className="product-search-item">
      <span className="product-search-item-name">{itemName(item)}</span>
      <span className="product-search-item-row">
        <span className="product-search-item-meta">{itemMacros(item)}</span>
        {item.kind === 'local' && variantLabel(item.product.variantCount) && (
          <span className="product-search-item-meta">{variantLabel(item.product.variantCount)}</span>
        )}
      </span>
    </div>
  )

  const groupTemplate = (group: SuggestionGroup) => (
    <div className="product-search-group-label">{group.label}</div>
  )

  const tabOptions = [
    { label: 'Search by name', value: 'search' },
    { value: 'barcode', icon: 'pi pi-barcode' },
  ]

  const tabTemplate = (option: { label?: string; value: string; icon?: string }) => (
    option.icon
      ? <i className={option.icon} title="Scan barcode" />
      : <span>{option.label}</span>
  )

  return (
    <div className="product-search" ref={containerRef}>
      <SelectButton
        value={activeTab}
        onChange={(e) => {
          const next = e.value as Tab
          if (!next) return
          setActiveTab(next)
          setNoResults(false)
        }}
        options={tabOptions}
        optionLabel="label"
        optionValue="value"
        itemTemplate={tabTemplate}
        className="product-search-tabs"
      />

      {activeTab === 'search' && (
        <div className="product-search-panel">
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
            onKeyUp={(e) => { if (e.key === 'Escape') setDismissed(true) }}
            onChange={(e) => {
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
            }}
            field="name"
            optionGroupLabel="label"
            optionGroupChildren="items"
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            optionGroupTemplate={groupTemplate as any}
            itemTemplate={itemTemplate}
            placeholder={importing ? 'Importing…' : placeholder}
            disabled={importing}
            delay={0}
            scrollHeight="260px"
            inputClassName="text-input"
            aria-label={inputAriaLabel}
          />
          <AutocompleteStatus
            className="product-search-empty"
            visible={noResults || searchError}
            message={
              searchError
                ? "Couldn't search products."
                : noResults
                ? 'No products found. Try scanning a barcode.'
                : dismissed
                  ? ''
                  : searching
                  ? 'Searching…'
                  : resultCount > 0 && list.open
                    ? resultsMessage(resultCount)
                    : ''
            }
          >
            {searchError ? (
              <button
                type="button"
                className="product-search-empty-action"
                onClick={(e) => acRef.current?.search(e, inputValue)}
              >
                Try again
              </button>
            ) : (
              <button
                type="button"
                className="product-search-empty-action"
                onClick={() => {
                  focusBarcodePanelRef.current = true
                  setActiveTab('barcode')
                  setNoResults(false)
                }}
              >
                Scan a barcode
              </button>
            )}
          </AutocompleteStatus>
        </div>
      )}

      {activeTab === 'barcode' && (
        <div className="product-search-panel" ref={barcodePanelRef} tabIndex={-1}>
          <BarcodeScanner
            onDetected={handleBarcodeDetected}
            loading={barcodeLoading}
            detectedCode={detectingCode}
          />
        </div>
      )}

      {productPendingFoodLink && (
        <LinkFoodModal
          product={productPendingFoodLink}
          onLinked={(product) => {
            setUnlinkProduct(null)
            onChange(product)
          }}
          onSkip={(product) => {
            setUnlinkProduct(null)
            onChange(product)
          }}
          onHide={() => setUnlinkProduct(null)}
        />
      )}

      {addName !== null && (
        <BarcodeCreationModal
          initialName={addName}
          onCreated={(product) => {
            setAddName(null)
            setNoResults(false)
            setInputValue(product.name)
            onChange(product)
          }}
          onHide={() => setAddName(null)}
        />
      )}

      {pendingBarcode && (
        <BarcodeCreationModal
          barcode={pendingBarcode}
          onCreated={(product) => {
            setPendingBarcode(null)
            onChange(product)
          }}
          onHide={() => setPendingBarcode(null)}
        />
      )}
    </div>
  )
}
