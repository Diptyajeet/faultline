'use client'
import type { Design } from '@faultline/shared'
import { createContext, use, ViewTransition } from 'react'
import { Thumbnail } from '@/components/dashboard/thumbnail'

/** What is already known about the design while the editor loads. */
export const Opening = createContext<{ name?: string; design?: Design | null }>({})

/**
 * The outline of the editor. Coming from a card, its picture grows into the
 * place of the canvas and stays there until the real canvas is ready.
 */
export function EditorLoading({ text = 'Opening the design…' }: { text?: string }) {
  const { name, design } = use(Opening)
  const canvas = (
    <div className="relative min-w-0 flex-1 bg-ground">
      {design && design.nodes.length > 0 && <div className="absolute inset-0 p-[7%]"><Thumbnail design={design} /></div>}
      <p className={design ? 'sr-only' : 'flex h-full items-center justify-center px-5 text-center text-soft'}>{text}</p>
    </div>
  )
  return (
    <div className="flex h-dvh flex-col" role="status">
      <div className="h-12 shrink-0 border-b border-line bg-surface" />
      <div className="flex min-h-0 flex-1">
        <div className="w-[104px] shrink-0 border-r border-line bg-surface max-md:hidden" />
        {name ? <ViewTransition name={name} share="auto" default="none">{canvas}</ViewTransition> : canvas}
        <div className="w-[300px] shrink-0 border-l border-line bg-surface max-lg:hidden" />
      </div>
      <div className="h-28 shrink-0 border-t border-line bg-surface" />
    </div>
  )
}
