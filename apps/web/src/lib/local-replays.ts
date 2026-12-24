import type { Replay } from '@faultline/shared'
import { newId, replaySchema } from '@faultline/shared'

/** Replays saved on this device. Each is a few kilobytes, so local storage is enough. */
export type LocalReplay = Replay & { id: string }
const KEY = 'faultline-replays'
const MOST = 40

export function localReplays(): LocalReplay[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(list)) return []
    return list.flatMap(({ id, ...rest }) => {
      const replay = replaySchema.safeParse(rest)
      return typeof id === 'string' && replay.success ? [{ id, ...replay.data }] : []
    })
  } catch {
    return []
  }
}

function save(list: LocalReplay[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MOST)))
    return true
  } catch {
    return false
  }
}

/** Gives back the new id, or null when the browser does not allow saving. */
export function rememberReplay(replay: Replay): string | null {
  const id = newId()
  return save([{ id, ...replay }, ...localReplays()]) ? id : null
}

export const forgetReplay = (id: string): boolean => save(localReplays().filter((replay) => replay.id !== id))
