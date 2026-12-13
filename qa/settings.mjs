import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
const BASE = 'http://localhost:5173/'
const OUT = '/home/user/shots/'
const pairs = readFileSync('qa/spanish.txt', 'utf8').trim().split('\n').map((l) => l.split('\t'))
const termOf = new Map(pairs.map(([t, d]) => [d, t]))
const defOf = new Map(pairs.map(([t, d]) => [t, d]))
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1920, height: 928 } })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const check = (c, m) => console.log(c ? 'ok  ' : 'FAIL', m)
const state = () => page.evaluate(() => {
  const sec = document.querySelector('section[aria-live]')
  if (!sec) return { kind: 'none' }
  return { kind: sec.querySelector('#answer') ? 'written' : sec.querySelector('.grid button') ? 'mc' : 'feedback', label: sec.querySelector('span')?.textContent, prompt: sec.querySelector('p[lang]')?.textContent, choices: [...sec.querySelectorAll('.grid button')].map((b) => b.textContent.replace(/^\d/, '').trim()), bar: !!document.querySelector('.fixed.bottom-0'), text: sec.textContent }
})
const expected = (s) => (s.label === 'Definition' ? termOf.get(s.prompt) : defOf.get(s.prompt))
async function opt(id, want) {
  await page.click('button[aria-label="Options"]')
  await page.waitForTimeout(150)
  const cur = await page.isChecked('#' + id)
  if (cur !== want) await page.click(`label[for=${id}]`)
  await page.waitForTimeout(150)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)
}
async function answerWritten(text) { await page.fill('#answer', text); await page.keyboard.press('Enter'); await page.waitForTimeout(350); return state() }
async function toWritten() { for (let i = 0; i < 40; i++) { const s = await state(); if (s.kind === 'written') return s; if (s.bar || s.kind === 'feedback') { await page.keyboard.press('Enter'); await page.waitForTimeout(250); continue } ; if (s.kind === 'mc') { await page.keyboard.press(String(s.choices.indexOf(expected(s)) + 1)); await page.waitForTimeout(1100) } } return state() }
async function cont() { await page.waitForTimeout(400); const s = await state(); if (s.bar) { await page.keyboard.press('Enter'); await page.waitForTimeout(300) } else await page.waitForTimeout(2300) }

// File upload import
await page.goto(BASE)
await page.click('role=tab[name=/Upload file/]')
const csv = 'term,definition\n"hola, amigo",hello friend\nadiós,goodbye\ngracias,thank you\npor favor,please\nbuenos días,good morning\n'
writeFileSync('/tmp/greetings.csv', csv)
await page.setInputFiles('input[type=file]', '/tmp/greetings.csv')
await page.waitForTimeout(300)
check((await page.textContent('body')).includes('5 cards found'), 'CSV upload parsed 5 cards (header dropped, quotes kept)')
await page.click('text=Review and edit')
await page.waitForTimeout(400)
await page.screenshot({ path: OUT + '30-editor.png' })
check(await page.inputValue('input[aria-label="Set title"]') === 'greetings', 'title from file name')
await page.click('button:has-text("Add card")')
const tas = page.locator('textarea[aria-label=Term]')
await tas.last().fill('hasta luego')
await page.locator('textarea[aria-label=Definition]').last().fill('see you later')
await page.locator('button[aria-label="Star card"]').first().click()
await page.click('button:has-text("Save")')
await page.waitForTimeout(500)
check((await page.textContent('body')).includes('6 terms'), 'edited set saved with 6 terms')

// URL import: Quizlet guided
await page.click('role=tab[name=/From link/]')
await page.fill('#url', 'https://quizlet.com/123456789/spanish-unit-4-flash-cards/')
await page.click('button:has-text("Import")')
await page.waitForTimeout(300)
await page.screenshot({ path: OUT + '31-quizlet-link.png' })
check((await page.textContent('body')).includes('Copy text'), 'Quizlet link shows export guide')
// raw CSV link (served by dev server)
await page.fill('#url', BASE + 'qa-sample.txt')
await page.click('button:has-text("Import")')
await page.waitForTimeout(600)
check((await page.textContent('body')).includes('60 cards found'), 'raw .txt link import')

