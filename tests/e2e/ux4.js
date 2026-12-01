// UX.4: одноручний жим. Основні кроки — у збірці з VITE_PREVIEW_UNAPPROVED=1; гейт — у звичайній збірці.
async (page, env) => {
  const { base, previewBase, out, profiles } = env
  const dir = `${out}/screens`
  const results = {}, errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  let origin = previewBase
  const btn = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const tap = async (name) => { await btn(name).first().waitFor(); await page.waitForTimeout(520); await btn(name).first().click() }
  const go = async (r, wait = 500) => { await page.goto(`${origin}/#/${r}`); await page.waitForTimeout(wait) }
  const load = async (name) => {
    await go('settings')
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: `${name}.json`, mimeType: 'application/json', buffer: Buffer.from(profiles[name]) })
    await tap('Так, замінити'); await page.getByText('Дані відновлено').waitFor()
  }
  const shot = async (n) => { await page.waitForTimeout(250); await page.screenshot({ path: `${dir}/ux4-${n}.png` }) }
  const full = async (n) => {
    const size = page.viewportSize()
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) }); await page.waitForTimeout(200)
    await shot(n); await page.setViewportSize(size)
  }
  const START = /Почати тренування|Тренуватися зараз/
  const input = (n = /Значення/) => page.getByRole('textbox', { name: n })
  const setsDone = async () => (await page.locator('.session-top .num').innerText()).trim()
  const text = (t) => page.getByText(t).count()
  const guide = () => page.getByRole('region', { name: /Покрокова інструкція/ })
  const DONE = /Виконано \d+ — завершити/, NEXT = /Виконано \d+ — далі (правою|лівою)/
  /** Активний тренувальний документ із IndexedDB. */
  const stored = () => page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('sport')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => { const q = open.result.transaction('main').objectStore('main').get('data'); q.onsuccess = () => { open.result.close(); resolve(q.result) } }
  }))
  await page.setViewportSize({ width: 390, height: 844 })

  // ── основний перебіг ──
  await go(''); await load('unilateral'); await go('')
  await shot('home')
  await tap(START); await tap('Розминку завершено')
  await btn('Готовий').waitFor()
  const prep = { first: await text('Спершу ліву руку.'), guide: await guide().count(), steps: await guide().locator('ol li').count(), placeholder: await page.locator('.placeholder-media').count() }
  await guide().focus(); prep.focusable = await guide().evaluate((e) => e === document.activeElement)
  await shot('preparation')
  await tap('Готовий'); await btn(NEXT).waitFor()
  const first = { side: (await page.locator('.sidebar-now').innerText()).replace(/\n/g, ' '), value: await input().inputValue(), guide: await guide().count() }
  await shot('active-first-side')
  await page.waitForTimeout(520); await btn(NEXT).dblclick(); await page.waitForTimeout(300)
  const swap = { screen: await text('Зміна сторони'), sets: await setsDone(), countdown: await btn(/Готовий · \d+/).count() }
  await shot('side-switch')
  await btn(DONE).waitFor({ timeout: 16000 })
  const second = { auto: true, side: (await page.locator('.sidebar-now').innerText()).replace(/\n/g, ' ') }
  await shot('active-second-side')
  await tap(DONE); await btn('Пропустити відпочинок').waitFor()
  const rest = { sets: await setsDone(), timer: await page.locator('.ring b').innerText(), perHand: await text(/на кожну руку/) }
  await shot('rest')
  results.flow = { prep, first, swap, second, rest }

  // друга сторона після слабшої першої: не більше, ніж першою
  await tap('Пропустити відпочинок'); await btn(NEXT).waitFor()
  const target = Number(await input().inputValue())
  await tap('Менше на 1'); await tap(NEXT); await tap(/Готовий · \d+/)
  await btn(DONE).waitFor()
  results.capped = { target, prefill: Number(await input().inputValue()), hint: await text(/цією не більше/) }
  await shot('active-capped')
  await tap(DONE); await tap('Пропустити відпочинок')

  // пропуск сторони + перезавантаження між сторонами
  await tap('Пропустити ліву руку'); await btn(/Готовий/).waitFor()
  const skipped = { label: await text('Ліва рука: пропущено') }
  await shot('side-skipped')
  await tap('Пауза'); await page.waitForTimeout(500); await page.reload(); await page.waitForTimeout(800)
  skipped.restored = await text('Зміна сторони')
  await tap('Продовжити'); await tap(/^Готовий/)
  await btn(DONE).waitFor(); await tap(DONE); await page.waitForTimeout(500)
  // перехід до двосторонньої вправи
  skipped.transition = await text('Перехід до наступної вправи')
  await tap('Пропустити відпочинок'); await tap('Готовий'); await btn(DONE).waitFor()
  skipped.bilateral = { sidebar: await page.locator('.sidebar-now').count(), skipSide: await btn(/Пропустити (ліву|праву) руку/).count() }
  results.skip = skipped
  await tap('Меню тренування'); await tap('Завершити й зберегти виконане')
  await page.getByText('Програма далі').waitFor()
  await tap('Пояснення та оцінки вправ'); await full('summary')
  const saved = (await stored()).history.at(-1)
  results.summary = { stats: (await page.locator('.stats').innerText()).replace(/\n/g, ' '), both: await text(/Л\s\d+ · П\s\d+/), missing: await text(/Л\s— · П\s\d+/), sides: saved.sets.map((s) => s.sides), reason: await text(/Одну сторону пропущено|Вправу виконано частково/) }
  await go('progress'); await page.locator('.list .item').first().click(); await full('history')
  results.history = { detail: await text(/Л\s\d+ · П\s\d+/) }
  await go('exercise/band-press', 800); await full('exercise')
  results.detail = { perHand: await text(/на кожну руку/), tests: await text(/Л\s14 · П\s16/), technique: await text(/ліва стопа — ліва рука/) }
  await go('progress?tab=exercises', 800); await page.locator('select').selectOption('band-press'); await page.waitForTimeout(300); await full('progress')
  results.progress = { cards: await text(/Під однією стопою, одна рука/) }

  // ── калібрування: двосторонній → одноручний ──
  await load('bilateral'); await go('calibrate/band-press')
  await tap('Далі'); await tap('Далі')
  await tap('Під однією стопою, одна рука')
  const cal = { technique: await text('Техніка для цього способу') }
  await full('calibration-load')
  await tap('Далі')
  const next = () => page.locator('.session-foot .btn.lime')
  cal.empty = [await input(/лівою/).inputValue(), await input(/правою/).inputValue(), await next().isDisabled()]
  await input(/лівою/).fill('14'); await input(/лівою/).blur()
  cal.oneOnly = [await next().isDisabled(), (await next().innerText()).trim()]
  await input(/правою/).fill('9'); await input(/правою/).blur()
  await full('calibration-test')
  await page.reload(); await page.waitForTimeout(800)
  cal.draft = [await input(/лівою/).inputValue(), await input(/правою/).inputValue()]
  await tap('Показати результат')
  cal.result = { weaker: await text('слабша рука'), gap: await text(/Різниця між руками — 5/), perHand: await text('цілі на кожну руку') }
  await full('calibration-result')
  await tap('Зберегти'); await page.waitForTimeout(400)
  const doc = await stored()
  cal.saved = { sides: doc.calibrations.at(-1).sides, value: doc.calibrations.at(-1).value, setup: doc.exercises['band-press'].load.setupId, old: doc.calibrations.filter((c) => c.exerciseId === 'band-press').length }
  results.calibration = cal

  // ── тест у тренуванні, біль між сторонами ──
  await load('unilateralTest'); await go('')
  await tap(START); await tap('Розминку завершено'); await tap('Почати тест'); await page.waitForTimeout(600)
  const t = { empty: await input().inputValue(), skipSide: await btn(/Пропустити (ліву|праву) руку/).count() }
  await shot('test-first-side')
  await input().fill('15'); await input().blur(); await tap(NEXT)
  await page.waitForTimeout(13500)
  t.waits = [await text('Зміна сторони'), await btn('Готовий').count()]
  await shot('test-side-switch')
  await tap('Болить — зупинити'); await page.waitForTimeout(700)
  await tap('Меню тренування'); await tap('Завершити й зберегти виконане'); await page.waitForTimeout(800)
  const after = await stored()
  t.pain = { hold: after.exercises['band-press'].painHold, calibrations: after.calibrations.filter((c) => c.exerciseId === 'band-press').length, sets: after.history.at(-1).sets.map((s) => s.sides) }
  results.test = t

  // ── розміри екрана ──
  const layout = []
  const measure = async (w, screen) => {
    const m = await page.evaluate(() => {
      const body = document.querySelector('.session-body'), session = document.querySelector('.session').getBoundingClientRect()
      const buttons = [...document.querySelectorAll('.session button')].filter((b) => b.getBoundingClientRect().width)
      const outside = buttons.filter((b) => !body.contains(b)).filter((b) => { const r = b.getBoundingClientRect(); return r.bottom > innerHeight + 0.5 || r.left < session.left - 0.5 || r.right > session.right + 0.5 || [...b.children].some((c) => c.getBoundingClientRect().right > session.right + 0.5) }).map((b) => b.textContent)
      const stage = document.querySelector('.stage')?.getBoundingClientRect()
      const plus = buttons.find((x) => /^Більше/.test(x.getAttribute('aria-label') || ''))?.getBoundingClientRect()
      return { outside, doc: document.documentElement.scrollWidth > innerWidth, scroll: body.scrollHeight - body.clientHeight, stage: stage ? Math.round(stage.height) : null, plus: !plus || plus.bottom <= body.getBoundingClientRect().bottom + 0.5 }
    })
    const active = screen.startsWith('active')
    const bad = m.outside.length > 0 || m.doc || !m.plus || (active && m.stage < 100) || ((active || screen === 'switch') && m.scroll > 1)
    layout.push({ w, screen, bad, ...m })
  }
  for (const [w, h] of [[320, 568], [390, 844], [430, 932], [1440, 900]]) {
    await page.setViewportSize({ width: w, height: h })
    await load('unilateral'); await go('')
    await tap(START); await tap('Розминку завершено'); await btn('Готовий').waitFor(); await page.waitForTimeout(600)
    await measure(w, 'preparation'); await shot(`w${w}-preparation`)
    await tap('Готовий'); await btn(NEXT).waitFor(); await page.waitForTimeout(700); await measure(w, 'active-first'); await shot(`w${w}-active-first`)
    await tap('Менше на 1'); await tap(NEXT); await page.waitForTimeout(400); await measure(w, 'switch'); await shot(`w${w}-switch`)
    await tap(/Готовий · \d+/); await btn(DONE).waitFor(); await page.waitForTimeout(500); await measure(w, 'active-capped'); await shot(`w${w}-active-capped`)
    await tap('Меню тренування'); await tap('Видалити тренування'); await tap('Точно видалити без збереження?')
  }
  results.layout = layout
  await page.setViewportSize({ width: 390, height: 844 })

  // ── звичайна збірка: спосіб прихований, інструкція замість заглушки ──
  origin = base
  await go(''); await load('unilateral'); await go('')
  const gate = { startButton: await btn(START).count() }
  await go('calibrate/band-press'); await tap('Далі'); await tap('Далі')
  gate.chip = await btn('Під однією стопою, одна рука').count()
  gate.other = await btn('Під обома стопами').count()
  await go('exercise/band-press', 800)
  gate.hidden = await text(/Цей варіант прибрано з програми/)
  gate.history = await text(/Л\s14 · П\s16/)
  await shot('gate-exercise')
  await load('upper'); await go('')
  await tap(START); await tap('Розминку завершено')
  // шукаємо вправу без демонстрації (трицепс під однією стопою)
  for (let i = 0; i < 8; i++) {
    await btn(/^(Готовий|Почати тест)$/).first().waitFor()
    if (await page.getByRole('heading', { name: 'Розгинання на трицепс над головою' }).count()) break
    await tap('Пропустити вправу')
  }
  await page.waitForTimeout(700)
  gate.guide = { preparation: await guide().count(), placeholder: await page.locator('.placeholder-media').count(), steps: await guide().locator('ol li').count() }
  await shot('guide-preparation')
  await tap('Готовий'); await btn(DONE).waitFor(); await page.waitForTimeout(700)
  gate.guide.active = await guide().count()
  gate.guide.sides = await page.locator('.sidebar-now').count()
  await shot('guide-active')
  await page.setViewportSize({ width: 320, height: 568 }); await page.waitForTimeout(500)
  gate.guide.small = await guide().evaluate((e) => ({ height: Math.round(e.getBoundingClientRect().height), scrollable: e.scrollHeight >= e.clientHeight }))
  await shot('guide-active-320')
  results.gate = gate
  results.errors = errors
  return results
}
