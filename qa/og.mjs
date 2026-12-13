import { chromium } from 'playwright-core'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] })
let p = await b.newPage({ viewport: { width: 1200, height: 630 } })
await p.goto('file:///tmp/og/og.html'); await p.waitForTimeout(400)
await p.screenshot({ path: '/home/user/app/public/og.png' })
p = await b.newPage({ viewport: { width: 180, height: 180 } })
await p.goto('file:///tmp/og/icon.html'); await p.screenshot({ path: '/home/user/app/public/apple-touch-icon.png' })
await b.close()
