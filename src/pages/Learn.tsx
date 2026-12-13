import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { LearnSession, LearnSettings, Question, SetProgress, StudySet } from '../types'
import { getProgress, getSet, getSettings, saveProgress, saveSet, saveSettings } from '../lib/db'
import { allMastered, categoryOf, createSession, eligibleCards, nextQuestion, overrideCorrect, progressOf, reconcile, submitAnswer, updateLifetime } from '../lib/engine'
import { makeHint } from '../lib/grade'
import { specialChars } from '../lib/parse'
import { speak, speechSupported } from '../lib/speech'
import { playComplete, playCorrect, playWrong } from '../lib/sound'
import { navigate } from '../lib/router'
import type { useTheme } from '../lib/theme'
import { IconCaps, IconCheck, IconChevronDown, IconClose, IconEdit, IconFlag, IconGear, IconLayers, IconMoon, IconRestart, IconSpeaker, IconSun, IconX, Logo } from '../components/Icons'
import { ProgressTrack } from '../components/ProgressTrack'
import { SettingsModal } from '../components/SettingsModal'
import { Modal } from '../components/ui'

type Theme = ReturnType<typeof useTheme>

const PRAISE = ['Nice work!', 'You’re getting it!', 'Great job!', 'Exactly right.', 'Well done!', 'Keep it up!', 'Nailed it.']
const ENCOURAGE = ['No worries, learning is a process!', 'Not quite, you’ll see this one again soon.', 'Almost there. Let’s review it.', 'Mistakes help it stick. Keep going!']
const SKIPPED = ['Let’s learn this one. It will come back soon.', 'No problem, here’s the answer. You’ll see it again.']

function pick<T>(arr: T[], seed: string) {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0
  return arr[Math.abs(h) % arr.length]
}

