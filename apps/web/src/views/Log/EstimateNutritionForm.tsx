'use client'

import type { Macros } from '@forkful/core/types/FoodLogEntry'
import { ESTIMATE_FIELDS, ESTIMATE_MAX_CALORIES, ESTIMATE_MAX_GRAMS } from '@forkful/core/utils/estimatedMacros'

interface EstimateNutritionFormProps {
  values: Record<keyof Macros, string>
  onChange: (key: keyof Macros, value: string) => void
  onSkip: () => void
}

// The Estimate nutrition step of the Log dialog (ADR-0025 amendment): the five macros as text fields,
// calories required and the rest optional (blank counts as 0). It applies to this entry only.
export default function EstimateNutritionForm({ values, onChange, onSkip }: EstimateNutritionFormProps) {
  return (
    <fieldset className="log-food-estimate">
      <legend>Estimate nutrition for this entry</legend>
      <div className="log-food-estimate-fields">
        {ESTIMATE_FIELDS.map(({ key, label }) => (
          <label key={key} className="log-field">
            <span>{label}</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={key === 'calories' ? ESTIMATE_MAX_CALORIES : ESTIMATE_MAX_GRAMS}
              step="any"
              className="text-input"
              value={values[key]}
              required={key === 'calories'}
              onChange={(e) => onChange(key, e.target.value)}
            />
          </label>
        ))}
      </div>
      <p className="log-food-take-note">Calories are required (up to 99,999); macros go up to 9,999 g, and blank ones count as 0. Your Food and Recipe are not changed.</p>
      <button type="button" className="log-food-back" onClick={onSkip}>
        Skip estimate
      </button>
    </fieldset>
  )
}
