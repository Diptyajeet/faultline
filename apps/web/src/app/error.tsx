'use client'
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-6xl px-5 pt-24">
      <h1 className="text-[34px]">This page stopped working</h1>
      <p className="mt-2 max-w-[50ch] text-soft">Designs are saved on this device as you edit, so your work should still be there. Try again, or reload the page.</p>
      <button type="button" className="button button-strong mt-6" onClick={reset}>Try again</button>
    </main>
  )
}