export default function Learn({ setId, theme }: { setId: string; theme: Theme }) {
  const [set, setSet] = useState<StudySet | null>(null)
  const [settings, setSettings] = useState<LearnSettings | null>(null)
  const [prog, setProg] = useState<SetProgress | null>(null)
  const [missing, setMissing] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [overviewOpen, setOverviewOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const saveChain = useRef(Promise.resolve())
  const feedbackAt = useRef(0)

  // Load set, settings and stored progress; resume the exact session if there is one.
  useEffect(() => {
    let alive = true
    void (async () => {
      const [s, st, p] = await Promise.all([getSet(setId), getSettings(), getProgress(setId)])
      if (!alive) return
      if (!s) { setMissing(true); return }
      let session: LearnSession | null = p.session
      if (eligibleCards(s, st).cards.length > 0) {
        session = session ? reconcile(session, s, st, p.lifetime) : createSession(s, st, p.lifetime)
      }
      const next = { ...p, session }
      setSet(s)
      setSettings(st)
      setProg(next)
      void saveProgress(next)
      void saveSet({ ...s, lastStudiedAt: Date.now() })
    })()
    return () => { alive = false }
  }, [setId])

  const persist = useCallback((p: SetProgress) => {
    setProg(p)
    saveChain.current = saveChain.current.then(() => saveProgress(p)).catch(() => {})
  }, [])

  const session = prog?.session ?? null
  const q = session?.current ?? null

  const commitSession = useCallback((s: LearnSession, lifetime = prog?.lifetime ?? {}) => {
    if (!prog) return
    persist({ ...prog, session: s, lifetime })
  }, [prog, persist])

  const onAnswer = useCallback((input: { given: string; choiceIndex?: number; skipped?: boolean }) => {
    if (!session || !settings || session.phase !== 'question') return
    const s = submitAnswer(session, settings, input)
    const rec = s.last!
    feedbackAt.current = performance.now()
    if (settings.sound) (rec.correct ? playCorrect : playWrong)()
    commitSession(s, updateLifetime(prog!.lifetime, rec))
  }, [session, settings, prog, commitSession])

  const onContinue = useCallback(() => {
    if (!session || !settings || !set || session.phase !== 'feedback') return
    const s = nextQuestion(session, set, settings)
    if (s.phase === 'done' && settings.sound) playComplete()
    commitSession(s)
  }, [session, settings, set, commitSession])

  const onOverride = useCallback(() => {
    if (!session || !settings || !set || !session.last || session.last.correct) return
    const s = overrideCorrect(session, settings)
    const lifetime = updateLifetime(prog!.lifetime, s.last!, false)
    if (settings.sound) playCorrect()
    const n = nextQuestion(s, set, settings)
    commitSession(n, lifetime)
  }, [session, settings, set, prog, commitSession])

  const restart = useCallback((onlyIds?: string[], wipe = false) => {
    if (!set || !settings || !prog) return
    const lifetime = wipe ? {} : prog.lifetime
    persist({ ...prog, lifetime, session: createSession(set, settings, lifetime, onlyIds) })
  }, [set, settings, prog, persist])

  const changeSettings = useCallback((ns: LearnSettings) => {
    if (!set || !prog || !settings) return
    setSettings(ns)
    void saveSettings(ns)
    if (!prog.session) {
      if (eligibleCards(set, ns).cards.length > 0) persist({ ...prog, session: createSession(set, ns, prog.lifetime) })
      return
    }
    let s = prog.session
    if (ns.shuffle !== settings.shuffle) {
      // Re-order the terms that have not been introduced yet.
      const seen = s.cardIds.filter((id) => s.terms[id]?.introduced)
      let rest = s.cardIds.filter((id) => !s.terms[id]?.introduced)
      if (ns.shuffle) rest = rest.map((id) => [Math.random(), id] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1])
      else {
        const order = new Map(set.cards.map((c, i) => [c.id, i]))
        rest.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
      }
      s = { ...s, cardIds: [...seen, ...rest] }
    }
    if (eligibleCards(set, ns).cards.length === 0) return
    persist({ ...prog, session: reconcile(s, set, ns, prog.lifetime) })
  }, [set, prog, settings, persist])

  const toggleStar = useCallback(async () => {
    if (!set || !q) return
    const ns = { ...set, cards: set.cards.map((c) => (c.id === q.cardId ? { ...c, starred: !c.starred } : c)), updatedAt: Date.now() }
    setSet(ns)
    await saveSet(ns)
  }, [set, q])

  // Auto-advance after a correct answer.
  useEffect(() => {
    if (!session || !settings || session.phase !== 'feedback' || !session.last?.correct || session.last.overridden) return
    if (!settings.autoAdvance) return
    const delay = session.last.near ? 2200 : session.last.question.type === 'mc' ? 900 : 1100
    const t = setTimeout(onContinue, delay)
    return () => clearTimeout(t)
  }, [session, settings, onContinue])

  // Keyboard: any key continues from feedback; 1-4 answer multiple choice.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (settingsOpen || overviewOpen || menuOpen || !session) return
      if (e.metaKey || e.ctrlKey || e.altKey || ['Shift', 'Tab', 'CapsLock', 'Meta', 'Control', 'Alt', 'Escape'].includes(e.key)) return
      if (session.phase === 'feedback') {
        if (e.repeat || performance.now() - feedbackAt.current < 350) return
        const target = e.target as HTMLElement
        if ((e.key === 'Enter' || e.key === ' ') && target.tagName === 'BUTTON') return
        e.preventDefault()
        onContinue()
      } else if (session.phase === 'question' && q?.type === 'mc' && /^[1-9]$/.test(e.key)) {
        const i = Number(e.key) - 1
        if (q.choices && i < q.choices.length) {
          e.preventDefault()
          onAnswer({ given: '', choiceIndex: i })
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [session, q, settingsOpen, overviewOpen, menuOpen, onContinue, onAnswer])

  const answerChars = useMemo(() => {
    if (!set || !settings) return { term: [] as string[], definition: [] as string[] }
    return { term: specialChars(set.cards.map((c) => c.term)), definition: specialChars(set.cards.map((c) => c.definition)) }
  }, [set, settings])

  if (missing) {
    return (
      <Shell theme={theme} title={null}>
        <div className="py-24 text-center">
          <p className="text-lg font-semibold">This set isn’t on this device anymore.</p>
          <a href="#/" className="btn-primary mt-6">Back to library</a>
        </div>
      </Shell>
    )
  }
  if (!set || !settings || !prog) {
    return (
      <Shell theme={theme} title={null}>
        <div className="h-10 animate-pulse rounded-full bg-surface" />
        <div className="mt-6 h-[460px] animate-pulse rounded-xl bg-card" />
      </Shell>
    )
  }

  const card = q ? set.cards.find((c) => c.id === q.cardId) : undefined
  const starredCount = set.cards.filter((c) => c.starred).length
  const pr = session ? progressOf(session) : { earned: 0, total: 0, counts: { 'not-studied': 0, learning: 0, mastered: 0 } }
  const mood = session?.phase === 'feedback' && session.last && !session.last.correct ? 'wrong' : 'normal'
  const { starredFallback } = eligibleCards(set, settings)

  const menu = (
    <LearnMenu
      open={menuOpen}
      setOpen={setMenuOpen}
      items={[
        { label: 'Progress overview', icon: <IconLayers size={16} />, onClick: () => setOverviewOpen(true) },
        { label: 'Edit set', icon: <IconEdit size={16} />, onClick: () => navigate(`/edit/${set.id}`) },
        { label: 'Restart session', icon: <IconRestart size={16} />, onClick: () => restart() },
        { label: theme.theme === 'dark' ? 'Light mode' : 'Dark mode', icon: theme.theme === 'dark' ? <IconSun size={16} /> : <IconMoon size={16} />, onClick: theme.toggle },
      ]}
    />
  )

  return (
    <Shell theme={theme} title={menu} onSettings={() => setSettingsOpen(true)} setTitle={set.title}>
      {!session ? (
        <div className="py-20 text-center">
          <p className="text-lg font-semibold">This set has no complete cards yet.</p>
          <a href={`#/edit/${set.id}`} className="btn-primary mt-6">Add cards</a>
        </div>
      ) : (
        <>
          <ProgressTrack earned={pr.earned} total={pr.total} mood={mood} streak={session.streak} />
          {starredFallback && settings.starredOnly && (
            <p className="mt-3 text-center text-sm text-muted">No starred terms in this set yet, so you’re studying all terms.</p>
          )}
          {session.review && session.phase !== 'done' && (
            <p className="mt-3 text-center text-sm text-muted">Reviewing {session.cardIds.length} tricky terms · <button className="font-semibold text-accent-ink hover:underline" onClick={() => restart()}>study the full set</button></p>
          )}
          {session.phase === 'done' ? (
            <Done session={session} set={set} onRestart={() => restart()} onReview={(ids) => restart(ids)} />
          ) : q && card ? (
            <QuestionCard
              key={q.id}
              session={session}
              q={q}
              set={set}
              settings={settings}
              starred={!!card.starred}
              chars={q.answerSide === 'term' ? answerChars.term : answerChars.definition}
              onAnswer={onAnswer}
              onContinue={onContinue}
              onOverride={onOverride}
              onHint={() => commitSession({ ...session, hintLevel: session.hintLevel + 1 })}
              onStar={toggleStar}
            />
          ) : null}
        </>
      )}

      {session?.phase === 'feedback' && session.last && (!session.last.correct || !settings.autoAdvance || session.last.overridden) && (
        <ContinueBar onContinue={onContinue} correct={session.last.correct} mc={session.last.question.type === 'mc'} />
      )}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onChange={changeSettings}
        starredCount={starredCount}
        onRestart={() => restart()}
        onReset={() => restart(undefined, true)}
        theme={theme.theme}
        onToggleTheme={theme.toggle}
      />
      {session && <Overview open={overviewOpen} onClose={() => setOverviewOpen(false)} session={session} set={set} />}
    </Shell>
  )
}

function Shell({ theme, title, children, onSettings, setTitle }: { theme: Theme; title: React.ReactNode; children: React.ReactNode; onSettings?: () => void; setTitle?: string }) {
  return (
    <div className="min-h-screen pb-36">
      <header className="flex h-[60px] items-center justify-between pl-3 pr-3 sm:pl-[40px] sm:pr-5">
        <div className="flex min-w-0 items-center gap-3">
          {title ?? (
            <a href="#/" className="flex items-center gap-2.5 px-3 font-semibold"><Logo size={18} /> Learn</a>
          )}
          {setTitle && <span className="hidden truncate text-sm text-muted lg:inline">{setTitle}</span>}
        </div>
        <div className="flex items-center gap-1">
          {!onSettings && (
            <button className="icon-btn" onClick={theme.toggle} aria-label="Toggle theme">{theme.theme === 'dark' ? <IconSun size={20} /> : <IconMoon size={20} />}</button>
          )}
          {onSettings && (
            <button className="icon-btn" onClick={onSettings} aria-label="Options" title="Options">
              <IconGear size={22} />
            </button>
          )}
          <button className="icon-btn" onClick={() => navigate('/')} aria-label="Close and return to library" title="Close">
            <IconClose size={20} />
          </button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[956px] px-4 pt-4 sm:px-0 sm:pt-[17px] [@media(max-width:1000px)]:px-4">{children}</main>
    </div>
  )
}

function LearnMenu({ open, setOpen, items }: { open: boolean; setOpen: (v: boolean) => void; items: { label: string; icon: React.ReactNode; onClick: () => void }[] }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const on = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', on)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', on); document.removeEventListener('keydown', key) }
  }, [open, setOpen])
  return (
    <div className="relative" ref={ref}>
      <button className="flex h-10 items-center gap-2.5 rounded-full px-3 text-[16px] font-semibold transition-colors duration-200 hover:bg-hover" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Logo size={18} />
        Learn
        <IconChevronDown size={20} className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="menu" className="panel absolute left-0 top-12 z-30 w-56 overflow-hidden py-1.5 fade-in">
          {items.map((it) => (
            <button key={it.label} role="menuitem" className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[15px] transition-colors duration-150 hover:bg-hover" onClick={() => { setOpen(false); it.onClick() }}>
              <span className="text-muted">{it.icon}</span>
              {it.label}
            </button>
          ))}
          <div className="my-1.5 border-t border-line" />
          <a role="menuitem" href="#/" className="flex w-full items-center gap-3 px-4 py-2.5 text-[15px] hover:bg-hover"><span className="w-4" />Back to library</a>
        </div>
      )}
    </div>
  )
}

