'use client'
import type { AiReview, Change, Design, Finding } from '@faultline/shared'
import { describeChange, reviewDesign } from '@faultline/shared'
import { useEffect, useMemo, useState } from 'react'
import { applySuggestion, proveFinding, restart } from './actions'
import type { Session } from './session'
import { showToast, useSession } from './session'

/** Weak points of the design, found by fixed rules. Each can be proved with a run and fixed with one click. */
export function Review({ design }: { design: Design }) {
  const findings = useMemo(() => reviewDesign(design), [design])
  if (design.nodes.length === 0) return null
  return (
    <section className="border-b border-line p-4" aria-label="Weak points">
      <h3 className="mb-2 text-[13px] text-soft">Weak points</h3>
      {findings.length === 0
        ? <p className="text-[13px] text-soft">None of the usual ones. Break something and see.</p>
        : <ul className="flex flex-col divide-y divide-line">{findings.map((finding) => <FindingItem key={`${finding.rule}-${finding.target}`} finding={finding} />)}</ul>}
      {findings.length > 0 && <Explanation design={design} />}
    </section>
  )
}

/** The same faults hit the better design, so the difference is visible at once. */
function applyAndRepeat(session: Session, changes: readonly Change[]): boolean {
  if (!applySuggestion(session, changes)) return false
  const run = session.doc.readRun()
  if (run && restart(session, run.seed, run.faults)) showToast(session.ui, 'Changed. The same faults run again.')
  return true
}

function FindingItem({ finding }: { finding: Finding }) {
  const session = useSession()
  const { title, detail, fix } = finding
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <button type="button" className="text-left text-[14px] font-medium hover:underline" onClick={() => session.ui.set({ selected: [finding.target] })}>{title}</button>
      <p className="mt-0.5 text-[13px] text-soft">{detail}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="button h-7" disabled={!session.canRun} aria-label={`Prove it: ${title}`} onClick={() => proveFinding(session, finding)}>Prove it</button>
        <button type="button" className="button button-plain h-7" disabled={!session.canEdit} onClick={() => applyAndRepeat(session, fix.changes)}>{fix.text}</button>
      </div>
    </li>
  )
}

let offered: Promise<boolean> | undefined
/** Asked once for each visit. Without an answer the button simply stays away. */
const isOffered = (): Promise<boolean> =>
  offered ??= fetch('/api/review').then(async (response) => response.ok && (await response.json() as { enabled: boolean }).enabled).catch(() => false)

/** Optional: a language model explains the findings. It can only suggest; nothing changes without a click. */
function Explanation({ design }: { design: Design }) {
  const session = useSession()
  const [isAvailable, setAvailable] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [review, setReview] = useState<AiReview | null>(null)
  useEffect(() => void isOffered().then(setAvailable), [])
  if (!isAvailable) return null

  const ask = async (): Promise<void> => {
    setBusy(true)
    setProblem('')
    try {
      const response = await fetch('/api/review', { method: 'POST', body: JSON.stringify(design) })
      const answer = await response.json() as AiReview | { message: string }
      if ('message' in answer) setProblem(answer.message)
      else setReview(answer)
    } catch {
      setProblem('There was no answer. Please check your connection.')
    }
    setBusy(false)
  }
  const apply = (used: AiReview['suggestions'][number]): void => {
    if (applyAndRepeat(session, used.changes)) setReview((now) => now && { ...now, suggestions: now.suggestions.filter((each) => each !== used) })
  }

  return (
    <div className="mt-4 border-t border-line pt-4" aria-live="polite" aria-busy={busy}>
      {review && (
        <>
          <p className="text-[13px] whitespace-pre-line">{review.explanation}</p>
          <ul className="flex flex-col">
            {review.suggestions.map((suggestion, i) => (
              <li key={i} className="mt-3 border-l border-line-strong pl-3 text-[13px]">
                <p>{suggestion.reason}</p>
                {suggestion.changes.map((change, j) => <p key={j} className="mt-1 text-soft">{describeChange(design, change)}</p>)}
                <button type="button" className="button mt-2 h-7" disabled={!session.canEdit} onClick={() => apply(suggestion)}>Apply this change</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {problem && <p role="alert" className="text-[13px] text-failing">{problem}</p>}
      <button type="button" className="button mt-2 h-7" disabled={busy} onClick={() => void ask()}>{busy ? 'Thinking…' : review ? 'Explain again' : 'Explain with AI'}</button>
      <p className="caption mt-2">Sends the settings of this design to Claude, without its names. The answer can be wrong.</p>
    </div>
  )
}
