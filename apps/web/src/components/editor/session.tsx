'use client'
import type { DesignSnapshot, FaultEvent } from '@faultline/engine'
import type { Design, DesignDoc, RunRecord } from '@faultline/shared'
import { createContext, use, useCallback, useSyncExternalStore } from 'react'
import { Store, useStore } from '@/lib/store'
import type { Recording } from '@/sim/recording'
import type { Simulator } from '@/sim/simulator'

export type Toast = { id: number; text: string; tone: 'plain' | 'bad' }
export type Ui = {
  /** Ids of selected components and connections. */
  selected: readonly string[]
  charts: boolean
  dialog: 'commands' | 'shortcuts' | 'list' | 'share' | 'replays' | null
  toasts: Toast[]
}
export const createUi = (): Store<Ui> => new Store<Ui>({ selected: [], charts: false, dialog: null, toasts: [] })

/** Everything the parts of one open design share. */
export type Session = {
  doc: DesignDoc
  simulator: Simulator
  ui: Store<Ui>
  /** False for viewers and on small screens. */
  canEdit: boolean
  /** False for viewers: they cannot play, scrub or break things for the room. */
  canRun: boolean
  /** False in a replay: it can be watched and scrubbed, but its run never changes. */
  canBreak: boolean
  /** In a challenge, every run uses this seed and contains these faults. */
  script?: { seed: number; faults(design: Design): FaultEvent[] }
}

export const SessionContext = createContext<Session | null>(null)

export function useSession(): Session {
  const session = use(SessionContext)
  if (!session) throw new Error('This component must be inside an open design.')
  return session
}

export function useDesign(): Design {
  const { doc } = useSession()
  const subscribe = useCallback((listener: () => void) => doc.onDesignChange(listener), [doc])
  return useSyncExternalStore(subscribe, () => doc.read(), () => doc.read())
}

export function useTitle(): string {
  const { doc } = useSession()
  const subscribe = useCallback((listener: () => void) => doc.onDesignChange(listener), [doc])
  return useSyncExternalStore(subscribe, () => doc.title, () => doc.title)
}

export function useRun(): RunRecord | null {
  const { doc } = useSession()
  const subscribe = useCallback((listener: () => void) => doc.onRunChange(listener), [doc])
  return useSyncExternalStore(subscribe, () => doc.readRun(), () => doc.readRun())
}

/** Re-renders whenever the shown moment moves to another frame. */
export function useMoment(): { recording: Recording | null; frame: number; simulator: Simulator } {
  const { simulator } = useSession()
  const subscribe = useCallback((listener: () => void) => simulator.onFrame(listener), [simulator])
  useSyncExternalStore(subscribe, simulator.getVersion, simulator.getVersion)
  return { recording: simulator.recording, frame: simulator.frame, simulator }
}

export function useUi<S>(select: (ui: Ui) => S): S {
  return useStore(useSession().ui, select)
}

let toastId = 0
export function showToast(ui: Store<Ui>, text: string, tone: Toast['tone'] = 'plain'): void {
  const toast = { id: toastId++, text, tone }
  ui.set({ toasts: [...ui.get().toasts.slice(-2), toast] })
  setTimeout(() => ui.set({ toasts: ui.get().toasts.filter((other) => other.id !== toast.id) }), 4500)
}

/** What matters to the simulation. Moving or renaming a component does not change a run. */
export function sameBehaviour(a: DesignSnapshot, b: DesignSnapshot): boolean {
  const essence = (design: DesignSnapshot): string => JSON.stringify([
    design.nodes.map(({ id, kind, config }) => [id, kind, Object.entries(config).sort()]),
    design.edges.map(({ id, from, to, config }) => [id, from, to, Object.entries(config).sort()]),
  ])
  return a === b || essence(a) === essence(b)
}
