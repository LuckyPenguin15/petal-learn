import { useEffect, useMemo, useRef, useState } from 'react'
import type { SetProgress, StudySet } from '../types'
import { deleteSet, listProgress, listSets, saveSet, uid } from '../lib/db'
import { COL_SEPS, ROW_SEPS, detectLang, parseText, sepLabel } from '../lib/parse'
import { draft, navigate } from '../lib/router'
import { progressOf } from '../lib/engine'
import type { useTheme } from '../lib/theme'
import { IconClipboard, IconEdit, IconLink, IconMoon, IconMore, IconPlay, IconPlus, IconSun, IconTrash, IconUpload, Logo } from '../components/Icons'
import { Modal, Spinner } from '../components/ui'

type Theme = ReturnType<typeof useTheme>

export function TopBar({ theme, children }: { theme: Theme; children?: React.ReactNode }) {
  return (
    <header className="flex h-[60px] items-center justify-between px-5 sm:px-10">
      <a href="#/" className="flex items-center gap-2.5 rounded-lg font-bold tracking-tight" aria-label="Petal library">
        <Logo />
        <span className="text-[17px]">Petal</span>
      </a>
      <div className="flex items-center gap-1">
        {children}
        <button className="icon-btn" onClick={theme.toggle} aria-label={theme.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title={theme.theme === 'dark' ? 'Light mode' : 'Dark mode'}>
          {theme.theme === 'dark' ? <IconSun size={20} /> : <IconMoon size={20} />}
        </button>
      </div>
    </header>
  )
}

function quizletTitle(url: string) {
  try {
    const u = new URL(url)
    const parts = u.pathname.split('/').filter(Boolean)
    const slug = parts.find((p) => /[a-z]/i.test(p) && p.includes('-')) ?? ''
    return slug
      .replace(/-flash-cards?$/i, '')
      .replace(/-/g, ' ')
      .replace(/^\w/, (c) => c.toUpperCase())
  } catch {
    return ''
  }
}

export function isQuizletUrl(url: string) {
  try {
    return /(^|\.)quizlet\.com$/i.test(new URL(url).hostname)
  } catch {
    return false
  }
}

type Tab = 'paste' | 'file' | 'link'

function ImportPanel({ onImported }: { onImported: () => void }) {
  const [tab, setTab] = useState<Tab>('paste')
  const [text, setText] = useState('')
  const [title, setTitle] = useState('')
  const [colSep, setColSep] = useState<string | 'auto'>('auto')
  const [rowSep, setRowSep] = useState<string | 'auto'>('auto')
  const [customCol, setCustomCol] = useState('')
  const [customRow, setCustomRow] = useState('')
  const [url, setUrl] = useState('')
  const [urlState, setUrlState] = useState<'idle' | 'loading' | 'quizlet' | 'error'>('idle')
  const [urlError, setUrlError] = useState('')
  const [fileName, setFileName] = useState('')
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const pasteRef = useRef<HTMLTextAreaElement>(null)

  const effCol = colSep === 'custom' ? customCol || undefined : colSep === 'auto' ? undefined : colSep
  const effRow = rowSep === 'custom' ? (customRow ? customRow.replace(/\\n/g, '\n') : undefined) : rowSep === 'auto' ? undefined : rowSep
  const parsed = useMemo(() => parseText(text, effCol, effRow), [text, effCol, effRow])

  async function readFile(f: File) {
    const t = await f.text()
    setFileName(f.name)
    setText(t)
    if (!title) setTitle(f.name.replace(/\.(csv|txt|tsv)$/i, ''))
    setTab('paste')
  }

  async function fetchUrl() {
    const u = url.trim()
    if (!u) return
    if (isQuizletUrl(u)) {
      setUrlState('quizlet')
      if (!title) setTitle(quizletTitle(u))
      return
    }
    setUrlState('loading')
    try {
      const res = await fetch(u)
      if (!res.ok) throw new Error(`The server answered ${res.status}.`)
      const type = res.headers.get('content-type') ?? ''
      const body = await res.text()
      if (/html/i.test(type) || /^\s*<(!doctype|html)/i.test(body)) throw new Error('That link returned a web page, not a list of cards. Link to a raw .csv or .txt file instead.')
      const p = parseText(body)
      if (p.cards.length === 0) throw new Error('No term/definition pairs were found in that file.')
      setText(body)
      if (!title) setTitle(decodeURIComponent(u.split('/').pop() ?? '').replace(/\.(csv|txt|tsv)$/i, ''))
      setUrlState('idle')
      setTab('paste')
    } catch (e) {
      setUrlState('error')
      setUrlError(
        e instanceof TypeError
          ? 'That site does not allow other websites to read its files (blocked by the browser). Download the file and use Upload file, or copy its contents into Paste text.'
          : (e as Error).message,
      )
    }
  }

  function toDraft() {
    draft.title = title.trim() || 'Untitled set'
    draft.cards = parsed.cards
    draft.termLang = detectLang(parsed.cards.map((c) => c.term))
    draft.defLang = detectLang(parsed.cards.map((c) => c.definition))
  }

  async function importAndLearn() {
    setBusy(true)
    toDraft()
    const set: StudySet = {
      id: uid(),
      title: draft.title,
      cards: draft.cards,
      termLang: draft.termLang!,
      defLang: draft.defLang!,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    await saveSet(set)
    draft.cards = []
    onImported()
    navigate(`/learn/${set.id}`)
  }

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'paste', label: 'Paste text', icon: <IconClipboard size={16} /> },
    { id: 'file', label: 'Upload file', icon: <IconUpload size={16} /> },
    { id: 'link', label: 'From link', icon: <IconLink size={16} /> },
  ]

  return (
    <section className="panel p-6 sm:p-8" aria-labelledby="import-h">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="import-h" className="text-lg font-bold">Import a study set</h2>
        <div role="tablist" className="inline-flex rounded-full border border-line bg-surface p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors duration-200 ${tab === t.id ? 'bg-card text-fg shadow-[var(--shadow)]' : 'text-muted hover:text-fg'}`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'link' && (
        <div className="mt-6 fade-in">
          <label htmlFor="url" className="label">Study set link</label>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row">
            <input
              id="url"
              className="field h-12"
              placeholder="https://quizlet.com/123456789/spanish-vocabulary-flash-cards/"
              value={url}
              onChange={(e) => { setUrl(e.target.value); setUrlState('idle') }}
              onKeyDown={(e) => e.key === 'Enter' && fetchUrl()}
            />
            <button className="btn-primary shrink-0" onClick={fetchUrl} disabled={!url.trim() || urlState === 'loading'}>
              {urlState === 'loading' ? <Spinner /> : null}
              Import
            </button>
          </div>
          <p className="mt-2 text-sm text-muted">Works with Quizlet links (guided export) and any direct link to a public .csv or .txt file.</p>
          {urlState === 'error' && <p className="mt-4 rounded-lg border border-bad/50 bg-bad-soft px-4 py-3 text-sm text-fg">{urlError}</p>}
          {urlState === 'quizlet' && (
            <div className="mt-5 rounded-xl border border-line bg-surface p-5 fade-up">
              <p className="font-semibold">Quizlet doesn’t let other websites read its sets, so copy the cards from Quizlet and paste them here:</p>
              <ol className="mt-4 space-y-2.5 text-[15px] text-muted">
                <li><span className="mr-2 font-bold text-accent-ink">1</span>Open the set on Quizlet with the button below.</li>
                <li><span className="mr-2 font-bold text-accent-ink">2</span><b className="text-fg">Your own set:</b> click <b className="text-fg">⋯</b> under the title, choose <b className="text-fg">Export</b>, keep <b className="text-fg">Tab</b> and <b className="text-fg">New line</b>, then <b className="text-fg">Copy text</b>.</li>
                <li><span className="mr-2 font-bold text-accent-ink">3</span><b className="text-fg">Someone else’s set:</b> scroll to the term list, select from the first term to the last definition and copy it.</li>
                <li><span className="mr-2 font-bold text-accent-ink">4</span>Paste here. Tabs, dashes, commas and one-line-each layouts are all detected, and you can fix anything before saving.</li>
              </ol>
              <div className="mt-5 flex flex-wrap gap-3">
                <a className="btn-outline" href={url.trim()} target="_blank" rel="noreferrer noopener">Open set on Quizlet</a>
                <button className="btn-primary" onClick={() => { setTab('paste'); setTimeout(() => pasteRef.current?.focus(), 50) }}>I copied it, paste now</button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'file' && (
        <div className="mt-6 fade-in">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) void readFile(f) }}
            className={`flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors duration-200 ${dragging ? 'border-accent bg-accent-soft' : 'border-line hover:bg-hover'}`}
          >
            <IconUpload size={26} className="text-accent-ink" />
            <span className="font-semibold">Drop a .csv or .txt file, or click to choose</span>
            <span className="text-sm text-muted">Separators are detected automatically. You can review every card before saving.</span>
          </button>
          <input ref={fileRef} type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = '' }} />
        </div>
      )}

      {tab === 'paste' && (
        <div className="mt-6 fade-in">
          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <div>
              <label htmlFor="title" className="label">Title</label>
              <input id="title" className="field mt-2 h-11" placeholder="e.g. Spanish 2 · Unit 4" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
          </div>
          <div className="mt-4 flex items-end justify-between gap-3">
            <label htmlFor="paste" className="label">Terms and definitions {fileName && <span className="font-normal">· from {fileName}</span>}</label>
            <details className="group relative text-sm">
              <summary className="cursor-pointer list-none font-semibold text-accent-ink hover:underline">How to copy from Quizlet</summary>
              <div className="absolute right-0 z-10 mt-2 w-72 rounded-xl border border-line bg-card p-4 text-muted shadow-[var(--shadow)] sm:right-auto">
                For your own sets: <b className="text-fg">⋯ → Export → Copy text</b>. For any other set: select the term list on the set page, copy and paste it here. The layout is detected automatically.
              </div>
            </details>
          </div>
          <textarea
            id="paste"
            ref={pasteRef}
            className="field mt-2 min-h-[180px] resize-y py-3 font-mono text-[13.5px] leading-relaxed"
            placeholder={'hablar\tto speak\ncomer\tto eat\nla biblioteca\tthe library\n\nAlso works with “term - definition”, commas, semicolons, CSV…'}
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
          />
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
            <SepPicker label="Between term and definition" value={colSep} onChange={setColSep} options={COL_SEPS} detected={parsed.colSep} custom={customCol} onCustom={setCustomCol} />
            <SepPicker label="Between cards" value={rowSep} onChange={setRowSep} options={ROW_SEPS} detected={parsed.rowSep} custom={customRow} onCustom={setCustomRow} />
          </div>

          {text.trim() && (
            <div className="mt-5 overflow-hidden rounded-xl border border-line fade-in">
              <div className="flex items-center justify-between bg-surface px-4 py-2.5 text-sm">
                <span className="font-semibold">{parsed.cards.length} {parsed.cards.length === 1 ? 'card' : 'cards'} found</span>
                {parsed.skipped > 0 && <span className="text-muted">{parsed.skipped} line{parsed.skipped === 1 ? '' : 's'} skipped (no separator)</span>}
              </div>
              <ul className="max-h-56 divide-y divide-line overflow-y-auto">
                {parsed.cards.slice(0, 60).map((c, i) => (
                  <li key={c.id} className="grid grid-cols-[28px_1fr_1fr] gap-4 px-4 py-2.5 text-[14px]">
                    <span className="text-muted">{i + 1}</span>
                    <span className="min-w-0 break-words font-medium">{c.term}</span>
                    <span className="min-w-0 break-words text-muted">{c.definition}</span>
                  </li>
                ))}
                {parsed.cards.length > 60 && <li className="px-4 py-2.5 text-sm text-muted">…and {parsed.cards.length - 60} more</li>}
              </ul>
            </div>
          )}

          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button className="btn-outline" disabled={parsed.cards.length === 0} onClick={() => { toDraft(); navigate('/new') }}>
              <IconEdit size={16} /> Review and edit
            </button>
            <button className="btn-primary" disabled={parsed.cards.length === 0 || busy} onClick={importAndLearn}>
              <IconPlay size={14} /> Import and start learning
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function SepPicker({ label, value, onChange, options, detected, custom, onCustom }: { label: string; value: string; onChange: (v: string) => void; options: { id: string; label: string; value: string }[]; detected: string; custom: string; onCustom: (v: string) => void }) {
  const id = label.replace(/\s/g, '-')
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-muted">{label}</label>
      <select id={id} className="h-9 rounded-lg border border-line bg-field px-2 font-semibold text-fg outline-none focus:border-accent" value={options.some((o) => o.value === value) || value === 'auto' || value === 'custom' ? value : 'auto'} onChange={(e) => onChange(e.target.value)}>
        <option value="auto">Auto · {sepLabel(detected, options)}</option>
        {options.map((o) => <option key={o.id} value={o.value}>{o.label}</option>)}
        <option value="custom">Custom…</option>
      </select>
      {value === 'custom' && <input aria-label={`${label} custom`} className="h-9 w-20 rounded-lg border border-line bg-field px-2 text-fg outline-none focus:border-accent" value={custom} onChange={(e) => onCustom(e.target.value)} placeholder="e.g. ::" />}
    </div>
  )
}

function SetRow({ set, progress, onChanged }: { set: StudySet; progress?: SetProgress; onChanged: () => void }) {
  const [menu, setMenu] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(set.title)
  const [confirm, setConfirm] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const on = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false) }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false)
    document.addEventListener('mousedown', on)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', on); document.removeEventListener('keydown', key) }
  }, [menu])

  const s = progress?.session
  const p = s ? progressOf(s) : null
  const n = set.cards.length
  const mastered = p?.counts.mastered ?? 0
  const learning = p?.counts.learning ?? 0
  const inProgress = s && s.phase !== 'done' && s.tick > 0

  async function rename() {
    const t = name.trim()
    if (t && t !== set.title) await saveSet({ ...set, title: t, updatedAt: Date.now() })
    setRenaming(false)
    onChanged()
  }

  return (
    <li className="panel group flex flex-col gap-4 p-5 transition-colors duration-200 hover:border-line sm:flex-row sm:items-center sm:gap-6">
      <div className="min-w-0 flex-1">
        {renaming ? (
          <input autoFocus aria-label="Set title" className="field h-10 text-[16px] font-bold" value={name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') void rename(); if (e.key === 'Escape') { setName(set.title); setRenaming(false) } }} />
        ) : (
          <a href={`#/learn/${set.id}`} className="block truncate text-[17px] font-bold hover:text-accent-ink">{set.title}</a>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <span>{n} terms</span>
          {p && <span>· {mastered} mastered</span>}
          {p && learning > 0 && <span>· {learning} still learning</span>}
          {s?.phase === 'done' && <span className="font-semibold text-good">· Complete</span>}
        </div>
        {p && (
          <div className="mt-3 flex h-1.5 max-w-md overflow-hidden rounded-full bg-track" aria-hidden>
            <div className="bg-accent transition-all duration-200" style={{ width: `${(mastered / Math.max(1, s!.cardIds.length)) * 100}%` }} />
            <div className="bg-accent/40 transition-all duration-200" style={{ width: `${(learning / Math.max(1, s!.cardIds.length)) * 100}%` }} />
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        <button className="btn-primary h-10" onClick={() => navigate(`/learn/${set.id}`)} disabled={n === 0}>
          {inProgress ? 'Resume' : s?.phase === 'done' ? 'Study again' : 'Learn'}
        </button>
        <div className="relative" ref={menuRef}>
          <button className="icon-btn" aria-label={`More actions for ${set.title}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            <IconMore size={20} />
          </button>
          {menu && (
            <div role="menu" className="panel absolute right-0 top-11 z-20 w-44 overflow-hidden py-1.5 fade-in">
              <button role="menuitem" className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[15px] hover:bg-hover" onClick={() => navigate(`/edit/${set.id}`)}><IconEdit size={16} /> Edit cards</button>
              <button role="menuitem" className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[15px] hover:bg-hover" onClick={() => { setMenu(false); setRenaming(true) }}><IconEdit size={16} /> Rename</button>
              <button role="menuitem" className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[15px] text-bad hover:bg-hover" onClick={() => { setMenu(false); setConfirm(true) }}><IconTrash size={16} /> Delete</button>
            </div>
          )}
        </div>
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Delete this set?" width={440} labelledBy={`del-${set.id}`}>
        <p className="text-muted">“{set.title}” and all of its Learn progress will be removed from this device. This can’t be undone.</p>
        <div className="mt-6 flex justify-end gap-3">
          <button className="btn-ghost" onClick={() => setConfirm(false)} data-autofocus>Cancel</button>
          <button className="btn-primary !bg-bad !text-white" onClick={async () => { await deleteSet(set.id); setConfirm(false); onChanged() }}>Delete set</button>
        </div>
      </Modal>
    </li>
  )
}

export default function Library({ theme }: { theme: Theme }) {
  const [sets, setSets] = useState<StudySet[] | null>(null)
  const [progress, setProgress] = useState<Record<string, SetProgress>>({})
  const load = async () => {
    const [s, p] = await Promise.all([listSets(), listProgress()])
    setSets(s)
    setProgress(Object.fromEntries(p.map((x) => [x.setId, x])))
  }
  useEffect(() => { void load() }, [])

  return (
    <div className="min-h-screen">
      <TopBar theme={theme} />
      <main className="mx-auto w-full max-w-[960px] px-4 pb-24 pt-6 sm:pt-10">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-bold tracking-tight">Your library</h1>
            <p className="mt-1 text-muted">Import a set, then learn it until every term is mastered. Free, unlimited and stored on this device.</p>
          </div>
          <button className="btn-outline" onClick={() => { draft.title = ''; draft.cards = []; navigate('/new') }}>
            <IconPlus size={16} /> Create set
          </button>
        </div>

        {sets !== null && sets.length === 0 && <ImportPanel onImported={load} />}

        <section className={sets && sets.length === 0 ? 'mt-12' : ''} aria-labelledby="sets-h">
          <h2 id="sets-h" className="mb-4 text-lg font-bold">Study sets {sets && sets.length > 0 && <span className="font-semibold text-muted">· {sets.length}</span>}</h2>
          {sets === null ? (
            <div className="space-y-3" aria-hidden>{[0, 1].map((i) => <div key={i} className="h-[92px] animate-pulse rounded-xl bg-card" />)}</div>
          ) : sets.length === 0 ? (
            <p className="text-muted">No sets yet. Paste or upload your cards above to get started.</p>
          ) : (
            <ul className="space-y-3">
              {sets.map((s) => <SetRow key={s.id} set={s} progress={progress[s.id]} onChanged={load} />)}
            </ul>
          )}
        </section>
        {sets !== null && sets.length > 0 && <div className="mt-12"><ImportPanel onImported={load} /></div>}
      </main>
    </div>
  )
}
