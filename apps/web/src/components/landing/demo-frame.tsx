'use client'
import dynamic from 'next/dynamic'

/** Loaded after the text is on screen, so the page itself stays fast. The frame keeps its size meanwhile. */
const Demo = dynamic(() => import('./demo'), { ssr: false, loading: () => <p className="flex h-full items-center justify-center text-soft">Starting the simulation…</p> })

export const DemoFrame = () => (
  <section aria-label="Live demo: an online shop loses its database" className="h-[600px] overflow-hidden rounded-lg border border-line bg-ground md:h-[min(620px,68vh)]"><Demo /></section>
)
