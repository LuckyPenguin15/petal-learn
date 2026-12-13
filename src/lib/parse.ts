import type { Card } from '../types'
import { uid } from './db'

export interface Separator {
  id: string
  label: string
  value: string
}

export const COL_SEPS: Separator[] = [
  { id: 'tab', label: 'Tab', value: '\t' },
  { id: 'comma', label: 'Comma', value: ',' },
  { id: 'semicolon', label: 'Semicolon', value: ';' },
  { id: 'dash', label: 'Dash ( - )', value: ' - ' },
  { id: 'colon', label: 'Colon', value: ':' },
  { id: 'equals', label: 'Equals', value: '=' },
  { id: 'pipe', label: 'Pipe', value: '|' },
]

/** Term on one line, definition on the next (what you get copying a set page). */
export const ALT = '\u0000alt'
/** Cards separated by blank lines; first line is the term, the following lines the definition. */
export const BLOCK = '\u0000block'

export const ROW_SEPS: Separator[] = [
  { id: 'newline', label: 'New line', value: '\n' },
  { id: 'semicolon', label: 'Semicolon', value: ';' },
  { id: 'blank', label: 'Blank line', value: '\n\n' },
  { id: 'alt', label: 'Alternating lines', value: ALT },
  { id: 'block', label: 'Blank-line blocks', value: BLOCK },
]

export interface ParseResult {
  cards: Card[]
  colSep: string
  rowSep: string
  skipped: number
}

function normalizeNewlines(s: string) {
  return s.replace(/\r\n?/g, '\n').replace(/\u2028|\u2029/g, '\n')
}

/** Split a line on the first occurrence of sep (terms may contain the separator later on). */
function splitPair(line: string, sep: string): [string, string] | null {
  if (sep === '\t') {
    const parts = line.split('\t').map((p) => p.trim())
    const nonEmpty = parts.filter(Boolean)
    if (nonEmpty.length < 2) return null
    return [nonEmpty[0], nonEmpty.slice(1).join(' ')]
  }
  const i = line.indexOf(sep)
  if (i <= 0) return null
  const a = line.slice(0, i).trim()
  const b = line.slice(i + sep.length).trim()
  if (!a || !b) return null
  return [a, b]
}

function splitRows(text: string, rowSep: string): string[] {
  if (rowSep === '\n\n') return text.split(/\n\s*\n/).map((r) => r.replace(/\n/g, ' ').trim()).filter(Boolean)
  return text.split(rowSep).map((r) => r.trim()).filter(Boolean)
}

/** Parse quoted CSV (RFC 4180-ish) with a given delimiter. */
export function parseCSV(text: string, delim = ','): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++ } else q = false
      } else cell += c
    } else if (c === '"' && cell.trim() === '') { q = true; cell = '' }
    else if (c === delim) { row.push(cell.trim()); cell = '' }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell.trim() || row.length) { row.push(cell.trim()); rows.push(row) }
  return rows.filter((r) => r.some(Boolean))
}

function scorePair(text: string, rowSep: string, colSep: string) {
  if (rowSep === colSep) return -1
  const rows = splitRows(text, rowSep)
  if (rows.length === 0) return -1
  // One giant "row" out of a multi-line paste is never the right reading.
  if (rows.length === 1 && text.split('\n').filter((l) => l.trim()).length > 2) return -1
  let good = 0
  let ambiguous = 0
  for (const r of rows) {
    if (splitPair(r, colSep)) good++
    if (colSep !== '\t' && r.split(colSep).length > 2) ambiguous++
  }
  const frac = good / rows.length
  // Prefer separators that split every row exactly once; small bias towards common export formats.
  const bias = colSep === '\t' ? 0.06 : colSep === ' - ' ? 0.03 : colSep === ',' ? 0.02 : 0
  const rowBias = rowSep === '\n' ? 0.05 : 0
  const multiRow = rows.length > 1 ? 0.04 : 0
  return frac - (ambiguous / rows.length) * 0.15 + bias + rowBias + multiRow
}

