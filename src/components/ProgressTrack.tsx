import { useEffect, useRef, useState } from 'react'
import { Flame } from './Icons'

export type TrackMood = 'normal' | 'wrong'

/**
 * Segmented progress indicator: rounded segments, a moving circular marker with the earned count,
 * and the total target at the far right. Turns soft red on a miss and grows a flame on streaks.
 */
export function ProgressTrack({ earned, total, mood, streak }: { earned: number; total: number; mood: TrackMood; streak: number }) {
  const segs = Math.max(1, Math.min(6, total))
  const p = total > 0 ? Math.min(1, earned / total) : 0
  const onStreak = streak >= 3 && mood !== 'wrong'
  const [chip, setChip] = useState<number | null>(null)
  const prevStreak = useRef(streak)
  const [bump, setBump] = useState(0)
  const prevEarned = useRef(earned)

  useEffect(() => {
    if (streak > prevStreak.current && (streak === 3 || streak === 5 || streak % 10 === 0)) {
      setChip(streak)
      const t = setTimeout(() => setChip(null), 1800)
      prevStreak.current = streak
      return () => clearTimeout(t)
    }
    prevStreak.current = streak
  }, [streak])

  useEffect(() => {
    if (earned !== prevEarned.current) setBump((b) => b + 1)
    prevEarned.current = earned
  }, [earned])

  const fillColor = mood === 'wrong' ? 'var(--bad)' : 'var(--accent)'
  const currentSeg = Math.min(segs - 1, Math.floor(p * segs))

  return (
    <div className="relative flex h-10 items-center gap-2.5" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={earned} aria-label={`Progress ${earned} of ${total}${streak >= 2 ? `, ${streak} correct in a row` : ''}`}>
      <div className="relative flex h-10 flex-1 items-center">
        <div className="flex w-full gap-1.5">
          {Array.from({ length: segs }, (_, i) => {
            const f = Math.max(0, Math.min(1, p * segs - i))
            // On a miss only the segment being worked on turns red; completed segments stay pink.
            const color = mood === 'wrong' && i < currentSeg ? 'var(--accent)' : fillColor
            return (
              <div key={i} className="relative h-3.5 flex-1 overflow-hidden rounded-full bg-track">
                <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${f * 100}%`, background: color, transition: 'width 450ms cubic-bezier(.2,.8,.2,1), background-color 200ms ease' }} />
              </div>
            )
          })}
        </div>
        {/* Moving marker */}
        <div className="pointer-events-none absolute top-1/2 z-10" style={{ left: `calc(18px + ${p} * (100% - 36px))`, transform: 'translate(-50%, -50%)', transition: 'left 450ms cubic-bezier(.2,.8,.2,1)' }}>
          <div className="relative flex items-center justify-center">
            {onStreak && (
              <div className="absolute left-1/2 top-[-22px] -translate-x-1/2 fade-in" aria-hidden>
                <Flame size={46} />
              </div>
            )}
            <div
              key={bump}
              className={`relative flex h-9 min-w-9 items-center justify-center rounded-full px-1.5 text-[15px] font-bold tabular-nums ${bump ? 'pop' : ''}`}
              style={{
                background: mood === 'wrong' ? 'var(--bad)' : 'var(--accent)',
                color: mood === 'wrong' ? '#1b0c0c' : 'var(--on-accent)',
                transition: 'background-color 200ms ease',
                boxShadow: '0 0 0 3px var(--page)',
              }}
            >
              {earned}
            </div>
            {chip !== null && mood !== 'wrong' && (
              <div className="absolute top-[40px] whitespace-nowrap rounded-full bg-accent-soft px-2 py-[2px] text-[11px] font-bold text-accent-ink fade-up">{chip} in a row</div>
            )}
          </div>
        </div>
      </div>
      <div className="flex h-9 min-w-9 items-center justify-center rounded-full bg-surface px-1.5 text-[15px] font-bold tabular-nums text-muted" title="Total to master">
        {total}
      </div>
    </div>
  )
}
