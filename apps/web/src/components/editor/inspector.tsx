'use client'
import type { DesignEdge } from '@faultline/engine'
import type { Field, NumberField, PlacedNode } from '@faultline/shared'
import { checkDesign, clampField, describeEvent, EDGE_FIELDS, explainRun, KIND_INFO, makeNamer, NODE_FIELDS, whyNotConnect } from '@faultline/shared'
import { Copy, Trash2, TriangleAlert } from 'lucide-react'
import { Switch } from 'radix-ui'
import { useId, useMemo, useState } from 'react'
import { KindGlyph } from '@/components/ui/glyphs'
import { formatTime } from '@/lib/format'
import { connect, copySelected, FAULT_LABELS, faultsFor, injectFault, removeSelected, seek } from './actions'
import { useDesign, useMoment, useRun, useSession, useUi } from './session'
import { Review } from './review'

/** The panel on the right: settings of what is selected, or the story of the run. */
export function Inspector() {
  const design = useDesign()
  const selected = useUi((ui) => ui.selected)
  const items = selected.flatMap((id) => design.nodes.find((n) => n.id === id) ?? design.edges.find((e) => e.id === id) ?? [])
  if (items.length > 1) return <ManySelected count={items.length} />
  const [item] = items
  if (!item) return <Story />
  return 'kind' in item ? <NodeSettings key={item.id} node={item} /> : <EdgeSettings key={item.id} edge={item} />
}

function ManySelected({ count }: { count: number }) {
  const session = useSession()
  return (
    <div className="flex flex-col gap-3 p-4">
      <h2 className="text-[17px]">{count} selected</h2>
      <div className="flex gap-2">
        <button type="button" className="button" onClick={() => copySelected(session)}><Copy size={14} aria-hidden />Copy</button>
        {session.canEdit && <button type="button" className="button button-danger" onClick={() => removeSelected(session)}><Trash2 size={14} aria-hidden />Delete</button>}
      </div>
    </div>
  )
}

function NodeSettings({ node }: { node: PlacedNode }) {
  const session = useSession()
  const design = useDesign()
  const targets = design.nodes.filter((other) => whyNotConnect(design, node.id, other.id) === null)
  const problems = checkDesign(design).filter((problem) => problem.target === node.id)
  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-2 border-b border-line p-4">
        <div className="flex items-center gap-2 text-soft"><KindGlyph kind={node.kind} /><span className="text-[13px]">{KIND_INFO[node.kind].label}</span></div>
        <NameInput key={node.name} name={node.name} disabled={!session.canEdit} onChange={(name) => session.doc.rename(node.id, name)} />
        {problems.map((problem) => <p key={problem.message} className="flex gap-1.5 text-[12.5px] text-soft"><TriangleAlert size={14} className="mt-0.5 shrink-0 text-strained" aria-hidden />{problem.message}</p>)}
      </header>
      <BreakIt target={node.id} faults={faultsFor(node.kind)} />
      <Fields id={node.id} config={node.config as never} fields={NODE_FIELDS[node.kind] as Record<string, Field>} />
      {session.canEdit && (
        <div className="flex flex-col gap-3 border-t border-line p-4">
          {targets.length > 0 && (
            <select className="input" value="" aria-label={`Connect ${node.name} to`} onChange={(event) => connect(session, node.id, event.target.value)}>
              <option value="" disabled>Connect to…</option>
              {targets.map((target) => <option key={target.id} value={target.id}>{target.name}</option>)}
            </select>
          )}
          <button type="button" className="button button-danger self-start" onClick={() => removeSelected(session)}><Trash2 size={14} aria-hidden />Delete</button>
        </div>
      )}
    </div>
  )
}

function EdgeSettings({ edge }: { edge: DesignEdge }) {
  const session = useSession()
  const nameOf = makeNamer(useDesign())
  return (
    <div className="flex flex-col">
      <header className="border-b border-line p-4">
        <p className="text-[13px] text-soft">Connection</p>
        <h2 className="mt-1 text-[17px] leading-snug">{nameOf(edge.from)} → {nameOf(edge.to)}</h2>
      </header>
      <BreakIt target={edge.id} faults={faultsFor('edge')} />
      <Fields id={edge.id} config={edge.config as never} fields={EDGE_FIELDS as unknown as Record<string, Field>} />
      {session.canEdit && <div className="border-t border-line p-4"><button type="button" className="button button-danger" onClick={() => removeSelected(session)}><Trash2 size={14} aria-hidden />Delete</button></div>}
    </div>
  )
}

