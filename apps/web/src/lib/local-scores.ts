/** Best results on this device, so that guests see their progress. Only for display. */
const KEY = 'faultline-scores'

export function localScores(): Record<string, number> {
  try {
    const scores: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (typeof scores !== 'object' || scores === null) return {}
    return Object.fromEntries(Object.entries(scores).filter(([, points]) => Number.isInteger(points) && points >= 0 && points <= 100))
  } catch {
    return {}
  }
}

export function rememberScore(challengeId: string, points: number): void {
  const scores = localScores()
  if (points <= (scores[challengeId] ?? 0)) return
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...scores, [challengeId]: points }))
  } catch {
    // Without storage the result is still shown once.
  }
}
