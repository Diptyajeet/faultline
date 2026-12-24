/**
 * What the browser and the room say to each other. Every message is binary and
 * starts with one of these numbers.
 */
export const Message = {
  /** Both ways: document contents, in the format of y-protocols/sync. */
  Sync: 0,
  /** Both ways: one person's cursor, selection and name, in the format of y-protocols/awareness. */
  Awareness: 1,
  /** To the room: my clock. Back: the same number and the room's clock. */
  Clock: 2,
  /** From the room: somebody came in, so please repeat your awareness. */
  Hello: 3,
  /** From the room: the person with this Yjs client id left. */
  Left: 4,
} as const

/** Sent as text and answered without waking the room. */
export const PING = 'ping'
export const PONG = 'pong'
/** The WebSocket subprotocol. The token travels as a second one, because browsers cannot set headers here. */
export const SUBPROTOCOL = 'faultline.v1'

/** Reasons for closing a connection. */
export const CloseCode = {
  /** The role changed or the visit became too long: ask for a new token. */
  Renew: 4401,
  RoomFull: 4403,
  RoomDeleted: 4404,
  TooLarge: 4413,
  TooFast: 4429,
  BadMessage: 4400,
} as const

export const ROOM_LIMITS = {
  people: 30,
  /** Bytes in one message. The first message after working offline can be large. */
  messageBytes: 512 * 1024,
  documentBytes: 2 * 1024 * 1024,
  awarenessBytes: 4096,
  messagesPerSecond: 50,
  burst: 200,
  /** After this time a connection must be renewed, which checks the person's role again. */
  visitMs: 60 * 60 * 1000,
} as const
