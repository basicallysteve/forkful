'use client'

import { useState, useEffect, useRef, useMemo, useCallback, useEffectEvent, type ReactNode } from 'react'
import Link from 'next/link'

import { Card } from 'primereact/card'
import { Tag } from 'primereact/tag'
import { usePantryStore } from '@/stores/pantry'
import type { FillLevel, PantryItem, PantryItemStatus, PantryQueryOptions } from '@/types/PantryItem'
import { suggestLevelForSizes } from '@/utils/fillLevel'
import FillLevelPicker from '@/components/FillLevelPicker/FillLevelPicker'
import { toSlug } from '@/utils/slug'
import { itemDisplayName } from '@/utils/pantryItemName'
import { formatPrice } from '@/utils/currency'
import { formatDisplayDate, formatUtcDisplayDate } from '@/utils/dateHelpers'
import { apiFetchPantryItems, apiDeletePantryItem, apiDeletePantryItems, apiUpdatePantryItem, apiUpdatePantryItemWithCleared, type UpdatePantryItemData } from '@/lib/api/pantry'
import { InputText } from 'primereact/inputtext'
import { Dropdown } from 'primereact/dropdown'
import { Checkbox } from 'primereact/checkbox'
import PantryRowActions from './PantryRowActions'
import { Toast, type ToastMessage } from 'primereact/toast'
import { useUsedUpToast } from '@/hooks/useUsedUpToast'
import { useLevelCheck } from '@/hooks/useLevelCheck'
import StatusDot from '@/components/StatusLegend/StatusDot'
import StatusLegend from '@/components/StatusLegend/StatusLegend'
import LogFoodDialog from '@/views/Log/LogFoodDialog'
import { toLoggablePantryItem } from '@/utils/pantryLogItem'
import type { LoggablePantryItem } from '@/types/FoodLogEntry'

type SortOption = NonNullable<PantryQueryOptions['sortBy']>
type SortDirection = NonNullable<PantryQueryOptions['sortDir']>
type StatusFilter = NonNullable<PantryQueryOptions['status']>

const UNDO_WINDOW_MS = 6000
// After a delete, rows shift up under the cursor; ignore clicks this soon after so a double-click can't delete the next row.
const DELETE_GUARD_MS = 400

interface PendingDelete {
  key: number
  ids: number[]
  message: string
  /** True once the undo window has closed and the request is in flight; the rows stay hidden until it settles. */
  sending: boolean
}

function displayUnit(size: number, unit: string | undefined): string {
  if (!unit) return ''
  if (unit === 'serving') return size === 1 ? 'serving' : 'servings'
  return unit
}