function BreakIt({ target, faults }: { target: string; faults: ReturnType<typeof faultsFor> }) {
  const session = useSession()
  const run = useRun()
  if (!session.canRun || !session.canBreak) return null
  const isBroken = run?.faults.some((fault) => fault.target === target && !['heal', 'cacheFlush', 'trafficSpike'].includes(fault.type)) ?? false
  return (
    <section className="border-b border-line p-4" aria-label="Faults">
      <h3 className="mb-2 text-[13px] text-soft">Break it</h3>
      <div className="flex flex-wrap gap-2">
        {faults.map((type) => <button key={type} type="button" className="button button-danger" onClick={() => injectFault(session, type, target)}>{FAULT_LABELS[type]}</button>)}
        {isBroken && <button type="button" className="button button-strong" onClick={() => injectFault(session, 'heal', target)}>{FAULT_LABELS.heal}</button>}
      </div>
    </section>
  )
}

function NameInput({ name, disabled, onChange }: { name: string; disabled: boolean; onChange: (name: string) => void }) {
  return (
    <input className="input h-9 text-[15px] font-medium" aria-label="Name" defaultValue={name} disabled={disabled} maxLength={60}
      onBlur={(event) => event.target.value.trim() && event.target.value !== name ? onChange(event.target.value) : (event.target.value = name)}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
  )
}

type FieldsProps = { id: string; config: Record<string, number | string | boolean>; fields: Record<string, Field> }

function Fields({ id, config, fields }: FieldsProps) {
  const { doc, canEdit } = useSession()
  return (
    <fieldset className="flex flex-col gap-3 p-4" disabled={!canEdit}>
      <legend className="sr-only">Settings</legend>
      {Object.entries(fields).map(([key, field]) => {
        const isShown = (field.showIf as ((config: unknown) => boolean) | undefined)?.(config) ?? true
        return isShown && <FieldRow key={key} field={field} value={config[key]} onChange={(value) => doc.setConfig(id, key, value)} />
      })}
    </fieldset>
  )
}

function FieldRow({ field, value, onChange }: { field: Field; value: number | string | boolean; onChange: (value: number | string | boolean) => void }) {
  const id = useId()
  return (
    <div className="grid grid-cols-[1fr_132px] items-center gap-x-3">
      <label htmlFor={id} className="text-[13px] text-soft">{field.label}</label>
      {field.type === 'number' && <NumberInput key={String(value)} id={id} field={field} value={value as number} onChange={onChange} />}
      {field.type === 'choice' && (
        <select id={id} className="input" value={value as string} onChange={(event) => onChange(event.target.value)}>
          {Object.entries(field.options).map(([option, label]) => <option key={option} value={option}>{label}</option>)}
        </select>
      )}
      {field.type === 'switch' && (
        <Switch.Root id={id} checked={value as boolean} onCheckedChange={onChange} className="h-5 w-9 rounded-full border border-line-strong bg-ground p-0.5 data-[state=checked]:border-ink data-[state=checked]:bg-ink">
          <Switch.Thumb className="block size-3.5 rounded-full bg-soft transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-ground" />
        </Switch.Root>
      )}
      {field.help && <p className="caption col-span-2 mt-1">{field.help}</p>}
    </div>
  )
}

