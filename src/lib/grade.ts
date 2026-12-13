import type { LearnSettings } from '../types'

export interface GradeResult {
  correct: boolean
  /** Accepted, but not character-for-character identical to the expected answer. */
  near: boolean
  reason?: 'typo' | 'accents' | 'case' | 'alternative' | 'punctuation'
}

export function stripAccents(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC')
}

function collapse(s: string) {
  return s.normalize('NFC').replace(/\s+/g, ' ').trim()
}

function loosen(s: string) {
  // Lenient grading: ignore punctuation and stray symbols.
  return collapse(s.replace(/[.,!?¿¡;:"'“”‘’`´()[\]{}…-]/g, ' '))
}

function variants(expected: string, strict: boolean): string[] {
  const base = collapse(expected)
  if (strict) return [base]
  const out = new Set<string>([base])
  // Parenthetical parts are optional: "hablar (to speak)" accepts "hablar".
  const noParens = collapse(base.replace(/\([^)]*\)/g, ' '))
  if (noParens) out.add(noParens)
  const withParens = collapse(base.replace(/[()]/g, ' '))
  if (withParens) out.add(withParens)
  // Explicit alternatives: "a; b", "a / b", "a or b".
  for (const v of [...out]) {
    for (const part of v.split(/\s*;\s*|\s+\/\s+|\s+or\s+/i)) if (part.trim()) out.add(collapse(part))
  }
  return [...out]
}

/** Optimal string alignment distance (Damerau-Levenshtein with adjacent swaps). */
export function editDistance(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (Math.abs(m - n) > 4) return Math.abs(m - n)
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => {
    const r = new Array<number>(n + 1).fill(0)
    r[0] = i
    return r
  })
  for (let j = 0; j <= n; j++) d[0][j] = j
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[m][n]
}

export function typoAllowance(len: number) {
  if (len < 4) return 0
  if (len < 8) return 1
  if (len < 16) return 2
  return 3
}

type GradeOpts = Pick<LearnSettings, 'strictGrading' | 'requireAccents' | 'ignoreCase' | 'allowTypos'>

export function grade(givenRaw: string, expected: string, s: GradeOpts): GradeResult {
  const given = collapse(givenRaw)
  if (!given) return { correct: false, near: false }
  if (given === collapse(expected)) return { correct: true, near: false }

  const prep = (x: string, accents: boolean, kase: boolean) => {
    let v = s.strictGrading ? collapse(x) : loosen(x)
    if (kase) v = v.toLowerCase()
    if (accents) v = stripAccents(v)
    return v
  }
  const vs = variants(expected, s.strictGrading)
  const stripA = !s.requireAccents
  const lower = s.ignoreCase

  // Exact match under the active normalization.
  const g = prep(given, stripA, lower)
  for (const v of vs) {
    if (prep(v, stripA, lower) === g) {
      // Figure out why it was not identical, for the feedback note.
      let reason: GradeResult['reason'] = 'alternative'
      if (prep(v, false, false) === prep(given, false, false)) reason = 'punctuation'
      else if (prep(v, false, true) === prep(given, false, true)) reason = 'case'
      else if (prep(v, true, lower) === prep(given, true, lower)) reason = 'accents'
      return { correct: true, near: true, reason }
    }
  }

  if (s.allowTypos) {
    for (const v of vs) {
      const target = prep(v, stripA, lower)
      const allowance = typoAllowance(target.length)
      if (allowance === 0) continue
      // Accents still count when they're required: compare the typo distance on accent-exact text.
      if (editDistance(g, target) <= allowance) {
        if (!stripA && stripAccents(g) === stripAccents(target)) continue // only an accent was wrong
        if (!lower && g.toLowerCase() === target.toLowerCase()) continue // only capitalization was wrong
        return { correct: true, near: true, reason: 'typo' }
      }
    }
  }
  return { correct: false, near: false }
}

/** Progressive hint: reveal `level` leading letters of each word, mask the rest. */
export function makeHint(answer: string, level: number) {
  let revealed = 0
  const total = answer.replace(/\s/g, '').length
  const budget = Math.min(level, Math.max(1, total - 1))
  return [...answer]
    .map((ch) => {
      if (/\s/.test(ch) || /[^\p{L}\p{N}]/u.test(ch)) return ch
      if (revealed < budget) {
        revealed++
        return ch
      }
      return '_'
    })
    .join('')
    .replace(/_/g, '_\u200a')
}
