'use client'
import dynamic from 'next/dynamic'
import type { ComponentProps } from 'react'
import { EditorLoading, Opening } from '@/components/editor/editor-loading'
import type { OpenDesign } from '@/components/editor/open-design'

/** The editor needs the browser's canvas, storage and workers, so it is not rendered on the server. */
const Editor = dynamic(() => import('@/components/editor/open-design').then((module) => module.OpenDesign), { ssr: false, loading: () => <EditorLoading /> })

export function DesignLoader(props: ComponentProps<typeof OpenDesign>) {
  return <Opening value={{ name: `canvas-${props.id}`, design: props.known.design?.design }}><Editor {...props} /></Opening>
}