function SideLabel({ q, set }: { q: Question; set: StudySet }) {
  // The prompt side: answering with the term means the definition is shown.
  const promptIsDef = q.answerSide === 'term'
  const lang = promptIsDef ? set.defLang : set.termLang
  return (
    <div className="flex h-5 items-center gap-5">
      <span className="text-[14px] font-semibold text-fg/80">{promptIsDef ? 'Definition' : 'Term'}</span>
      {speechSupported && (
        <button className="-m-2 rounded-full p-2 text-fg/80 transition-colors duration-150 hover:bg-hover hover:text-accent-ink" onClick={() => speak(q.prompt, lang)} aria-label="Read aloud" title="Read aloud">
          <IconSpeaker size={17} />
        </button>
      )}
    </div>
  )
}

interface QCProps {
  session: LearnSession
  q: Question
  set: StudySet
  settings: LearnSettings
  starred: boolean
  chars: string[]
  onAnswer: (i: { given: string; choiceIndex?: number; skipped?: boolean }) => void
  onContinue: () => void
  onOverride: () => void
  onHint: () => void
  onStar: () => void
}

function QuestionCard(props: QCProps) {
  const { q, set, session } = props
  const lang = q.answerSide === 'term' ? set.termLang : set.defLang
  return (
    <section className="mt-6 rounded-xl bg-card fade-up" style={{ boxShadow: 'var(--shadow)' }} aria-live="polite">
      <div className={`px-5 pt-7 sm:px-8 ${session.phase === 'feedback' && q.type === 'written' ? 'pb-10 sm:pb-14' : 'pb-6'}`}>
        <SideLabel q={q} set={set} />
        <p lang={q.answerSide === 'term' ? set.defLang : set.termLang} className={`mt-7 whitespace-pre-wrap break-words text-[19px] leading-[28px] sm:text-[20px] ${q.type === 'written' ? (session.phase === 'feedback' ? 'min-h-[104px]' : 'min-h-[112px]') : ''}`}>
          {q.prompt}
        </p>
        {q.type === 'mc' ? <MultipleChoice {...props} /> : session.phase === 'feedback' ? <WrittenFeedback {...props} /> : <Written {...props} lang={lang} />}
      </div>
    </section>
  )
}

