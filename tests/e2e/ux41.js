// UX.4.1: стандартні резинки. Усі дії — в тимчасовому профілі браузера.
async (page, env) => {
  const { base, out, profiles } = env
  const dir = `${out}/screens`
  const results = {}, errors = [], layout = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 390, height: 844 })
  const btn = (name) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const tap = async (name) => { await btn(name).first().waitFor(); await page.waitForTimeout(520); await btn(name).first().click() }
  const go = async (r, wait = 500) => { await page.goto(`${base}/#/${r}`); await page.waitForTimeout(wait) }
  const restart = async (r) => { await page.goto('about:blank'); await go(r, 900) }
  const shot = async (n) => { await page.waitForTimeout(250); await page.screenshot({ path: `${dir}/ux41-${n}.png` }) }
  const stored = () => page.evaluate(() => new Promise((ok, no) => {
    const o = indexedDB.open('sport'); o.onerror = () => no(o.error)
    o.onsuccess = () => { const q = o.result.transaction('main').objectStore('main').get('data'); q.onsuccess = () => { o.result.close(); ok(q.result ?? null) } }
  }))
  const put = (data) => page.evaluate((data) => new Promise((ok, no) => {
    const o = indexedDB.open('sport'); o.onerror = () => no(o.error)
    o.onsuccess = () => { const t = o.result.transaction('main', 'readwrite'); t.objectStore('main').put(data, 'data'); t.oncomplete = () => { o.result.close(); localStorage.removeItem('sport.v2.active'); ok() } }
  }), data)
  const rows = () => page.locator('.item.static').evaluateAll((list) => list.flatMap((x) => [x.querySelector('.item-title').textContent, x.querySelector('.item-sub').textContent.replace(/ /g, ' ')]))
  const addButtons = () => page.getByText('Додати резинку').count()
  const sizes = async (name, active = false) => {
    for (const [w, h] of [[320, 568], [390, 844], [430, 932]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250)
      const m = await page.evaluate(() => {
        const body = document.querySelector('.session-body')
        return {
          wide: document.documentElement.scrollWidth > innerWidth + 1,
          scroll: body ? body.scrollHeight - body.clientHeight : 0,
          outside: [...document.querySelectorAll('.session-foot button')].filter((b) => { const r = b.getBoundingClientRect(); return r.bottom > innerHeight + 1 || r.right > innerWidth + 1 }).length,
        }
      })
      layout.push({ name, w, ...m, bad: m.wide || m.outside > 0 || (active && m.scroll > 1) })
      await shot(`${name}-${w}`)
    }
    await page.setViewportSize({ width: 390, height: 844 })
  }

  // ── чистий перший запуск ──
  await go('')
  const first = { home: { calibrate: await btn('Почати калібрування').count(), add: await addButtons() } }
  await sizes('home')
  await go('settings'); await page.getByText('Мої резинки').click(); await page.waitForTimeout(400)
  first.viaSettings = await page.getByRole('heading', { name: 'Мої резинки' }).count()
  first.rows = await rows()
  first.addInEquipment = await addButtons()
  await sizes('catalog')
  await go('bands/pb-13-red'); await sizes('band-edit')
  await go('calibrate'); first.addInCalibration = await addButtons()
  results.first = first

  // ── калібрування: ручна заміна запропонованої резинки ──
  const calibration = { saved: [] }
  for (const [id, value] of [['band-row', 14], ['band-squat', 14]]) {
    await go(`calibrate/${id}`)
    await tap('Далі')
    if (id === 'band-row') {
      calibration.preselected = (await page.locator('.item.selected .item-title').innerText()).trim()
      calibration.specs = await page.locator('.item .item-sub').filter({ hasText: /кг · \d+\sмм/ }).count()
      await sizes('calibration-load')
    }
    if (id === 'band-squat') await tap('З резинкою')
    await page.getByRole('button', { name: /Чорна/ }).click()
    await tap('Далі')
    const input = page.getByRole('textbox', { name: /Значення/ })
    await input.fill(String(value)); await input.blur()
    await tap('Показати результат'); await tap('Зберегти'); await page.waitForTimeout(400)
    calibration.saved.push((await stored()).exercises[id].load.bandId)
  }
  results.calibration = calibration

  // ── тренування ──
  await go(''); await sizes('home-ready')
  await tap(/Почати тренування|Тренуватися зараз/); await tap('Розминку завершено'); await page.waitForTimeout(600)
  const screen = async () => ({ text: (await page.locator('.loadtag').innerText()).replace(/ /g, ' '), color: await page.locator('.loadtag .swatch').evaluate((x) => getComputedStyle(x).borderTopColor) })
  const workout = { preparation: await screen() }
  await sizes('workout-preparation', true)
  await tap(/Готов/); await page.waitForTimeout(600)
  workout.active = await screen()
  await sizes('workout-active', true)
  await tap(/Виконано \d+/); await page.waitForTimeout(600)
  await sizes('workout-rest', true)
  results.workout = workout

  // ── редагування, вимкнення, видалення, перезапуск (тренування відкинуто) ──
  await put({ ...(await stored()), active: null, revision: (await stored()).revision })
  await restart('bands/pb-13-red')
  await page.getByLabel('Назва', { exact: true }).fill('Червона моя'); await tap('Зберегти'); await page.waitForTimeout(300)
  await go('bands/pb-45-green'); await page.getByText('Доступна зараз').click(); await tap('Зберегти'); await page.waitForTimeout(300)
  await go('bands/pb-32-purple'); await tap('Видалити'); await tap('Підтвердити видалення'); await page.waitForTimeout(500)
  await restart('bands'); await restart('bands')
  const edited = await stored()
  results.edit = { after: edited.bands.map((b) => `${b.id}:${b.name}:${b.status}`) }
  await shot('catalog-edited')

  // ── експорт та імпорт ──
  await go('settings')
  const [download] = await Promise.all([page.waitForEvent('download'), tap('Експорт')])
  const chunks = []
  for await (const c of await download.createReadStream()) chunks.push(c)
  const file = Buffer.concat(chunks)
  const importFile = async (buffer) => {
    await go('settings')
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'f.json', mimeType: 'application/json', buffer })
    await tap('Так, замінити'); await page.getByText('Дані відновлено').waitFor(); await page.waitForTimeout(300)
  }
  await importFile(Buffer.from(profiles.calibrated)); await importFile(file)
  const back = await stored()
  await importFile(file)
  results.transfer = { same: JSON.stringify(back.bands) === JSON.stringify(edited.bands), twice: (await stored()).bands.length }

  // ── оновлення з UX.4: дані без позначки прямо у сховищі та файлом ──
  const backup = JSON.parse(profiles.history)
  const old = { ...backup.data, revision: 500 }
  delete old.seededBands
  await go('icon.svg'); await put(old); await restart('bands')
  const upgraded = await stored()
  const keys = ['settings', 'calibrations', 'exercises', 'history', 'decisions', 'measurements']
  const upgrade = {
    before: old.bands.length, total: upgraded.bands.length, added: upgraded.bands.filter((b) => b.id.startsWith('pb-')).length,
    unchanged: keys.every((k) => JSON.stringify(upgraded[k]) === JSON.stringify(old[k])) && JSON.stringify(upgraded.bands.filter((b) => !b.id.startsWith('pb-'))) === JSON.stringify(old.bands),
  }
  await shot('catalog-upgraded')
  await restart('bands'); upgrade.again = (await stored()).bands.length
  await importFile(Buffer.from(JSON.stringify({ ...backup, data: old }))); upgrade.imported = (await stored()).bands.length
  results.upgrade = upgrade

  // ── офлайн (новий профіль) ──
  await go('icon.svg')
  await page.evaluate(() => new Promise((ok) => { localStorage.clear(); const q = indexedDB.deleteDatabase('sport'); q.onsuccess = q.onerror = q.onblocked = () => ok() }))
  await restart('')
  await page.evaluate(() => navigator.serviceWorker.ready); await restart('')
  await page.context().setOffline(true)
  await restart('bands')
  const offline = { rows: await page.locator('.item.static').count() }
  await go('bands/pb-22-black'); await page.getByLabel('Назва', { exact: true }).fill('Офлайн'); await tap('Зберегти'); await page.waitForTimeout(500)
  offline.saved = (await stored()).bands[1].name
  await restart('bands')
  offline.afterReload = (await rows())[2]
  await shot('catalog-offline')
  await page.context().setOffline(false)
  results.offline = offline

  // ── усі вимкнено ──
  const d = await stored()
  await go('icon.svg'); await put({ ...d, bands: d.bands.map((b) => ({ ...b, status: 'unavailable' })) })
  await restart('')
  const none = { home: await btn('Налаштування обладнання').count(), add: await addButtons() }
  await shot('home-no-bands')
  await go('calibrate'); none.calibration = await page.getByText('Налаштування обладнання').count(); none.add += await addButtons()
  results.none = none

  results.layout = layout
  results.errors = errors
  return results
}