export function detectSeparators(raw: string): { colSep: string; rowSep: string } {
  const text = normalizeNewlines(raw).trim()
  // Copied set pages: each card is a block of lines, blocks separated by blank lines.
  const blocks = splitBlocks(text)
  const allLines = blocks.flat()
  const pairLike = allLines.filter((l) => /\t| [-–—=] /.test(l)).length
  if (blocks.length >= 2 && pairLike < allLines.length * 0.5 && blocks.filter((b) => b.length >= 2).length >= blocks.length * 0.8) {
    return { colSep: '\t', rowSep: BLOCK }
  }
  let best = { colSep: '\t', rowSep: '\n', score: -Infinity }
  const rowCandidates = ['\n', ';', '\n\n']
  const colCandidates = ['\t', ' - ', ' – ', ' — ', ',', ';', ':', ' = ', '=', '|']
  for (const rowSep of rowCandidates) {
    for (const colSep of colCandidates) {
      const s = scorePair(text, rowSep, colSep)
      if (s > best.score) best = { colSep, rowSep, score: s }
    }
  }
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  if (best.score < 0.75 && lines.length >= 2 && lines.length % 2 === 0) return { colSep: best.colSep, rowSep: ALT }
  return { colSep: best.colSep, rowSep: best.rowSep }
}

function splitBlocks(text: string): string[][] {
  return text
    .split(/\n[ \t]*\n/)
    .map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((b) => b.length > 0)
}

