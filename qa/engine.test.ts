import { readFileSync } from 'node:fs'
import { parseText, detectSeparators, specialChars, detectLang } from '../src/lib/parse'
import { createSession, submitAnswer, nextQuestion, overrideCorrect, progressOf, REQUIRED } from '../src/lib/engine'
import { grade } from '../src/lib/grade'
import { DEFAULT_SETTINGS, type LearnSettings, type StudySet } from '../src/types'

let fails = 0
const ok = (c: boolean, m: string) => { if (!c) { fails++; console.log('FAIL', m) } else console.log('ok  ', m) }

const txt = readFileSync(new URL('./spanish.txt', import.meta.url), 'utf8')
const p = parseText(txt)
ok(p.cards.length === 60, `parsed 60 cards (${p.cards.length})`)
ok(detectSeparators('a - b\nc - d\ne - f').colSep === ' - ', 'dash separator detected')
ok(detectSeparators('a,b\nc,d').colSep === ',', 'comma detected')
ok(detectSeparators('a:b;c:d;e:f').rowSep === ';', 'semicolon rows detected')
{
  const qc = parseText(readFileSync(new URL('./quizlet-copy.txt', import.meta.url), 'utf8'))
  const ej = qc.cards.find((c) => c.term.startsWith('Ejercer'))
  ok(qc.cards.length === 35 && qc.skipped === 0, `copied Quizlet page with blank-line blocks -> ${qc.cards.length} cards`)
  ok(ej?.term === 'Ejercer (zco->pres. yo)' && ej?.definition === 'to practice a profession', `3-line card kept together (${ej?.term} | ${ej?.definition})`)
  ok(qc.cards[7].definition === 'prejudice, bias' && qc.cards[34].term === 'el valor', 'commas in definitions preserved')
  // Same paste with single blank lines and Windows line endings
  ok(parseText(readFileSync(new URL('./quizlet-copy.txt', import.meta.url), 'utf8').replace(/\n\n\n/g, '\n\n').replace(/\n/g, '\r\n')).cards.length === 35, 'single blank lines + CRLF')
}
ok(parseText('a - b\nc - d\n\ne - f\ng - h').cards.length === 4, 'dash pairs with blank lines are not blocks')
ok(parseText('hablar\nto speak\ncomer\nto eat\nla casa\nthe house').cards.length === 3 && parseText('hablar\nto speak\ncomer\nto eat').cards[1].definition === 'to eat', 'alternating lines (copied set page)')
ok(parseText('"hola, amigo",hello friend\nadiós,bye').cards[0].term === 'hola, amigo', 'quoted CSV')
ok(detectLang(p.cards.map((c) => c.term)) === 'es-ES', 'detect Spanish terms')
ok(detectLang(p.cards.map((c) => c.definition)) === 'en-US', 'detect English definitions')
const sc = specialChars(p.cards.map((c) => c.term))
ok(['á', 'é', 'í', 'ó', 'ú', 'ü', 'ñ', '¿', '¡'].every((c) => sc.includes(c)), `special chars ${sc.join(' ')}`)

const S = DEFAULT_SETTINGS
ok(grade('la cancion', 'la canción', S).correct, 'accents optional by default')
ok(!grade('la cancion', 'la canción', { ...S, requireAccents: true }).correct, 'accents required')
ok(grade('la canción', 'la canción', { ...S, requireAccents: true }).correct, 'accented exact')
ok(grade('los esteriotipos', 'los estereotipos', S).correct, 'typo allowed')
ok(!grade('los esteriotipos', 'los estereotipos', { ...S, allowTypos: false }).correct, 'typo rejected when disabled')
ok(!grade('El Perro', 'el perro', { ...S, ignoreCase: false }).correct, 'case matters when not ignored')
ok(grade('el español', 'el español', S).correct && grade('el espanol', 'el español (Spanish)', S).correct, 'parenthetical optional (lenient)')
ok(!grade('Como estas', '¿Cómo estás?', { ...S, strictGrading: true, requireAccents: true }).correct, 'strict punctuation')
ok(grade('como estas', '¿Cómo estás?', S).correct, 'lenient punctuation')
ok(!grade('el gato', 'el perro', S).correct, 'wrong answer rejected')

const set: StudySet = { id: 's', title: 'es', cards: p.cards, termLang: 'es-ES', defLang: 'en-US', createdAt: 0, updatedAt: 0 }

