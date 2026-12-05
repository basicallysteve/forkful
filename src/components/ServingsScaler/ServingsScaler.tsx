'use client'

import './servings-scaler.scss'

type Props = {
  recipeServes: number
  servings: number
  onChange: (servings: number) => void
}

// View-only servings stepper: it never changes the saved recipe.
export default function ServingsScaler({ recipeServes, servings, onChange }: Props) {
  return (
    <div className="servings-scaler">
      <span className="servings-scaler-label">Serves</span>
      <button type="button" className="servings-scaler-btn" aria-label="Decrease servings" disabled={servings <= 1} onClick={() => onChange(servings - 1)}>−</button>
      <span className="servings-scaler-value">{servings}</span>
      <button type="button" className="servings-scaler-btn" aria-label="Increase servings" onClick={() => onChange(servings + 1)}>+</button>
      <span className="servings-scaler-base">(recipe: {recipeServes})</span>
      <button type="button" className="servings-scaler-reset" disabled={servings === recipeServes} onClick={() => onChange(recipeServes)}>↺ Reset</button>
    </div>
  )
}
