import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
const BASE = process.env.BASE || 'http://localhost:5173/'
const OUT = '/home/user/shots/'
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1920, height: 928 } })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
await page.goto(BASE)
await page.waitForTimeout(500)
await page.screenshot({ path: OUT + '01-library-empty.png' })
await page.fill('#title', 'Spanish vocabulary')
await page.fill('#paste', readFileSync('qa/spanish.txt', 'utf8'))
await page.waitForTimeout(200)
await page.screenshot({ path: OUT + '02-library-paste.png', fullPage: true })
await page.click('text=Import and start learning')
await page.waitForSelector('text=Choose an answer')
await page.waitForTimeout(400)
await page.screenshot({ path: OUT + '03-mc.png' })
// wrong MC answer
const q = await page.evaluate(() => 1)
const choices = page.locator('section button:has(span)')
// find a wrong one: read correct from IndexedDB is hard; just click 1 and inspect
await page.keyboard.press('1')
await page.waitForTimeout(350)
await page.screenshot({ path: OUT + '04-mc-after.png' })
console.log('errors', errors)
await browser.close()
