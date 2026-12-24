'use client'
import { useSyncExternalStore } from 'react'

/** A value that components can watch. Enough for this app, so no state library is needed. */
export class Store<T extends object> {
  private readonly listeners = new Set<() => void>()
  constructor(private value: T) {}

  readonly get = (): T => this.value

  set(change: Partial<T>): void {
    this.value = { ...this.value, ...change }
    this.listeners.forEach((listener) => listener())
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

/** The selector must return a stable value: a primitive, or an object kept in the store. */
export function useStore<T extends object, S>(store: Store<T>, select: (value: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => select(store.get()), () => select(store.get()))
}