function FlagButton({ starred, onStar }: { starred: boolean; onStar: () => void }) {
  return (
    <button
      className={`icon-btn h-10 w-10 ${starred ? 'text-accent-ink' : 'text-fg/80'}`}
      onClick={onStar}
      aria-pressed={starred}
      aria-label={starred ? 'Unstar this term' : 'Star this term'}
      title={starred ? 'Starred · click to unstar' : 'Star this term (study starred only)'}
    >
      <IconFlag size={17} filled={starred} />
    </button>
  )
}

function MultipleChoice({ q, session, onAnswer, starred, onStar, settings, set }: QCProps) {
  const fb = session.phase === 'feedback' ? session.last : null
  const answered = !!fb
  const selected = fb && !fb.skipped ? q.choices!.indexOf(fb.given) : -1
  const lang = q.answerSide === 'term' ? set.termLang : set.defLang
  let heading: React.ReactNode = <span className="text-fg/80">Choose an answer</span>
  if (fb) {
    heading = fb.correct ? (
      <span className="text-good">{pick(PRAISE, q.id)}</span>
    ) : (
      <span className="text-bad">{fb.skipped ? pick(SKIPPED, q.id) : pick(ENCOURAGE, q.id)}</span>
    )
  }
  return (
    <div>
      <div className="mt-8 text-[14px] font-semibold sm:text-[15px]">{heading}</div>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 sm:gap-4">
        {q.choices!.map((c, i) => {
          const isCorrect = i === q.correctIndex
          const isPicked = i === selected
          let cls = 'border-line hover:bg-hover hover:border-[color-mix(in_srgb,var(--line)_60%,var(--fg))]'
          let marker: React.ReactNode = <span className="w-3 text-center text-[13px] font-semibold text-fg/80">{i + 1}</span>
          if (answered) {
            if (isCorrect) {
              cls = `border-good ${fb!.correct ? 'bg-good-soft pop' : 'border-dashed'}`
              marker = <IconCheck size={20} className="-ml-1 text-good" />
            } else if (isPicked) {
              cls = 'border-bad bg-bad-soft shake'
              marker = <IconX size={20} className="-ml-1 text-bad" />
            } else cls = 'border-line opacity-45'
          }
          return (
            <button
              key={i}
              lang={lang}
              disabled={answered}
              onClick={() => onAnswer({ given: c, choiceIndex: i })}
              className={`flex min-h-[60px] items-center gap-4 rounded-lg border-2 py-3.5 pl-[26px] pr-5 text-left text-[16px] leading-6 transition-[background-color,border-color,opacity] duration-200 disabled:cursor-default ${cls}`}
            >
              <span className="flex w-4 shrink-0 justify-center">{marker}</span>
              <span className="min-w-0 break-words">{c}</span>
            </button>
          )
        })}
      </div>
      <div className="mt-6 flex items-center justify-end gap-3">
        <FlagButton starred={starred} onStar={onStar} />
        {!answered && (
          <button className="h-10 rounded-full px-4 text-[14px] font-semibold text-accent-ink transition-colors duration-150 hover:bg-hover sm:text-[15px]" onClick={() => onAnswer({ given: '', skipped: true })}>
            Don’t know?
          </button>
        )}
        {answered && fb!.correct && !settings.autoAdvance && <span className="w-1" />}
      </div>
    </div>
  )
}

