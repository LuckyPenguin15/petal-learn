/**
 * Adaptive Learn engine.
 *
 * Every term climbs a small mastery ladder (level 0 .. REQUIRED). Which question type a term gets
 * depends on its level, and *when* it comes back depends on how it has been answered:
 *  - New terms enter through multiple choice (when MC is enabled).
 *  - A correct MC answer promotes the term to written recall (when written is enabled).
 *  - A miss schedules the term to return after a few other questions, raises its difficulty
 *    (which shortens future gaps and boosts its priority) and requires an extra successful
 *    "consolidation" recall before it can climb again. Repeated written misses send it back to MC.
 *  - Correct answers push the next appearance further out, so mastery always comes from separate,
 *    spaced attempts. Mastered terms leave the rotation.
 *  - New terms are introduced whenever the active working set is small or nothing is due, so
 *    learning new material and reviewing mistakes are interleaved until everything is mastered.
 * All functions are pure: they take a session and return a new one.
 */
import type { AnswerRecord, AnswerSide, Card, LearnSession, LearnSettings, LifetimeStat, Question, QuestionType, StudySet, TermState } from '../types'
import { uid } from './db'
import { grade, stripAccents } from './grade'

export const REQUIRED = 2
const WORKING_SET = 7

export type Category = 'not-studied' | 'learning' | 'mastered'

export function shapeOf(s: LearnSettings) {
  return JSON.stringify([s.multipleChoice, s.written, s.answerWith, s.starredOnly])
}

function rand() {
  return Math.random()
}

function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function eligibleCards(set: StudySet, settings: LearnSettings): { cards: Card[]; starredFallback: boolean } {
  const usable = set.cards.filter((c) => c.term.trim() && c.definition.trim())
  if (settings.starredOnly) {
    const starred = usable.filter((c) => c.starred)
    if (starred.length > 0) return { cards: starred, starredFallback: false }
    return { cards: usable, starredFallback: true }
  }
  return { cards: usable, starredFallback: false }
}

function newTerm(cardId: string, life?: LifetimeStat): TermState {
  // Terms you have historically missed start with a higher difficulty prior.
  const prior = life && life.attempts > 0 ? Math.min(2.5, (life.misses / life.attempts) * 3) : 0
  return {
    cardId,
    level: 0,
    introduced: false,
    mastered: false,
    attempts: 0,
    correct: 0,
    misses: 0,
    missStreak: 0,
    dueTick: 0,
    lastTick: -10,
    difficulty: prior,
    introducedOrder: -1,
  }
}

export function createSession(
  set: StudySet,
  settings: LearnSettings,
  lifetime: Record<string, LifetimeStat>,
  onlyCardIds?: string[],
): LearnSession {
  let { cards } = eligibleCards(set, settings)
  if (onlyCardIds) {
    const only = new Set(onlyCardIds)
    const sub = set.cards.filter((c) => only.has(c.id))
    if (sub.length) cards = sub
  }
  const ordered = settings.shuffle ? shuffle(cards) : cards
  const terms: Record<string, TermState> = {}
  for (const c of ordered) terms[c.id] = newTerm(c.id, lifetime[c.id])
  const s: LearnSession = {
    setId: set.id,
    shape: shapeOf(settings),
    cardIds: ordered.map((c) => c.id),
    terms,
    tick: 0,
    streak: 0,
    bestStreak: 0,
    correctCount: 0,
    missCount: 0,
    introduced: 0,
    current: null,
    last: null,
    phase: 'question',
    hintLevel: 0,
    startedAt: Date.now(),
    updatedAt: Date.now(),
    review: !!onlyCardIds,
  }
  return nextQuestion(s, set, settings)
}

