'use client'
import { NODE_KINDS, KIND_INFO, makeNamer, SPEEDS } from '@faultline/shared'
import { NodeColumn } from '@faultline/engine'
import { useReactFlow } from '@xyflow/react'
import { X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { STATUS_NAMES } from '@/components/ui/glyphs'
import { formatPercent } from '@/lib/format'
import { addComponent, copySelected, FAULT_LABELS, faultsFor, freePlace, injectFault, paste, playFromStart, removeSelected, saveReplay, seek, setSpeed, togglePlay } from './actions'
import { Replays } from './replays'
import type { Session } from './session'
import { useDesign, useMoment, useSession, useUi } from './session'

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

export function Dialogs() {
  const { ui } = useSession()
  const dialog = useUi((state) => state.dialog)
  const close = (): void => ui.set({ dialog: null })
  return (
    <>
      <Modal title="Commands" hideTitle open={dialog === 'commands'} onClose={close}><Commands onDone={close} /></Modal>
      <Modal title="Keyboard shortcuts" open={dialog === 'shortcuts'} onClose={close}><Shortcuts /></Modal>
      <Modal title="List view" wide open={dialog === 'list'} onClose={close}><ListView onDone={close} /></Modal>
      <Modal title="Replays on this device" open={dialog === 'replays'} onClose={close}><Replays /></Modal>
    </>
  )
}

type Command = { name: string; keys?: string; run: () => void }

function useCommands(): Command[] {
  const session = useSession()
  const flow = useReactFlow()
  const design = useDesign()
  const selected = useUi((ui) => ui.selected)
  const { simulator } = useMoment()
  const { ui, doc, canEdit, canRun, canBreak } = session
  const commands: Command[] = []
  if (canRun) commands.push(
    { name: simulator.playing ? 'Pause' : 'Play', keys: 'Space', run: () => togglePlay(session) },
    { name: 'Restart', keys: 'R', run: () => playFromStart(session) },
    { name: 'Go to the start', run: () => seek(session, 0) },
    ...SPEEDS.map((speed) => ({ name: `Speed ${speed}x`, run: () => setSpeed(session, speed) })),
  )
  if (canRun && canBreak) for (const item of [...design.nodes, ...design.edges]) {
    const name = makeNamer(design)(item.id)
    const kind = 'kind' in item ? item.kind : 'edge'
    for (const fault of [...faultsFor(kind), 'heal' as const]) {
      commands.push({ name: `${name}: ${FAULT_LABELS[fault].toLowerCase()}`, run: () => injectFault(session, fault, item.id) })
    }
  }
  if (canBreak && doc.readRun()) commands.push({ name: 'Save a replay of this run', run: () => saveReplay(session) })
  if (canEdit) commands.push(
    ...NODE_KINDS.map((kind, i) => ({ name: `Add ${KIND_INFO[kind].label.toLowerCase()}`, keys: String(i + 1), run: () => void addComponent(session, kind, freePlace(session)) })),
    { name: 'Undo my last change', keys: 'Ctrl Z', run: () => doc.undoManager.undo() },
    { name: 'Redo', keys: 'Ctrl Shift Z', run: () => doc.undoManager.redo() },
    { name: 'Paste', keys: 'Ctrl V', run: () => void paste(session) },
  )
  if (selected.length > 0) commands.push({ name: 'Copy selected', keys: 'Ctrl C', run: () => copySelected(session) })
  if (selected.length > 0 && canEdit) commands.push({ name: 'Delete selected', keys: 'Delete', run: () => removeSelected(session) })
  commands.push(
    { name: 'Select everything', keys: 'Ctrl A', run: () => ui.set({ selected: design.nodes.map((node) => node.id) }) },
    { name: 'Show the whole design', keys: 'F', run: () => void flow.fitView({ padding: '12%', duration: 250 }) },
    { name: 'Show or hide charts', keys: 'C', run: () => ui.set({ charts: !ui.get().charts }) },
    { name: 'Open the list view', keys: 'L', run: () => ui.set({ dialog: 'list' }) },
    { name: 'Open saved replays', run: () => ui.set({ dialog: 'replays' }) },
    { name: 'Keyboard shortcuts', keys: '?', run: () => ui.set({ dialog: 'shortcuts' }) },
    ...design.nodes.map((node) => ({ name: `Select ${node.name}`, run: () => ui.set({ selected: [node.id] }) })),
  )
  return commands
}

function Commands({ onDone }: { onDone: () => void }) {
  const commands = useCommands()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = commands.filter((command) => words.every((word) => command.name.toLowerCase().includes(word))).slice(0, 40)
  const run = (command: Command | undefined): void => {
    if (!command) return
    onDone()
    command.run()
  }
  return (
    <>
      <input
        autoFocus value={query} placeholder="Type a command or a component" role="combobox" aria-expanded aria-controls="commands" aria-label="Search commands"
        aria-activedescendant={found[active] ? `command-${active}` : undefined}
        className="h-12 border-b border-line bg-transparent px-4 text-[15px] outline-none placeholder:text-faint"
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') run(found[active])
          else if (event.key === 'ArrowDown') setActive(Math.min(found.length - 1, active + 1))
          else if (event.key === 'ArrowUp') setActive(Math.max(0, active - 1))
          else return
          event.preventDefault()
        }}
      />
      <ul id="commands" role="listbox" aria-label="Commands" className="min-h-0 overflow-y-auto p-1.5">
        {found.map((command, i) => (
          <li
            key={command.name} id={`command-${i}`} role="option" aria-selected={i === active}
            ref={i === active ? (element) => element?.scrollIntoView({ block: 'nearest' }) : undefined}
            onPointerMove={() => setActive(i)} onClick={() => run(command)}
            className={`flex cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 ${i === active ? 'bg-raised' : 'text-soft'}`}
          >
            {command.name}{command.keys && <Keys keys={command.keys} />}
          </li>
        ))}
        {found.length === 0 && <li className="px-2.5 py-3 text-soft">No command matches “{query}”.</li>}
      </ul>
    </>
  )
}

