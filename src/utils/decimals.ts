// True when `value` has at most two decimal places (numeric(10, 2) columns). The epsilon absorbs float
// noise such as 1.15 * 100 = 114.99999999999999.
export function hasAtMostTwoDecimals(value: number): boolean {
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6
}
