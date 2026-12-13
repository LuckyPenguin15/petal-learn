import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
const BASE = process.env.BASE || 'http://localhost:5173/'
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
const log = (...a) => console.log(...a)
const check = (c, m) => log(c ? 'ok  ' : 'FAIL', m)

await page.goto(BASE)
await page.fill('#title', 'Spanish vocabulary')
await page.fill('#paste', readFileSync('qa/spanish.txt', 'utf8'))
await page.click('text=Import and start learning')
await page.waitForSelector('section p[lang]')

async function state() {
  return page.evaluate(() => {
    const sec = document.querySelector('section[aria-live]')
    if (!sec) return { kind: 'none' }
    const label = sec.querySelector('span')?.textContent
    const prompt = sec.querySelector('p[lang]')?.textContent
    const input = sec.querySelector('#answer')
    const choices = [...sec.querySelectorAll('.grid button')].map((b) => b.textContent.replace(/^\d/, '').trim())
    const fb = !!document.querySelector('.fixed.bottom-0') 
    return { kind: input ? 'written' : choices.length ? 'mc' : 'feedback', label, prompt, choices, continueBar: fb }
  })
}
const expected = (s) => (s.label === 'Definition' ? termOf.get(s.prompt) : defOf.get(s.prompt))

async function answer(correct, opts = {}) {
  const s = await state()
  const exp = expected(s)
  if (s.kind === 'mc') {
    let idx = s.choices.indexOf(exp)
    if (!correct) idx = (idx + 1) % s.choices.length
    await page.keyboard.press(String(idx + 1))
  } else if (s.kind === 'written') {
    await page.fill('#answer', correct ? (opts.text ?? exp) : 'zzz wrong')
    await page.keyboard.press('Enter')
  }
  return { s, exp }
}
async function waitNext(prev) {
  for (let i = 0; i < 60; i++) {
    const s = await state()
    if (s.kind !== 'feedback' && !s.continueBar && (s.prompt !== prev.prompt || s.kind !== prev.kind)) return s
    await page.waitForTimeout(100)
  }
  return state()
}

// 1. MC wrong answer then continue; verify it returns later
let r = await answer(false)
await page.waitForTimeout(400)
check((await state()).continueBar, 'MC miss shows Continue bar')
const missed = r.s.prompt
await page.waitForTimeout(400)
await page.keyboard.press('k')
let seen = []
let returnedAt = -1
for (let i = 0; i < 14; i++) {
  const s = await waitNext({ prompt: '' , kind: ''})
  seen.push(s.prompt)
  if (s.prompt === missed && returnedAt < 0) returnedAt = i
  const res = await answer(true)
  await waitNext(res.s)
  if (i === 0) { /* first correct */ }
}
check(returnedAt >= 2, `missed MC term returned after ${returnedAt} other questions`)

// 2. find a written question
let s = await state()
for (let i = 0; i < 30 && s.kind !== 'written'; i++) { const res = await answer(true); s = await waitNext(res.s) }
check(s.kind === 'written', 'written question appears after MC success')
const focused = await page.evaluate(() => document.activeElement?.id)
check(focused === 'answer', 'answer input auto-focused')
await page.screenshot({ path: OUT + '10-written.png' })
// special char insert: type part, click char
await page.fill('#answer', '')
await page.keyboard.type('ma')
const charBtn = page.locator('button[aria-label="Insert ñ"]')
if (await charBtn.count()) {
  await charBtn.click()
  await page.keyboard.type('ana')
  const v = await page.inputValue('#answer')
  const f2 = await page.evaluate(() => document.activeElement?.id)
  check(v === 'mañana' && f2 === 'answer', `char insert keeps focus (${v})`)
}
await page.screenshot({ path: OUT + '11-written-typed.png' })
// wrong written
await page.fill('#answer', 'los esteriotipoz xx')
await page.keyboard.press('Enter')
await page.waitForTimeout(500)
await page.screenshot({ path: OUT + '12-written-wrong.png' })
const wrongPrompt = s.prompt
const t1 = await page.evaluate(() => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'))
// override
await page.click('text=I was correct')
await page.waitForTimeout(500)
const t2 = await page.evaluate(() => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'))
check(Number(t2) === Number(t1) + 1, `override raised progress ${t1} -> ${t2}`)

// another written wrong, then continue by clicking correct answer
s = await state()
for (let i = 0; i < 30 && s.kind !== 'written'; i++) { const res = await answer(true); s = await waitNext(res.s) }
await answer(false)
await page.waitForTimeout(400)
await page.click('button[aria-label^="Correct answer"]')
await page.waitForTimeout(300)
check(!(await state()).continueBar, 'clicking correct answer continues')

// accents: answer without accent when accents not required
s = await state()
for (let i = 0; i < 40; i++) {
  if (s.kind === 'written' && /[áéíóúñü]/.test(expected(s) ?? '')) break
  const res = await answer(true); s = await waitNext(res.s)
}
if (s.kind === 'written') {
  const exp = expected(s)
  const plain = exp.normalize('NFD').replace(/[̀-ͯ]/g, '')
  await page.fill('#answer', plain)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  await page.screenshot({ path: OUT + '13-written-near.png' })
  const txt = await page.textContent('section[aria-live]')
  check(/Correct answer/.test(txt) && txt.includes(exp), `accentless "${plain}" accepted, shows "${exp}"`)
  await page.waitForTimeout(2500)
}

// 3. refresh persistence
s = await state()
const before = await page.evaluate(() => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'))
await page.reload()
await page.waitForSelector('section p[lang]')
await page.waitForTimeout(300)
const after = await state()
const afterP = await page.evaluate(() => document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'))
check(after.prompt === s.prompt && after.kind === s.kind && before === afterP, `resume after refresh (${s.prompt} / ${afterP})`)

// streak screenshot: answer 4 correct
for (let i = 0; i < 4; i++) { const res = await answer(true); await page.waitForTimeout(150); if (i === 3) await page.screenshot({ path: OUT + '14-streak.png' }); await waitNext(res.s) }

// 4. settings modal
await page.click('button[aria-label="Options"]')
await page.waitForTimeout(300)
await page.screenshot({ path: OUT + '15-settings.png', fullPage: true })
await page.keyboard.press('Escape')

// 5. MC wrong screenshot + light mode
s = await state()
for (let i = 0; i < 30 && s.kind !== 'mc'; i++) { const res = await answer(true); s = await waitNext(res.s) }
await page.screenshot({ path: OUT + '16-mc.png' })
await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
await page.screenshot({ path: OUT + '17-mc-light.png' })
s = await state()
for (let i = 0; i < 30 && s.kind !== 'written'; i++) { const res = await answer(true); s = await waitNext(res.s) }
await answer(false)
await page.waitForTimeout(500)
await page.screenshot({ path: OUT + '18-wrong-light.png' })
await page.keyboard.press('Enter')
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })

// 6. finish the whole set
let n = 0
s = await state()
while (n < 400) {
  if (await page.locator('text=Set complete').count()) break
  if (s.continueBar) { await page.keyboard.press('Enter'); await page.waitForTimeout(150) }
  const res = await answer(true)
  s = await waitNext(res.s)
  n++
}
await page.waitForTimeout(400)
check(await page.locator('text=Set complete').count() > 0, `set completed after ${n} more questions`)
await page.screenshot({ path: OUT + '19-done.png' })
await page.goto(BASE)
await page.waitForTimeout(500)
await page.screenshot({ path: OUT + '20-library.png' })
console.log('errors', errors)
await browser.close()
