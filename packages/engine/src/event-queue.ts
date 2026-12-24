import type { Hasher } from './plain-data'

/**
 * The list of things that will happen, earliest first.
 *
 * It is a binary heap: a tree stored in an array where every parent comes
 * before its children. Adding and removing take about log2(n) steps. Events at
 * the same time leave in the order they were added, because each one gets a
 * sequence number.
 *
 * Fields live in typed arrays rather than objects, so a snapshot is a plain copy.
 */
export class EventQueue {
  private capacity = 1024
  /** heap[position] is the slot of an event. The fields below are indexed by slot. */
  private heap = new Int32Array(this.capacity)
  private time = new Float64Array(this.capacity)
  private order = new Float64Array(this.capacity)
  private type = new Int32Array(this.capacity)
  private first = new Int32Array(this.capacity)
  private second = new Int32Array(this.capacity)
  private size = 0
  private nextOrder = 0

  /** The event most recently removed by pop(). */
  readonly current = { time: 0, type: 0, a: 0, b: 0 }

  constructor() {
    this.fillFreeSlots(0)
  }

  get length(): number {
    return this.size
  }

  /** Time of the earliest event, or Infinity when nothing is waiting. */
  nextTime(): number {
    return this.size === 0 ? Infinity : this.time[this.heap[0]]
  }

  push(time: number, type: number, a: number, b: number): void {
    if (this.size === this.capacity) this.grow()
    // Positions past the end of the heap hold the free slots.
    const slot = this.heap[this.size]
    this.time[slot] = time
    this.order[slot] = this.nextOrder++
    this.type[slot] = type
    this.first[slot] = a
    this.second[slot] = b
    this.moveUp(this.size++, slot)
  }

  /** Removes the earliest event and puts it in `current`. */
  pop(): void {
    const slot = this.heap[0]
    this.current.time = this.time[slot]
    this.current.type = this.type[slot]
    this.current.a = this.first[slot]
    this.current.b = this.second[slot]
    const last = this.heap[--this.size]
    this.heap[this.size] = slot
    if (this.size > 0) this.moveDown(last)
  }

  private comesBefore(a: number, b: number): boolean {
    const difference = this.time[a] - this.time[b]
    return difference < 0 || (difference === 0 && this.order[a] < this.order[b])
  }

  private moveUp(start: number, slot: number): void {
    const heap = this.heap
    let position = start
    while (position > 0) {
      const parent = (position - 1) >> 1
      if (!this.comesBefore(slot, heap[parent])) break
      heap[position] = heap[parent]
      position = parent
    }
    heap[position] = slot
  }

  private moveDown(slot: number): void {
    const heap = this.heap
    let position = 0
    for (;;) {
      let child = position * 2 + 1
      if (child >= this.size) break
      if (child + 1 < this.size && this.comesBefore(heap[child + 1], heap[child])) child++
      if (!this.comesBefore(heap[child], slot)) break
      heap[position] = heap[child]
      position = child
    }
    heap[position] = slot
  }

  private fillFreeSlots(from: number): void {
    for (let i = from; i < this.capacity; i++) this.heap[i] = i
  }

  private grow(): void {
    const previous = this.capacity
    this.resize(previous * 2)
    this.fillFreeSlots(previous)
  }

  private resize(capacity: number): void {
    const larger = <T extends Int32Array | Float64Array>(old: T, fresh: T): T => {
      fresh.set(old.subarray(0, Math.min(old.length, capacity)))
      return fresh
    }
    this.capacity = capacity
    this.heap = larger(this.heap, new Int32Array(capacity))
    this.time = larger(this.time, new Float64Array(capacity))
    this.order = larger(this.order, new Float64Array(capacity))
    this.type = larger(this.type, new Int32Array(capacity))
    this.first = larger(this.first, new Int32Array(capacity))
    this.second = larger(this.second, new Int32Array(capacity))
  }

  /** Events are stored in heap order with slots renumbered 0..n, so only the used part is kept. */
  snapshot(): EventQueueSnapshot {
    const pick = <T extends Int32Array | Float64Array>(source: T, target: T): T => {
      for (let i = 0; i < this.size; i++) target[i] = source[this.heap[i]]
      return target
    }
    return {
      nextOrder: this.nextOrder,
      time: pick(this.time, new Float64Array(this.size)),
      order: pick(this.order, new Float64Array(this.size)),
      type: pick(this.type, new Int32Array(this.size)),
      first: pick(this.first, new Int32Array(this.size)),
      second: pick(this.second, new Int32Array(this.size)),
    }
  }

  restore(saved: EventQueueSnapshot): void {
    this.size = saved.time.length
    this.nextOrder = saved.nextOrder
    let capacity = 1024
    while (capacity < this.size) capacity *= 2
    this.resize(capacity)
    this.fillFreeSlots(0)
    this.time.set(saved.time)
    this.order.set(saved.order)
    this.type.set(saved.type)
    this.first.set(saved.first)
    this.second.set(saved.second)
  }

  hashInto(hasher: Hasher): void {
    hasher.plain(this.snapshot())
  }
}

export type EventQueueSnapshot = {
  nextOrder: number
  time: Float64Array
  order: Float64Array
  type: Int32Array
  first: Int32Array
  second: Int32Array
}
