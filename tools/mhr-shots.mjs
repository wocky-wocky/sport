import { createRequire } from 'node:module'
const { chromium } = await import('/home/wocky/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core/index.mjs')
import fs from 'node:fs'
const BASE = process.env.BASE ?? 'http://localhost:3223', OUT = process.env.OUT ?? '/home/wocky/sport-builds/shots'
const W = Number(process.env.W ?? 390), H = Number(process.env.H ?? 844)
const IDS = ['pushup','band-row','band-press','band-pullapart','band-curl','band-triceps','band-squat','band-deadlift','band-calf-raise','plank']
const browser = await chromium.launch({ executablePath: '/home/wocky/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--autoplay-policy=no-user-gesture-required'] })
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 })
const page = await ctx.newPage(); const errors = []
page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
const btn = (n) => page.getByRole('button', { name: n })
const probe = async () => page.evaluate(async () => {
  const v = document.querySelector('.media video'); const img = document.querySelector('.media img')
  if (v) { const t0 = v.currentTime; await new Promise((r) => setTimeout(r, 600)); return { kind: 'video', src: v.currentSrc.split('/').pop(), vw: v.videoWidth, vh: v.videoHeight, box: [v.clientWidth, v.clientHeight], t: [t0, v.currentTime], paused: v.paused, error: !!v.error, fit: getComputedStyle(v).objectFit } }
  if (img) return { kind: 'image', src: img.src.split('/').pop(), nw: img.naturalWidth, nh: img.naturalHeight, box: [img.clientWidth, img.clientHeight], fit: getComputedStyle(img).objectFit }
  return { kind: document.querySelector('.placeholder-media') ? 'placeholder' : document.querySelector('canvas') ? 'canvas3d' : 'none' }
})
const res = { w: W, catalog: {}, calibrate: {}, workout: [], errors }
await page.goto(BASE + '/#/settings'); await page.waitForTimeout(1500)
await btn(process.env.LOWER ? /Тест MHR: нижній день/ : /Тест MHR: верхній день/).click(); await btn('Так, замінити').click(); await page.waitForTimeout(800)
for (const id of IDS) {
  await page.goto(`${BASE}/#/exercise/${id}`); await page.waitForTimeout(1200)
  res.catalog[id] = await probe(); await page.screenshot({ path: `${OUT}/${W}-catalog-${id}.png` })
  if (id === 'band-press') for (const [s, n] of [['Ліва рука', 'left'], ['Права рука', 'right']]) { await btn(s).click(); await page.waitForTimeout(900); res.catalog[`band-press-${n}`] = await probe(); await page.screenshot({ path: `${OUT}/${W}-catalog-band-press-${n}.png` }) }
}
for (const id of IDS) {
  await page.goto(`${BASE}/#/calibrate/${id}`); await page.waitForTimeout(1200)
  res.calibrate[id] = await probe(); await page.screenshot({ path: `${OUT}/${W}-calibrate-${id}.png` })
}
fs.writeFileSync(`${OUT}/${W}-result.json`, JSON.stringify(res, null, 1))
console.log(JSON.stringify(res, null, 0))
await browser.close()
