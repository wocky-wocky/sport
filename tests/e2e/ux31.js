// UX.3.1: справжнє декодування фото та атомарність імпорту в справжній IndexedDB.
async (page, env) => {
  const { base, profiles } = env
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name })
  const go = async (r, wait = 500) => { await page.goto(`${base}/#/${r}`); await page.waitForTimeout(wait) }
  const choose = async (text) => {
    await go('settings')
    await page.locator('input[accept="application/json,.json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text) })
    await page.waitForTimeout(600)
  }
  const load = async (text) => { await choose(text); await btn('Так, замінити').click(); await page.getByText('Дані відновлено').waitFor() }
  /** Вміст обох сховищ і кількість фото. */
  const snapshot = () => page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('sport')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const t = open.result.transaction(['main', 'stash', 'blobs'])
      const a = t.objectStore('main').get('data'), b = t.objectStore('stash').get('before-replace'), c = t.objectStore('blobs').count()
      t.oncomplete = () => { open.result.close(); resolve({ main: JSON.stringify(a.result), copy: JSON.stringify(b.result), blobs: c.result }) }
    }
  }))
  await page.setViewportSize({ width: 390, height: 844 })
  await go('')
  await load(profiles.calibrated)

  // фото: підроблене з правильними маркерами, потім справжні
  const real = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 8; c.height = 8
    c.getContext('2d').fillRect(0, 0, 4, 4)
    return { jpeg: c.toDataURL('image/jpeg').split(',')[1], png: c.toDataURL('image/png').split(',')[1] }
  })
  const withPhotos = (list) => {
    const b = JSON.parse(profiles.calibrated)
    b.data.photos = list.map((p) => ({ id: p.id, date: '2026-11-01', view: 'front' }))
    b.photos = list
    return JSON.stringify(b)
  }
  const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('this is not a picture at all'), Buffer.from([0xff, 0xd9])]).toString('base64')
  const before = await snapshot()
  await choose(withPhotos([{ id: 'ok', type: 'image/jpeg', base64: real.jpeg }, { id: 'fake', type: 'image/jpeg', base64: fake }]))
  const fakeRejected = await page.getByText('Пошкоджені фотографії в копії.').count()
  const confirm = await btn('Так, замінити').count()
  const afterFake = await snapshot()
  await load(withPhotos([{ id: 'j', type: 'image/jpeg', base64: real.jpeg }, { id: 'p', type: 'image/png', base64: real.png }]))
  const afterGood = await snapshot()
  const photos = { fakeRejected, confirm, blobsBefore: before.blobs, blobsAfterFake: afterFake.blobs, blobsAfterGood: afterGood.blobs, goodImported: afterGood.main !== before.main }

  // атомарність: збій запису в одному зі сховищ
  const atomic = {}
  for (const store of ['stash', 'data']) {
    await choose(profiles.history)
    const old = await snapshot()
    await page.evaluate((store) => {
      const put = IDBObjectStore.prototype.put
      window.__restorePut = () => { IDBObjectStore.prototype.put = put }
      IDBObjectStore.prototype.put = function (value, key) {
        if ((store === 'stash' && this.name === 'stash') || (store === 'data' && key === 'data')) throw new DOMException('full', 'QuotaExceededError')
        return put.call(this, value, key)
      }
    }, store)
    await btn('Так, замінити').click()
    await page.getByText(/Імпорт не вдався/).waitFor({ timeout: 8000 })
    const failed = await page.getByText(/Імпорт не вдався/).count()
    const now = await snapshot()
    await page.evaluate(() => window.__restorePut())
    atomic[store] = { failed, unchanged: now.main === old.main && now.copy === old.copy && now.blobs === old.blobs }
  }
  await load(profiles.history)
  await btn('Відновити цю копію').click(); await btn('Так, відновити').click()
  await page.getByText('Повернуто дані').waitFor()
  atomic.recovered = true
  return { photos, atomic, errors }
}
