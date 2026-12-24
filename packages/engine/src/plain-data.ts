/** The engine keeps its state in plain data, so copying and hashing need no special cases. */
export type Plain =
  | number
  | boolean
  | string
  | null
  | readonly Plain[]
  | Float64Array
  | Int32Array
  | Uint32Array
  | Map<number, number>
  | { readonly [key: string]: Plain }

export function deepCopy<T>(value: T): T {
  return copy(value) as T
}

function copy(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) return value.map(copy)
  if (value instanceof Float64Array || value instanceof Int32Array || value instanceof Uint32Array) return value.slice()
  if (value instanceof Map) return new Map(value)
  const result: Record<string, unknown> = {}
  for (const key of Object.keys(value)) result[key] = copy((value as Record<string, unknown>)[key])
  return result
}

/** A 53-bit checksum. It finds differences between runs; it is not for security. */
export class Hasher {
  private a = 0x811c9dc5
  private b = 0x1b873593

  number(value: number): void {
    // Whole numbers go in as two halves. Fractions are scaled first; the scale is a power of two, so it is exact.
    const scaled = Number.isInteger(value) ? value : value * 1048576
    const high = Math.floor(scaled / 4294967296)
    this.word(scaled - high * 4294967296)
    this.word(high)
    if (scaled !== value) this.word(0x5bd1e995)
  }

  private word(value: number): void {
    this.a = Math.imul(this.a ^ value, 0x01000193)
    this.a ^= this.a >>> 15
    this.b = Math.imul(this.b ^ value, 0x85ebca6b)
    this.b ^= this.b >>> 13
  }

  plain(value: unknown): void {
    if (typeof value === 'number') this.number(value)
    else if (typeof value === 'boolean') this.word(value ? 1 : 2)
    else if (typeof value === 'string') for (let i = 0; i < value.length; i++) this.word(value.charCodeAt(i))
    else if (value === null || value === undefined) this.word(3)
    else if (Array.isArray(value) || ArrayBuffer.isView(value)) {
      const list = value as unknown as ArrayLike<unknown>
      this.word(list.length)
      for (let i = 0; i < list.length; i++) this.plain(list[i])
    } else if (value instanceof Map) {
      this.word(value.size)
      for (const [key, entry] of value) {
        this.plain(key)
        this.plain(entry)
      }
    } else {
      const record = value as Record<string, unknown>
      for (const key of Object.keys(record).sort()) this.plain(record[key])
    }
  }

  digest(): string {
    const hex = (word: number): string => (word >>> 0).toString(16).padStart(8, '0')
    return hex(this.a) + hex(this.b)
  }
}
