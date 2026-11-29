// Перевірки UX.3: «Вже час», контрольний тест, біль і калібрування, пріоритет оцінок, відновлення копії.
async (page, env) => {
  const { base, out, profiles } = env
  const dir = `${out}/screens`
  const results = {}, errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const tap = async (name) => { await btn(name).first().waitFor(); await page.waitForTimeout(520); await btn(name).first().click() }
  const go = async (r, wait = 500) => { await page.goto(`${base}/#/${r}`); await page.waitForTimeout(wait) }
  const choose = async (text) => {
    await go('settings')
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text) })
  }
  const load = async (name) => { await choose(profiles[name]); await tap('Так, замінити'); await page.getByText('Дані відновлено').waitFor() }
  const shot = (n) => page.screenshot({ path: `${dir}/${n}.png` })
  const full = async (n) => {
    const size = page.viewportSize()
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) }); await page.waitForTimeout(200)
    await shot(n); await page.setViewportSize(size)
  }
  const targets = async () => (await page.getByText(/Постійні цілі:/).innerText()).trim()
  await page.setViewportSize({ width: 390, height: 844 })
  await go('')

  await load('monthly')
  await go('exercise/pushup', 1500); await full('overdue-exercise')
  const detail = await page.getByText(/Місячний контрольний тест: Вже час/).count()
  await go(''); await shot('overdue-home')
  results.overdue = { detail, home: await page.getByText(/Вже час ·/).count() }

  // контрольний тест із калібрування
  await load('history')
  await go('exercise/band-row', 800)
  const before = await targets()
  await go('calibrate/band-row'); await tap('Далі'); await tap('Далі')
  const purpose = await page.getByRole('radiogroup', { name: 'Мета тесту' }).count()
  await full('control-load')
  await tap('Далі'); await page.getByRole('textbox', { name: /Значення/ }).fill('19'); await tap('Показати результат')
  await shot('control-result')
  const message = await page.getByText(/Контрольний максимум не погіршився|Перший зіставний/).count()
  await tap('Зберегти'); await go('exercise/band-row', 800)
  results.control = { purpose, message, before, after: await targets() }

  // біль
  await load('upper'); await go('')
  await tap(/Тренуватися зараз|Почати тренування/); await tap('Розминку завершено'); await tap('Готовий'); await page.waitForTimeout(400)
  await tap('Болить — зупинити'); await page.waitForTimeout(500)
  await btn('Меню тренування').click(); await tap('Завершити й зберегти виконане'); await tap('На головну')
  await go('calibrate/pushup')
  const blockedPaused = await page.getByText(/тест зараз недоступний/).count()
  const noInput = await page.getByRole('textbox').count()
  const disclaimer = await page.getByText(/а не медичне підтвердження/).count()
  await shot('pain-calibration-blocked')
  await go('exercise/pushup', 1200); await full('pain-resume')
  await page.getByRole('switch', { name: /Біль минув/ }).check(); await tap('Повернути вправу (спершу легше)'); await page.waitForTimeout(300)
  await full('pain-returning')
  await go('calibrate/pushup')
  results.pain = { blockedPaused, noInput, disclaimer, blockedReturning: await page.getByText(/Триває повернення після болю/).count() }

  // пріоритет оцінок: достатньо одного виконаного підходу
  await load('upper'); await go('')
  await tap(/Тренуватися зараз|Почати тренування/); await tap('Розминку завершено'); await tap('Готовий')
  await tap(/Виконано \d+ — завершити/); await page.waitForTimeout(500)
  await btn('Меню тренування').click(); await tap('Завершити й зберегти виконане')
  await tap('Пояснення та оцінки вправ')
  const individual = page.locator('.item.column').first().getByRole('button', { name: 'Важко' })
  await individual.click(); await page.waitForTimeout(300)
  const overall = page.locator('.session-body > .feedback').getByRole('button', { name: 'Легко' })
  await overall.click(); await page.waitForTimeout(400)
  const individualKept = (await individual.getAttribute('aria-pressed')) === 'true'
  const overallOn = (await overall.getAttribute('aria-pressed')) === 'true'
  await page.locator('.session-body > .feedback').scrollIntoViewIfNeeded(); await shot('summary-ratings')
  await page.reload(); await page.waitForTimeout(700)
  results.rating = { individualKept, overallOn, persisted: (await page.locator('.session-body > .feedback').getByRole('button', { name: 'Легко' }).getAttribute('aria-pressed')) === 'true' }

  // копія перед імпортом
  await load('history'); await load('calibrated')
  await go('settings')
  const card = page.getByRole('group', { name: 'Копія перед імпортом' })
  await card.waitFor(); await card.scrollIntoViewIfNeeded(); await shot('restore-card')
  const text = await card.innerText()
  await tap('Відновити цю копію'); await card.scrollIntoViewIfNeeded(); await shot('restore-confirm')
  const count = async () => { await go('progress'); return (await page.locator('.stats').first().innerText()).replace(/\n/g, ' ') }
  const current = await count()
  const unchangedBeforeConfirm = current.startsWith('0')
  await go('settings'); await tap('Відновити цю копію'); await tap('Так, відновити'); await page.getByText('Повернуто дані').waitFor()
  const restored = !(await count()).startsWith('0 цього тижня 0')
  // пошкоджений base64
  const broken = JSON.parse(profiles.calibrated)
  broken.photos = [{ id: 'x', type: 'image/jpeg', base64: '@@@@' }]
  await choose(JSON.stringify(broken)); await page.waitForTimeout(400)
  results.restore = {
    card: 1, text, unchangedBeforeConfirm, restored,
    corruptRejected: await page.getByText('Пошкоджені фотографії в копії.').count(),
    noConfirm: await btn('Так, замінити').count(),
  }
  await page.getByText('Пошкоджені фотографії в копії.').scrollIntoViewIfNeeded(); await shot('restore-corrupt')
  results.errors = errors
  return results
}
