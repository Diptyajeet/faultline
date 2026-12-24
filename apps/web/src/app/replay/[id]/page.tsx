import { idSchema } from '@faultline/shared'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ReplayLoader } from './loader'

export const metadata: Metadata = { title: 'Replay', robots: { index: false } }

export default async function ReplayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!idSchema.safeParse(id).success) notFound()
  return <ReplayLoader id={id} />
}
