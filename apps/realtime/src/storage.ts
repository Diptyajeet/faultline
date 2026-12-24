import * as Y from 'yjs'

/** After this many saved updates they are merged into one. */
const MERGE_AFTER = 100

/**
 * Keeps a document in the room's own SQLite database. Changes are appended,
 * which is cheap, and merged into a single row from time to time.
 */
export class RoomStorage {
  private rows = 0
  private bytes = 0

  constructor(private readonly storage: DurableObjectStorage) {
    storage.sql.exec('CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY AUTOINCREMENT, data BLOB NOT NULL)')
  }

  /** Size of what is stored. It is never smaller than the document itself. */
  get size(): number {
    return this.bytes
  }

  load(doc: Y.Doc): void {
    const updates = this.storage.sql.exec<{ data: ArrayBuffer }>('SELECT data FROM updates ORDER BY id').toArray().map((row) => new Uint8Array(row.data))
    this.rows = updates.length
    this.bytes = updates.reduce((sum, update) => sum + update.length, 0)
    if (updates.length > 0) Y.applyUpdate(doc, Y.mergeUpdates(updates), 'storage')
  }

  append(updates: Uint8Array[], doc: Y.Doc): void {
    if (updates.length === 0) return
    if (this.rows >= MERGE_AFTER) return this.replaceWith(Y.encodeStateAsUpdate(doc))
    const update = Y.mergeUpdates(updates)
    this.storage.sql.exec('INSERT INTO updates (data) VALUES (?)', update)
    this.rows++
    this.bytes += update.length
  }

  /** Writes the whole document as one row. It already contains the newest changes. */
  replaceWith(state: Uint8Array): void {
    this.storage.transactionSync(() => {
      this.storage.sql.exec('DELETE FROM updates')
      this.storage.sql.exec('INSERT INTO updates (data) VALUES (?)', state)
    })
    this.rows = 1
    this.bytes = state.length
  }
}
