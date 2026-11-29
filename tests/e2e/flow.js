// Основний наскрізний сценарій. Запуск: `node tests/e2e/run.mjs` (див. run.mjs).
// Усі значення — FIXTURES у тимчасовому профілі браузера.
async (page) => {
  const dir = '__OUT__/flow'
  const base = 'http://localhost:3221'
  const errors = []
  const onError = (e) => errors.push('pageerror ' + e.message)
  const onConsole = (m) => { if (m.type() === 'error') errors.push(m.text()) }
  page.on('pageerror', onError); page.on('console', onConsole)
  await page.context().setOffline(false)
  await page.setViewportSize({ width: 390, height: 844 })
  // чистий профіль
  await page.goto(base + '/icon.svg')
  await page.evaluate(async () => {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister()
    for (const k of await caches.keys()) await caches.delete(k)
    localStorage.clear()
  })
  await page.goto(base + '/icon.svg?x')
  await page.evaluate(async () => { await new Promise((r) => { const q = indexedDB.deleteDatabase('sport'); q.onsuccess = q.onerror = q.onblocked = r }) })
  await page.goto(base + '/#/')
  const shot = (n) => page.screenshot({ path: `${dir}/${n}.png` })
  const btn = (name) => page.getByRole('button', { name })
  const done = /Виконано \d+ — завершити/
  const tap = async (name) => { await btn(name).waitFor(); await page.waitForTimeout(520); await btn(name).click() }
  await page.getByRole('heading', { name: 'Визначимо твій рівень' }).waitFor()
  await shot('01-home-empty')
  for (const [n, c] of [['FIXTURE жовта', '#ffd43b'], ['FIXTURE зелена', '#37b24d']]) {
    await page.goto(base + '/#/bands/new')
    await page.getByLabel('Назва', { exact: true }).fill(n)
    await btn(`Колір ${c}`).click()
    await btn('Зберегти').click()
    await page.getByRole('heading', { name: 'Мої резинки' }).waitFor()
  }
  await shot('02-bands')
  const calibrate = async (id, value, shots) => {
    await page.goto(base + '/#/calibrate/' + id)
    await btn('Далі').waitFor()
    if (shots) { await page.waitForTimeout(2500); await shot('03-calibration-technique') }
    await tap('Далі'); await tap('Далі')
    if (shots) await shot('04-calibration-load')
    await tap('Далі')
    const input = page.getByRole('textbox', { name: /Значення/ })
    await input.fill(String(value)); await input.blur()
    if (shots) await shot('05-calibration-test')
    await tap('Показати результат')
    if (shots) await shot('06-calibration-result')
    await tap('Зберегти')
    await page.waitForTimeout(200)
  }
  await calibrate('pushup', 14, true)
  await calibrate('band-row', 17, false)
  await calibrate('band-curl', 16, false)
  await page.goto(base + '/#/')
  const startBtn = /Почати тренування|Тренуватися зараз/
  await btn(startBtn).waitFor(); await shot('07-home-ready')
  await btn(startBtn).click()
  await btn('Розминку завершено').waitFor(); await page.waitForTimeout(600)
  const sheetsAfterStart = await page.locator('.sheet').count()
  await shot('08-workout-warmup')
  await tap('Розминку завершено')
  await btn('Готовий').waitFor(); await page.waitForTimeout(1500); await shot('09-workout-preparation')
  await tap('Готовий')
  await btn(done).waitFor(); await page.waitForTimeout(600); await shot('10-workout-active-set')
  await btn(done).dblclick()
  await btn('Пропустити відпочинок').waitFor(); await page.waitForTimeout(300)
  const afterDoubleTap = { sets: await page.locator('.session-top .num').innerText(), stillResting: await btn('Пропустити відпочинок').count() }
  await shot('11-workout-rest')
  await page.waitForTimeout(2200)
  await page.reload()
  await btn('Пропустити відпочинок').waitFor()
  const afterReload = { sets: await page.locator('.session-top .num').innerText(), timer: await page.locator('.ring b').innerText(), sheets: await page.locator('.sheet').count() }
  await btn('Меню тренування').click(); await shot('12-workout-menu')
  await btn('Вийти, продовжу пізніше').click()
  await btn('Продовжити тренування').waitFor(); await shot('13-home-interrupted')
  await btn('Продовжити тренування').click()
  await btn('Пропустити відпочинок').waitFor()
  const sheetsAfterContinue = await page.locator('.sheet').count()
  let transitionShot = false, guard = 0
  while (guard++ < 40 && !page.url().includes('summary')) {
    await page.waitForTimeout(520)
    if (await btn('Пропустити відпочинок').count()) {
      if (!transitionShot && await page.getByText('Перехід до наступної вправи').count()) { await shot('14-workout-transition'); transitionShot = true }
      await btn('Пропустити відпочинок').click()
    } else if (await btn(/Готовий|Почати зараз/).count()) await btn(/Готовий|Почати зараз/).click()
    else if (await btn(done).count()) await btn(done).click()
  }
  await btn('На головну').waitFor(); await page.waitForTimeout(300); await shot('15-summary')
  await tap('Пояснення та оцінки вправ')
  await btn('Втома').last().click(); await page.waitForTimeout(250)
  const fatigueHold = await page.getByText('Навантаження збережено: повідомлено про втому.').count()
  await btn('Втома').last().click(); await page.waitForTimeout(250)
  const waitRestored = await page.getByText(/Ще одне успішне тренування/).count()
  await btn('Нормально').last().click(); await page.waitForTimeout(250)
  const increasedByRating = await page.getByText(/Збільшено ціль/).count()
  await tap('На головну')
  await page.getByText('Сьогодні виконано').first().waitFor(); await shot('16-home-done')
  for (const [r, n] of [['exercises', '17-exercises'], ['exercise/band-row', '18-exercise-detail'], ['progress', '19-progress'], ['progress?tab=exercises', '20-progress-exercises'], ['progress?tab=body', '21-progress-body'], ['progress?tab=muscles', '22-muscle-map'], ['settings', '23-settings'], ['calibrate', '24-calibration-list']]) {
    await page.goto(base + '/#/' + r); await page.waitForTimeout(r.startsWith('exercise/') ? 2500 : 400); await shot(n)
  }
  const overflow = []
  for (const [w, h] of [[320, 568], [390, 844], [1440, 900]]) {
    await page.setViewportSize({ width: w, height: h })
    for (const r of ['', 'exercises', 'exercise/pushup', 'progress', 'progress?tab=body', 'progress?tab=exercises', 'progress?tab=muscles', 'settings', 'bands', 'bands/new', 'calibrate', 'calibrate/plank']) {
      await page.goto(base + '/#/' + r); await page.waitForTimeout(150)
      const o = await page.evaluate(() => {
        const bad = []
        for (const el of document.querySelectorAll('#root *')) { const b = el.getBoundingClientRect(); if (b.width && (b.right > innerWidth + 1 || b.left < -1) && !el.closest('svg')) bad.push(el.tagName + '.' + el.className) }
        if (document.documentElement.scrollWidth > innerWidth) bad.push('doc-scroll')
        return bad.slice(0, 4)
      })
      if (o.length) overflow.push({ w, r, o })
    }
    if (w === 1440) { await page.goto(base + '/#/'); await page.waitForTimeout(200); await shot('30-desktop-home') }
  }
  // низ тіла на найменшому екрані: присідання без резинок не потрібні — лише планка (власна вага)
  await page.setViewportSize({ width: 320, height: 568 })
  await calibrate('plank', 40, false)
  await page.goto(base + '/#/'); await btn(startBtn).click()
  await tap('Розминку завершено'); await tap('Готовий')
  await page.waitForTimeout(1500); await shot('26-small-plank-countdown')
  await tap(/Почати зараз/)
  await page.waitForTimeout(2200); await shot('27-small-plank-active')
  await tap('Завершити раніше')
  await btn(/Зберегти \d+ с/).waitFor(); await shot('28-small-set-confirmation')
  const held = await page.getByRole('textbox', { name: /Значення/ }).inputValue()
  await tap(/Зберегти \d+ с/)
  await btn('Пропустити відпочинок').waitFor(); await shot('29-small-rest')
  // чи видно головну дію без прокручування
  const primaryVisible = await btn('Пропустити відпочинок').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)
  await tap('Пропустити відпочинок')
  await tap(/Почати зараз/)
  await tap('Болить — зупинити')
  await btn('На головну').waitFor()
  const painHold = await page.getByText('на паузі через біль').count()
  await tap('На головну')
  await page.setViewportSize({ width: 390, height: 844 })
  // експорт → імпорт
  await page.goto(base + '/#/settings')
  const [dl] = await Promise.all([page.waitForEvent('download'), btn('Експорт').click()])
  const stream = await dl.createReadStream()
  const chunks = []; for await (const c of stream) chunks.push(c)
  await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.concat(chunks) })
  await btn('Так, замінити').click()
  await page.getByText('Дані відновлено').waitFor()
  // офлайн
  await page.goto(base + '/#/')
  const serviceWorker = await page.evaluate(() => navigator.serviceWorker.ready.then((r) => !!r.active))
  await page.reload(); await page.waitForTimeout(800)
  await page.context().setOffline(true)
  await page.reload()
  await page.locator('.week').waitFor()
  await page.goto(base + '/#/exercise/band-curl'); await page.waitForTimeout(3000)
  const offline = { title: await page.locator('h1').innerText(), canvas: await page.locator('canvas').count(), font: await page.evaluate(() => document.fonts.check('600 16px Montserrat', 'Привіт')) }
  await shot('25-offline-exercise')
  await page.goto(base + '/#/'); await page.locator('.week').waitFor()
  await btn(startBtn).click(); await btn('Розминку завершено').waitFor()
  offline.workoutStarts = true
  await page.context().setOffline(false)
  page.off('pageerror', onError); page.off('console', onConsole)
  return { sheetsAfterStart, afterDoubleTap, afterReload, sheetsAfterContinue, transitionShot, steps: guard, fatigueHold, waitRestored, increasedByRating, overflow, held, primaryVisible, painHold, serviceWorker, offline, errors }
}
