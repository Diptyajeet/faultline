'use client'
import { X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import type { ReactNode } from 'react'

export function Modal({ title, open, onClose, children, wide = false, hideTitle = false }: { title: string; open: boolean; onClose: () => void; children: ReactNode; wide?: boolean; hideTitle?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content aria-describedby={undefined} className={`panel fixed top-[12vh] left-1/2 z-50 flex max-h-[76vh] w-[calc(100vw-24px)] -translate-x-1/2 flex-col ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>
          <div className={hideTitle ? 'sr-only' : 'flex items-center justify-between border-b border-line py-2 pr-2 pl-4'}>
            <Dialog.Title className="text-[16px]">{title}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Close"><X size={16} /></Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
