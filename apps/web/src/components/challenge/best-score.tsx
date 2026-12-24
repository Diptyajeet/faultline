'use client'
import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import { localScores } from '@/lib/local-scores'

/** The best result so far. The server knows it for accounts, and this device for guests. */
export function BestScore({ id, known }: { id: string; known?: number }) {
  const [points, setPoints] = useState(known ?? 0)
  useEffect(() => {
    if (known === undefined) setPoints(localScores()[id] ?? 0)
  }, [id, known])
  // 70 points and more are only given for reaching every goal.
  return <span className="caption flex items-center gap-1">{points >= 70 && <Check size={14} className="text-healthy" aria-hidden />}{points === 0 ? 'Not tried yet' : `${points >= 70 ? 'Solved' : 'Best try'}: ${points} points`}</span>
}
