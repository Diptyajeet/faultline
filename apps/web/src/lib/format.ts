import { MICROS_PER_SECOND } from '@faultline/engine'

export function formatCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 10_000) return `${Math.round(value / 1000)}K`
  if (value >= 1000) return Math.round(value).toLocaleString('en')
  return value > 0 && value < 10 ? value.toFixed(1) : String(Math.round(value))
}

export function formatMs(ms: number): string {
  if (ms >= 10_000) return `${Math.round(ms / 1000)} s`
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`
  return ms > 0 && ms < 10 ? `${ms.toFixed(1)} ms` : `${Math.round(ms)} ms`
}

export function formatPercent(share: number): string {
  const percent = share * 100
  return percent > 0 && percent < 10 ? `${percent.toFixed(1)}%` : `${Math.round(percent)}%`
}

/** 75.3 seconds becomes 1:15.3 */
export function formatTime(micros: number, tenths = true): string {
  const total = Math.max(0, micros) / MICROS_PER_SECOND
  const minutes = Math.floor(total / 60)
  const seconds = total - minutes * 60
  const text = tenths ? (Math.floor(seconds * 10) / 10).toFixed(1) : String(Math.floor(seconds))
  return `${minutes}:${text.padStart(tenths ? 4 : 2, '0')}`
}

export const formatMoney = (dollars: number): string => `$${Math.round(dollars).toLocaleString('en')}`
