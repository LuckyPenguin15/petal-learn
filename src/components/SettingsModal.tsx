import { useState } from 'react'
import type { LearnSettings } from '../types'
import { Modal, Segmented, Toggle } from './ui'
import { IconRestart } from './Icons'

export function SettingsModal({
  open,
  onClose,
  settings,
  onChange,
  starredCount,
  onRestart,
  onReset,
  theme,
  onToggleTheme,
}: {
  open: boolean
  onClose: () => void
  settings: LearnSettings
  onChange: (s: LearnSettings) => void
  starredCount: number
  onRestart: () => void
  onReset: () => void
  theme: 'dark' | 'light'
  onToggleTheme: () => void
}) {
  const [confirmReset, setConfirmReset] = useState(false)
  const set = <K extends keyof LearnSettings>(k: K, v: LearnSettings[K]) => onChange({ ...settings, [k]: v })

  return (
    <Modal open={open} onClose={() => { setConfirmReset(false); onClose() }} title="Options" width={600} labelledBy="settings-title">
      <div className="space-y-7">
        <section>
          <h3 className="mb-1 text-[13px] font-bold uppercase tracking-wider text-muted">Question types</h3>
          <div className="divide-y divide-line/70">
            <Toggle id="opt-mc" label="Multiple choice" description="Pick the answer from four options" checked={settings.multipleChoice} disabled={settings.multipleChoice && !settings.written} onChange={(v) => set('multipleChoice', v)} />
            <Toggle id="opt-written" label="Written" description="Type the answer from memory" checked={settings.written} disabled={settings.written && !settings.multipleChoice} onChange={(v) => set('written', v)} />
          </div>
          <p className="mt-1 text-sm text-muted">
            {settings.multipleChoice && settings.written
              ? 'New terms start as multiple choice and move to written once you get them right.'
              : settings.multipleChoice
                ? 'A term is mastered after two correct answers on separate questions.'
                : 'A term is mastered after two correct written answers on separate questions.'}
          </p>
        </section>

        <section>
          <h3 className="mb-3 text-[13px] font-bold uppercase tracking-wider text-muted">Answer with</h3>
          <Segmented
            label="Answer with"
            value={settings.answerWith}
            onChange={(v) => set('answerWith', v)}
            options={[
              { value: 'term', label: 'Terms' },
              { value: 'definition', label: 'Definitions' },
              { value: 'both', label: 'Both' },
            ]}
          />
        </section>

        <section>
          <h3 className="mb-1 text-[13px] font-bold uppercase tracking-wider text-muted">Study</h3>
          <div className="divide-y divide-line/70">
            <Toggle id="opt-shuffle" label="Shuffle questions" description="Introduce new terms in random order" checked={settings.shuffle} onChange={(v) => set('shuffle', v)} />
            <Toggle id="opt-starred" label="Study starred terms only" description={starredCount ? `${starredCount} starred. Star terms with the flag button.` : 'No starred terms yet. Use the flag button while studying.'} checked={settings.starredOnly} onChange={(v) => set('starredOnly', v)} />
            <Toggle id="opt-hints" label="Hints" description="Show hint reveals the answer one letter at a time" checked={settings.hints} onChange={(v) => set('hints', v)} />
            <Toggle id="opt-auto" label="Auto-advance after correct answers" checked={settings.autoAdvance} onChange={(v) => set('autoAdvance', v)} />
            <Toggle id="opt-sound" label="Sound effects" checked={settings.sound} onChange={(v) => set('sound', v)} />
            <Toggle id="opt-theme" label="Dark mode" checked={theme === 'dark'} onChange={onToggleTheme} />
          </div>
        </section>

        <section>
          <h3 className="mb-1 text-[13px] font-bold uppercase tracking-wider text-muted">Grading</h3>
          <div className="divide-y divide-line/70">
            <Toggle id="opt-strict" label="Strict grading" description="Punctuation and optional (parenthesized) words must match" checked={settings.strictGrading} onChange={(v) => set('strictGrading', v)} />
            <Toggle id="opt-accents" label="Require accents" description="hablo and habló count as different answers" checked={settings.requireAccents} onChange={(v) => set('requireAccents', v)} />
            <Toggle id="opt-case" label="Ignore capitalization" checked={settings.ignoreCase} onChange={(v) => set('ignoreCase', v)} />
            <Toggle id="opt-typos" label="Allow minor spelling mistakes" description="Accept one or two typos in longer answers" checked={settings.allowTypos} onChange={(v) => set('allowTypos', v)} />
          </div>
        </section>

        <section className="flex flex-col gap-3 border-t border-line pt-6 sm:flex-row sm:items-center sm:justify-between">
          <button className="btn-outline" onClick={() => { onRestart(); onClose() }}>
            <IconRestart size={16} /> Restart Learn session
          </button>
          {confirmReset ? (
            <div className="flex items-center gap-2 fade-in">
              <span className="text-sm text-muted">Erase all progress?</span>
              <button className="btn-ghost h-9 text-sm" onClick={() => setConfirmReset(false)}>Cancel</button>
              <button className="btn-primary h-9 !bg-bad text-sm !text-white" onClick={() => { onReset(); setConfirmReset(false); onClose() }}>Reset</button>
            </div>
          ) : (
            <button className="btn-ghost text-bad" onClick={() => setConfirmReset(true)}>Reset progress</button>
          )}
        </section>
      </div>
    </Modal>
  )
}