// Rename + delete via menu
await page.click('button[aria-label="More actions for greetings"]')
await page.click('role=menuitem[name=/Rename/]')
await page.fill('input[aria-label="Set title"]', 'Greetings')
await page.keyboard.press('Enter')
await page.waitForTimeout(300)
check((await page.textContent('body')).includes('Greetings'), 'rename works')

// Starred-only learn on Greetings
await page.click('text=Greetings')
await page.waitForSelector('section p[lang]')
await opt('opt-starred', true)
let s = await state()
check(s.prompt === 'hello friend' || s.prompt === 'hola, amigo', `starred only studies the starred term (${s.prompt})`)
await opt('opt-starred', false)

// Written only
await opt('opt-mc', false)
s = await state()
check(s.kind === 'written', 'written-only shows written')
const mcDisabled = await page.evaluate(() => { document.querySelector('button[aria-label="Options"]').click(); return true })
await page.waitForTimeout(200)
check(await page.isDisabled('#opt-written'), 'cannot disable the last question type')
await page.keyboard.press('Escape')
// answer with definitions
await page.click('button[aria-label="Options"]'); await page.click('role=radio[name=Definitions]'); await page.keyboard.press('Escape'); await page.waitForTimeout(200)
s = await state()
check(s.label === 'Term', `answer with definitions shows Term prompt (${s.label})`)
await page.click('button[aria-label="Options"]'); await page.click('role=radio[name=Terms]'); await page.keyboard.press('Escape'); await page.waitForTimeout(200)

// Require accents
await page.goto(BASE + '#/')
await page.waitForTimeout(300)
await page.fill('#title', 'Spanish vocabulary')
await page.fill('#paste', readFileSync('qa/spanish.txt', 'utf8'))
await page.click('text=Import and start learning')
await page.waitForSelector('section p[lang]')
await page.click('button[aria-label="Options"]'); await page.click('label[for=opt-mc]'); await page.keyboard.press('Escape'); await page.waitForTimeout(200) // mc already off globally -> this turns it on
await opt('opt-mc', false)
await opt('opt-accents', true)
for (let i = 0; i < 40; i++) { s = await toWritten(); if (/[áéíóúñü]/.test(expected(s))) break; await answerWritten(expected(s)); await cont() }
let exp = expected(s)
let r = await answerWritten(exp.normalize('NFD').replace(/[̀-ͯ]/g, ''))
check(r.text.includes('I was correct'), `require accents rejects "${exp}" without accents`)
await page.keyboard.press('Enter'); await page.waitForTimeout(300)
await opt('opt-accents', false)

// Ignore capitalization off
await opt('opt-case', false)
s = await toWritten(); exp = expected(s)
r = await answerWritten(exp.toUpperCase())
check(r.text.includes('I was correct'), 'case-sensitive rejects uppercase')
await page.keyboard.press('Enter'); await page.waitForTimeout(300)
await opt('opt-case', true)
s = await toWritten(); exp = expected(s)
r = await answerWritten(exp.toUpperCase())
check(!r.text.includes('I was correct'), 'ignore case accepts uppercase')
await cont()

// Typos off
await opt('opt-typos', false)
for (let i = 0; i < 40; i++) { s = await toWritten(); if (expected(s).length >= 6) break; await answerWritten(expected(s)); await cont() }
exp = expected(s)
const typo = exp.slice(0, -2) + exp.slice(-1) + exp.slice(-2, -1)
r = await answerWritten(typo)
check(r.text.includes('I was correct'), `typos disabled rejects "${typo}"`)
await page.keyboard.press('Enter'); await page.waitForTimeout(300)
await opt('opt-typos', true)
s = await toWritten(); exp = expected(s)
if (exp.length >= 4) { r = await answerWritten(exp.slice(0, -1) + 'x'); check(!r.text.includes('I was correct') && r.text.includes('typo'), 'typo accepted with note'); await cont() }

// Strict grading
await opt('opt-strict', true)
s = await toWritten(); exp = expected(s)
r = await answerWritten('qqq')
check(r.text.includes('Strict grading applied'), 'strict grading label')
await page.keyboard.press('Enter'); await page.waitForTimeout(300)
await opt('opt-strict', false)

