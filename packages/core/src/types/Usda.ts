export interface USDANutrient {
  nutrientId: number
  nutrientName: string
  value: number
  unitName: string
}

export interface USDAFoodItem {
  fdcId: number
  description: string
  dataType: string
  foodNutrients: USDANutrient[]
  servingSize?: number
  servingSizeUnit?: string
}

export interface USDABrandedItem extends USDAFoodItem {
  brandOwner?: string
  brandName?: string
  gtinUpc?: string
  householdServingFullText?: string
}
