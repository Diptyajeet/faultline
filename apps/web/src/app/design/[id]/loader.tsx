'use client'
import dynamic from 'next/dynamic'

/** The editor needs the browser's canvas, storage and workers, so it is not rendered on the server. */
export const DesignLoader = dynamic(() => import('@/components/editor/open-design').then((module) => module.OpenDesign), {
  ssr: false,
  loading: () => <p role="status" className="flex h-dvh items-center justify-center text-soft">Opening the design…</p>,
})
