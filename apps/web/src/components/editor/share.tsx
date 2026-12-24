'use client'
import { Check, Link2, Share2 } from 'lucide-react'
import { useState } from 'react'
import { setLinkRole } from '@/app/designs/actions'
import { Modal } from '@/components/ui/modal'
import { useStore } from '@/lib/store'
import type { LinkRole, OpenedDesign } from '@/room/opened-design'
import { currentReplay } from './actions'
import { useRun, useSession, useUi } from './session'

const CHOICES: [LinkRole, string, string][] = [
  ['none', 'Only me', 'The link does not work for others.'],
  ['viewer', 'Anyone with the link can watch', 'They see your changes and your runs.'],
  ['editor', 'Anyone with the link can edit', 'They can also change it, run it and break it.'],
]

export function ShareButton() {
  const { ui } = useSession()
  return <button type="button" className="button" onClick={() => ui.set({ dialog: 'share' })}><Share2 size={14} aria-hidden />Share</button>
}

export function ShareDialog({ room }: { room: OpenedDesign }) {
  const { ui } = useSession()
  const open = useUi((state) => state.dialog === 'share')
  return <Modal title="Share" open={open} onClose={() => ui.set({ dialog: null })}><ShareForm room={room} /></Modal>
}

function ShareForm({ room }: { room: OpenedDesign }) {
  const session = useSession()
  const run = useRun()
  const role = useStore(room.state, (state) => state.role)
  const linkRole = useStore(room.state, (state) => state.linkRole)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [replayLink, setReplayLink] = useState('')

  /** Runs one step at a time, and says so when it fails. */
  const attempt = async (step: () => Promise<boolean>): Promise<void> => {
    setBusy(true)
    setProblem('')
    try {
      if (!await room.prepareSharing() || !await step()) setProblem('That did not work. Please check your connection and try again.')
    } catch {
      setProblem('That did not work. Please check your connection and try again.')
    }
    setBusy(false)
  }
  const choose = (next: LinkRole): Promise<void> => attempt(async () => {
    const done = await setLinkRole(room.id, next)
    if (done) room.state.set({ linkRole: next })
    return done
  })
  const shareRun = (): Promise<void> => attempt(async () => {
    const response = await fetch('/api/replays', { method: 'POST', body: JSON.stringify(currentReplay(session)) })
    if (!response.ok) return false
    const { id } = await response.json() as { id: string }
    setReplayLink(`${location.origin}/replay/${id}`)
    return true
  })

  return (
    <div className="flex flex-col gap-5 overflow-y-auto p-4">
      {role === 'owner' ? (
        <fieldset disabled={busy} className="flex flex-col gap-1">
          <legend className="mb-2 text-[13px] text-soft">This design</legend>
          {CHOICES.map(([value, label, help]) => (
            <label key={value} className="flex cursor-pointer gap-2.5 rounded-md px-2 py-1.5 hover:bg-raised">
              <input type="radio" name="link-role" value={value} checked={linkRole === value} onChange={() => void choose(value)} className="mt-1 accent-(--ink)" />
              <span><span className="block font-medium">{label}</span><span className="caption">{help}</span></span>
            </label>
          ))}
        </fieldset>
      ) : <p className="text-soft">Only the owner can decide who may open this design. You can pass on the link you have.</p>}
      {(linkRole !== 'none' || role !== 'owner') && <CopyLink label="Link to this design" link={`${location.origin}/design/${room.id}`} />}
      <section className="flex flex-col gap-2 border-t border-line pt-4">
        <h3 className="text-[15px]">Share this run</h3>
        <p className="text-soft">Makes a replay that anyone with the link can watch and nobody can change.</p>
        {replayLink ? <CopyLink label="Link to the replay" link={replayLink} />
          : <button type="button" className="button self-start" disabled={busy || !run} onClick={() => void shareRun()}>Make a replay link</button>}
        {!run && <p className="caption">Press Play first.</p>}
      </section>
      {problem && <p role="alert" className="text-failing">{problem}</p>}
    </div>
  )
}

function CopyLink({ label, link }: { label: string; link: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex gap-2">
      <input readOnly aria-label={label} value={link} className="input" onFocus={(event) => event.target.select()} />
      <button type="button" className="button button-strong" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}>
        {copied ? <Check size={14} aria-hidden /> : <Link2 size={14} aria-hidden />}{copied ? 'Copied' : 'Copy link'}
      </button>
    </div>
  )
}
