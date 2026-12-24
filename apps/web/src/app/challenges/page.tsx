import { CHALLENGES } from '@faultline/challenges'
import type { Metadata } from 'next'
import Link from 'next/link'
import { ViewTransition } from 'react'
import { BestScore } from '@/components/challenge/best-score'
import { Thumbnail } from '@/components/dashboard/thumbnail'
import { AccountLinks } from '@/components/ui/account-links'
import { SiteHeader } from '@/components/ui/site-header'
import { currentUser } from '@/server/auth'
import { getDb } from '@/server/db'
import { bestScores } from '@/server/designs'

export const metadata: Metadata = { title: 'Challenges', description: 'Six systems that fail. Change them until they hold, within a budget.' }

export default async function ChallengesPage() {
  const user = await currentUser()
  const best = user && !user.isGuest ? await bestScores(await getDb(), user.id) : null
  return (
    <>
      <SiteHeader><AccountLinks here="challenges" /></SiteHeader>
      <main className="mx-auto max-w-6xl px-5 pt-6 pb-24">
        <h1 className="text-[36px] leading-tight">Challenges</h1>
        <p className="mt-1 mb-7 max-w-[60ch] text-soft">Each of these systems fails. Change it until it holds, without spending more than the budget. Your design runs five times, and the worst run counts.</p>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
          {CHALLENGES.map((challenge) => (
            <li key={challenge.id} className="rounded-lg border border-line bg-surface transition-colors hover:border-line-strong">
              <Link href={`/challenges/${challenge.id}`} className="flex h-full flex-col rounded-lg">
                <ViewTransition name={`canvas-${challenge.id}`} share="auto" default="none"><div className="h-32 overflow-hidden rounded-t-lg border-b border-line bg-ground p-3"><Thumbnail design={challenge.start} /></div></ViewTransition>
                <h2 className="px-4 pt-3 text-[18px]">{challenge.title}</h2>
                <p className="flex-1 px-4 pt-0.5 pb-3 text-soft">{challenge.summary}</p>
                <div className="flex justify-between border-t border-line px-4 py-2.5"><BestScore id={challenge.id} known={best ? best[challenge.id] ?? 0 : undefined} /><span className="caption">${challenge.goals.budget} a month</span></div>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </>
  )
}
