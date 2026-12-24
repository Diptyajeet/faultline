'use client'
import { KIND_INFO, NODE_KINDS } from '@faultline/shared'
import { KindGlyph } from '@/components/ui/glyphs'
import { addComponent, freePlace } from './actions'
import { KIND_MIME } from './canvas'
import { useSession } from './session'

/** Drag a component onto the canvas, or press it to add it next to the selected one. */
export function Palette() {
  const session = useSession()
  return (
    <nav aria-label="Components" className="flex w-[104px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-line bg-surface p-1.5">
      {NODE_KINDS.map((kind, i) => (
        <button
          key={kind} type="button" draggable title={`${KIND_INFO[kind].summary} (${i + 1})`} aria-label={`Add ${KIND_INFO[kind].label}`}
          onDragStart={(event) => {
            event.dataTransfer.setData(KIND_MIME, kind)
            event.dataTransfer.effectAllowed = 'copy'
          }}
          onClick={() => addComponent(session, kind, freePlace(session))}
          className="flex cursor-grab flex-col items-center gap-1 rounded-md px-1 py-2.5 text-[12px] text-soft transition-colors hover:bg-raised hover:text-ink active:cursor-grabbing"
        >
          <KindGlyph kind={kind} size={21} />{KIND_INFO[kind].label}
        </button>
      ))}
    </nav>
  )
}
