import type { Food } from './Food'

export type Ingredient = {
  food: Food
  quantity: number
  calories: number
  servingUnit: string
}