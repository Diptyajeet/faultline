import { idSchema } from '@faultline/shared'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { DesignLoader } from './loader'

export const metadata: Metadata = { title: 'Design', robots: { index: false } }

export default async function DesignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ template?: string }> }) {
  const { id } = await params
  const { template } = await searchParams
  if (!idSchema.safeParse(id).success) notFound()
  return <DesignLoader id={id} template={template} />
}
