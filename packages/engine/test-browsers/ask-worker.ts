import path from 'node:path'
import type { Page } from '@playwright/test'
import { build } from 'esbuild'

/** Bundles the engine into a Web Worker inside a real browser page and sends it one question. */
export async function askWorker(page: Page, question: 'hash' | 'speed'): Promise<string | number> {
  const bundle = await build({
    entryPoints: [path.join(import.meta.dirname, 'worker.ts')],
    bundle: true, write: false, format: 'iife', target: 'es2022', minify: true,
    // fast-check is only imported for types and generators that the worker never calls.
    treeShaking: true,
  })
  return page.evaluate(({ code, question }) => new Promise<string | number>((resolve, reject) => {
    const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
    worker.onmessage = (event) => resolve(event.data as string | number)
    worker.onerror = (event) => reject(new Error(event.message))
    worker.postMessage(question)
  }), { code: bundle.outputFiles[0].text, question })
}