const Keys = ({ keys }: { keys: string }) => (
  <span className="flex gap-1">{keys.split(' ').map((key) => <kbd key={key} className="rounded-sm border border-line-strong px-1.5 font-sans text-[11.5px] text-soft">{key}</kbd>)}</span>
)

const SHORTCUTS: [string, string][] = [
  ['Play or pause', 'Space'], ['Restart', 'R'], ['One frame back or forward', ', .'], ['Commands', 'Ctrl K'],
  ['Add a component', '1 – 7'], ['Kill the selected component', 'K'], ['Repair the selected component', 'H'],
  ['Undo', 'Ctrl Z'], ['Redo', 'Ctrl Shift Z'], ['Copy and paste', 'Ctrl C / V'], ['Delete', 'Delete'], ['Select everything', 'Ctrl A'],
  ['Select several', 'Shift + drag'], ['Move the focused component', 'Arrow keys'], ['Show the whole design', 'F'], ['Charts', 'C'], ['List view', 'L'],
]

function Shortcuts() {
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 overflow-y-auto p-4">
      {SHORTCUTS.map(([name, keys]) => <div key={name} className="contents"><dt className="text-soft">{name}</dt><dd><Keys keys={keys} /></dd></div>)}
    </dl>
  )
}

/** The design as a table: the same information as the canvas, in reading order. */
function ListView({ onDone }: { onDone: () => void }) {
  const session = useSession()
  const design = useDesign()
  const { recording, frame } = useMoment()
  const nameOf = makeNamer(design)
  if (design.nodes.length === 0) return <p className="p-4 text-soft">This design is empty.</p>
  return (
    <div className="overflow-auto p-4">
      <table className="w-full text-left text-[13px]">
        <thead className="text-soft"><tr>{['Name', 'Kind', 'State', 'Busy', 'Calls', ''].map((title) => <th key={title} scope="col" className="pr-3 pb-2 font-medium">{title || <span className="sr-only">Action</span>}</th>)}</tr></thead>
        <tbody>
          {design.nodes.map((node) => {
            const isLive = recording !== null && frame >= 0 && recording.has(node.id)
            const targets = design.edges.filter((edge) => edge.from === node.id).map((edge) => nameOf(edge.to))
            return (
              <tr key={node.id} className="border-t border-line align-top">
                <th scope="row" className="py-2 pr-3 font-medium">{node.name}</th>
                <td className="py-2 pr-3">{KIND_INFO[node.kind].label}</td>
                <td className="py-2 pr-3">{isLive ? STATUS_NAMES[recording.node(frame, node.id, NodeColumn.Status)] : 'Not running'}</td>
                <td className="tabular py-2 pr-3">{isLive ? formatPercent(recording.node(frame, node.id, NodeColumn.Utilisation)) : '–'}</td>
                <td className="py-2 pr-3">{targets.join(', ') || 'Nothing'}</td>
                <td className="py-1 text-right"><button type="button" className="button h-7" onClick={() => selectAndClose(session, node.id, onDone)}>Open<span className="sr-only"> {node.name}</span></button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function selectAndClose(session: Session, id: string, onDone: () => void): void {
  session.ui.set({ selected: [id] })
  onDone()
}
