// Другий сценарій: міграція v1, контрольні тести в UI, планка в калібруванні, заміри та фото.
async (page) => {
  const dir = '__OUT__/extra'
  const base = 'http://localhost:3221'
  const errors = []
  const onError = (e) => errors.push(e.message)
  page.on('pageerror', onError)
  await page.context().setOffline(false)
  await page.setViewportSize({ width: 390, height: 844 })
  const btn = (name) => page.getByRole('button', { name })
  const tap = async (name) => { await btn(name).waitFor(); await page.waitForTimeout(520); await btn(name).click() }
  const shot = (n) => page.screenshot({ path: `${dir}/${n}.png` })
  // 1. старі дані v1
  await page.goto(base + '/icon.svg')
  await page.evaluate(async () => {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister()
    for (const k of await caches.keys()) await caches.delete(k)
    localStorage.clear()
  })
  await page.goto(base + '/icon.svg?x')
  await page.evaluate(async () => {
    await new Promise((r) => { const q = indexedDB.deleteDatabase('sport'); q.onsuccess = q.onerror = q.onblocked = r })
    localStorage.setItem('sport.v1', JSON.stringify({ profile: { name: 'FIXTURE' }, maxes: { pushup: { value: 20, band: 'none', date: '2026-11-01' } }, logs: [{ id: 'a', exId: 'pushup', date: '2026-11-02', reps: 12, band: 'none' }], sessions: [{ id: 's', date: '2026-11-02', sec: 600, sets: 1, reps: 12 }] }))
  })
  await page.goto(base + '/#/progress')
  await page.getByText('Історію з попередньої версії перенесено').waitFor()
  const migrated = { history: await page.getByText(/попередня версія/).count(), oldKept: await page.evaluate(() => !!localStorage.getItem('sport.v1')) }
  await btn('Закрити').click()
  // 2. калібрування планки секундоміром
  await page.goto(base + '/#/calibrate/plank')
  await tap('Далі'); await tap('Далі'); await tap('Далі')
  await btn('Запустити секундомір').click()
  await page.waitForTimeout(9200)
  await btn('Стоп').click()
  const holdSeconds = Number((await page.getByText(/Секундомір:/).innerText()).match(/\d+/)[0])
  const emptyAfterStopwatch = await page.getByRole('textbox', { name: /Значення/ }).inputValue()
  await page.getByRole('textbox', { name: /Значення/ }).fill('45')
  await tap('Показати результат'); await tap('Зберегти')
  await page.waitForTimeout(300)
  // 3. зробити тест «простроченим» через експорт → імпорт
  await page.goto(base + '/#/settings')
  const [dl] = await Promise.all([page.waitForEvent('download'), btn('Експорт').click()])
  const chunks = []; for await (const c of await dl.createReadStream()) chunks.push(c)
  const backup = JSON.parse(Buffer.concat(chunks).toString())
  backup.data.exercises.plank.lastCalibrationDate = '2026-10-01'
  backup.data.exercises.plank.startDate = '2026-10-01'
  backup.data.exercises.plank.lastPerformed = new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 10)
  const load = async () => {
    await page.goto(base + '/#/settings')
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
    await btn('Так, замінити').click()
    await page.getByText('Дані відновлено').waitFor()
    await page.goto(base + '/#/')
  }
  await load()
  const start = /Почати тренування|Тренуватися зараз/
  // якщо наступний тип — верх (у міграції немає програмних тренувань), для планки потрібен низ: додаємо минуле тренування верху
  backup.data.history.push({ id: 'fx-upper', type: 'upper', mode: 'full', date: new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10), startedAt: Date.now() - 3 * 86400000, durationSec: 60, status: 'completed', plannedSets: 0, items: [], sets: [], feedback: {}, wellbeing: null, rating: null, endedEarly: false, statesBefore: {}, statesAfter: {} })
  await load()
  await btn(start).click(); await tap('Розминку завершено')
  await btn('Почати тест').waitFor(); await shot('31-test-preparation')
  await tap('Перенести тест'); await page.waitForTimeout(600)
  const postponed = { testButton: await btn('Почати тест').count(), regular: await btn('Готовий').count() }
  await btn('Меню тренування').click(); await btn('Видалити тренування').click(); await btn('Точно видалити без збереження?').click()
  await load()
  await btn(start).click(); await tap('Розминку завершено'); await tap('Почати тест')
  await tap(/Почати зараз/)
  await page.waitForTimeout(3300); await shot('32-test-hold')
  await tap('Стоп')
  const testInputEmpty = (await page.getByRole('textbox', { name: /Значення/ }).inputValue()) === ''
  const saveBlocked = await btn('Введи результат').isDisabled()
  await page.getByRole('textbox', { name: /Значення/ }).fill('55')
  await tap(/Зберегти 55 с/)
  await btn('На головну').waitFor(); await shot('33-test-summary')
  await tap('Пояснення та оцінки вправ')
  // UX.3: старт «із запасом» не зіставний, тож перший тест на максимум — база без зміни цілей
  const testResult = await page.getByText(/Перший зіставний контрольний результат: робочі цілі без змін/).count()
  // 4. заміри та фото
  await page.goto(base + '/#/progress?tab=body')
  await page.getByLabel('Талія, см').fill('90,5')
  await btn('Зберегти заміри').click()
  await page.locator('input[accept="image/*"]').setInputFiles('__REPO__/public/icon-192.png')
  await page.locator('.compare img').first().waitFor()
  await page.reload(); await page.locator('.compare img').first().waitFor()
  const body = { photos: await page.locator('.compare img').count(), chart: await page.locator('.chart').count() }
  await page.locator('.compare').scrollIntoViewIfNeeded(); await shot('34-photos')
  await page.goto(base + '/#/progress?tab=exercises'); await page.waitForTimeout(300); await shot('20-progress-exercises')
  page.off('pageerror', onError)
  return { migrated, holdSeconds, emptyAfterStopwatch, testInputEmpty, saveBlocked, postponed, testResult, body, errors }
}
