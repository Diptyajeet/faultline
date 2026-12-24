'use client'
import type { Design } from '@faultline/shared'
import dynamic from 'next/dynamic'
import { EditorLoading, Opening } from '@/components/editor/editor-loading'

const Challenge = dynamic(() => import('@/components/challenge/open-challenge').then((module) => module.OpenChallenge), { ssr: false, loading: () => <EditorLoading text="Opening the challenge…" /> })

export function ChallengeLoader({ id, design }: { id: string; design: Design }) {
  return <Opening value={{ name: `canvas-${id}`, design }}><Challenge id={id} /></Opening>
}