function Written({ q, session, settings, chars, onAnswer, onHint, starred, onStar, lang }: QCProps & { lang: string }) {
  const [value, setValue] = useState('')
  const [caps, setCaps] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const pendingCursor = useRef<number | null>(null)
  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 10)
    return () => clearTimeout(t)
  }, [q.id])

  const insert = (ch: string) => {
    const el = input.current
    if (!el) return
    const c = caps ? ch.toUpperCase() : ch
    const start = el.selectionStart ?? value.length
    const end = el.selectionEnd ?? value.length
    const nv = value.slice(0, start) + c + value.slice(end)
    pendingCursor.current = start + c.length
    setValue(nv)
  }
  // Restore the caret right after React commits the new value, before any further keystrokes.
  useLayoutEffect(() => {
    const el = input.current
    if (el && pendingCursor.current !== null) {
      el.focus()
      el.setSelectionRange(pendingCursor.current, pendingCursor.current)
      pendingCursor.current = null
    }
  }, [value])
  const submit = () => {
    if (!value.trim()) return
    onAnswer({ given: value })
  }

  return (
    <div>
      <label htmlFor="answer" className="mt-8 block text-[14px] font-semibold text-fg/80">Your answer</label>
      {chars.length > 0 && (
        <div className="mt-[18px] flex flex-wrap items-center gap-1" aria-label="Special characters">
          {chars.map((ch) => (
            <button
              key={ch}
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(ch)}
              className="h-9 min-w-10 rounded-md px-2 text-[15px] font-semibold text-fg transition-colors duration-150 hover:bg-hover active:scale-95"
              aria-label={`Insert ${caps ? ch.toUpperCase() : ch}`}
            >
              {caps ? ch.toUpperCase() : ch}
            </button>
          ))}
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setCaps((c) => !c)}
            aria-pressed={caps}
            aria-label="Uppercase special characters"
            className={`flex h-9 w-10 items-center justify-center rounded-md transition-colors duration-150 hover:bg-hover ${caps ? 'bg-accent-soft text-accent-ink' : 'text-fg'}`}
          >
            <IconCaps size={18} />
          </button>
        </div>
      )}
      {settings.hints && session.hintLevel > 0 && (
        <p className="mt-3 font-mono text-[15px] tracking-wide text-accent-ink fade-in" aria-label="Hint">{makeHint(q.answer, session.hintLevel)}</p>
      )}
      <input
        ref={input}
        id="answer"
        lang={lang}
        className={`${chars.length ? "mt-4" : "mt-5"} h-14 w-full rounded-lg border-2 border-line bg-field px-4 text-[17px] text-fg outline-none transition-colors duration-200 placeholder:text-muted focus:border-accent`}
        placeholder="Type the answer"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            submit()
          }
        }}
      />
      <div className="mt-6 flex items-center justify-between gap-2">
        <div>
          {settings.hints && (
            <button className="h-10 rounded-full px-[18px] text-[14px] font-semibold transition-colors duration-150 hover:bg-hover disabled:opacity-40 sm:text-[15px]" onClick={() => { onHint(); input.current?.focus() }} disabled={session.hintLevel >= q.answer.replace(/\s/g, '').length - 1}>
              {session.hintLevel > 0 ? 'More hint' : 'Show hint'}
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <FlagButton starred={starred} onStar={onStar} />
          <button className="h-10 rounded-full px-4 text-[14px] font-semibold text-accent-ink transition-colors duration-150 hover:bg-hover sm:text-[15px]" onClick={() => onAnswer({ given: '', skipped: true })}>
            Don’t know?
          </button>
          <button
            className={`h-10 rounded-full px-[18px] text-[14px] font-semibold transition-colors duration-200 sm:text-[15px] ${value.trim() ? 'bg-accent text-[var(--on-accent)] hover:bg-accent-hover' : 'cursor-not-allowed text-muted/60'}`}
            disabled={!value.trim()}
            onClick={submit}
          >
            Answer
          </button>
        </div>
      </div>
    </div>
  )
}

