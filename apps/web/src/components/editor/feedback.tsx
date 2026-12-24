'use client'
import { describeEvent, makeNamer } from '@faultline/shared'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { useSession, useUi } from './session'

export function Toasts() {
  const toasts = useUi((ui) => ui.toasts)
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex flex-col items-center gap-2" role="status">
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.p key={toast.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ type: 'spring', duration: 0.28, bounce: 0.15 }}
            className={`panel max-w-md bg-raised px-3 py-2 text-[13px] ${toast.tone === 'bad' ? 'border-failing' : ''}`}>{toast.text}</motion.p>
        ))}
      </AnimatePresence>
    </div>
  )
}

/** Reads important events to screen readers: at most one sentence every three seconds, and only while playing. */
export function Announcer() {
  const { simulator } = useSession()
  const [text, setText] = useState('')
  const told = useRef({ until: 0, run: '' })
  useEffect(() => {
    const timer = setInterval(() => {
      const { recording, record, simTime, playing } = simulator
      if (!recording || !record) return
      if (told.current.run !== record.runId) told.current = { until: 0, run: record.runId }
      const from = told.current.until
      told.current.until = simTime
      if (!playing || simTime < from) return
      const nameOf = makeNamer(record.design)
      const news = recording.events.filter((event) => event.time > from && event.time <= simTime)
        .map((event) => describeEvent(event, nameOf)).filter((step) => step && step.tone !== 'neutral')
      if (news.length > 0) setText(news.length > 3 ? `${news.slice(0, 2).map((step) => step!.text).join(' ')} And ${news.length - 2} more events.` : news.map((step) => step!.text).join(' '))
    }, 3000)
    return () => clearInterval(timer)
  }, [simulator])
  return <p className="sr-only" aria-live="polite">{text}</p>
}