function run(settings: LearnSettings, accuracy: number, label: string) {
  let s = createSession(set, settings, {})
  const seenTypes: Record<string, string[]> = {}
  const missTick: Record<string, number> = {}
  let returnGaps: number[] = []
  let immediateRepeats = 0
  let lastCard = ''
  let n = 0
  while (s.phase !== 'done' && n < 5000) {
    const q = s.current!
    ;(seenTypes[q.cardId] ??= []).push(q.type)
    if (q.cardId === lastCard && s.cardIds.filter((id) => !s.terms[id].mastered).length > 1) immediateRepeats++
    if (missTick[q.cardId] !== undefined && s.cardIds.filter((id) => !s.terms[id].mastered).length >= 4) { returnGaps.push(n - missTick[q.cardId]); delete missTick[q.cardId] }
    if (q.type === 'mc') {
      ok(new Set(q.choices).size === q.choices!.length, 'no duplicate choices') || 0
      const right = Math.random() < accuracy
      const idx = right ? q.correctIndex! : (q.correctIndex! + 1) % q.choices!.length
      s = submitAnswer(s, settings, { given: '', choiceIndex: idx })
    } else {
      const right = Math.random() < accuracy
      s = submitAnswer(s, settings, { given: right ? q.answer : 'xyz' })
    }
    if (!s.last!.correct) missTick[q.cardId] = n; else delete missTick[q.cardId]
    lastCard = q.cardId
    s = nextQuestion(s, set, settings)
    n++
  }
  const pr = progressOf(s)
  console.log(`  [${label}] questions=${n} mastered=${pr.counts.mastered}/${s.cardIds.length} earned=${pr.earned}/${pr.total} misses=${s.missCount} bestStreak=${s.bestStreak}`)
  ok(s.phase === 'done' && pr.counts.mastered === 60, `${label}: all 60 mastered`)
  ok(immediateRepeats === 0, `${label}: no immediate repeats (${immediateRepeats})`)
  if (returnGaps.length) {
    const min = Math.min(...returnGaps), avg = returnGaps.reduce((a, b) => a + b, 0) / returnGaps.length
    ok(min >= 2 && avg <= 12, `${label}: missed terms return later (min gap ${min}, avg ${avg.toFixed(1)})`)
  }
  return { seenTypes, s }
}
// Silence per-choice ok spam
const realLog = console.log
console.log = (...a: unknown[]) => { if (String(a[1]) !== 'no duplicate choices') realLog(...a) }

const both = run(S, 0.75, 'both')
const firstTypes = Object.values(both.seenTypes).map((t) => t[0])
ok(firstTypes.every((t) => t === 'mc'), 'both: every term introduced via multiple choice')
ok(Object.values(both.seenTypes).every((t) => t.includes('written')), 'both: every term later asked as written')
run({ ...S, written: false }, 0.75, 'mc-only')
const w = run({ ...S, multipleChoice: false }, 0.75, 'written-only')
ok(Object.values(w.seenTypes).flat().every((t) => t === 'written'), 'written-only: only written questions')
run(S, 1, 'perfect')

// Struggling term frequency: always miss one specific card; it should come up much more often.
{
  let s = createSession(set, S, {})
  const target = s.cardIds[0]
  const counts: Record<string, number> = {}
  let missedTarget = 0
  for (let i = 0; i < 120 && s.phase !== 'done'; i++) {
    const q = s.current!
    counts[q.cardId] = (counts[q.cardId] ?? 0) + 1
    const wrong = q.cardId === target && missedTarget < 4
    if (wrong) missedTarget++
    s = submitAnswer(s, S, q.type === 'mc' ? { given: '', choiceIndex: wrong ? (q.correctIndex! + 1) % 4 : q.correctIndex } : { given: wrong ? 'nope' : q.answer })
    s = nextQuestion(s, set, S)
  }
  const others = Object.entries(counts).filter(([k]) => k !== target).map(([, v]) => v)
  const avg = others.reduce((a, b) => a + b, 0) / others.length
  ok(counts[target] > avg * 1.8, `struggling term asked more often (${counts[target]} vs avg ${avg.toFixed(1)})`)
}

// Override: miss then "I was correct" must equal a correct answer.
{
  let s = createSession(set, { ...S, multipleChoice: false }, {})
  const q = s.current!
  s = submitAnswer(s, { ...S, multipleChoice: false }, { given: 'wrong answer' })
  ok(!s.last!.correct && s.missCount === 1 && s.terms[q.cardId].level === 0, 'miss recorded')
  s = overrideCorrect(s, { ...S, multipleChoice: false })
  ok(s.last!.correct && s.missCount === 0 && s.correctCount === 1 && s.terms[q.cardId].level === 1 && s.streak === 1, 'override updates mastery and stats')
}
ok(REQUIRED === 2, 'required level 2')
console.log = realLog
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED')
process.exit(fails ? 1 : 0)
