'use client'
import { Moon, Sun } from 'lucide-react'

export function ThemeButton() {
  const toggle = (): void => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'
    document.documentElement.dataset.theme = next
    document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`
  }
  return (
    <button type="button" className="icon-button" aria-label="Switch between light and dark" title="Light or dark" onClick={toggle}>
      <Sun size={16} className="in-data-[theme=light]:hidden" /><Moon size={16} className="hidden in-data-[theme=light]:block" />
    </button>
  )
}