/** Keep a stored session consistent with edited cards and changed settings. */
export function reconcile(session: LearnSession, set: StudySet, settings: LearnSettings, lifetime: Record<string, LifetimeStat>): LearnSession {
  const s: LearnSession = structuredClone(session)
  const byId = new Map(set.cards.map((c) => [c.id, c]))
  let wanted: string[]
  if (s.review) wanted = s.cardIds.filter((id) => byId.has(id))
  else wanted = eligibleCards(set, settings).cards.map((c) => c.id)
  const keep = new Set(wanted)
  // Preserve existing order, append new cards.
  const order = s.cardIds.filter((id) => keep.has(id))
  const extra = wanted.filter((id) => !s.terms[id])
  const newOnes = settings.shuffle ? shuffle(extra) : extra
  s.cardIds = [...order, ...newOnes.filter((id) => !order.includes(id))]
  // Bring back previously hidden ids (e.g. starredOnly turned off) without losing their state.
  for (const id of wanted) if (!s.cardIds.includes(id)) s.cardIds.push(id)
  for (const id of s.cardIds) if (!s.terms[id]) s.terms[id] = newTerm(id, lifetime[id])
  for (const id of s.cardIds) {
    const t = s.terms[id]
    t.level = Math.min(t.level, REQUIRED)
    t.mastered = t.level >= REQUIRED
  }
  const shapeChanged = s.shape !== shapeOf(settings)
  s.shape = shapeOf(settings)
  const cur = s.current
  const curInvalid =
    !cur ||
    !keep.has(cur.cardId) ||
    !byId.has(cur.cardId) ||
    s.terms[cur.cardId]?.mastered ||
    (cur.type === 'mc' && !settings.multipleChoice) ||
    (cur.type === 'written' && !settings.written) ||
    (settings.answerWith !== 'both' && cur.answerSide !== settings.answerWith) ||
    // card text was edited
    cur.answer !== (cur.answerSide === 'term' ? byId.get(cur.cardId)!.term : byId.get(cur.cardId)!.definition)
  if (s.phase === 'done') {
    if (!allMastered(s)) return nextQuestion({ ...s, phase: 'question' }, set, settings)
    return s
  }
  if (s.phase === 'question' && (curInvalid || shapeChanged)) {
    if (cur && !curInvalid && shapeChanged) {
      // Only regenerate if the type for this term changed.
      const want = typeFor(s.terms[cur.cardId], settings)
      if (want === cur.type) return s
    }
    return nextQuestion(s, set, settings)
  }
  if (s.phase === 'feedback' && s.last && !byId.has(s.last.question.cardId)) {
    return nextQuestion({ ...s, last: null }, set, settings)
  }
  return s
}

export function allMastered(s: LearnSession) {
  return s.cardIds.length > 0 && s.cardIds.every((id) => s.terms[id]?.mastered)
}

export function typeFor(t: TermState, settings: LearnSettings): QuestionType {
  if (settings.multipleChoice && !settings.written) return 'mc'
  if (settings.written && !settings.multipleChoice) return 'written'
  // Both enabled: unfamiliar terms (or ones demoted after repeated misses) get multiple choice.
  return t.level >= 1 ? 'written' : 'mc'
}

function priority(t: TermState, tick: number) {
  const overdue = tick - t.dueTick
  return overdue + t.difficulty * 1.5 + (t.missStreak > 0 ? 2 : 0) + rand() * 0.75
}

/** Choose which term to ask next. This is where the adaptivity lives. */
export function pickNextCard(s: LearnSession): string | null {
  const lastId = s.last?.question.cardId ?? s.current?.cardId ?? null
  const active = s.cardIds.map((id) => s.terms[id]).filter((t) => t && t.introduced && !t.mastered)
  const fresh = s.cardIds.map((id) => s.terms[id]).filter((t) => t && !t.introduced)

  if (active.length === 0 && fresh.length === 0) return null

  const due = active.filter((t) => t.dueTick <= s.tick && t.cardId !== lastId)
  // Struggling terms shrink the working set so you are not flooded with new material,
  // but at least 3 slots always stay open so new terms keep flowing in.
  const struggling = active.filter((t) => t.missStreak > 0 || t.difficulty >= 1.5).length
  const window = Math.max(3, WORKING_SET - Math.floor(struggling / 2))

  // Introduce a new term when the working set has room, or when nothing is due yet.
  if (fresh.length > 0 && (active.length < window || due.length === 0)) {
    // Mix: if something is overdue and the set is near capacity, review first.
    const overdue = due.filter((t) => s.tick - t.dueTick >= 2)
    if (!(overdue.length > 0 && active.length >= window - 1)) return fresh[0].cardId
  }

  if (due.length > 0) {
    due.sort((a, b) => priority(b, s.tick) - priority(a, s.tick))
    return due[0].cardId
  }

  // Nothing is due and nothing new left: pull the soonest-due term forward, avoiding a repeat.
  const others = active.filter((t) => t.cardId !== lastId)
  // Prefer terms that were not just asked, so a missed term still waits a few questions.
  const rested = others.filter((t) => t.lastTick < s.tick - 2)
  const pool = rested.length > 0 ? rested : others.length > 0 ? others : active
  if (pool.length === 0) return fresh.length ? fresh[0].cardId : null
  pool.sort((a, b) => a.dueTick - b.dueTick || b.difficulty - a.difficulty)
  return pool[0].cardId
}

