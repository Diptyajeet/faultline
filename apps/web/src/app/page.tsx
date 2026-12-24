import { CHALLENGES } from '@faultline/challenges'
import { BRAND, TEMPLATES } from '@faultline/shared'
import { DemoFrame } from '@/components/landing/demo-frame'
import { KindGlyph } from '@/components/ui/glyphs'
import { AccountLinks } from '@/components/ui/account-links'
import { SiteHeader } from '@/components/ui/site-header'

const BREAKABLE = [
  ['Kill a server', 'Its requests die with it. Does anything take over?'],
  ['Slow a database by 200 ms', 'Every service that waits for it fills up.'],
  ['Cut a connection', 'Nobody gets an error. They just wait.'],
  ['Send ten times the traffic', 'Watch which line grows first.'],
  ['Empty a cache', 'The database meets all the readers at once.'],
]

export default function Home() {
  return (
    <>
      <SiteHeader><AccountLinks />{/* Phones cannot edit designs. They have the templates below. */}<a href="/new" className="button max-sm:hidden">New design</a></SiteHeader>
      <main className="mx-auto max-w-6xl px-5 pb-24">
        <div className="grid items-end gap-x-10 gap-y-3 pt-6 pb-7 md:grid-cols-[1.5fr_1fr]">
          <h1 className="text-[clamp(2.4rem,6vw,4.4rem)] leading-[0.98] tracking-[-0.025em]">In five seconds, this database dies.</h1>
          <p className="max-w-[46ch] text-[16px] leading-relaxed text-soft">{BRAND.name} is a simulator for system design. Draw services, databases and queues, send them traffic, and break something. Then rewind and fix it.</p>
        </div>
        <DemoFrame />

        <section className="mt-20 grid gap-x-16 gap-y-8 md:grid-cols-[1fr_1.4fr]">
          <h2 className="text-[30px] leading-tight">Things to break first</h2>
          <dl className="divide-y divide-line border-y border-line">
            {BREAKABLE.map(([name, effect]) => (
              <div key={name} className="grid gap-x-6 py-3.5 sm:grid-cols-[1fr_1.3fr]"><dt className="text-[15px] font-medium">{name}</dt><dd className="text-soft">{effect}</dd></div>
            ))}
          </dl>
        </section>

        <section className="mt-20">
          <h2 className="text-[30px] leading-tight">Start from a design</h2>
          <p className="mt-2 text-soft">No account needed. Your work is saved on this device.</p>
          <ul className="mt-6 flex flex-col gap-2">
            {TEMPLATES.map((template) => (
              <li key={template.id}>
                <a href={`/new?template=${template.id}`} className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border border-line bg-surface px-4 py-3.5 transition-colors hover:border-line-strong">
                  <span className="w-40 text-[15px] font-medium">{template.name}</span>
                  <span className="flex-1 text-soft">{template.summary}</span>
                  <span className="flex gap-2.5 text-faint">{template.design.nodes.map((node) => <KindGlyph key={node.id} kind={node.kind} size={18} />)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-20 grid gap-x-16 gap-y-6 md:grid-cols-[1fr_1.4fr]">
          <div>
            <h2 className="text-[30px] leading-tight">Now fix one on a budget</h2>
            <p className="mt-2 text-soft">Every design here fails. Change it until it holds five times in a row.</p>
            <a href="/challenges" className="button button-strong mt-5">See all challenges</a>
          </div>
          <ul className="divide-y divide-line border-y border-line">
            {CHALLENGES.slice(0, 4).map((challenge) => (
              <li key={challenge.id}><a href={`/challenges/${challenge.id}`} className="grid gap-x-6 py-3.5 hover:underline sm:grid-cols-[1fr_1.3fr]"><span className="text-[15px] font-medium">{challenge.title}</span><span className="text-soft">{challenge.summary}</span></a></li>
            ))}
          </ul>
        </section>
      </main>
      <footer className="border-t border-line"><p className="caption mx-auto max-w-6xl px-5 py-6">{BRAND.name} is a simplified teaching model. Results show how designs behave in principle. They do not predict real production capacity or cloud bills.</p></footer>
    </>
  )
}
