import type { Metadata } from 'next'
import { AccountDesigns } from '@/components/dashboard/account-designs'
import { DeviceDesignsLoader } from '@/components/dashboard/device-designs-loader'
import { AccountLinks } from '@/components/ui/account-links'
import { SiteHeader } from '@/components/ui/site-header'
import { currentUser } from '@/server/auth'
import { accountsEnabled } from '@/server/config'
import { getDb } from '@/server/db'
import { listDesigns } from '@/server/designs'

export const metadata: Metadata = { title: 'Your designs', robots: { index: false } }

export default async function DesignsPage() {
  const user = await currentUser()
  const hasAccount = user !== null && !user.isGuest
  const rows = hasAccount ? await listDesigns(await getDb(), user.id) : []
  return (
    <>
      <SiteHeader><a href="/new" className="button button-strong">New design</a><AccountLinks here="designs" /></SiteHeader>
      <main className="mx-auto max-w-6xl px-5 pt-6 pb-24">
        <h1 className="text-[36px] leading-tight">Your designs</h1>
        <p className="mt-1 mb-7 text-soft">
          {hasAccount ? `Signed in as ${user.name}.` : accountsEnabled() ? <>These are saved on this device only. <a href="/sign-in" className="text-ink underline underline-offset-2">Sign in</a> to keep them in an account.</> : 'These are saved on this device.'}
        </p>
        {hasAccount ? <AccountDesigns cards={rows.map((row) => ({ id: row.id, title: row.title, design: row.design, changedAt: row.updatedAt.getTime() }))} /> : <DeviceDesignsLoader />}
      </main>
    </>
  )
}