function normKey(s: string) {
  return stripAccents(s.toLowerCase()).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function tokens(s: string) {
  return new Set(normKey(s).split(' ').filter((w) => w.length > 1))
}

/** Pick 3 plausible, distinct distractors from the same set. */
export function buildChoices(set: StudySet, card: Card, side: AnswerSide): { choices: string[]; correctIndex: number } {
  const answer = side === 'term' ? card.term : card.definition
  const seen = new Set<string>([normKey(answer)])
  const correctTokens = tokens(answer)
  const candidates: { text: string; score: number }[] = []
  for (const c of set.cards) {
    if (c.id === card.id) continue
    const text = (side === 'term' ? c.term : c.definition).trim()
    if (!text) continue
    const key = normKey(text)
    if (!key || seen.has(key)) continue
    seen.add(key)
    // Plausibility: similar length, shared words, same first letter, same article.
    const lenSim = 1 - Math.min(1, Math.abs(text.length - answer.length) / Math.max(text.length, answer.length, 1))
    let shared = 0
    for (const w of tokens(text)) if (correctTokens.has(w)) shared++
    const firstWord = (x: string) => normKey(x).split(' ')[0]
    const sameLead = firstWord(text) === firstWord(answer) ? 0.35 : 0
    candidates.push({ text, score: lenSim * 0.8 + Math.min(shared, 2) * 0.25 + sameLead + rand() * 0.9 })
  }
  candidates.sort((a, b) => b.score - a.score)
  const distractors = candidates.slice(0, 3).map((c) => c.text)
  const choices = shuffle([answer, ...distractors])
  return { choices, correctIndex: choices.indexOf(answer) }
}

function buildQuestion(set: StudySet, card: Card, t: TermState, settings: LearnSettings): Question {
  const side: AnswerSide = settings.answerWith === 'both' ? (rand() < 0.5 ? 'term' : 'definition') : settings.answerWith
  let type = typeFor(t, settings)
  const prompt = side === 'term' ? card.definition : card.term
  const answer = side === 'term' ? card.term : card.definition
  const q: Question = { id: uid(), cardId: card.id, type, answerSide: side, prompt, answer }
  if (type === 'mc') {
    const { choices, correctIndex } = buildChoices(set, card, side)
    if (choices.length < 2 && settings.written) {
      type = 'written'
      q.type = 'written'
    } else {
      q.choices = choices
      q.correctIndex = correctIndex
    }
  }
  return q
}

export function nextQuestion(session: LearnSession, set: StudySet, settings: LearnSettings): LearnSession {
  const s: LearnSession = structuredClone(session)
  s.hintLevel = 0
  if (allMastered(s)) {
    s.phase = 'done'
    s.current = null
    s.last = null
    return s
  }
  const id = pickNextCard(s)
  const card = id ? set.cards.find((c) => c.id === id) : undefined
  if (!id || !card) {
    s.phase = 'done'
    s.current = null
    return s
  }
  const t = s.terms[id]
  if (!t.introduced) {
    t.introduced = true
    t.introducedOrder = s.introduced++
    t.dueTick = s.tick
  }
  s.current = buildQuestion(set, card, t, settings)
  s.last = null
  s.phase = 'question'
  s.updatedAt = Date.now()
  return s
}

function applyResult(s: LearnSession, t: TermState, correct: boolean, opts: { hintUsed: boolean; type: QuestionType }, settings: LearnSettings) {
  t.attempts++
  t.lastTick = s.tick
  if (correct) {
    t.correct++
    s.correctCount++
    s.streak++
    s.bestStreak = Math.max(s.bestStreak, s.streak)
    const wasStruggling = t.missStreak > 0
    t.missStreak = 0
    t.difficulty = Math.max(0, t.difficulty * 0.7 - 0.1)
    // A correct answer right after a miss (or with a hint) consolidates but does not climb the ladder.
    if (!wasStruggling && !opts.hintUsed) t.level = Math.min(REQUIRED, t.level + 1)
    else if (wasStruggling && t.level === 0 && opts.type === 'mc' && settings.written && settings.multipleChoice) t.level = 1 // MC recovery still unlocks written
    t.mastered = t.level >= REQUIRED
    // Spacing grows with level and shrinks with difficulty; always at least 2 other questions.
    const gap = Math.max(2, Math.round((3 + 3 * t.level) / (1 + 0.5 * t.difficulty)))
    t.dueTick = s.tick + gap + Math.floor(rand() * 2)
  } else {
    t.misses++
    s.missCount++
    s.streak = 0
    t.missStreak++
    t.difficulty = Math.min(5, t.difficulty + 1)
    // Repeated written misses send the term back to multiple choice to rebuild recognition.
    if (settings.multipleChoice && settings.written && opts.type === 'written' && t.missStreak >= 2) t.level = 0
    else if (!(settings.multipleChoice && settings.written) && t.level > 0 && t.missStreak >= 2) t.level -= 1
    t.mastered = false
    // Return after several other questions (sooner for terms you keep missing).
    t.dueTick = s.tick + (t.missStreak >= 2 ? 2 : 3) + Math.floor(rand() * 2)
  }
  s.tick++
}

export interface SubmitInput {
  given: string
  choiceIndex?: number
  skipped?: boolean
}

export function submitAnswer(session: LearnSession, settings: LearnSettings, input: SubmitInput): LearnSession {
  const s: LearnSession = structuredClone(session)
  const q = s.current
  if (!q || s.phase !== 'question') return s
  const t = s.terms[q.cardId]
  const before = { term: structuredClone(t), streak: s.streak, bestStreak: s.bestStreak, correctCount: s.correctCount, missCount: s.missCount }
  let correct = false
  let near = false
  if (input.skipped) correct = false
  else if (q.type === 'mc') correct = input.choiceIndex === q.correctIndex
  else {
    const r = grade(input.given, q.answer, settings)
    correct = r.correct
    near = r.near
  }
  const hintUsed = q.type === 'written' && s.hintLevel > 0
  applyResult(s, t, correct, { hintUsed, type: q.type }, settings)
  const rec: AnswerRecord = {
    question: q,
    given: q.type === 'mc' && input.choiceIndex !== undefined ? q.choices![input.choiceIndex] : input.given,
    correct,
    near,
    skipped: !!input.skipped,
    hintUsed,
    strict: settings.strictGrading,
    overridden: false,
    before,
  }
  s.last = rec
  s.phase = 'feedback'
  s.updatedAt = Date.now()
  return s
}

/** "I was correct": undo the miss and re-grade the answer as correct. */
export function overrideCorrect(session: LearnSession, settings: LearnSettings): LearnSession {
  const s: LearnSession = structuredClone(session)
  const rec = s.last
  if (!rec || rec.correct || s.phase !== 'feedback') return s
  const t: TermState = structuredClone(rec.before.term)
  s.terms[t.cardId] = t
  s.streak = rec.before.streak
  s.bestStreak = rec.before.bestStreak
  s.correctCount = rec.before.correctCount
  s.missCount = rec.before.missCount
  s.tick--
  applyResult(s, t, true, { hintUsed: rec.hintUsed, type: rec.question.type }, settings)
  rec.correct = true
  rec.overridden = true
  s.updatedAt = Date.now()
  return s
}

export function categoryOf(t: TermState | undefined): Category {
  if (!t || t.attempts === 0) return 'not-studied'
  return t.mastered ? 'mastered' : 'learning'
}

export function progressOf(s: LearnSession) {
  let earned = 0
  const counts = { 'not-studied': 0, learning: 0, mastered: 0 }
  for (const id of s.cardIds) {
    const t = s.terms[id]
    earned += Math.min(REQUIRED, t?.level ?? 0)
    counts[categoryOf(t)]++
  }
  return { earned, total: s.cardIds.length * REQUIRED, counts }
}

export function updateLifetime(lifetime: Record<string, LifetimeStat>, rec: AnswerRecord, prevCorrect?: boolean) {
  const l = { ...(lifetime[rec.question.cardId] ?? { attempts: 0, misses: 0 }) }
  if (prevCorrect === false && rec.overridden) {
    l.misses = Math.max(0, l.misses - 1)
  } else {
    l.attempts++
    if (!rec.correct) l.misses++
  }
  return { ...lifetime, [rec.question.cardId]: l }
}
