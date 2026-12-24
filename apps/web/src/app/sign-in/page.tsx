import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { SiteHeader } from '@/components/ui/site-header'
import { currentUser } from '@/server/auth'
import { accountsEnabled, githubEnabled } from '@/server/config'
import { SignInForm } from './form'

export const metadata: Metadata = { title: 'Sign in' }

export default async function SignInPage() {
  if (!accountsEnabled()) notFound()
  const user = await currentUser()
  if (user && !user.isGuest) redirect('/designs')
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-sm px-5 pt-12 pb-24"><SignInForm github={githubEnabled()} /></main>
    </>
  )
}
