import type { Room } from './room'

export type Env = {
  ROOMS: DurableObjectNamespace<Room>
  /** Shared with the web server, which signs room tokens with it. */
  ROOM_SECRET: string
  ALLOWED_ORIGINS: string
}
