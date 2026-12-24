/** The list of designs that were opened on this device. The designs themselves are in IndexedDB. */
export type LocalDesign = { id: string; title: string; openedAt: number }
const KEY = 'faultline-designs'

export function localDesigns(): LocalDesign[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(list)) return []
    return list.filter((item): item is LocalDesign => typeof item?.id === 'string' && typeof item?.title === 'string' && typeof item?.openedAt === 'number')
  } catch {
    return []
  }
}

function save(list: LocalDesign[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 100)))
  } catch {
    // Storage may be full or blocked. The list is only a convenience.
  }
}

export function rememberDesign(id: string, title: string): void {
  save([{ id, title, openedAt: Date.now() }, ...localDesigns().filter((design) => design.id !== id)])
}

export function forgetDesign(id: string): void {
  save(localDesigns().filter((design) => design.id !== id))
  indexedDB.deleteDatabase(`design-${id}`)
}
