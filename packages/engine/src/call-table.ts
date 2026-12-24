/** What the receiving component is doing with a call. */
export const Phase = {
  /** Waiting before a retry, or travelling to the receiver. */
  Travelling: 0,
  /** In the receiver's waiting line. */
  Waiting: 1,
  /** Using one of the receiver's slots. */
  Working: 2,
  /** The receiver is waiting for its own downstream call. */
  Calling: 3,
  /** The receiver has finished. */
  Finished: 4,
} as const

const FIELDS = ['generation', 'edge', 'node', 'parent', 'parentGeneration', 'attempt', 'step', 'server', 'key',
  'isWrite', 'phase', 'callerDone', 'receiverDone', 'succeeded', 'reason'] as const
type Field = (typeof FIELDS)[number]

/**
 * Every call that is currently alive. One row is one attempt: a retry gets a new row.
 *
 * A caller that times out stops waiting, but the receiver keeps working on the
 * abandoned call. So each side finishes separately, and a row is reused only
 * when both have. `generation` goes up on reuse, which lets an old event notice
 * that its call no longer exists.
 */
export class CallTable {
  private capacity = 0
  private used = 0
  private freeList: number[] = []

  generation = new Int32Array(0)
  /** Connection the call travels on, or -1 for work that starts inside a component. */
  edge = new Int32Array(0)
  /** Component that receives the call. */
  node = new Int32Array(0)
  /** The call that caused this one, or -1. */
  parent = new Int32Array(0)
  parentGeneration = new Int32Array(0)
  attempt = new Int32Array(0)
  /** How many downstream calls have finished. */
  step = new Int32Array(0)
  /** Instance or database server that is doing the work. */
  server = new Int32Array(0)
  key = new Int32Array(0)
  isWrite = new Int32Array(0)
  phase = new Int32Array(0)
  callerDone = new Int32Array(0)
  receiverDone = new Int32Array(0)
  succeeded = new Int32Array(0)
  reason = new Int32Array(0)
  startedAt = new Float64Array(0)
  arrivedAt = new Float64Array(0)

  constructor() {
    this.resize(1024)
  }

  /** Number of rows in use, including abandoned work. */
  get alive(): number {
    return this.used - this.freeList.length
  }

  /** Rows with a number below this may be in use. */
  get rowLimit(): number {
    return this.used
  }

  add(edge: number, node: number, parent: number, attempt: number, now: number): number {
    const call = this.freeList.pop() ?? this.used++
    if (call >= this.capacity) this.resize(this.capacity * 2)
    this.edge[call] = edge
    this.node[call] = node
    this.parent[call] = parent
    this.parentGeneration[call] = parent < 0 ? 0 : this.generation[parent]
    this.attempt[call] = attempt
    this.step[call] = 0
    this.server[call] = -1
    this.key[call] = parent < 0 ? 0 : this.key[parent]
    this.isWrite[call] = parent < 0 ? 0 : this.isWrite[parent]
    this.phase[call] = Phase.Travelling
    this.callerDone[call] = 0
    this.receiverDone[call] = 0
    this.succeeded[call] = 0
    this.reason[call] = 0
    this.startedAt[call] = now
    this.arrivedAt[call] = now
    return call
  }

  isCurrent(call: number, generation: number): boolean {
    return this.generation[call] === generation
  }

  /** Whether the call that caused this one is still being worked on. */
  parentIsAlive(call: number): boolean {
    const parent = this.parent[call]
    if (parent < 0 || this.generation[parent] !== this.parentGeneration[call]) return false
    return this.receiverDone[parent] === 0
  }

  releaseIfFinished(call: number): void {
    if (this.callerDone[call] === 0 || this.receiverDone[call] === 0) return
    this.generation[call]++
    this.phase[call] = Phase.Finished
    this.node[call] = -1
    this.freeList.push(call)
  }

  private resize(capacity: number): void {
    this.capacity = capacity
    for (const field of FIELDS) {
      const larger = new Int32Array(capacity)
      larger.set(this[field].subarray(0, capacity))
      this[field] = larger
    }
    const startedAt = new Float64Array(capacity)
    startedAt.set(this.startedAt.subarray(0, capacity))
    this.startedAt = startedAt
    const arrivedAt = new Float64Array(capacity)
    arrivedAt.set(this.arrivedAt.subarray(0, capacity))
    this.arrivedAt = arrivedAt
  }

  snapshot(): CallTableSnapshot {
    const columns = {} as Record<Field, Int32Array>
    for (const field of FIELDS) columns[field] = this[field].slice(0, this.used)
    return {
      used: this.used,
      freeList: Int32Array.from(this.freeList),
      columns,
      startedAt: this.startedAt.slice(0, this.used),
      arrivedAt: this.arrivedAt.slice(0, this.used),
    }
  }

  restore(saved: CallTableSnapshot): void {
    let capacity = 1024
    while (capacity < saved.used) capacity *= 2
    this.capacity = capacity
    this.used = saved.used
    this.freeList = Array.from(saved.freeList)
    for (const field of FIELDS) {
      this[field] = new Int32Array(capacity)
      this[field].set(saved.columns[field])
    }
    this.startedAt = new Float64Array(capacity)
    this.startedAt.set(saved.startedAt)
    this.arrivedAt = new Float64Array(capacity)
    this.arrivedAt.set(saved.arrivedAt)
  }
}

export type CallTableSnapshot = {
  used: number
  freeList: Int32Array
  columns: Record<Field, Int32Array>
  startedAt: Float64Array
  arrivedAt: Float64Array
}
