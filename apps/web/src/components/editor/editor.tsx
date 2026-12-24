'use client'
import { BRAND } from '@faultline/shared'
import { ReactFlowProvider } from '@xyflow/react'
import { Command, List, Redo2, Undo2 } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { BrandMark } from '@/components/ui/glyphs'
import { ThemeButton } from '@/components/ui/theme-button'
import type { Watchers } from './canvas'
import { Canvas } from './canvas'
import { Dialogs } from './dialogs'
import { Announcer, Toasts } from './feedback'
import { Inspector } from './inspector'
import { Palette } from './palette'
import type { Session } from './session'
import { SessionContext, useDesign, useSession, useTitle, useUi } from './session'
import { useWide } from './use-wide'
import { useShortcuts } from './shortcuts'
import { Transport } from './transport'

type Props = {
  session: Session
  /** Who is here, sharing, and similar. */
  toolbar?: ReactNode
  notice?: ReactNode
  watchers?: Watchers
  onPointer?: (point: { x: number; y: number } | null) => void
  overlay?: ReactNode
  /** Dialogs that belong to this kind of page. */
  children?: ReactNode
}

export function Editor({ session, ...rest }: Props) {
  return (
    <SessionContext value={session}>
      <ReactFlowProvider><Workspace {...rest} /></ReactFlowProvider>
    </SessionContext>
  )
}

function Workspace({ toolbar, notice, watchers, onPointer, overlay, children }: Omit<Props, 'session'>) {
  useShortcuts()
  const { canEdit, doc, simulator } = useSession()
  const design = useDesign()
  const selected = useUi((ui) => ui.selected)
  const wide = useWide()
  const [detailsOpen, setDetailsOpen] = useState(false)
  useEffect(() => {
    if (selected.length > 0) setDetailsOpen(true)
  }, [selected])
  useEffect(() => {
    // Browser tests and benchmarks look at the state of the page through this.
    Object.assign(window, { faultline: {
      hashAt: (time: number) => simulator.hashAt(time), simTime: () => simulator.simTime, design: () => doc.read(),
      dots: () => simulator.dotsShown, computedUntil: () => simulator.computedUntil,
    } })
  }, [doc, simulator])

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-3">
        <Link href="/" aria-label={`${BRAND.name} home`} className="mr-1 flex items-center"><BrandMark size={19} /></Link>
        <Title />
        {canEdit && <History />}
        <div className="ml-auto flex items-center gap-1">
          {toolbar}
          <HeaderButtons />
        </div>
      </header>
      {notice}
      <div className="flex min-h-0 flex-1">
        {canEdit && <Palette />}
        <main className="relative min-w-0 flex-1">
          <Canvas watchers={watchers} onPointer={onPointer}>{overlay}</Canvas>
          {design.nodes.length === 0 && <EmptyCanvas />}
          <Toasts />
          {!wide && <button type="button" className="button absolute top-3 right-3 z-10" aria-expanded={detailsOpen} onClick={() => setDetailsOpen(!detailsOpen)}>{detailsOpen ? 'Hide details' : 'Details'}</button>}
        </main>
        {wide && <aside aria-label="Details" className="w-[300px] shrink-0 overflow-y-auto border-l border-line bg-surface"><Inspector /></aside>}
      </div>
      <AnimatePresence>
        {detailsOpen && !wide && (
          <motion.aside aria-label="Details" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ type: 'spring', duration: 0.28, bounce: 0 }}
            className="max-h-[38dvh] shrink-0 overflow-y-auto border-t border-line bg-surface"><Inspector /></motion.aside>
        )}
      </AnimatePresence>
      <Transport />
      <Dialogs />
      {children}
      <Announcer />
    </div>
  )
}

function Title() {
  const { doc, canEdit } = useSession()
  const title = useTitle()
  return (
    <>
      <h1 className="sr-only">{title}</h1>
      <input key={title} aria-label="Title" defaultValue={title} disabled={!canEdit} maxLength={60}
        className="h-8 w-52 min-w-0 truncate rounded-md border border-transparent bg-transparent px-1.5 font-display text-[16px] font-semibold hover:border-line focus:border-line-strong disabled:hover:border-transparent"
        onBlur={(event) => event.target.value.trim() ? doc.setTitle(event.target.value) : (event.target.value = title)}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
    </>
  )
}

function History() {
  const { doc } = useSession()
  useDesign()
  return (
    <div className="flex max-md:hidden">
      <button type="button" className="icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!doc.undoManager.canUndo()} onClick={() => doc.undoManager.undo()}><Undo2 size={16} /></button>
      <button type="button" className="icon-button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!doc.undoManager.canRedo()} onClick={() => doc.undoManager.redo()}><Redo2 size={16} /></button>
    </div>
  )
}

function HeaderButtons() {
  const { ui } = useSession()
  return (
    <>
      <button type="button" className="icon-button" aria-label="List view" title="List view (L)" onClick={() => ui.set({ dialog: 'list' })}><List size={16} /></button>
      <button type="button" className="icon-button max-sm:hidden" aria-label="Commands" title="Commands (Ctrl+K)" onClick={() => ui.set({ dialog: 'commands' })}><Command size={16} /></button>
      <ThemeButton />
    </>
  )
}

function EmptyCanvas() {
  const { canEdit } = useSession()
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div className="max-w-sm text-center">
        <h2 className="text-[20px]">An empty canvas</h2>
        <p className="mt-1 text-soft">{canEdit ? 'Drag a component from the left, or press 1 to add traffic. Then pull a wire from one to the next.' : 'Nobody has added a component yet.'}</p>
      </div>
    </div>
  )
}
