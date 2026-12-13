import { useEffect, useRef, useState } from 'react'
import type { Card, StudySet } from '../types'
import { getSet, saveSet, uid } from '../lib/db'
import { LANGUAGE_OPTIONS, detectLang } from '../lib/parse'
import { draft, navigate } from '../lib/router'
import type { useTheme } from '../lib/theme'
import { IconBack, IconPlay, IconPlus, IconStar, IconSwap, IconTrash } from '../components/Icons'
import { TopBar } from './Library'

type Theme = ReturnType<typeof useTheme>

function blank(): Card {
  return { id: uid(), term: '', definition: '' }
}

function AutoText({ value, onChange, placeholder, label, lang }: { value: string; onChange: (v: string) => void; placeholder: string; label: string; lang?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  return (
    <div className="min-w-0 flex-1">
      <textarea
        ref={ref}
        rows={1}
        lang={lang}
        aria-label={label}
        className="block w-full resize-none border-0 border-b-2 border-line bg-transparent px-0 pb-1.5 pt-1 text-[16px] text-fg outline-none transition-colors duration-200 placeholder:text-muted/60 focus:border-accent"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="mt-1.5 block text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</span>
    </div>
  )
}

export default function SetEditor({ setId, theme }: { setId?: string; theme: Theme }) {
  const [set, setSet] = useState<StudySet | null>(null)
  const [missing, setMissing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (setId) {
      void getSet(setId).then((s) => (s ? setSet(s) : setMissing(true)))
    } else {
      const cards = draft.cards.length ? draft.cards : [blank(), blank(), blank()]
      setSet({
        id: uid(),
        title: draft.title,
        cards,
        termLang: draft.termLang ?? 'en-US',
        defLang: draft.defLang ?? 'en-US',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      })
      setDirty(draft.cards.length > 0)
    }
  }, [setId])

  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  if (missing) {
    return (
      <div className="min-h-screen">
        <TopBar theme={theme} />
        <main className="mx-auto max-w-[960px] px-4 py-24 text-center">
          <p className="text-lg font-semibold">This set isn’t on this device anymore.</p>
          <a href="#/" className="btn-primary mt-6">Back to library</a>
        </main>
      </div>
    )
  }
  if (!set) return <div className="min-h-screen"><TopBar theme={theme} /></div>

  const update = (patch: Partial<StudySet>) => {
    setSet({ ...set, ...patch })
    setDirty(true)
  }
  const updateCard = (id: string, patch: Partial<Card>) => update({ cards: set.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)) })
  const filled = set.cards.filter((c) => c.term.trim() && c.definition.trim())

  async function save(thenLearn: boolean) {
    if (!set) return
    setSaving(true)
    const clean: StudySet = {
      ...set,
      title: set.title.trim() || 'Untitled set',
      cards: set.cards.filter((c) => c.term.trim() || c.definition.trim()).map((c) => ({ ...c, term: c.term.trim(), definition: c.definition.trim() })),
      updatedAt: Date.now(),
    }
    if (!setId) {
      // Fresh set: refine language detection on the final text unless the user picked one.
      if (clean.termLang === 'en-US') clean.termLang = detectLang(clean.cards.map((c) => c.term))
      if (clean.defLang === 'en-US') clean.defLang = detectLang(clean.cards.map((c) => c.definition))
    }
    await saveSet(clean)
    draft.cards = []
    setDirty(false)
    navigate(thenLearn ? `/learn/${clean.id}` : '/')
  }

  const swapAll = () => update({ cards: set.cards.map((c) => ({ ...c, term: c.definition, definition: c.term })), termLang: set.defLang, defLang: set.termLang })

  return (
    <div className="min-h-screen">
      <TopBar theme={theme} />
      <main className="mx-auto w-full max-w-[960px] px-4 pb-32 pt-4 sm:pt-8">
        <a href="#/" className="inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-muted hover:text-fg"><IconBack size={16} /> Library</a>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-[26px] font-bold tracking-tight">{setId ? 'Edit set' : draft.cards.length || set.cards.some((c) => c.term) ? 'Review imported cards' : 'Create a set'}</h1>
          <div className="flex gap-3">
            <button className="btn-outline" disabled={saving || filled.length === 0} onClick={() => save(false)}>Save</button>
            <button className="btn-primary" disabled={saving || filled.length === 0} onClick={() => save(true)}><IconPlay size={14} /> Save and learn</button>
          </div>
        </div>

        <div className="mt-8">
          <input aria-label="Set title" className="field h-14 text-[20px] font-bold" placeholder="Title, e.g. Spanish 2 · Unit 4" value={set.title} onChange={(e) => update({ title: e.target.value })} />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
          <LangSelect label="Term language" value={set.termLang} onChange={(v) => update({ termLang: v })} />
          <LangSelect label="Definition language" value={set.defLang} onChange={(v) => update({ defLang: v })} />
          <button className="btn-ghost h-9 text-sm" onClick={swapAll}><IconSwap size={16} /> Swap terms and definitions</button>
          <span className="ml-auto text-muted">{filled.length} of {set.cards.length} cards complete</span>
        </div>

        <ol className="mt-6 space-y-3">
          {set.cards.map((c, i) => (
            <li key={c.id} className="panel px-5 pb-4 pt-3">
              <div className="flex items-center justify-between pb-2 text-sm text-muted">
                <span className="font-semibold">{i + 1}</span>
                <div className="flex items-center">
                  <button className={`icon-btn h-9 w-9 ${c.starred ? 'text-accent-ink' : 'text-muted'}`} aria-pressed={!!c.starred} aria-label={c.starred ? 'Unstar card' : 'Star card'} title="Star (study starred only)" onClick={() => updateCard(c.id, { starred: !c.starred })}>
                    <IconStar size={17} filled={c.starred} />
                  </button>
                  <button className="icon-btn h-9 w-9 text-muted hover:text-bad" aria-label={`Delete card ${i + 1}`} onClick={() => update({ cards: set.cards.filter((x) => x.id !== c.id) })}>
                    <IconTrash size={17} />
                  </button>
                </div>
              </div>
              <div className="flex flex-col gap-5 sm:flex-row sm:gap-8">
                <AutoText label="Term" placeholder="Enter term" value={c.term} lang={set.termLang} onChange={(v) => updateCard(c.id, { term: v })} />
                <AutoText label="Definition" placeholder="Enter definition" value={c.definition} lang={set.defLang} onChange={(v) => updateCard(c.id, { definition: v })} />
              </div>
            </li>
          ))}
        </ol>
        <button className="mt-4 flex h-16 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line font-semibold text-muted transition-colors duration-200 hover:border-accent hover:text-fg" onClick={() => update({ cards: [...set.cards, blank()] })}>
          <IconPlus size={18} /> Add card
        </button>
      </main>
    </div>
  )
}

function LangSelect({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = label.replace(/\s/g, '-')
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-muted">{label}</label>
      <select id={id} className="h-9 rounded-lg border border-line bg-field px-2 font-semibold text-fg outline-none focus:border-accent" value={value} onChange={(e) => onChange(e.target.value)}>
        {LANGUAGE_OPTIONS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
        {!LANGUAGE_OPTIONS.some((l) => l.code === value) && <option value={value}>{value}</option>}
      </select>
    </div>
  )
}
