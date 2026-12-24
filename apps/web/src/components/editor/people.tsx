'use client'
import { useStore } from '@/lib/store'
import type { OpenedDesign, RoomState } from '@/room/opened-design'

const initials = (name: string): string => {
  const words = name.trim().split(/\s+/)
  return (words.length > 1 ? words[0][0] + words.at(-1)![0] : name.slice(0, 2)).toUpperCase()
}

/** Who is here. Click somebody to follow what they look at. */
export function People({ room, following, onFollow }: { room: OpenedDesign; following: number | null; onFollow: (clientId: number | null) => void }) {
  const people = useStore(room.state, (state) => state.people)
  const shown = people.slice(0, 5)
  return (
    <ul className="flex items-center -space-x-1" aria-label="People in this room">
      {shown.map((person) => {
        const isFollowed = following === person.clientId
        return (
          <li key={person.clientId}>
            <button type="button" aria-pressed={isFollowed} aria-label={`Follow ${person.name}`} title={isFollowed ? `Stop following ${person.name}` : `Follow ${person.name}`}
              className="flex size-7 items-center justify-center rounded-full border-2 text-[11px] font-semibold text-[#141210]" style={{ background: person.color, borderColor: isFollowed ? 'var(--ink)' : 'var(--surface)' }}
              onClick={() => onFollow(isFollowed ? null : person.clientId)}>{initials(person.name)}</button>
          </li>
        )
      })}
      {people.length > shown.length && <li className="pl-2 text-[12px] text-soft">+{people.length - shown.length}</li>}
    </ul>
  )
}

const TEXT: Partial<Record<RoomState['live'], string>> = {
  offline: 'You are offline. Your changes are kept on this device and merged when you are back.',
  unavailable: 'Live collaboration is unavailable. Your work is saved on this device.',
  full: 'This room is full. You can work here, and your changes are merged when a place is free.',
}

/** Says something only when it matters. */
export function LiveNotice({ room }: { room: OpenedDesign }) {
  const live = useStore(room.state, (state) => state.live)
  const role = useStore(room.state, (state) => state.role)
  const text = TEXT[live] ?? (role === 'viewer' ? 'You can watch this design. Only its owner and editors can change or run it.' : null)
  return text && <p role="status" className="border-b border-line bg-raised px-3 py-1.5 text-[12.5px] text-soft">{text}</p>
}

export function SavedState({ room }: { room: OpenedDesign }) {
  const saved = useStore(room.state, (state) => state.saved)
  const text = { device: 'On this device', saving: 'Saving…', account: 'Saved', failed: 'Not saved online' }[saved]
  return <span className="caption mr-1 max-md:hidden" data-testid="saved">{text}</span>
}
