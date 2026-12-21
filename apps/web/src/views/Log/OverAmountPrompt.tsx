'use client'

import { useId } from 'react'
import { pantryLeftText } from '@forkful/core/utils/pantryLogNote'
import { formatAmountWithUnit } from '@forkful/core/utils/unitConversion'
import { isValidRemainingAmount } from '@forkful/core/utils/pantryRemaining'

export type RemainingChoice = 'all' | 'some'

type Props = {
  amountLeft: number
  unit: string | null
  choice: RemainingChoice
  value: string
  onChoice: (choice: RemainingChoice) => void
  onValue: (value: string) => void
}

/** The amount the user typed for "I still have some left", or null when it is blank or not a usable number. */
export function parseRemaining(value: string, amountLeft: number): number | null {
  if (value.trim() === '') return null
  const n = Number(value)
  return isValidRemainingAmount(n, amountLeft) ? n : null
}

/**
 * The confirm step's prompt when a log takes more than the Pantry Item holds (#565 slice B, replaces the #631
 * heads-up): the item was used up, or the user says how much is still left, in the item's own unit.
 */
export default function OverAmountPrompt({ amountLeft, unit, choice, value, onChoice, onValue }: Props) {
  const name = useId()
  // The plural unit word ("cups"), for the label next to the field.
  const unitWord = formatAmountWithUnit(2, unit).split(' ').slice(1).join(' ')
  const invalid = choice === 'some' && value.trim() !== '' && parseRemaining(value, amountLeft) === null
  return (
    <fieldset className="log-food-overdraw">
      <legend className="log-food-overdraw-title">{`Only ${pantryLeftText(amountLeft, unit).replace(/ left$/, '')} left.`}</legend>
      <label className="log-food-overdraw-option">
        <input type="radio" name={name} checked={choice === 'all'} onChange={() => onChoice('all')} />
        <span>I used it all up</span>
      </label>
      <div className="log-food-overdraw-option log-food-overdraw-some">
        <input id={`${name}-some`} type="radio" name={name} checked={choice === 'some'} onChange={() => onChoice('some')} />
        <span className="log-food-overdraw-text">
          <label htmlFor={`${name}-some`}>I still have some left:</label>
          <span className="log-food-overdraw-field">
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={amountLeft}
              step="any"
              className="log-food-overdraw-input"
              aria-label="Amount left"
              value={value}
              disabled={choice !== 'some'}
              onChange={(e) => onValue(e.target.value)}
            />
            <span className="log-food-overdraw-unit">{unitWord}</span>
          </span>
        </span>
      </div>
      {invalid && <p className="log-food-overdraw-error" role="alert">{`Enter an amount from 0 to ${amountLeft}.`}</p>}
    </fieldset>
  )
}
