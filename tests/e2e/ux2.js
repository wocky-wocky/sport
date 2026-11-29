// Перевірки етапу UX.2: дефекти, біль, резинки, натискання, екрани на 320/390/430/1440, дві вкладки, відео офлайн.
async (page, env) => {
  const { base, out, profiles, clock } = env
  const dir = `${out}/screens`
  const results = {}, errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name })
  const done = /Виконано \d+ — завершити/
  const tap = async (name) => { await btn(name).waitFor(); await page.waitForTimeout(520); await btn(name).click() }
  const go = async (r, wait = 500) => { await page.goto(`${base}/#/${r}`); await page.waitForTimeout(wait) }
  const load = async (name) => {
    await go('settings')
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: `${name}.json`, mimeType: 'application/json', buffer: Buffer.from(profiles[name]) })
    await btn('Так, замінити').click()
    await page.getByText('Дані відновлено').waitFor()
  }
  const shot = (n) => page.screenshot({ path: `${dir}/${n}.png` })
  const full = async (n) => {
    const size = page.viewportSize()
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) }); await page.waitForTimeout(200)
    await shot(n); await page.setViewportSize(size)
  }
  const START = /Почати тренування|Тренуватися зараз/
  const input = () => page.getByRole('textbox', { name: /Значення/ })

  await page.addInitScript(clock)
  await page.setViewportSize({ width: 390, height: 844 })
  await go('')

  // ── натискання: повне тренування низу тіла ──
  await load('lower'); await go('')
  await shot('home-ready')
  const taps = { start: 0, warmup: 0, ready: 0, completeSet: 0, betweenSets: 0, finish: 0, exit: 0 }
  const speed = (n) => page.evaluate((n) => window.__setSpeed(n), n)
  await btn(START).click(); taps.start++
  let sets = 0, exercises = 0, timedSaves = 0, transitionShot = false
  const deadline = Date.now() + 150000
  while (!page.url().includes('summary')) {
    if (Date.now() > deadline) throw new Error('workout timeout')
    if (await btn('Розминку завершено').count()) await speed(60) // таймер спливає сам
    else if (await btn('Пропустити відпочинок').count()) {
      if (!transitionShot && await page.getByText('Перехід до наступної вправи').count()) { await speed(1); await shot('transition'); transitionShot = true }
      await speed(30)
    } else if (await btn('Готовий').count()) { await speed(1); await page.waitForTimeout(600); if (!exercises) await shot('preparation'); await btn('Готовий').click(); taps.ready++; exercises++ }
    else if (await btn(/Почати зараз/).count()) await speed(4)
    else if (await btn('Завершити раніше').count()) await speed(6)
    else if (await btn(/Зберегти \d+ с/).count()) { timedSaves++; await btn(/Зберегти \d+ с/).click() }
    else if (await btn(done).count()) { await speed(1); await page.waitForTimeout(600); if (!sets) await shot('active-set'); await btn(done).click(); taps.completeSet++; sets++ }
    await page.waitForTimeout(80)
  }
  await speed(1); await page.waitForTimeout(700); await shot('summary')
  const summaryStats = (await page.locator('.stats').innerText()).replace(/\n/g, ' ')
  await tap('Пояснення та оцінки вправ'); await full('summary-details')
  await tap('На головну'); taps.exit++
  await page.locator('.week').waitFor(); await shot('home-done')
  results.taps = { ...taps, exercises, repSets: sets, timedSaves, summaryStats }

  // ── тести: порожній результат, назви, довідка ──
  await load('heavier'); await go(''); await full('home-heavier')
  results.heavierName = await page.getByText('Тест важчої резинки').count()
  await btn(START).click(); await tap('Розминку завершено'); await btn('Почати тест').waitFor(); await page.waitForTimeout(2500); await shot('test-heavier-preparation')
  await tap('Почати тест'); await page.waitForTimeout(600)
  results.testEmpty = { value: await input().inputValue(), disabled: await btn('Введи результат').isDisabled(), reference: await page.getByText(/Довідка|контрольного результату ще не було/).count() }
  await shot('test-empty')
  await input().fill('16'); await input().blur(); results.testEnabled = await btn(done).isEnabled(); await shot('test-filled')
  await btn('Меню тренування').click(); await btn('Видалити тренування').click(); await btn('Точно видалити без збереження?').click()
  await load('monthly'); await go(''); await full('home-monthly')
  results.monthlyName = await page.getByText('Місячний контрольний тест').count()

  // ── біль: пауза та явне повернення ──
  await load('upper'); await go('')
  await btn(START).click(); await tap('Розминку завершено'); await tap('Готовий'); await page.waitForTimeout(400)
  await tap('Болить — зупинити'); await page.waitForTimeout(600)
  await btn('Меню тренування').click(); await btn('Завершити й зберегти виконане').click()
  await btn('На головну').waitFor(); await shot('summary-pain'); await tap('На головну')
  await page.getByText(/На паузі через біль/).waitFor(); await full('home-pain')
  await go('exercise/pushup', 2000); await shot('exercise-pain')
  const resume = btn('Повернути вправу (спершу легше)')
  const blocked = await resume.isDisabled()
  await page.getByRole('switch', { name: /Біль минув/ }).check(); await resume.click(); await page.waitForTimeout(300)
  results.pain = { blockedWithoutConfirm: blocked, resumed: (await page.getByText('На паузі через біль').count()) === 0, eased: await page.getByText(/тимчасово легше/).count() }

  // ── калібрування: чернетка, порожній результат, прогрес ──
  await load('calibrated'); await go('calibrate/band-curl')
  await tap('Далі'); await tap('Далі'); await tap('Далі')
  const calEmpty = await input().inputValue()
  await shot('calibration-test-empty')
  await input().fill('14'); await input().blur(); await page.waitForTimeout(200)
  await page.reload(); await input().waitFor()
  const restored = await input().inputValue()
  await tap('Показати результат'); await shot('calibration-result'); await tap('Зберегти'); await page.waitForTimeout(300)
  results.calibration = { calEmpty, restored, progress: await page.getByText('10/10 вправ').count(), finishLater: await page.getByRole('link', { name: 'Закінчити на сьогодні' }).count() }
  await shot('calibration-list')
  await load('lower'); await go('calibrate/plank'); await tap('Далі'); await tap('Далі'); await tap('Далі'); await shot('calibration-plank')

  // ── резинки ──
  await load('history'); await go('bands/t2')
  await page.getByLabel('Ширина, мм').fill('30'); await btn('Зберегти').click()
  const dialog = await page.getByRole('alertdialog').count()
  await page.getByRole('alertdialog').scrollIntoViewIfNeeded(); await shot('band-changed')
  await btn('Це інша гума — калібрувати заново').click(); await page.waitForTimeout(300)
  await go('calibrate'); results.bands = { dialog, needsCalibration: await page.getByText('змінилося обладнання — повтори').count() }
  await go('bands/new'); await full('band-add')

  // ── статистика, вправи, налаштування ──
  await load('history')
  await go('progress'); await full('progress-overview')
  await go('progress?tab=exercises'); await page.locator('select').selectOption('band-row'); await page.waitForTimeout(300); await full('progress-row')
  results.stats = { control: await page.getByRole('heading', { name: 'Контрольні максимуми' }).count(), work: await page.getByRole('heading', { name: 'Робочі повторення' }).count(), changes: await page.getByRole('heading', { name: 'Зміни резинок і варіантів' }).count() }
  await page.locator('select').selectOption('plank'); await page.waitForTimeout(300); await full('progress-plank')
  results.stats.hold = await page.getByRole('heading', { name: 'Тривалість утримання в тренуваннях' }).count()
  await go('exercise/band-row', 2500); await full('exercise-row')
  await go('exercise/band-press', 800)
  await go('exercise/band-triceps', 1500); results.media = { tricepsPlaceholder: await page.getByText('демонстрації ще немає').count() }; await shot('exercise-no-demo')
  await go('settings')
  for (const n of ['Кінець розминки', 'Останні секунди', 'Кінець відпочинку', 'Старт планки', 'Кінець планки', 'Кінець тренування']) await btn(n).click()
  await full('settings')

  // ── розміри екрана ──
  const layout = []
  for (const [w, h] of [[320, 568], [390, 844], [430, 932], [1440, 900]]) {
    await page.setViewportSize({ width: w, height: h })
    await load('upper')
    for (const r of ['', 'exercises', 'exercise/pushup', 'progress', 'progress?tab=exercises', 'progress?tab=body', 'progress?tab=muscles', 'settings', 'bands', 'bands/t1', 'calibrate', 'calibrate/plank']) {
      await go(r, 150)
      const bad = await page.evaluate(() => {
        const list = []
        for (const el of document.querySelectorAll('#root *')) { const b = el.getBoundingClientRect(); if (b.width && (b.right > innerWidth + 1 || b.left < -1) && !el.closest('svg')) list.push(`${el.tagName}.${el.className}`) }
        if (document.documentElement.scrollWidth > innerWidth) list.push('doc-scroll')
        return list.slice(0, 3)
      })
      if (bad.length) layout.push({ w, r, bad })
    }
    await go(''); await shot(`w${w}-home`)
    const startVisible = await btn(START).evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)
    if (!startVisible) layout.push({ w, bad: ['кнопка старту поза екраном'] })
    await btn(START).click(); await tap('Розминку завершено'); await btn('Готовий').waitFor(); await page.waitForTimeout(w === 320 ? 2500 : 1200); await shot(`w${w}-preparation`)
    for (const exercise of ['pushup', 'row']) {
      await tap('Готовий'); await btn(done).waitFor(); await page.waitForTimeout(1500); await shot(`w${w}-active-${exercise}`)
      const m = await page.evaluate(() => {
        const box = (e) => e?.getBoundingClientRect()
        const body = document.querySelector('.session-body'), stage = box(document.querySelector('.stage'))
        const buttons = [...document.querySelectorAll('.session button')]
        const inside = (re) => { const b = box(buttons.find((x) => re.test(x.textContent || x.getAttribute('aria-label') || ''))); return !!b && b.top >= 0 && b.bottom <= innerHeight + 0.5 }
        const plus = box(buttons.find((x) => /^Більше/.test(x.getAttribute('aria-label') || '')))
        const bodyBox = box(body)
        const wide = buttons.some((x) => { const b = x.getBoundingClientRect(); return b.width && (b.right > Math.min(innerWidth, x.closest('.session').getBoundingClientRect().right) + 0.5 || [...x.children].some((c) => c.getBoundingClientRect().right > innerWidth + 0.5)) })
        const row = box(document.querySelector('.exit-row'))
        const clipped = [...document.querySelectorAll('.exit-row .btn')].some((b) => b.getBoundingClientRect().right > row.right + 0.5)
        return { wide: wide || clipped, stage: Math.round(stage.height), stageShare: Math.round((stage.height / innerHeight) * 100), complete: inside(/Виконано/), pain: inside(/Болить/), plus: !!plus && plus.bottom <= bodyBox.bottom + 0.5, scroll: body.scrollHeight - body.clientHeight }
      })
      layout.push({ w, exercise, ...m, info: true })
      if (m.wide || !m.complete || !m.pain || !m.plus || m.stage < 100 || m.scroll > 1) layout.push({ w, exercise, bad: ['активний підхід не вміщається', m] })
      if (exercise === 'pushup') { await tap('Пропустити вправу'); await btn('Готовий').waitFor() }
    }
    await btn('Меню тренування').click(); await btn('Видалити тренування').click(); await btn('Точно видалити без збереження?').click()
  }
  results.layout = layout
  await page.setViewportSize({ width: 390, height: 844 })

  // ── дві вкладки ──
  const second = await page.context().newPage()
  await second.goto(`${base}/#/settings`); await go('settings')
  await page.getByRole('switch', { name: /Звукові сигнали/ }).click()
  await second.waitForTimeout(700)
  results.twoTabs = { first: await page.getByRole('switch', { name: /Звукові сигнали/ }).isChecked(), second: await second.getByRole('switch', { name: /Звукові сигнали/ }).isChecked() }
  await second.close()

  // ── відео офлайн: часткові запити з кешу sport-media ──
  await go('')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload(); await page.waitForTimeout(800)
  await page.evaluate(async () => { const c = await caches.open('sport-media'); await c.add('/media/e2e-test.mp4') })
  await page.context().setOffline(true)
  results.rangeOffline = await page.evaluate(async () => { const r = await fetch('/media/e2e-test.mp4', { headers: { Range: 'bytes=0-99' } }); return { status: r.status, bytes: (await r.arrayBuffer()).byteLength } })
  await page.reload(); await page.locator('.week').waitFor(); results.offlineHome = true
  await page.context().setOffline(false)
  results.errors = errors
  return results
}
