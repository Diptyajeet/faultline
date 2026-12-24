'use client'
import { NODE_KINDS } from '@faultline/shared'
import { useReactFlow } from '@xyflow/react'
import { useEffect } from 'react'
import { addComponent, copySelected, freePlace, injectFault, paste, playFromStart, removeSelected, stepFrames, togglePlay } from './actions'
import { useSession } from './session'

export function useShortcuts(): void {
  const session = useSession()
  const flow = useReactFlow()
  useEffect(() => {
    const { ui, doc } = session
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement
      const command = event.ctrlKey || event.metaKey
      if (command && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        return ui.set({ dialog: ui.get().dialog === 'commands' ? null : 'commands' })
      }
      if (ui.get().dialog || target.closest('input, textarea, select, [contenteditable], [role=dialog], [role=menu]')) return
      const key = event.key.toLowerCase()
      const action = command ? withCommand(key, event.shiftKey) : alone(key, target)
      if (!action) return
      event.preventDefault()
      action()
    }

    const withCommand = (key: string, shift: boolean): (() => void) | undefined => ({
      z: () => session.canEdit && (shift ? doc.undoManager.redo() : doc.undoManager.undo()),
      y: () => session.canEdit && doc.undoManager.redo(),
      // Leave normal copying alone when text is selected.
      c: window.getSelection()?.toString() ? undefined : () => copySelected(session),
      v: () => void paste(session),
      a: () => ui.set({ selected: doc.read().nodes.map((node) => node.id) }),
    } as Record<string, (() => void) | undefined>)[key]

    const alone = (key: string, target: HTMLElement): (() => void) | undefined => {
      const [selected] = ui.get().selected
      const isEdge = doc.read().edges.some((edge) => edge.id === selected)
      const kind = NODE_KINDS[Number(key) - 1]
      if (kind) return () => void addComponent(session, kind, freePlace(session))
      return ({
        // On a button, Space presses the button.
        ' ': target.closest('button, summary, a') ? undefined : () => togglePlay(session),
        r: () => playFromStart(session),
        ',': () => stepFrames(session, -1),
        '.': () => stepFrames(session, 1),
        k: selected ? () => injectFault(session, isEdge ? 'cutConnection' : 'killComponent', selected) : undefined,
        h: selected ? () => injectFault(session, 'heal', selected) : undefined,
        f: () => void flow.fitView({ padding: '12%', duration: 250 }),
        c: () => ui.set({ charts: !ui.get().charts }),
        l: () => ui.set({ dialog: 'list' }),
        '?': () => ui.set({ dialog: 'shortcuts' }),
        delete: () => removeSelected(session),
        backspace: () => removeSelected(session),
        escape: () => ui.set({ selected: [] }),
      } as Record<string, (() => void) | undefined>)[key]
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [flow, session])
}
