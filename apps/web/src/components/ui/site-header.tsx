import { BRAND } from '@faultline/shared'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { BrandMark } from './glyphs'
import { ThemeButton } from './theme-button'

export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-5">
      <Link href="/" className="mr-auto flex items-center gap-2.5 font-display text-[19px] font-semibold"><BrandMark />{BRAND.name}</Link>
      {children}
      <ThemeButton />
    </header>
  )
}
