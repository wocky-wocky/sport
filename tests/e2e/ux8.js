/** Введений максимум не губиться: вихід хрестиком, закриття вкладки, перезавантаження, підписи у списку вправ. */
async (page, { base }) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)))
  await page.setViewportSize({ width: 390, height: 844 })
  const go = async (r) => { await page.goto(base + '/#/' + r); await page.waitForTimeout(700) }
  const tap = async (name) => { await page.waitForTimeout(500); await page.getByRole('button', { name, exact: true }).click(); await page.waitForTimeout(300) }
  const row = (name) => page.locator('.item').filter({ hasText: name }).first().innerText()
  const enter = async (id, n) => { await go('calibrate/' + id); await tap('Далі'); await tap('Далі'); await page.locator('.step-val input').first().fill(String(n)); await page.waitForTimeout(300) }
  await enter('pushup', 25)
  await tap('Закрити калібрування')
  const asked = await page.getByRole('alertdialog').count()
  await tap('Зберегти й вийти')
  const saved = await row('Віджимання')
  await page.reload(); await page.waitForTimeout(900)
  const reloaded = await row('Віджимання')
  await go('exercises'); const list = (await row('Віджимання')).replace(/\s+/g, ' ')
  await go('calibrate'); const bandInList = await row('Тяга резинки сидячи')
  await page.evaluate(() => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); localStorage.setItem('sport.calibration-draft.band-row', JSON.stringify({ day: `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`, step: 'load', load: { variantId: 'band', bandId: 'pb-13-red', setupId: 'feet-wrap' }, testType: 'submax', value: null, rom: true, tempo: true, rested: true, notes: '' })) })
  await go('calibrate/band-row'); const take = await page.locator('.take').innerText()
  await go('calibrate/band-press'); const press = { take: await page.locator('.take').innerText(), video: await page.locator('.media video').count(), sides: await page.locator('.media-sides button').count() }
  await tap('Далі'); await tap('Під обома стопами'); press.two = await page.locator('.item.selected').innerText()
  await enter('band-curl', 18); await page.reload(); await page.waitForTimeout(700)
  await go('calibrate'); const draft = await row('Згинання рук на біцепс')
  return { press, bandInList, take, asked, saved, reloaded, list, draft, errors }
}
