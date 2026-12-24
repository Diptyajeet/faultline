'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { deleteDesign, duplicateDesign, renameDesign } from '@/app/designs/actions'
import { forgetDesign, localDesigns } from '@/lib/local-designs'
import { moveToAccount } from '@/room/move-to-account'
import type { Card } from './designs'
import { DesignGrid } from './designs'

/** Designs in the account. Work that was made on this device before signing in moves here first. */
export function AccountDesigns({ cards }: { cards: Card[] }) {
  const router = useRouter()
  const [message, setMessage] = useState('')
  useEffect(() => {
    const local = localDesigns()
    if (local.length === 0) return
    let isCurrent = true
    setMessage(`Moving ${local.length === 1 ? 'one design' : `${local.length} designs`} from this device to your account…`)
    void moveToAccount(local.map((design) => design.id)).then((failed) => {
      if (!isCurrent) return
      setMessage(failed === 0 ? 'The designs from this device are now in your account.' : `${failed} of your designs could not be moved. They are still on this device. Reload to try again.`)
      router.refresh()
    })
    return () => {
      isCurrent = false
    }
  }, [router])
  return (
    <>
      {message && <p role="status" className="mb-5 rounded-md border border-line bg-raised px-3 py-2">{message}</p>}
      <DesignGrid cards={cards} actions={{
        rename: renameDesign,
        duplicate: duplicateDesign,
        remove: async (id) => {
          const done = await deleteDesign(id)
          if (done) forgetDesign(id)
          return done
        },
      }} />
    </>
  )
}
