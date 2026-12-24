import Link from 'next/link'
import { SiteHeader } from '@/components/ui/site-header'

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-5 pt-20">
        <h1 className="text-[34px]">Nothing here</h1>
        <p className="mt-2 max-w-[50ch] text-soft">This page does not exist, or it is private and you do not have access to it.</p>
        <Link href="/" className="button mt-6">Go to the start</Link>
      </main>
    </>
  )
}
