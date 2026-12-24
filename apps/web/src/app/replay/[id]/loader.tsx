'use client'
import dynamic from 'next/dynamic'

export const ReplayLoader = dynamic(() => import('@/components/editor/open-replay').then((module) => module.OpenReplay), {
  ssr: false,
  loading: () => <p role="status" className="flex h-dvh items-center justify-center text-soft">Opening the replay…</p>,
})
