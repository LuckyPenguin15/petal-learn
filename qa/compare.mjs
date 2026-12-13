import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
const BASE = 'http://localhost:5173/'
const OUT = '/home/user/shots/'
const pairs = readFileSync('qa/spanish.txt', 'utf8').trim().split('\n').map((l) => l.split('\t'))
const termOf = new Map(pairs.map(([t, d]) => [d, t]))
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const page = await (await browser.newContext({ viewport: { width: 1920, height: 928 } })).newPage()
const state = () => page.evaluate(() => { const sec = document.querySelector('section[aria-live]'); return { kind: sec.querySelector('#answer') ? 'written' : sec.querySelector('.grid button') ? 'mc' : 'fb', prompt: sec.querySelector('p[lang]')?.textContent, choices: [...sec.querySelectorAll('.grid button')].map((b) => b.textContent.replace(/^\d/, '').trim()) } })
await page.goto(BASE)
await page.fill('#title', 'Spanish vocabulary')
await page.fill('#paste', readFileSync('qa/spanish.txt', 'utf8'))
await page.click('text=Import and start learning')
await page.waitForSelector('section p[lang]'); await page.waitForTimeout(500)
await page.screenshot({ path: OUT + 'c-mc.png' })
let s
for (let i = 0; i < 40; i++) { s = await state(); if (s.kind === 'written' && i > 8) break; if (s.kind === 'mc') { await page.keyboard.press(String(s.choices.indexOf(termOf.get(s.prompt)) + 1)); await page.waitForTimeout(1200) } else if (s.kind === 'written') { await page.fill('#answer', termOf.get(s.prompt)); await page.keyboard.press('Enter'); await page.waitForTimeout(1400) } }
await page.waitForTimeout(600)
await page.screenshot({ path: OUT + 'c-written.png' })
await page.fill('#answer', 'los esteriotipos x')
await page.keyboard.press('Enter'); await page.waitForTimeout(700)
await page.screenshot({ path: OUT + 'c-wrong.png' })
await browser.close()
