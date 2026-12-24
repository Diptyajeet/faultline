import { idSchema } from '@faultline/shared'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { currentUser } from '@/server/auth'
import { accountsEnabled } from '@/server/config'
import { getDb } from '@/server/db'
import { findAccess } from '@/server/designs'
import { DesignLoader } from './loader'

export const metadata: Metadata = { title: 'Design', robots: { index: false } }

export default async function DesignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ template?: string }> }) {
  const { id } = await params
  const { template } = await searchParams
  if (!idSchema.safeParse(id).success) notFound()
  const person = await currentUser()
  const access = accountsEnabled() ? await findAccess(await getDb(), id, person?.id ?? null) : null
  const design = access && { role: access.role, linkRole: access.row.linkRole, title: access.row.title, design: access.row.design, document: access.row.document }
  return <DesignLoader id={id} template={template} known={{ design, person, accounts: accountsEnabled() }} />
}
