// Stub so the tests fail on assertions; the real planner follows in the next commit.
export type Source = 'manual' | 'open_food_facts' | 'usda'
export type SheetRow = {
  id: number; name: string; slug: string; source: Source; externalId: string | null; dateAdded: string
  alternativeNames: string; parentSheetId: number | null; defaultChildSheetId: number | null
  calories: number | null; protein: number | null; carbs: number | null; fat: number | null; fiber: number | null
}
export type DbFood = {
  id: number; name: string; slug: string | null; source: Source; externalId: string | null; dateAdded: string | null
  isParent: boolean; parentFoodId: number | null; defaultChildFoodId: number | null
  calories: number | null; protein: number | null; carbs: number | null; fat: number | null; fiber: number | null
}
export type Snapshot = { foods: DbFood[]; altNames: { foodId: number; name: string }[] }
export type ParentRef = { id: number } | { name: string }
export const BRAND_PARENT_NAMES: string[] = []
export function parseSheetCsv(_csv: string): SheetRow[] {
  return []
}
export function planFoodsV2(_rows: SheetRow[], _snapshot: Snapshot, _mode: 'source' | 'other') {
  return {
    parentInserts: [] as { name: string; slug: string }[],
    foodUpdates: [] as { foodId: number; name?: string; parent?: ParentRef | null }[],
    defaultChildren: [] as { parent: ParentRef; childFoodId: number }[],
    altNames: [] as { foodId: number; name: string; source: 'sheet' | 'rename' }[],
    changeCount: -1,
    report: {
      mismatched: [] as { sheetId: number }[], unmatched: [] as { sheetId: number }[],
      invalid: [] as { sheetId: number; reason: string }[], tooLong: [] as { sheetId: number; name: string }[],
      nutritionDiffs: [] as { sheetId: number; foodId: number }[], duplicateNames: [] as { name: string; foodIds: number[] }[],
    },
  }
}
