'use client'
import type { Score } from '@faultline/challenges'
import { Check, X } from 'lucide-react'
import { animate, motion, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'
import { GOALS } from './goal-text'

const STEP = 0.16

/**
 * The runs land one after another, then the goals, and last the points. The
 * order is the explanation: five runs were made, and the worst one counts.
 */
export function ScoreReveal({ score, onAgain, onDone }: { score: Score; onAgain: () => void; onDone: () => void }) {
  const reduced = useReducedMotion()
  const goalsAt = score.runs.length * STEP + 0.15
  const pointsAt = goalsAt + score.goals.length * 0.09 + 0.15
  const land = (delay: number, y: number) => ({
    initial: { opacity: 0, y: reduced ? 0 : y },
    animate: { opacity: 1, y: 0 },
    transition: { type: 'spring' as const, duration: 0.35, bounce: 0.35, delay: reduced ? 0 : delay },
  })
  const lost = score.runs.filter((passed) => !passed).length
  return (
    <div className="flex flex-col gap-5 p-5" data-testid="score">
      <ol className="grid grid-cols-5 gap-2" aria-label="Runs">
        {score.runs.map((passed, i) => (
          <motion.li key={i} {...land(i * STEP, -18)} className={`flex flex-col items-center gap-1 rounded-md border py-2.5 text-[12px] ${passed ? 'border-line' : 'border-failing bg-failing-wash'}`}>
            {passed ? <Check size={18} className="text-healthy" aria-hidden /> : <X size={18} className="text-failing" aria-hidden />}
            Run {i + 1}<span className="sr-only">{passed ? ' reached every goal' : ' missed a goal'}</span>
          </motion.li>
        ))}
      </ol>
      <motion.div {...land(pointsAt, 10)} className="flex items-end gap-4">
        <Points points={score.points} delay={reduced ? 0 : pointsAt} />
        <div className="pb-1.5">
          <h3 className="text-[20px] leading-tight">{score.passed ? 'It holds.' : lost === score.runs.length ? 'It does not hold yet.' : `${lost} of ${score.runs.length} runs missed a goal.`}</h3>
          <p className="text-soft">{score.passed ? (score.points === 100 ? 'And with half of the budget. Nothing left to gain here.' : 'A cheaper design would score higher.') : 'Every run has to reach every goal.'}</p>
        </div>
      </motion.div>
      <table className="w-full text-left text-[13px]">
        <thead className="caption"><tr><th className="py-1 font-normal">Goal</th><th className="font-normal">Worst run</th><th className="font-normal">Needed</th></tr></thead>
        <tbody>
          {score.goals.map((goal, i) => (
            <motion.tr key={goal.name} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: reduced ? 0 : goalsAt + i * 0.09, duration: 0.2 }} className="tabular border-t border-line">
              <th scope="row" className="py-2 font-medium">
                <span className="flex items-center gap-1.5">{goal.met ? <Check size={14} className="text-healthy" aria-label="Reached" /> : <X size={14} className="text-failing" aria-label="Missed" />}{GOALS[goal.name].label}</span>
              </th>
              <td>{GOALS[goal.name].value(goal.worst)}</td>
              <td className="text-soft">{GOALS[goal.name].target(goal.target)}</td>
            </motion.tr>
          ))}
        </tbody>
      </table>
      <div className="flex justify-end gap-2">
        <a href="/challenges" className="button">All challenges</a>
        <button type="button" className="button button-strong" onClick={score.passed ? onDone : onAgain}>{score.passed ? 'Improve it' : 'Keep trying'}</button>
      </div>
    </div>
  )
}

/** Counts up. Screen readers only get the final number. */
function Points({ points, delay }: { points: number; delay: number }) {
  const reduced = useReducedMotion()
  const [shown, setShown] = useState(reduced ? points : 0)
  useEffect(() => {
    if (reduced) return setShown(points)
    const counting = animate(0, points, { delay, duration: 0.7, ease: [0.2, 0.7, 0.2, 1], onUpdate: (value) => setShown(Math.round(value)) })
    return () => counting.stop()
  }, [points, delay, reduced])
  return (
    <p className="font-display leading-none font-semibold">
      <span aria-hidden className="tabular text-[72px] tracking-[-0.03em]">{shown}</span>
      <span className="sr-only" data-testid="points">{points} of 100 points</span>
      <span aria-hidden className="ml-1 text-[15px] text-faint">/ 100</span>
    </p>
  )
}