function WrittenFeedback({ q, session, onOverride, onContinue }: QCProps) {
  const fb = session.last!
  const reasonNote: Record<string, string> = { typo: 'Accepted with a small typo', accents: 'Accents weren’t required', case: 'Capitalization ignored', alternative: 'Accepted alternative', punctuation: 'Punctuation ignored' }
  if (fb.correct) {
    return (
      <div className="fade-in">
        <div className="flex items-center justify-between gap-4">
          <p className="text-[16px] font-semibold text-good">{fb.overridden ? 'Marked as correct.' : pick(PRAISE, q.id)}</p>
          {fb.near && !fb.overridden && <span className="text-[14px] font-semibold text-fg/80">{fb.hintUsed ? 'Hint used' : reasonNote[gradeReason(fb.given, q.answer)] ?? 'Close enough'}</span>}
          {fb.hintUsed && !fb.near && <span className="text-[14px] font-semibold text-fg/80">Hint used · counts once more</span>}
        </div>
        <AnswerBox kind="good" text={fb.given} />
        {fb.near && (
          <>
            <p className="mt-7 text-[16px] font-semibold text-good">Correct answer</p>
            <AnswerBox kind="expected" text={q.answer} onClick={onContinue} />
          </>
        )}
      </div>
    )
  }
  return (
    <div className="fade-in">
      <div className="flex items-center justify-between gap-4">
        <p className="text-[16px] font-semibold text-bad">{fb.skipped ? pick(SKIPPED, q.id) : pick(ENCOURAGE, q.id)}</p>
        {!fb.skipped && (
          <button className="-mr-2 shrink-0 rounded-full px-2 py-1 text-[14px] font-semibold text-accent-ink transition-colors duration-150 hover:bg-hover" onClick={onOverride}>
            I was correct
          </button>
        )}
      </div>
      {fb.skipped ? <AnswerBox kind="skipped" text="Skipped" /> : <AnswerBox kind="bad" text={fb.given} />}
      <div className="mt-7 flex items-center justify-between gap-4">
        <p className="text-[16px] font-semibold text-good">Correct answer</p>
        <span className="text-[14px] font-semibold text-fg/90">{fb.strict ? 'Strict grading applied' : 'Lenient grading applied'}</span>
      </div>
      <AnswerBox kind="expected" text={q.answer} onClick={onContinue} />
    </div>
  )
}

