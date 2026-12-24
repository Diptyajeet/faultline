import { findChallenge } from '@faultline/challenges'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ChallengeLoader } from './loader'

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const challenge = findChallenge((await params).id)
  return { title: challenge?.title, description: challenge?.summary }
}

export default async function ChallengePage({ params }: Props) {
  const challenge = findChallenge((await params).id)
  if (!challenge) notFound()
  return <ChallengeLoader id={challenge.id} design={challenge.start} />
}
