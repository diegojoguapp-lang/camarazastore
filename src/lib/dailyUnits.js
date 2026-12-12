export const dailyUnitGoal = 20

export function dailyUnitProgress(value) {
  if (value == null || value === '') return null
  const sold = Number(value)
  if (!Number.isSafeInteger(sold) || sold < 0) return null
  const missing = Math.max(0, dailyUnitGoal - sold)
  const extra = Math.max(0, sold - dailyUnitGoal)
  return {
    sold, missing, extra,
    percent: Math.round(sold * 100 / dailyUnitGoal),
    filled: Math.min(sold, dailyUnitGoal)
  }
}