function gradeReason(given: string, answer: string) {
  const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '')
  const g = given.trim()
  if (g.toLowerCase() === answer.trim().toLowerCase()) return 'case'
  if (strip(g).toLowerCase() === strip(answer.trim()).toLowerCase()) return 'accents'
  if (g.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase() === answer.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()) return 'punctuation'
  return 'typo'
}

function AnswerBox({ kind, text, onClick }: { kind: 'good' | 'bad' | 'expected' | 'skipped'; text: string; onClick?: () => void }) {
  const styles = {
    good: 'border-good bg-good-soft',
    bad: 'border-bad shake',
    expected: 'border-dashed border-good hover:bg-good-soft cursor-pointer',
    skipped: 'border-bad text-muted',
  }[kind]
  const icon = kind === 'bad' || kind === 'skipped' ? <IconX size={22} className="text-bad" /> : <IconCheck size={22} className="text-good" />
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag onClick={onClick} className={`mt-4 flex min-h-[58px] w-full items-center gap-4 rounded-lg border-2 px-[18px] py-3 text-left text-[16px] leading-6 transition-colors duration-150 ${styles}`} {...(onClick ? { 'aria-label': `Correct answer: ${text}. Continue` } : {})}>
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 break-words">{text}</span>
    </Tag>
  )
}

function ContinueBar({ onContinue, correct, mc }: { onContinue: () => void; correct: boolean; mc: boolean }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 fade-up" style={{ background: 'linear-gradient(to top, var(--page) 70%, transparent)' }}>
      <div className="mx-auto flex h-[96px] max-w-[856px] items-center justify-between gap-4 px-5 pb-1">
        <p className="hidden text-[15px] font-semibold text-fg/90 sm:block">
          {correct ? 'Press any key to continue' : mc ? 'Press any key to continue' : 'Click the correct answer or press any key to continue'}
        </p>
        <button className="btn-primary h-12 w-full px-[26px] text-[16px] sm:w-auto" onClick={onContinue}>
          Continue
        </button>
      </div>
    </div>
  )
}

