'use client'
import type { Challenge, Score } from '@faultline/challenges'
import { faultsFor, findChallenge, SEEDS } from '@faultline/challenges'
import { DesignDoc } from '@faultline/shared'
import { Flag, Lightbulb, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { IndexeddbPersistence } from 'y-indexeddb'
import { Editor } from '@/components/editor/editor'
import { EditorLoading } from '@/components/editor/editor-loading'
import { SmallScreenNotice } from '@/components/editor/open-design'
import type { Session } from '@/components/editor/session'
import { createUi } from '@/components/editor/session'
import { useWide } from '@/components/editor/use-wide'
import { Modal } from '@/components/ui/modal'
import { rememberScore } from '@/lib/local-scores'
import { Simulator } from '@/sim/simulator'
import { GOALS, goalsOf } from './goal-text'
import { ScoreReveal } from './score-reveal'

type Result = { kind: 'scoring' } | { kind: 'score'; score: Score } | { kind: 'problem'; message: string }

/** A challenge is a design on this device whose runs always contain the same faults. */
export function OpenChallenge({ id }: { id: string }) {
  const challenge = findChallenge(id)!
  const [opened, setOpened] = useState<{ doc: DesignDoc; simulator: Simulator } | null>(null)
  useEffect(() => {
    let isCurrent = true
    const doc = new DesignDoc()
    const simulator = new Simulator()
    const storage = new IndexeddbPersistence(`challenge-${id}`, doc.doc)
    const open = (): void => {
      if (!isCurrent) return
      doc.fill(challenge.start, challenge.title)
      simulator.follow(doc.readRun())
      doc.onRunChange(() => simulator.follow(doc.readRun()))
      setOpened({ doc, simulator })
    }
    storage.whenSynced.then(open, open)
    return () => {
      isCurrent = false
      simulator.destroy()
      void storage.destroy()
      doc.destroy()
    }
  }, [id, challenge])
  return opened ? <Playing challenge={challenge} {...opened} /> : <EditorLoading text="Opening the challenge…" />
}

function Playing({ challenge, doc, simulator }: { challenge: Challenge; doc: DesignDoc; simulator: Simulator }) {
  const wide = useWide()
  const [ui] = useState(createUi)
  // Whoever has played already knows the story.
  const [briefing, setBriefing] = useState(() => doc.readRun() === null)
  const [result, setResult] = useState<Result | null>(null)
  const session = useMemo<Session>(() => ({
    doc, simulator, ui, canEdit: wide, canRun: true, canBreak: true,
    script: { seed: SEEDS[0], faults: (design) => faultsFor(challenge, design) },
  }), [doc, simulator, ui, wide, challenge])

  const submit = async (): Promise<void> => {
    setResult({ kind: 'scoring' })
    setResult(await requestScore(challenge.id, doc))
  }
  const startOver = (): void => {
    const { nodes, edges } = doc.read()
    doc.remove([...nodes, ...edges].map((item) => item.id))
    doc.addAll(challenge.start)
  }
  return (
    <Editor
      session={session}
      toolbar={<>
        <button type="button" className="button button-plain max-md:hidden" onClick={startOver} title="Puts the first design back. Undo brings yours back."><RotateCcw size={14} aria-hidden />Start over</button>
        <button type="button" className="button button-strong mr-1" onClick={() => void submit()} disabled={result?.kind === 'scoring'}><Flag size={14} aria-hidden />Submit</button>
      </>}
      notice={<>
        <section aria-label="Goals" className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line bg-raised px-3 py-1.5 text-[13px]">
          <button type="button" className="underline underline-offset-2" onClick={() => setBriefing(true)}>{challenge.title}</button>
          {goalsOf(challenge).map(({ name, target }) => <span key={name}><span className="text-soft">{GOALS[name].label}</span> {target}</span>)}
        </section>
        {!wide && <SmallScreenNotice />}
      </>}
    >
      <Modal title={challenge.title} open={briefing} onClose={() => setBriefing(false)}><Briefing challenge={challenge} onStart={() => setBriefing(false)} /></Modal>
      <Modal title="Result" open={result !== null} onClose={() => setResult(null)}>
        {result?.kind === 'scoring' && <p role="status" className="p-5 text-soft">Running your design {SEEDS.length} times, each with different random numbers…</p>}
        {result?.kind === 'problem' && <div className="flex flex-col gap-4 p-5"><p role="alert">{result.message}</p><button type="button" className="button self-end" onClick={() => void submit()}>Try again</button></div>}
        {result?.kind === 'score' && (result.score.brokenRules.length > 0 ? (
          <div className="p-5">
            <p>This design was not scored, because it changes something that a challenge keeps fixed:</p>
            <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5">{result.score.brokenRules.map((rule) => <li key={rule}>{rule}</li>)}</ul>
          </div>
        ) : <ScoreReveal score={result.score} onAgain={() => setResult(null)} onDone={() => setResult(null)} />)}
      </Modal>
    </Editor>
  )
}

function Briefing({ challenge, onStart }: { challenge: Challenge; onStart: () => void }) {
  const [hint, setHint] = useState(false)
  return (
    <div className="flex flex-col gap-5 overflow-y-auto p-5">
      <p className="text-[15px] leading-relaxed">{challenge.story}</p>
      <dl className="divide-y divide-line border-y border-line">
        {goalsOf(challenge).map(({ name, target }) => <div key={name} className="flex justify-between gap-4 py-2"><dt className="text-soft">{GOALS[name].label}</dt><dd className="tabular">{target}</dd></div>)}
      </dl>
      <p className="text-soft">You can change, add and remove anything except the traffic and how long the work itself takes. Your design runs {SEEDS.length} times, and the worst run counts.</p>
      {hint && <p className="border-l-2 border-line-strong pl-3">{challenge.hint}</p>}
      <div className="flex justify-between">
        <button type="button" className="button button-plain" disabled={hint} onClick={() => setHint(true)}><Lightbulb size={14} aria-hidden />Hint</button>
        <button type="button" className="button button-strong" onClick={onStart}>Start</button>
      </div>
    </div>
  )
}

async function requestScore(id: string, doc: DesignDoc): Promise<Result> {
  try {
    const response = await fetch(`/api/challenges/${id}`, { method: 'POST', body: JSON.stringify(doc.read()) })
    const body = await response.json() as Score & { message?: string }
    if (!response.ok) return { kind: 'problem', message: body.message ?? 'Scoring did not work. Please try again.' }
    rememberScore(id, body.points)
    return { kind: 'score', score: body }
  } catch {
    return { kind: 'problem', message: 'Designs are scored on the server, and it cannot be reached. Your design is saved on this device, so you can submit it later.' }
  }
}
