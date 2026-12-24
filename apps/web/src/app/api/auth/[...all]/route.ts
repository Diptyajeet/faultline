import { toNextJsHandler } from 'better-auth/next-js'
import { getAuth } from '@/server/auth'
import { accountsEnabled } from '@/server/config'

const handle = async (request: Request): Promise<Response> =>
  accountsEnabled() ? (await getAuth()).handler(request) : new Response('Not found', { status: 404 })

export const { GET, POST } = toNextJsHandler(handle)
