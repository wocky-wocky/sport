const { chromium } = await import('/home/wocky/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core/index.mjs')
const BASE = 'http://localhost:3223'
const browser = await chromium.launch({ executablePath: '/home/wocky/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--autoplay-policy=no-user-gesture-required'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' })
const page = await ctx.newPage(); const r = { errors: [] }
page.on('pageerror', (e) => r.errors.push(String(e)))
const mp4Reqs = []
page.on('response', (resp) => { if (resp.url().endsWith('.mp4')) mp4Reqs.push({ u: resp.url().split('/').pop(), s: resp.status(), sw: resp.fromServiceWorker() }) })
await page.goto(BASE + '/#/exercises'); await page.waitForTimeout(500)
await page.evaluate(async () => { const reg = await navigator.serviceWorker.ready; return reg.active?.state })
await page.reload(); await page.waitForTimeout(500)  // клієнт під контролем SW
// 1) одноразове завантаження комплекту
const names = async () => page.evaluate(async () => { const c = await caches.open('sport-media'); return (await c.keys()).map((k) => new URL(k.url).pathname.split('/').pop()).sort() })
await page.waitForFunction(async () => (await (await caches.open('sport-media')).keys()).length >= 10, null, { timeout: 30000, polling: 500 })
r.cached = await names(); r.cachedCount = r.cached.length
// 2) оновлення версії: «старий» файл у кеші, якого немає в маніфесті, має зникнути після наступного запуску
await page.evaluate(async () => { const c = await caches.open('sport-media'); await c.put('/media/old-v0.mp4', new Response('x')) })
const sizes = await page.evaluate(async () => { const c = await caches.open('sport-media'); const out = {}; for (const k of await c.keys()) { const b = await (await c.match(k)).blob(); out[new URL(k.url).pathname.split('/').pop()] = b.size } return out })
r.fullBodies = Object.entries(sizes).filter(([k]) => k !== 'old-v0.mp4').every(([, v]) => v > 100000)
await page.reload(); await page.waitForTimeout(4500)
r.afterReloadHasOld = (await names()).includes('old-v0.mp4')
r.afterReloadCount = (await names()).length
// 3) офлайн
mp4Reqs.length = 0
await ctx.setOffline(true)
await page.reload(); await page.waitForTimeout(1500)
await page.goto(BASE + '/#/exercise/band-curl'); await page.waitForTimeout(1500)
r.offlineVideo = await page.evaluate(async () => { const v = document.querySelector('.media video'); if (!v) return null; const t0 = v.currentTime; await new Promise((x) => setTimeout(x, 800)); return { src: v.currentSrc.split('/').pop(), vw: v.videoWidth, moving: v.currentTime > t0, paused: v.paused, error: !!v.error } })
r.offlineRange = await page.evaluate(async () => { const x = await fetch('/media/curl-v1.mp4', { headers: { Range: 'bytes=1000-1999' } }); return { status: x.status, cr: x.headers.get('content-range'), len: (await x.arrayBuffer()).byteLength } })
for (const id of ['band-press', 'plank', 'pushup', 'band-row']) { await page.goto(`${BASE}/#/exercise/${id}`); await page.waitForTimeout(1200); r['offline_' + id] = await page.evaluate(() => document.querySelector('.media video') ? (document.querySelector('.media video').readyState >= 2 ? 'video ok' : 'video not ready') : document.querySelector('.media img')?.complete && document.querySelector('.media img').naturalWidth ? 'img ok' : 'none') }
// 4) повторний запуск PWA офлайн (новий документ)
const p2 = await ctx.newPage(); await p2.goto(BASE + '/#/exercise/band-triceps'); await p2.waitForTimeout(2000)
r.relaunchOffline = await p2.evaluate(async () => { const v = document.querySelector('.media video'); if (!v) return null; const t0 = v.currentTime; await new Promise((x) => setTimeout(x, 700)); return { src: v.currentSrc.split('/').pop(), moving: v.currentTime > t0 } })
r.mp4NetworkWhileOffline = mp4Reqs.filter((q) => !q.sw).length
await ctx.setOffline(false)
// 5) повторний запуск онлайн: нових завантажень mp4 з мережі немає (усе з кешу)
mp4Reqs.length = 0
const p3 = await ctx.newPage(); p3.on('response', (resp) => { if (resp.url().endsWith('.mp4')) mp4Reqs.push({ s: resp.status(), sw: resp.fromServiceWorker() }) })
await p3.goto(BASE + '/#/exercise/band-curl'); await p3.waitForTimeout(5000)
r.onlineRelaunch = { responses: mp4Reqs.length, fromNetwork: mp4Reqs.filter((q) => !q.sw).length }
console.log(JSON.stringify(r, null, 1)); await browser.close()
