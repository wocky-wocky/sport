const { chromium } = await import('/home/wocky/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core/index.mjs')
import fs from 'node:fs'
const BASE = process.env.BASE ?? 'http://localhost:3223', OUT = '/home/wocky/sport-builds/shots'
const W = Number(process.env.W ?? 390), H = Number(process.env.H ?? 844)
const browser = await chromium.launch({ executablePath: '/home/wocky/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--autoplay-policy=no-user-gesture-required'] })
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 })
if (process.env.DAY) await ctx.clock.setFixedTime(new Date(process.env.DAY))
const TAG = process.env.TAG ?? ''
const page = await ctx.newPage(); const errors = []
page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
const btn = (n) => page.getByRole('button', { name: n })
const probe = () => page.evaluate(async () => {
  const v = document.querySelector('.media video'), img = document.querySelector('.media img')
  const name = document.querySelector('h1,h2')?.textContent
  if (v) { const t0 = v.currentTime; await new Promise((r) => setTimeout(r, 500)); return { name, kind: 'video', src: v.currentSrc.split('/').pop(), box: [v.clientWidth, v.clientHeight], moving: v.currentTime !== t0, error: !!v.error, overflow: document.documentElement.scrollWidth > innerWidth } }
  if (img) return { name, kind: 'image', src: img.src.split('/').pop(), box: [img.clientWidth, img.clientHeight], overflow: document.documentElement.scrollWidth > innerWidth }
  return { name, kind: document.querySelector('.media-guide') ? 'guide' : 'none' }
})
await page.goto(BASE + '/#/settings'); await page.waitForTimeout(1500)
await btn(process.env.LOWER ? /Тест MHR: нижній день/ : /Тест MHR: верхній день/).click(); await btn('Так, замінити').click(); await page.waitForTimeout(800)
await page.goto(BASE + '/#/'); await page.waitForTimeout(800)
const start = page.getByRole('button', { name: /Почати тренування|Тренуватися зараз/ })
console.log('start buttons', await start.count(), await page.locator('body').innerText().then((t) => t.slice(0, 300)))
await start.first().click()
const seen = []; let n = 0
let idle = 0
for (let g = 0; g < 200 && !page.url().includes('summary'); g++) {
  await page.waitForTimeout(450)
  if (++idle > 12) { console.log('STUCK', await page.locator('body').innerText().then(t=>t.slice(0,500)), await page.getByRole('button').allInnerTexts()); await page.screenshot({path:OUT+'/stuck.png'}); break }
  if (await btn('Розминку завершено').count()) { idle = 0; await btn('Розминку завершено').click(); continue }
  if (await btn('Пропустити відпочинок').count()) { idle = 0; await btn('Пропустити відпочинок').click(); continue }
  if (await btn(/Готовий|Почати зараз/).count()) { idle = 0;
    await page.waitForTimeout(800); const p = await probe(); p.phase = 'prepare'; seen.push(p); await page.screenshot({ path: `${OUT}/${W}${TAG}-workout-${String(++n).padStart(2, '0')}-prepare.png` }); await btn(/Готовий|Почати зараз/).first().click(); continue }
  if (await btn(/Виконано \d+ — /).count()) { idle = 0;
    const key = seen.length; await page.waitForTimeout(400)
    const side = (await page.locator('body').innerText()).match(/\n(Ліва|Права) рука\n/)?.[1] ?? ''
    if (seen.at(-1)?.phase === 'prepare' || (side && seen.at(-1)?.side !== side && seen.at(-1)?.phase === 'active')) { const p = await probe(); p.phase = 'active'; p.side = side; seen.push(p); await page.screenshot({ path: `${OUT}/${W}${TAG}-workout-${String(n).padStart(2, '0')}-active${side ? '-' + (side === 'Ліва' ? 'left' : 'right') : ''}.png` }) }
    await btn(/Виконано \d+ — /).click(); continue }
  if (await page.getByRole('textbox', { name: /Значення/ }).count()) { await page.getByRole('textbox', { name: /Значення/ }).fill('20'); const b = btn(/Зберегти|Далі|Готово/); if (await b.count()) await b.first().click() }
}
fs.writeFileSync(`${OUT}/${W}${TAG}-workout.json`, JSON.stringify({ seen, errors }, null, 1))
console.log(JSON.stringify(seen.map((s) => `${s.phase} ${s.name}${s.side ? ' ' + s.side : ''} ${s.kind} ${s.src ?? ''} ${s.box ?? ''} ${s.error ? 'ERR' : ''} ${s.overflow ? 'OVERFLOW' : ''}`), null, 0), errors)
await browser.close()
