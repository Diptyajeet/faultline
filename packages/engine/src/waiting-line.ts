/** First in, first out. Kept as plain data so that snapshots copy it like everything else. */
export type WaitingLine = { calls: number[]; head: number }

export const createLine = (): WaitingLine => ({ calls: [], head: 0 })
export const lineLength = (line: WaitingLine): number => line.calls.length - line.head

export function joinLine(line: WaitingLine, call: number): void {
  line.calls.push(call)
}

/** Takes the first call, or returns -1 when nobody waits. */
export function leaveLine(line: WaitingLine): number {
  if (line.head === line.calls.length) return -1
  const call = line.calls[line.head++]
  // Drop the used part once it is most of the array, so the cost is spread out.
  if (line.head > 64 && line.head * 2 > line.calls.length) {
    line.calls = line.calls.slice(line.head)
    line.head = 0
  }
  return call
}
