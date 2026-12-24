'use client'
import type { Design, Finding } from '@faultline/shared'
import { reviewDesign } from '@faultline/shared'
import { useMemo } from 'react'
import { applySuggestion, proveFinding, restart } from './actions'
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
    </section>
  )
}

function FindingItem({ finding }: { finding: Finding }) {
  const session = useSession()
  const { title, detail, fix } = finding
  const applyFix = (): void => {
    if (!applySuggestion(session, fix.changes)) return
    // The same faults hit the better design, so the difference is visible at once.
    const run = session.doc.readRun()
    if (run && restart(session, run.seed, run.faults)) showToast(session.ui, 'Fixed. The same faults run again.')
  }
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <button type="button" className="text-left text-[14px] font-medium hover:underline" onClick={() => session.ui.set({ selected: [finding.target] })}>{title}</button>
      <p className="mt-0.5 text-[13px] text-soft">{detail}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="button h-7" disabled={!session.canRun} aria-label={`Prove it: ${title}`} onClick={() => proveFinding(session, finding)}>Prove it</button>
        <button type="button" className="button button-plain h-7" disabled={!session.canEdit} onClick={applyFix}>{fix.text}</button>
      </div>
    </li>
  )
}