// Hints
s = await toWritten()
await page.click('text=Show hint')
await page.waitForTimeout(150)
const hint = await page.textContent('[aria-label=Hint]')
check(hint && hint[0] === expected(s)[0], `hint reveals first letter (${hint})`)
await page.screenshot({ path: OUT + '32-hint.png' })
await opt('opt-hints', false)
check(await page.locator('text=Show hint').count() === 0, 'hints off hides button')
await opt('opt-hints', true)

// Auto-advance off
await opt('opt-auto', false)
s = await toWritten()
r = await answerWritten(expected(s))
await page.waitForTimeout(1500)
check((await state()).bar, 'auto-advance off waits for Continue after correct')
await page.keyboard.press('Enter'); await page.waitForTimeout(300)
await opt('opt-auto', true)

// Flag/star toggle
await page.click('button[aria-label="Star this term"]')
await page.waitForTimeout(200)
check(await page.locator('button[aria-label="Unstar this term"]').count() === 1, 'flag stars the term')
await page.click('button[aria-label="Unstar this term"]')

// Don't know
await page.click('text=Don’t know?')
await page.waitForTimeout(300)
check((await state()).text.includes('Skipped'), 'Don’t know reveals answer')
await page.keyboard.press('Enter'); await page.waitForTimeout(300)

// Sound toggle persists
await opt('opt-sound', false)
// Overview
await page.click('button:has-text("Learn")')
await page.click('role=menuitem[name=/Progress overview/]')
await page.waitForTimeout(300)
await page.screenshot({ path: OUT + '33-overview.png' })
const ov = await page.textContent('[role=dialog]')
check(ov.includes('Still learning') && ov.includes('Not studied') && ov.includes('Mastered'), 'overview shows 3 categories')
await page.keyboard.press('Escape')

// Persistence of settings + theme after reload
await page.click('button[aria-label="Options"]'); await page.click('label[for=opt-theme]'); await page.keyboard.press('Escape')
await page.reload(); await page.waitForSelector('section p[lang]')
const theme = await page.evaluate(() => document.documentElement.dataset.theme)
await page.click('button[aria-label="Options"]')
check(theme === 'light' && !(await page.isChecked('#opt-sound')) && !(await page.isChecked('#opt-mc')), 'theme + settings persist after reload')
await page.keyboard.press('Escape')
await page.screenshot({ path: OUT + '34-written-light.png' })

// Restart + reset
const before = await page.getAttribute('[role=progressbar]', 'aria-valuenow')
await page.click('button[aria-label="Options"]'); await page.click('text=Restart Learn session'); await page.waitForTimeout(300)
check(await page.getAttribute('[role=progressbar]', 'aria-valuenow') === '0', `restart resets progress (${before} -> 0)`)
await page.click('button[aria-label="Options"]'); await page.click('text=Reset progress'); await page.click('role=button[name=Reset]'); await page.waitForTimeout(300)
check(await page.getAttribute('[role=progressbar]', 'aria-valuenow') === '0', 'reset progress works')
// restore defaults for later shots
await opt('opt-mc', true); await opt('opt-sound', true)
await page.click('button[aria-label="Options"]'); await page.click('label[for=opt-theme]'); await page.keyboard.press('Escape')

// Mobile
const m = await ctx.newPage(); await m.setViewportSize({ width: 390, height: 844 })
await m.goto(page.url()); await m.waitForSelector('section p[lang]'); await m.waitForTimeout(300)
await m.screenshot({ path: OUT + '35-mobile.png' })
await m.goto(BASE); await m.waitForTimeout(400)
await m.screenshot({ path: OUT + '36-mobile-library.png' })
// delete
await page.goto(BASE); await page.waitForTimeout(300)
await page.click('button[aria-label="More actions for Greetings"]')
await page.click('role=menuitem[name=/Delete/]')
await page.click('button:has-text("Delete set")')
await page.waitForTimeout(300)
check(!(await page.textContent('body')).includes('Greetings'), 'delete works')
await page.screenshot({ path: OUT + '37-library.png' })
console.log('errors', errors)
await browser.close()