function Done({ session, set, onRestart, onReview }: { session: LearnSession; set: StudySet; onRestart: () => void; onReview: (ids: string[]) => void }) {
  const tricky = session.cardIds.filter((id) => (session.terms[id]?.misses ?? 0) > 0)
  const answered = session.correctCount + session.missCount
  const acc = answered ? Math.round((session.correctCount / answered) * 100) : 100
  const mins = Math.max(1, Math.round((session.updatedAt - session.startedAt) / 60000))
  const hardest = [...tricky].sort((a, b) => session.terms[b].misses - session.terms[a].misses).slice(0, 5)
  return (
    <section className="mt-6 rounded-xl bg-card px-6 py-10 sm:px-12 sm:py-14 fade-up" style={{ boxShadow: 'var(--shadow)' }}>
      <p className="text-sm font-bold uppercase tracking-wider text-accent-ink">{session.review ? 'Review complete' : 'Set complete'}</p>
      <h2 className="mt-3 text-[28px] font-bold leading-tight tracking-tight sm:text-[32px]">You mastered all {session.cardIds.length} terms.</h2>
      <dl className="mt-8 grid grid-cols-2 gap-6 sm:grid-cols-4">
        {[
          ['Questions', answered],
          ['Accuracy', `${acc}%`],
          ['Best streak', session.bestStreak],
          ['Time', `${mins} min`],
        ].map(([k, v]) => (
          <div key={k as string}>
            <dt className="text-sm text-muted">{k}</dt>
            <dd className="mt-1 text-[26px] font-bold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {hardest.length > 0 && (
        <div className="mt-10">
          <h3 className="text-sm font-semibold text-muted">Trickiest terms</h3>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {hardest.map((id) => {
              const c = set.cards.find((x) => x.id === id)
              if (!c) return null
              return (
                <li key={id} className="grid grid-cols-[1fr_1fr_auto] gap-4 py-3 text-[15px]">
                  <span className="font-semibold">{c.term}</span>
                  <span className="text-muted">{c.definition}</span>
                  <span className="text-sm text-bad">{session.terms[id].misses} missed</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      <div className="mt-10 flex flex-wrap gap-3">
        <button className="btn-primary" onClick={onRestart}>Study again</button>
        {tricky.length > 0 && <button className="btn-outline h-11" onClick={() => onReview(tricky)}>Review {tricky.length} tricky term{tricky.length === 1 ? '' : 's'}</button>}
        <a href="#/" className="btn-ghost h-11">Back to library</a>
      </div>
    </section>
  )
}

function Overview({ open, onClose, session, set }: { open: boolean; onClose: () => void; session: LearnSession; set: StudySet }) {
  const groups = { 'not-studied': [] as string[], learning: [] as string[], mastered: [] as string[] }
  for (const id of session.cardIds) groups[categoryOf(session.terms[id])].push(id)
  const byId = new Map(set.cards.map((c) => [c.id, c]))
  const cols: { key: keyof typeof groups; label: string; dot: string }[] = [
    { key: 'learning', label: 'Still learning', dot: 'bg-accent/50' },
    { key: 'not-studied', label: 'Not studied', dot: 'bg-line' },
    { key: 'mastered', label: 'Mastered', dot: 'bg-accent' },
  ]
  return (
    <Modal open={open} onClose={onClose} title="Progress" width={720} labelledBy="overview-title">
      <div className="mb-6 flex h-2 overflow-hidden rounded-full bg-track">
        <div className="bg-accent" style={{ width: `${(groups.mastered.length / session.cardIds.length) * 100}%` }} />
        <div className="bg-accent/50" style={{ width: `${(groups.learning.length / session.cardIds.length) * 100}%` }} />
      </div>
      <div className="space-y-6">
        {cols.map((col) => (
          <section key={col.key}>
            <h3 className="flex items-center gap-2 text-[15px] font-bold">
              <span className={`h-2.5 w-2.5 rounded-full ${col.dot}`} />
              {col.label}
              <span className="font-semibold text-muted">{groups[col.key].length}</span>
            </h3>
            {groups[col.key].length > 0 && (
              <ul className="mt-2 max-h-52 divide-y divide-line overflow-y-auto rounded-lg border border-line">
                {groups[col.key].map((id) => {
                  const c = byId.get(id)
                  const t = session.terms[id]
                  if (!c) return null
                  return (
                    <li key={id} className="grid grid-cols-[1fr_1fr_auto] items-center gap-4 px-4 py-2.5 text-[14px]">
                      <span className="font-semibold">{c.term}</span>
                      <span className="text-muted">{c.definition}</span>
                      <span className="text-xs tabular-nums text-muted">{t.attempts > 0 ? `${t.correct}/${t.attempts}` : ''}</span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        ))}
      </div>
      {allMastered(session) && <p className="mt-6 text-sm text-muted">Everything is mastered. Restart from the menu to study again.</p>}
    </Modal>
  )
}
