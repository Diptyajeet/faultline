'use client'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { formatTime } from '@/lib/format'
import { forgetReplay, localReplays } from '@/lib/local-replays'

/** The replays saved on this device. */
export function Replays() {
  const [replays, setReplays] = useState(localReplays)
  if (replays.length === 0) return <p className="p-4 text-soft">Nothing saved yet. Run a design, then press Save a replay.</p>
  return (
    <ul className="overflow-y-auto p-2">
      {replays.map((replay) => (
        <li key={replay.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-raised">
          <a href={`/replay/${replay.id}`} className="min-w-0 flex-1">
            <span className="block truncate font-medium">{replay.title}</span>
            <span className="caption">{new Date(replay.savedAt).toLocaleString()}, saved at {formatTime(replay.run.playback.simTime)}, {replay.run.faults.length} faults</span>
          </a>
          <button type="button" className="icon-button" aria-label={`Delete the replay of ${replay.title}`} onClick={() => {
            forgetReplay(replay.id)
            setReplays(localReplays())
          }}><Trash2 size={15} /></button>
        </li>
      ))}
    </ul>
  )
}