export default function Pantry({ mealSlots = [] }: { mealSlots?: string[] }) {
  const allItems = usePantryStore((state) => state.items)
  const setItems = usePantryStore((state) => state.setItems)
  const deleteItem = usePantryStore((state) => state.deleteItem)
  const updateItem = usePantryStore((state) => state.updateItem)
  const addItem = usePantryStore((state) => state.addItem)
  const [selectedItems, setSelectedItems] = useState<Set<number>>(new Set())
  const [sortBy, setSortBy] = useState<SortOption>('expirationDate')
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  // The Pantry Item the Log dialog is open on (Log), or null when closed (#540).
  const [eating, setEating] = useState<LoggablePantryItem | null>(null)
  // The Pantry Item the level picker is open on (#606), or null when closed.
  // Per item: the chain of level saves in flight, the last server-confirmed item and how many are queued.
  const levelQueues = useRef(new Map<number, { chain: Promise<void>; confirmed: PantryItem; pending: number }>())

  const [pending, setPending] = useState<PendingDelete[]>([])
  const pendingTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>())
  // Ids of deletes still waiting out their undo window, by key; flushed if the user leaves first.
  const unsentDeletes = useRef(new Map<number, number[]>())
  const nextKey = useRef(0)
  const deleteLocked = useRef(false)
  const toast = useRef<Toast>(null)
  const { showUsedUp } = useUsedUpToast({ onRestored: addItem, toast })
  const { levelCheckDialog, showLevelCheck } = useLevelCheck({ onSaved: refreshAfterLog })
  const toastMessages = useRef(new Map<number, ToastMessage>())

  // Rows with a delete waiting out its undo window stay in the store but are hidden from the view,
  // so Undo puts them back in their original position.
  const items = useMemo(() => {
    const hidden = new Set(pending.flatMap((entry) => entry.ids))
    return hidden.size === 0 ? allItems : allItems.filter((item) => !hidden.has(item.id))
  }, [allItems, pending])

  // Arriving from the edit page after it set an item's size to 0 (#555): show its Undo toast once.
  // Read and clear in one step so a strict-mode double effect can't show it twice.
  useEffect(() => {
    const notice = usePantryStore.getState().usedUpNotice
    if (notice.length === 0) return
    usePantryStore.getState().setUsedUpNotice([])
    showUsedUp(notice)
  }, [showUsedUp])

  // Last request wins: every list fetch takes the next number and only the newest may write the list, so a
  // slow older response (e.g. the refresh after a log, then the one after Level Check Save) can't overwrite it.
  const fetchSeq = useRef(0)
  const searchDebounce = useRef<ReturnType<typeof setTimeout> | null>(null)

  // One path for every list fetch: it takes the next number, and only the newest response may write the
  // items, the loading flag and the error state together, so a stale one can't leave "Loading" stuck.
  const loadItems = useCallback((onError: () => void) => {
    const requestId = ++fetchSeq.current
    const isLatest = () => requestId === fetchSeq.current
    apiFetchPantryItems({ search: searchTerm || undefined, status: statusFilter, sortBy, sortDir: sortDirection })
      .then((fetched) => { if (isLatest()) { setItems(fetched); setFetchError(false) } })
      .catch(() => { if (isLatest()) onError() })
      .finally(() => { if (isLatest()) setLoading(false) })
  }, [searchTerm, statusFilter, sortBy, sortDirection, setItems])

  useEffect(() => {
    // Debounce search input; all other filter changes apply immediately
    if (searchDebounce.current) clearTimeout(searchDebounce.current)
    const delay = searchTerm ? 300 : 0
    searchDebounce.current = setTimeout(() => {
      setLoading(true)
      setFetchError(false)
      loadItems(() => setFetchError(true))
    }, delay)
    return () => {
      if (searchDebounce.current) clearTimeout(searchDebounce.current)
    }
  }, [searchTerm, loadItems])

  // After logging from the pantry the server has lowered (or removed) the item: reload the list so the
  // card shows the new amount, keeping the current search, filter and sort.
  function refreshAfterLog() {
    loadItems(() => setActionError('Logged, but the pantry list could not be refreshed. Please reload the page.'))
  }

  // Computed once per item per render, shared by the row button, overflow menu and card.
  const ateHandlers = new Map<number, () => void>()
  for (const item of items) {
    const loggable = toLoggablePantryItem(item)
    if (loggable) ateHandlers.set(item.id, () => setEating(loggable))
  }

  function handleSelectItem(itemId: number) {
    const newSelected = new Set(selectedItems)
    if (newSelected.has(itemId)) newSelected.delete(itemId)
    else newSelected.add(itemId)
    setSelectedItems(newSelected)
  }

  function handleSelectAll() {
    if (selectedItems.size === items.length) setSelectedItems(new Set())
    else setSelectedItems(new Set(items.map((item) => item.id)))
  }

  function scheduleDelete(ids: number[], message: string): boolean {
    if (deleteLocked.current) return false
    deleteLocked.current = true
    setTimeout(() => { deleteLocked.current = false }, DELETE_GUARD_MS)
    const key = nextKey.current++
    setActionError(null)
    setPending((current) => [...current, { key, ids, message, sending: false }])
    unsentDeletes.current.set(key, ids)
    pendingTimers.current.set(key, setTimeout(() => sendDelete(key, ids), UNDO_WINDOW_MS))
    // Sticky: our timer decides when the toast goes, so it can never outlive or cut short the undo window.
    const toastMessage: ToastMessage = {
      sticky: true,
      closable: false,
      className: 'undo-toast',
      content: (
        <div className="undo-toast-content">
          <span className="undo-toast-message">{message}</span>
          <button type="button" className="undo-toast-button" onClick={() => handleUndo(key)}>
            Undo
          </button>
        </div>
      ),
    }
    toastMessages.current.set(key, toastMessage)
    toast.current?.show(toastMessage)
    return true
  }

  function removeToast(key: number) {
    const message = toastMessages.current.get(key)
    if (message) toast.current?.remove(message)
    toastMessages.current.delete(key)
  }

  // Leaving the page (reload, close, route change) inside the undo window must not lose the delete:
  // send every unsent delete now (keepalive, so it outlives the page) instead of waiting for the timer.
  const flushUnsentDeletes = useEffectEvent(() => {
    const unsent = unsentDeletes.current
    if (unsent.size === 0) return
    unsent.forEach((ids, key) => {
      clearTimeout(pendingTimers.current.get(key))
      pendingTimers.current.delete(key)
      removeToast(key)
      // Fire and forget: the page is going away. A failed delete just shows the item again on the next load.
      if (ids.length === 1) apiDeletePantryItem(ids[0]).catch(() => {})
      else apiDeletePantryItems(ids).catch(() => {})
      ids.forEach((id) => deleteItem(id))
    })
    unsent.clear()
    setPending([])
  })

  useEffect(() => {
    const onPageHide = () => flushUnsentDeletes()
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      flushUnsentDeletes()
    }
  }, [])

  function dropPending(key: number) {
    pendingTimers.current.delete(key)
    removeToast(key)
    setPending((current) => current.filter((entry) => entry.key !== key))
  }

  async function sendDelete(key: number, ids: number[]) {
    pendingTimers.current.delete(key)
    unsentDeletes.current.delete(key)
    removeToast(key)
    setPending((current) => current.map((entry) => (entry.key === key ? { ...entry, sending: true } : entry)))
    try {
      if (ids.length === 1) {
        await apiDeletePantryItem(ids[0])
        deleteItem(ids[0])
      } else {
        const deletedIds = await apiDeletePantryItems(ids)
        deletedIds.forEach((id) => deleteItem(id))
        if (deletedIds.length < ids.length) {
          setActionError(`Failed to delete ${ids.length - deletedIds.length} item(s). Please try again.`)
        }
      }
    } catch {
      setActionError(ids.length === 1 ? 'Failed to delete item. Please try again.' : 'Failed to delete items. Please try again.')
    }
    dropPending(key)
  }

  function handleUndo(key: number) {
    const timer = pendingTimers.current.get(key)
    if (timer) clearTimeout(timer)
    unsentDeletes.current.delete(key)
    dropPending(key)
  }

  function handleDeleteSelected() {
    if (selectedItems.size === 0) return
    const ids = items.filter((item) => selectedItems.has(item.id)).map((item) => item.id)
    if (ids.length === 0) return
    const message = ids.length === 1 ? `Deleted ${itemDisplayName(items.find((i) => i.id === ids[0])!)}` : `Deleted ${ids.length} items`
    if (scheduleDelete(ids, message)) setSelectedItems(new Set())
  }

  function handleDelete(id: number) {
    const item = items.find((i) => i.id === id)
    if (!item) return
    if (!scheduleDelete([id], `Deleted ${itemDisplayName(item)}`)) return
    setSelectedItems((current) => {
      if (!current.has(id)) return current
      const next = new Set(current)
      next.delete(id)
      return next
    })
  }

  async function handleFreeze(id: number) {
    try {
      setActionError(null)
      const updated = await apiUpdatePantryItem(id, { frozenDate: new Date().toISOString() })
      if (updated) updateItem(updated)
    } catch {
      setActionError('Failed to freeze item. Please try again.')
    }
  }

  async function handleUnfreeze(id: number) {
    try {
      setActionError(null)
      const updated = await apiUpdatePantryItem(id, { frozenDate: null })
      if (updated) updateItem(updated)
    } catch {
      setActionError('Failed to thaw item. Please try again.')
    }
  }

  // Fill Level (#606). A Prepared Meal has none, so it gets no menu entries.
  function levelHandlers(item: PantryItem) {
    if (item.sourceType === 'recipe') return {}
    return item.fillLevel ? { onUseUp: () => void applyLevel(item, 'empty') } : { onTrackByLevel: () => handleTrackByLevel(item) }
  }

  // Changes from the jar row or the menu's "Use it up" (Empty). Changes to one item are sent one after
  // another, so the last pick is the last request and wins on screen and on the server. A failure
  // restores the last level the server confirmed, but only if no later pick is waiting behind it.
  async function applyLevel(item: PantryItem, level: FillLevel | 'empty', keepAmount = false) {
    setActionError(null)
    const state = levelQueues.current.get(item.id) ?? { chain: Promise.resolve(), confirmed: item, pending: 0 }
    levelQueues.current.set(item.id, state)
    state.pending += 1
    if (level !== 'empty') updateItem({ ...item, fillLevel: level })
    const run = async () => {
      try {
        const data: UpdatePantryItemData = keepAmount && level !== 'empty' ? { fillLevel: level, currentSizeAmount: item.currentSize.size } : { fillLevel: level }
        const { item: saved, clearedPantryItems } = await apiUpdatePantryItemWithCleared(item.id, data)
        state.confirmed = saved
        if (clearedPantryItems.length > 0) {
          deleteItem(item.id)
          showUsedUp(clearedPantryItems)
        } else if (state.pending === 1) {
          updateItem(saved)
        }
      } catch {
        if (state.pending === 1) updateItem(state.confirmed)
        toast.current?.show({ severity: 'error', summary: `Could not change the level of ${itemDisplayName(item)}`, detail: 'Please try again.', life: 4000 })
      } finally {
        state.pending -= 1
        if (state.pending === 0) levelQueues.current.delete(item.id)
      }
    }
    state.chain = state.chain.then(run)
    await state.chain
  }

  // Keeps the amount and suggests the level from the share left (Exact -> Fill Level).
  function handleTrackByLevel(item: PantryItem) {
    const suggested = suggestLevelForSizes(item.currentSize, item.originalSize)
    void applyLevel(item, suggested === 'empty' ? 'almost_empty' : suggested, true)
  }

  function sizeText(item: PantryItem): ReactNode {
    const orig = `${+item.originalSize.size.toFixed(2)} ${displayUnit(item.originalSize.size, item.originalSize.unit)}`.trim()
    if (item.fillLevel) return orig
    return `${item.originalSize.size.toFixed(2)} ${displayUnit(item.originalSize.size, item.originalSize.unit)} / ${item.currentSize.size.toFixed(2)} ${displayUnit(item.currentSize.size, item.currentSize.unit)}`
  }

  // The inline jar row (#716): three jars, the chosen one coloured. Empty stays in the menu as "Use it up".
  function levelRow(item: PantryItem): ReactNode {
    if (!item.fillLevel) return null
    return <FillLevelPicker compact label={`Fill level of ${itemDisplayName(item)}`} value={item.fillLevel} onChange={(level) => void applyLevel(item, level)} />
  }

  // Frozen date is a real instant (local time); expiration is a date-only value stored at UTC midnight.
  function formatDate(date: Date | null): string {
    if (!date) return 'No expiration'
    return formatDisplayDate(new Date(date))
  }

  function formatExpiration(date: Date | null): string {
    if (!date) return 'No expiration'
    return formatUtcDisplayDate(new Date(date))
  }

  function getStatusLabel(status: PantryItemStatus): string {
    switch (status) {
      case 'expired': return 'Expired'
      case 'expiring-soon': return 'Expiring Soon'
      case 'good': return 'Good'
      default: return 'Unknown'
    }
  }

  function getStatusSeverity(status: PantryItemStatus): 'success' | 'warning' | 'danger' | undefined {
    switch (status) {
      case 'expired': return 'danger'
      case 'expiring-soon': return 'warning'
      case 'good': return 'success'
      default: return undefined
    }
  }

  function getStatusClass(status: PantryItemStatus): string {
    switch (status) {
      case 'expired': return 'status-expired'
      case 'expiring-soon': return 'status-expiring-soon'
      case 'good': return 'status-good'
      default: return ''
    }
  }

  const expiredCount = items.filter((item) => item.status === 'expired').length
  const expiringSoonCount = items.filter((item) => item.status === 'expiring-soon').length
  const goodCount = items.filter((item) => item.status === 'good').length

  return (
    <div className="pantry-list">
      <div className="pantry-content">
        <div className="pantry-header">
          <div>
            <p className="pantry-label">Pantry Management</p>
            <h1 className="pantry-name">Pantry</h1>
          </div>
          <div className="pantry-meta">
            <Link href="/pantry/new" className="pantry-add-link">
              Add Item
            </Link>
          </div>
        </div>

        <div className="pantry-stats">
          <div className="stat-card">
            <span className="stat-label">Total Items</span>
            <span className="stat-value">{items.length}</span>
          </div>
          <div className="stat-card stat-good">
            <span className="stat-label">Good</span>
            <span className="stat-value">{goodCount}</span>
          </div>
          <div className="stat-card stat-warning">
            <span className="stat-label">Expiring Soon</span>
            <span className="stat-value">{expiringSoonCount}</span>
          </div>
          <div className="stat-card stat-danger">
            <span className="stat-label">Expired</span>
            <span className="stat-value">{expiredCount}</span>
          </div>
        </div>

        <StatusLegend
          items={[
            { variant: 'good', label: 'Good' },
            { variant: 'expiring-soon', label: 'Expiring Soon' },
            { variant: 'expired', label: 'Expired' },
            { variant: 'frozen', label: 'Frozen' },
            { variant: 'prepared', label: 'Prepared' },
          ]}
        />

        <div className="pantry-panel">
          <div className="panel-toolbar">
            <div className="toolbar-filters">
              <div className="filter-group">
                <InputText
                  className="filter-input"
                  placeholder="Search pantry items..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  aria-label="Search pantry items"
                />
              </div>

              <div className="filter-group">
                <span className="filter-label">Status:</span>
                <Dropdown
                  className="filter-select"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.value as StatusFilter)}
                  options={[
                    { label: 'All', value: 'all' },
                    { label: 'Good', value: 'good' },
                    { label: 'Expiring Soon', value: 'expiring-soon' },
                    { label: 'Expired', value: 'expired' },
                  ]}
                  ariaLabel="Filter by status"
                />
              </div>

              <div className="filter-group">
                <span className="filter-label">Sort by:</span>
                <Dropdown
                  className="filter-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.value as SortOption)}
                  options={[
                    { label: 'Expiration Date', value: 'expirationDate' },
                    { label: 'Name', value: 'name' },
                    { label: 'Date Added', value: 'addedDate' },
                    { label: 'Status', value: 'status' },
                  ]}
                  ariaLabel="Sort by"
                />
              </div>

              <button
                onClick={() => setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')}
                className="sort-direction-button"
                aria-label="Toggle sort direction"
              >
                {sortDirection === 'asc' ? '↑' : '↓'}
              </button>
            </div>

            {selectedItems.size > 0 && (
              <div className="toolbar-actions">
                <button onClick={handleDeleteSelected} className="danger-button">
                  Delete ({selectedItems.size})
                </button>
              </div>
            )}
          </div>

          {selectedItems.size > 0 && (
            <div className="bulk-actions-bar">
              <span>{selectedItems.size} item(s) selected</span>
            </div>
          )}

          {actionError && (
            <div className="panel-content">
              <p className="form-error">{actionError}</p>
            </div>
          )}

          {loading ? (
            <div className="panel-content">
              <div className="empty-state">
                <p>Loading pantry...</p>
              </div>
            </div>
          ) : fetchError ? (
            <div className="panel-content">
              <div className="empty-state">
                <p>Failed to load pantry items. Please refresh the page.</p>
              </div>
            </div>
          ) : items.length === 0 ? (
            <div className="panel-content">
              <div className="empty-state">
                <p>No pantry items found.</p>
                <Link href="/pantry/new" className="primary-button">
                  Add your first item
                </Link>
              </div>
            </div>
          ) : (
            <div className="panel-content">
              {/* Desktop table view */}
              <table className="pantry-table">
                <thead>
                  <tr>
                    <th>
                      <Checkbox
                        checked={selectedItems.size === items.length && items.length > 0}
                        onChange={handleSelectAll}
                        aria-label="Select all items"
                      />
                    </th>
                    <th>Food Item</th>
                    <th>Size (Orig/Curr)</th>
                    <th>Price Paid</th>
                    <th>Expiration Date</th>
                    <th>Status</th>
                    <th>Added Date</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id} className={getStatusClass(item.status)}>
                      <td>
                        <Checkbox
                          checked={selectedItems.has(item.id)}
                          onChange={() => handleSelectItem(item.id)}
                          aria-label={`Select ${itemDisplayName(item)}`}
                        />
                      </td>
                      <td>
                        {item.sourceType === 'recipe' ? (
                          <span className="pantry-item-name">
                            {item.recipeShortId ? (
                              <Link href={`/recipes/${item.recipeShortId}/${toSlug(item.recipeNameSnapshot ?? '')}`}>
                                {itemDisplayName(item)}
                              </Link>
                            ) : (
                              itemDisplayName(item)
                            )}
                            <Tag className="tag-ghost pantry-prepared-tag" value="Prepared" />
                          </span>
                        ) : item.food ? (
                          <Link href={`/foods/${toSlug(item.food.name)}`}>
                            {item.food.name}
                          </Link>
                        ) : (
                          <Link href={`/pantry/${item.id}/edit`}>{item.product?.name}</Link>
                        )}
                      </td>
                      <td>{sizeText(item)}{item.fillLevel && <div className="fill-level-cell">{levelRow(item)}</div>}</td>
                      <td>{item.purchasePrice != null ? formatPrice(item.purchasePrice) : '—'}</td>
                      <td>
                        {item.frozenDate ? (
                          <Tag severity="info" value="Frozen" />
                        ) : (
                          formatExpiration(item.expirationDate)
                        )}
                      </td>
                      <td>
                        <Tag severity={getStatusSeverity(item.status)} value={getStatusLabel(item.status)} />
                      </td>
                      <td>{formatDate(item.addedDate)}</td>
                      <td>
                        <div className="item-actions">
                          {item.frozenDate ? (
                            <button onClick={() => handleUnfreeze(item.id)} className="btn-small btn-info" title="Unfreeze item">
                              Thaw
                            </button>
                          ) : (
                            <button onClick={() => handleFreeze(item.id)} className="btn-small btn-info" title="Freeze item">
                              Freeze
                            </button>
                          )}
                          {ateHandlers.has(item.id) && (
                            <button onClick={ateHandlers.get(item.id)} className="btn-small btn-secondary" aria-label={`Log ${itemDisplayName(item)}`}>
                              Log
                            </button>
                          )}
                          <Link href={`/pantry/${item.id}/edit`} className="btn-small btn-secondary">
                            Edit
                          </Link>
                          <button onClick={() => handleDelete(item.id)} className="btn-small btn-danger">
                            Delete
                          </button>
                        </div>
                        <PantryRowActions levelOnly itemId={item.id} itemName={itemDisplayName(item)} {...levelHandlers(item)} />
                        <PantryRowActions
                          itemId={item.id}
                          itemName={itemDisplayName(item)}
                          frozen={Boolean(item.frozenDate)}
                          onFreeze={() => handleFreeze(item.id)}
                          onThaw={() => handleUnfreeze(item.id)}
                          onDelete={() => handleDelete(item.id)}
                          onAte={ateHandlers.get(item.id)}
                          {...levelHandlers(item)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Mobile card view */}
              <div className="select-all-row">
                <label className="select-all-label">
                  <Checkbox
                    className="select-all-checkbox"
                    checked={selectedItems.size === items.length && items.length > 0}
                    onChange={handleSelectAll}
                  />
                  <span className="checkbox-text">Select all</span>
                </label>
              </div>
              <div className="pantry-cards">
                {items.map((item) => (
                  <Card
                    key={item.id}
                    className={`pantry-card ${selectedItems.has(item.id) ? 'is-selected' : ''} ${getStatusClass(item.status)}`}
                  >
                    <div className="card-checkbox">
                      <Checkbox
                        className="item-checkbox"
                        checked={selectedItems.has(item.id)}
                        onChange={() => handleSelectItem(item.id)}
                        aria-label={`Select ${itemDisplayName(item)}`}
                      />
                    </div>
                    <div className="card-content">
                      <div className="card-header">
                        {item.sourceType === 'recipe' ? (
                          item.recipeShortId ? (
                            <Link
                              href={`/recipes/${item.recipeShortId}/${toSlug(item.recipeNameSnapshot ?? '')}`}
                              className="card-title"
                            >
                              {itemDisplayName(item)}
                            </Link>
                          ) : (
                            <span className="card-title">{itemDisplayName(item)}</span>
                          )
                        ) : item.food ? (
                          <Link href={`/foods/${toSlug(item.food.name)}`} className="card-title">
                            {item.food.name}
                          </Link>
                        ) : (
                          <Link href={`/pantry/${item.id}/edit`} className="card-title">{item.product?.name}</Link>
                        )}
                        <div className="card-badges">
                          <StatusDot variant={item.status} label={getStatusLabel(item.status)} />
                          {item.frozenDate && <StatusDot variant="frozen" label="Frozen" />}
                          {item.sourceType === 'recipe' && <StatusDot variant="prepared" label="Prepared" />}
                        </div>
                      </div>

                      <div className="card-details">
                        <div className="detail-row">
                          <span className="detail-label">Size:</span>
                          <span className="detail-value">{sizeText(item)}</span>
                        </div>
                        {item.fillLevel && (
                          <div className="detail-row">
                            <span className="detail-label">Level:</span>
                            <span className="detail-value">{levelRow(item)}</span>
                          </div>
                        )}
                        <div className="detail-row">
                          <span className="detail-label">
                            {item.frozenDate ? 'Frozen:' : 'Expires:'}
                          </span>
                          <span className="detail-value">
                            {item.frozenDate ? formatDate(item.frozenDate) : formatExpiration(item.expirationDate)}
                          </span>
                        </div>
                        {item.purchasePrice != null && (
                          <div className="detail-row">
                            <span className="detail-label">Price paid:</span>
                            <span className="detail-value">{formatPrice(item.purchasePrice)}</span>
                          </div>
                        )}
                        <div className="detail-row">
                          <span className="detail-label">Added:</span>
                          <span className="detail-value">{formatDate(item.addedDate)}</span>
                        </div>
                      </div>

                      <div className="card-actions">
                        <div className="card-actions-group">
                          {item.sourceType !== 'recipe' && (
                            <PantryRowActions levelOnly itemId={item.id} itemName={itemDisplayName(item)} popupAlignment="left" {...levelHandlers(item)} />
                          )}
                          {ateHandlers.has(item.id) && (
                            <button
                              onClick={ateHandlers.get(item.id)}
                              className="btn-small btn-secondary"
                              aria-label={`Log ${itemDisplayName(item)}`}
                            >
                              Log
                            </button>
                          )}
                          {item.frozenDate ? (
                            <button
                              onClick={() => handleUnfreeze(item.id)}
                              className="btn-small btn-info"
                              aria-label={`Thaw ${itemDisplayName(item)}`}
                            >
                              Thaw
                            </button>
                          ) : (
                            <button
                              onClick={() => handleFreeze(item.id)}
                              className="btn-small btn-info"
                              aria-label={`Freeze ${itemDisplayName(item)}`}
                            >
                              Freeze
                            </button>
                          )}
                          <Link
                            href={`/pantry/${item.id}/edit`}
                            className="btn-small btn-secondary"
                            aria-label={`Edit ${itemDisplayName(item)}`}
                          >
                            Edit
                          </Link>
                        </div>
                        <button
                          onClick={() => handleDelete(item.id)}
                          className="btn-small btn-danger card-action-delete"
                          aria-label={`Delete ${itemDisplayName(item)}`}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <Toast ref={toast} position="bottom-left" className="pantry-toast" />
      <LogFoodDialog
        visible={eating !== null}
        initialPantryItem={eating}
        mealSlot={null}
        mealSlots={mealSlots}
        onHide={() => setEating(null)}
        onLogged={refreshAfterLog}
        onPantryItemsCleared={showUsedUp}
        onLevelChanges={showLevelCheck}
      />
      {levelCheckDialog}
    </div>
  )
}
