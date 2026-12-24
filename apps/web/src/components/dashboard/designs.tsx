'use client'
import type { Design } from '@faultline/shared'
import { Copy, EllipsisVertical, Pencil, Search, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { DropdownMenu } from 'radix-ui'
import { useMemo, useState, useTransition, ViewTransition } from 'react'
import { Modal } from '@/components/ui/modal'
import { Thumbnail } from './thumbnail'

export type Card = { id: string; title: string; changedAt: number; design: Design | null }
export type CardActions = {
  rename(id: string, title: string): Promise<boolean>
  duplicate(id: string): Promise<boolean>
  remove(id: string): Promise<boolean>
}

/** A searchable grid of designs. The same for designs in an account and on this device. */
export function DesignGrid({ cards, actions }: { cards: Card[]; actions: CardActions }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<{ what: 'rename' | 'delete'; card: Card } | null>(null)
  const [problem, setProblem] = useState('')
  const [pending, start] = useTransition()
  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return cards.filter((card) => words.every((word) => card.title.toLowerCase().includes(word)))
  }, [cards, query])

  const attempt = (action: () => Promise<boolean>): void => start(async () => {
    setProblem('')
    try {
      if (await action()) return setOpen(null)
    } catch {
      // Told below, like any other failure.
    }
    setProblem('That did not work. Please check your connection and try again.')
  })

  if (cards.length === 0) return (
    <div className="rounded-lg border border-dashed border-line-strong px-6 py-14 text-center">
      <h2 className="text-[20px]">No designs yet</h2>
      <p className="mt-1 mb-4 text-soft">Start with an empty canvas, or take the online shop and break it.</p>
      <div className="flex justify-center gap-2"><a href="/new" className="button button-strong">New design</a><a href="/new?template=shop" className="button">Online shop</a></div>
    </div>
  )
  return (
    <>
      <label className="relative mb-5 block max-w-xs">
        <span className="sr-only">Search designs</span>
        <Search size={14} className="absolute top-2.5 left-2.5 text-faint" aria-hidden />
        <input type="search" className="input h-9 pl-8" placeholder="Search designs" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {problem && !open && <p role="alert" className="mb-4 text-failing">{problem}</p>}
      {found.length === 0 && <p className="text-soft">No design matches “{query}”.</p>}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4" aria-busy={pending}>
        {found.map((card) => (
          <li key={card.id} className="group relative rounded-lg border border-line bg-surface transition-colors hover:border-line-strong">
            <Link href={`/design/${card.id}`} prefetch={false} className="block rounded-lg">
              <ViewTransition name={`canvas-${card.id}`} share="auto" default="none"><div className="aspect-[16/9] overflow-hidden rounded-t-lg border-b border-line bg-ground p-3">{card.design && <Thumbnail design={card.design} />}</div></ViewTransition>
              <span className="block truncate pt-2.5 pr-11 pl-3.5 text-[15px] font-medium">{card.title}</span>
              <span className="caption block px-3.5 pb-3">{new Date(card.changedAt).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            </Link>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger className="icon-button absolute right-2 bottom-3" aria-label={`Actions for ${card.title}`}><EllipsisVertical size={16} /></DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content align="end" sideOffset={4} className="panel z-20 min-w-40 bg-raised p-1">
                  <MenuItem onSelect={() => setOpen({ what: 'rename', card })}><Pencil size={14} aria-hidden />Rename</MenuItem>
                  <MenuItem onSelect={() => attempt(() => actions.duplicate(card.id))}><Copy size={14} aria-hidden />Duplicate</MenuItem>
                  <MenuItem onSelect={() => setOpen({ what: 'delete', card })}><Trash2 size={14} aria-hidden />Delete</MenuItem>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </li>
        ))}
      </ul>
      <Modal title="Rename design" open={open?.what === 'rename'} onClose={() => setOpen(null)}>
        <form className="flex flex-col gap-4 p-4" action={(data) => attempt(() => actions.rename(open!.card.id, String(data.get('title'))))}>
          <label className="flex flex-col gap-1.5 text-soft">Title<input name="title" className="input h-9" required maxLength={60} defaultValue={open?.card.title} /></label>
          {problem && <p role="alert" className="text-failing">{problem}</p>}
          <button className="button button-strong self-end" disabled={pending}>Rename</button>
        </form>
      </Modal>
      <Modal title="Delete design" open={open?.what === 'delete'} onClose={() => setOpen(null)}>
        <div className="flex flex-col gap-4 p-4">
          <p>Delete “{open?.card.title}”? It disappears for everyone who has the link. This cannot be undone.</p>
          {problem && <p role="alert" className="text-failing">{problem}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="button" onClick={() => setOpen(null)}>Keep it</button>
            <button type="button" className="button button-danger" disabled={pending} onClick={() => attempt(() => actions.remove(open!.card.id))}>Delete</button>
          </div>
        </div>
      </Modal>
    </>
  )
}

const MenuItem = ({ children, onSelect }: { children: React.ReactNode; onSelect: () => void }) => (
  <DropdownMenu.Item onSelect={onSelect} className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] outline-none data-highlighted:bg-surface">{children}</DropdownMenu.Item>
)
