import { createSession, submitAnswer, nextQuestion } from '../src/lib/engine'
import { DEFAULT_SETTINGS as S, type StudySet } from '../src/types'
const cards = Array.from({ length: 800 }, (_, i) => ({ id: 'c' + i, term: 'término ' + i, definition: 'meaning number ' + i }))
const set: StudySet = { id: 'b', title: 'big', cards, termLang: 'es-ES', defLang: 'en-US', createdAt: 0, updatedAt: 0 }
let s = createSession(set, S, {})
const t0 = performance.now(); let n = 0
while (s.phase !== 'done' && n < 5000) { const q = s.current!; s = submitAnswer(s, S, q.type === 'mc' ? { given: '', choiceIndex: Math.random() < 0.85 ? q.correctIndex : (q.correctIndex! + 1) % 4 } : { given: Math.random() < 0.85 ? q.answer : 'x' }); s = nextQuestion(s, set, S); n++ }
console.log(`800 terms: ${n} questions, phase=${s.phase}, avg ${( (performance.now() - t0) / n).toFixed(2)} ms per answer, JSON ${(JSON.stringify(s).length/1024).toFixed(0)} KB`)
