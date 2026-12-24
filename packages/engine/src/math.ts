/**
 * Math.log and Math.cos may round differently in different browsers, which
 * would make two people see different runs. These versions use only + - * /,
 * and IEEE 754 fixes the result of those exactly.
 */

const LN_2 = 0.6931471805599453

/** Natural logarithm for 0 < x <= 1. */
export function ln(x: number): number {
  // Write x as m / 2^halvings with m in [0.75, 1.5), so ln x = ln m - halvings * ln 2.
  let m = x
  let halvings = 0
  while (m < 0.75) {
    m *= 2
    halvings++
  }
  // ln m = 2 * (s + s^3/3 + s^5/5 + ...) with s = (m - 1) / (m + 1). Here |s| <= 0.2.
  const s = (m - 1) / (m + 1)
  const s2 = s * s
  const series =
    1 + s2 * (1 / 3 + s2 * (1 / 5 + s2 * (1 / 7 + s2 * (1 / 9 + s2 * (1 / 11 + s2 * (1 / 13 + s2 * (1 / 15)))))))
  return 2 * s * series - halvings * LN_2
}

/** A smooth 0 -> 1 -> 0 wave with period 1. Close to (1 - cos(2 pi x)) / 2. */
export function wave(x: number): number {
  const phase = x - Math.floor(x)
  const distance = phase < 0.5 ? phase * 2 : (1 - phase) * 2
  return distance * distance * (3 - 2 * distance)
}
