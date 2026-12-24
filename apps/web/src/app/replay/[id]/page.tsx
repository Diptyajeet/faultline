import { idSchema } from '@faultline/shared'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { accountsEnabled } from '@/server/config'
import { getDb } from '@/server/db'
import { findReplay } from '@/server/designs'
import { ReplayLoader } from './loader'

export const metadata: Metadata = { title: 'Replay', robots: { index: false } }

export default async function ReplayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!idSchema.safeParse(id).success) notFound()
  // Replays that are saved on the visitor's device are found by the page itself.
  const shared = accountsEnabled() ? await findReplay(await getDb(), id) : null
  return <ReplayLoader id={id} shared={shared ?? undefined} />
}
