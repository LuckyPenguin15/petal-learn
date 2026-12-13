export interface Card {
  id: string
  term: string
  definition: string
  starred?: boolean
}

export interface StudySet {
  id: string
  title: string
  cards: Card[]
  termLang: string // BCP-47, e.g. 'es-ES'
  defLang: string
  createdAt: number
  updatedAt: number
  lastStudiedAt?: number
}

export type QuestionType = 'mc' | 'written'
/** Which side the learner must produce. 'term' = shown the definition, answer with the term. */
export type AnswerSide = 'term' | 'definition'

export interface LearnSettings {
  multipleChoice: boolean
  written: boolean
  answerWith: 'term' | 'definition' | 'both'
  shuffle: boolean
  starredOnly: boolean
  strictGrading: boolean
  requireAccents: boolean
  ignoreCase: boolean
  allowTypos: boolean
  hints: boolean
  sound: boolean
  autoAdvance: boolean
}

export const DEFAULT_SETTINGS: LearnSettings = {
  multipleChoice: true,
  written: true,
  answerWith: 'term',
  shuffle: true,
  starredOnly: false,
  strictGrading: false,
  requireAccents: false,
  ignoreCase: true,
  allowTypos: true,
  hints: true,
  sound: true,
  autoAdvance: true,
}

/** Per-term state inside one Learn session. */
export interface TermState {
  cardId: string
  /** Mastery ladder position. 0 = unfamiliar. Reaching `required` = mastered. */
  level: number
  introduced: boolean
  mastered: boolean
  attempts: number
  correct: number
  misses: number
  /** Misses since the last correct answer. */
  missStreak: number
  /** Answer index (session tick) at which the term is next due. */
  dueTick: number
  lastTick: number
  /** Learned difficulty weight, grows with misses, decays with correct answers. */
  difficulty: number
  introducedOrder: number
}

/** Long-lived per-term history across sessions (kept on restart, cleared by reset). */
export interface LifetimeStat {
  attempts: number
  misses: number
}

export interface Question {
  id: string
  cardId: string
  type: QuestionType
  answerSide: AnswerSide
  prompt: string
  answer: string
  choices?: string[] // MC only, the 4 displayed options
  correctIndex?: number
}

export interface AnswerRecord {
  question: Question
  given: string
  correct: boolean
  /** Accepted, but not identical (typo / accents / alternative). */
  near: boolean
  skipped: boolean
  hintUsed: boolean
  strict: boolean
  overridden: boolean
  /** Snapshot taken before grading, so "I was correct" can be replayed. */
  before: { term: TermState; streak: number; bestStreak: number; correctCount: number; missCount: number }
}

export interface LearnSession {
  setId: string
  /** Signature of settings that change the shape of the session (types, direction, starred). */
  shape: string
  cardIds: string[]
  terms: Record<string, TermState>
  tick: number
  streak: number
  bestStreak: number
  correctCount: number
  missCount: number
  introduced: number
  current: Question | null
  last: AnswerRecord | null
  /** 'question' while answering, 'feedback' after an answer awaiting Continue. */
  phase: 'question' | 'feedback' | 'done'
  hintLevel: number
  startedAt: number
  updatedAt: number
  /** Optional: a focused review session for a subset of cards. */
  review?: boolean
}

export interface SetProgress {
  setId: string
  session: LearnSession | null
  lifetime: Record<string, LifetimeStat>
}