function NumberInput({ id, field, value, onChange }: { id: string; field: NumberField; value: number; onChange: (value: number) => void }) {
  const scale = field.percent ? 100 : 1
  const [text, setText] = useState(String(Math.round(value * scale * 1000) / 1000))
  const apply = (raw: number): void => {
    const next = Number.isFinite(raw) ? clampField(field, raw / scale) : value
    setText(String(Math.round(next * scale * 1000) / 1000))
    if (next !== value) onChange(next)
  }
  const unit = value === 0 && field.zero ? field.zero : `${field.percent ? '%' : ''}${field.percent && field.unit ? ' ' : ''}${field.unit ?? ''}`
  return (
    <div className="relative">
      <input
        id={id} className="input tabular" inputMode="decimal" value={text}
        aria-description={`From ${field.min * scale} to ${field.max * scale}${field.zero ? `. 0 means ${field.zero.toLowerCase()}` : ''}`}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => apply(text.trim() === '' ? NaN : Number(text))}
        onKeyDown={(event) => {
          if (event.key === 'Enter') apply(Number(text))
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          const step = (field.whole || field.percent || value * scale >= 10 ? 1 : 0.1) * (event.shiftKey ? 10 : 1)
          apply(Number(text) + (event.key === 'ArrowUp' ? step : -step))
        }}
      />
      <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11.5px] text-faint">{unit}</span>
    </div>
  )
}

/** Nothing is selected: tell what happened, and what is wrong with the design. */
function Story() {
  const session = useSession()
  const design = useDesign()
  const run = useRun()
  const { recording, simulator, frame } = useMoment()
  const problems = useMemo(() => checkDesign(design), [design])
  const second = Math.floor(simulator.simTime / 1_000_000)
  const events = recording?.events
  const { explanation, log } = useMemo(() => {
    if (!run || !events) return { explanation: null, log: [] }
    const past = events.filter((event) => event.time <= simulator.simTime)
    const nameOf = makeNamer(run.design)
    return { explanation: explainRun(past, run.design), log: past.flatMap((event) => describeEvent(event, nameOf) ?? []).slice(-40).reverse() }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once a second is often enough
  }, [run, events, second, simulator.playing || frame])

  return (
    <div className="flex flex-col">
      <section className="border-b border-line p-4" aria-label="What happened">
        <h2 className="text-[17px] leading-snug" data-testid="headline">{explanation ? explanation.headline : session.script ? 'Press Play and watch it fail.' : 'Press Play, then break something.'}</h2>
        {!explanation && <p className="mt-2 text-soft">{session.script ? 'Then select a component to change it, or add new ones.' : 'Select a component to change it or kill it.'} The run is recorded, so you can go back to any moment.</p>}
        {explanation && explanation.steps.length > 0 && (
          <ol className="mt-3 flex flex-col gap-1.5 border-l border-line-strong pl-3">
            {explanation.steps.map((step, i) => (
              <li key={i}><button type="button" disabled={!session.canRun} className="flex gap-2 text-left text-[13px] text-soft hover:text-ink" onClick={() => seek(session, step.time)}>
                <span className="tabular w-11 shrink-0 text-faint">{formatTime(step.time)}</span>{step.text}
              </button></li>
            ))}
          </ol>
        )}
      </section>
      {problems.length > 0 && (
        <section className="border-b border-line p-4" aria-label="Design problems">
          <h3 className="mb-2 text-[13px] text-soft">Check the design</h3>
          <ul className="flex flex-col gap-1.5">
            {problems.map((problem) => (
              <li key={problem.message}><button type="button" className="flex gap-1.5 text-left text-[13px] hover:underline" onClick={() => problem.target && session.ui.set({ selected: [problem.target] })}>
                <TriangleAlert size={14} className={`mt-0.5 shrink-0 ${problem.level === 'error' ? 'text-failing' : 'text-strained'}`} aria-hidden />{problem.message}
              </button></li>
            ))}
          </ul>
        </section>
      )}
      {session.canBreak && !session.script && <Review design={design} />}
      {log.length > 0 && (
        <details className="p-4"><summary className="text-[13px] text-soft">All events ({log.length})</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {log.map((step, i) => <li key={i} className="flex gap-2 text-[12.5px] text-soft"><span className="tabular w-11 shrink-0 text-faint">{formatTime(step.time)}</span>{step.text}</li>)}
          </ul>
        </details>
      )}
      <p className="caption p-4">A simplified teaching model. It shows how designs behave in principle and does not predict real capacity or cloud bills.</p>
    </div>
  )
}
