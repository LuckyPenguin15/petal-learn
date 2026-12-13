import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } })
await p.goto(process.env.BASE || 'http://localhost:5173/')
await p.fill('#paste', readFileSync('qa/quizlet-copy.txt', 'utf8'))
await p.waitForTimeout(300)
const body = await p.textContent('body')
console.log(body.includes('35 cards found') ? 'ok   35 cards found in UI' : 'FAIL ' + (body.match(/\d+ cards? found/) || [''])[0])
await p.screenshot({ path: '/home/user/shots/40-block-paste.png', fullPage: true })
await b.close()
