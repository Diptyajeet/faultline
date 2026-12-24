import { newId, TEMPLATES } from '@faultline/shared'
import type { NextRequest } from 'next/server'

/** Makes a fresh id and opens it. Nothing is stored until the editor does so. Link here with <a>, not <Link>. */
export function GET(request: NextRequest): Response {
  const template = request.nextUrl.searchParams.get('template')
  const known = TEMPLATES.some((each) => each.id === template)
  // A relative address stays correct behind any proxy.
  return new Response(null, { status: 307, headers: { Location: `/design/${newId()}${known ? `?template=${template}` : ''}`, 'Cache-Control': 'no-store' } })
}