/** Join a block's lines: notes in parentheses stay with the line above (e.g. a verb's conjugation hint). */
function blockToPair(lines: string[]): [string, string] | null {
  const merged: string[] = []
  for (const l of lines) {
    if (merged.length && /^[([]/.test(l)) merged[merged.length - 1] += ' ' + l
    else merged.push(l)
  }
  if (merged.length < 2) return null
  return [merged[0], merged.slice(1).join(' ')]
}

export function parseText(raw: string, colSep?: string, rowSep?: string): ParseResult {
  const text = normalizeNewlines(raw).trim()
  if (!text) return { cards: [], colSep: colSep ?? '\t', rowSep: rowSep ?? '\n', skipped: 0 }
  const det = detectSeparators(text)
  const cs = colSep ?? det.colSep
  const rs = rowSep ?? det.rowSep
  const cards: Card[] = []
  let skipped = 0
  if (rs === BLOCK) {
    for (const b of splitBlocks(text)) {
      const p = b.length === 1 ? splitPair(b[0], cs) : blockToPair(b)
      if (p) cards.push({ id: uid(), term: p[0], definition: p[1] })
      else skipped++
    }
    return { cards, colSep: cs, rowSep: rs, skipped }
  }
  if (rs === ALT) {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
    for (let i = 0; i + 1 < lines.length; i += 2) cards.push({ id: uid(), term: lines[i], definition: lines[i + 1] })
    return { cards, colSep: cs, rowSep: rs, skipped: lines.length % 2 }
  }
  // Quoted CSV/TSV gets a real CSV parser so commas inside quotes are kept.
  if (rs === '\n' && (cs === ',' || cs === '\t' || cs === ';') && /(^|[\n,;\t])"/.test(text)) {
    for (const r of parseCSV(text, cs)) {
      const vals = r.filter(Boolean)
      if (vals.length >= 2) cards.push({ id: uid(), term: vals[0], definition: vals.slice(1).join(', ') })
      else skipped++
    }
  } else {
    for (const r of splitRows(text, rs)) {
      const p = splitPair(r, cs)
      if (p) cards.push({ id: uid(), term: p[0], definition: p[1] })
      else skipped++
    }
  }
  // Drop a header row like "term,definition".
  if (cards.length > 1 && /^terms?$/i.test(cards[0].term) && /^(definitions?|meaning|answer)$/i.test(cards[0].definition)) {
    cards.shift()
  }
  return { cards, colSep: cs, rowSep: rs, skipped }
}

export function sepLabel(sep: string, list: Separator[]) {
  const f = list.find((s) => s.value === sep)
  if (f) return f.label
  if (sep === ' – ' || sep === ' — ') return 'Dash ( – )'
  if (sep === ' = ') return 'Equals'
  return `“${sep}”`
}

const LANGS: { code: string; chars: RegExp; words: string[] }[] = [
  { code: 'es-ES', chars: /[ñ¿¡áíóú]/i, words: ['el', 'la', 'los', 'las', 'de', 'que', 'y', 'un', 'una', 'es', 'por', 'para', 'con', 'en', 'del', 'estar', 'ser', 'yo', 'tú'] },
  { code: 'fr-FR', chars: /[çœàâêèëîïôûù]/i, words: ['le', 'les', 'des', 'et', 'est', 'un', 'une', 'du', 'je', 'tu', 'avec', 'pour', 'dans', 'être', 'avoir'] },
  { code: 'de-DE', chars: /[ßäöü]/i, words: ['der', 'die', 'das', 'und', 'ist', 'ein', 'eine', 'nicht', 'ich', 'du', 'mit', 'zu', 'sein', 'haben'] },
  { code: 'it-IT', chars: /[àèéìòù]/i, words: ['il', 'gli', 'che', 'di', 'e', 'un', 'una', 'lo', 'della', 'sono', 'essere', 'per', 'con'] },
  { code: 'pt-BR', chars: /[ãõçâêô]/i, words: ['o', 'os', 'as', 'de', 'que', 'e', 'um', 'uma', 'não', 'com', 'para', 'você', 'eu'] },
]
const EN_WORDS = ['the', 'a', 'an', 'to', 'of', 'and', 'is', 'in', 'for', 'with', 'i', 'you', 'be', 'have', 'it', 'that', 'my', 'your', 'what']

export function detectLang(texts: string[]): string {
  const sample = texts.slice(0, 300)
  const words = sample.join(' ').toLowerCase().split(/[^\p{L}]+/u).filter(Boolean)
  const scores = LANGS.map((l) => {
    let s = 0
    for (const t of sample) if (l.chars.test(t)) s += 2
    for (const w of words) if (l.words.includes(w)) s += 1
    return { code: l.code, s }
  })
  let en = 0
  for (const w of words) if (EN_WORDS.includes(w)) en += 1
  scores.sort((a, b) => b.s - a.s)
  if (scores[0].s > en * 1.2 && scores[0].s >= 2) return scores[0].code
  return 'en-US'
}

export const LANGUAGE_OPTIONS = [
  { code: 'en-US', label: 'English' },
  { code: 'es-ES', label: 'Spanish' },
  { code: 'fr-FR', label: 'French' },
  { code: 'de-DE', label: 'German' },
  { code: 'it-IT', label: 'Italian' },
  { code: 'pt-BR', label: 'Portuguese' },
  { code: 'ja-JP', label: 'Japanese' },
  { code: 'zh-CN', label: 'Chinese' },
  { code: 'ko-KR', label: 'Korean' },
  { code: 'ru-RU', label: 'Russian' },
  { code: 'la', label: 'Latin' },
]

const CHAR_ORDER = 'áéíóúüñ¿¡àèìòùâêîôûäëïöçœæßãõ'

/** Accented / special characters that actually appear in the answers of this set. */
export function specialChars(answers: string[]): string[] {
  const found = new Map<string, number>()
  for (const a of answers) {
    for (const ch of a.toLowerCase()) {
      if (/[^\x00-\x7f]/.test(ch) && (/\p{L}/u.test(ch) || ch === '¿' || ch === '¡')) {
        found.set(ch, (found.get(ch) ?? 0) + 1)
      }
    }
  }
  return [...found.keys()]
    .sort((a, b) => {
      const ia = CHAR_ORDER.indexOf(a)
      const ib = CHAR_ORDER.indexOf(b)
      if (ia === -1 && ib === -1) return (found.get(b) ?? 0) - (found.get(a) ?? 0)
      if (ia === -1) return 1
      if (ib === -1) return -1
      return ia - ib
    })
    .slice(0, 16)
}
