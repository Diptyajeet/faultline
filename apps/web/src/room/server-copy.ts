import type { Design, DesignDoc } from '@faultline/shared'
import { DesignDoc as Doc } from '@faultline/shared'
import { fromBase64, toBase64 } from 'lib0/buffer'
import * as Y from 'yjs'

/**
 * The web server's copy of a design. `document` is the Yjs document itself. If
 * the room is still empty, a visitor starts from this copy. They must continue
 * the same document: a new one with equal contents would be a second history,
 * and merging the two would lose changes.
 */
export type ServerCopy = { title: string; design: Design; document: string | null }

/** The server refuses more than 400,000 characters. The design alone always fits. */
const MOST_CHARACTERS = 350_000

export function writeCopy(doc: DesignDoc): string {
  const copy: ServerCopy = { title: doc.title, design: doc.read(), document: toBase64(Y.encodeStateAsUpdate(doc.doc)) }
  const body = JSON.stringify(copy)
  return body.length <= MOST_CHARACTERS ? body : JSON.stringify({ ...copy, document: null })
}

/** Starts a fresh document from the server's copy, and does nothing to any other. */
export function startFromCopy(doc: DesignDoc, copy: ServerCopy): void {
  if (!doc.isFresh) return
  // The room may know a newer title from the dashboard, although it has no design yet.
  const roomHasTitle = doc.meta.has('title')
  if (copy.document) {
    try {
      Y.applyUpdate(doc.doc, fromBase64(copy.document))
    } catch {
      // A damaged document. The plain copy is still good.
    }
  }
  if (doc.isFresh) Y.applyUpdate(doc.doc, plainDocument(copy))
  if (!roomHasTitle && doc.title !== copy.title) doc.setTitle(copy.title)
}

/** Everyone who starts from the same plain copy makes exactly the same document. */
function plainDocument({ title, design }: ServerCopy): Uint8Array {
  const plain = new Doc()
  let hash = 0
  for (const char of JSON.stringify([title, design])) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0
  // The upper half of the ids stays free for the room, whose changes win.
  plain.doc.clientID = hash >>> 1
  plain.fill(design, title)
  const update = Y.encodeStateAsUpdate(plain.doc)
  plain.destroy()
  return update
}
