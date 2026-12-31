/** Тестова збірка MHR: початкове навантаження калібрування показує демонстрацію без демо-профілю; звичайна збірка не змінюється. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { getExercise } from '../src/domain/catalog.ts'
import { MEDIA } from '../src/media/manifest.ts'
import { resolveMedia, withDemoMedia } from '../src/media/adapter.ts'
import { suggestLoad } from '../src/domain/load.ts'
import { withBands } from './fixtures.ts'
import { isLoadAllowed } from '../src/domain/availability.ts'

test('MHR-збірка: для кожної з 10 вправ початкове навантаження має ролик; у звичайній — так само', () => {
  const data = withBands()
  const ids = [...new Set(MEDIA.map((m) => m.exerciseId))]
  assert.equal(ids.length, 10)
  for (const id of ids) {
    const ex = getExercise(id), base = suggestLoad(ex, data.bands)
    const load = withDemoMedia(ex, base, data.bands[0].id, true)!
    assert.ok(load, id)
    // одноручний жим дозволений лише зі збіркою VITE_MHR_TEST (PREVIEW); у Node прапорця немає — лишається запропоноване
    if (id === 'band-press' && !isLoadAllowed(ex, { variantId: 'band', bandId: null, setupId: 'under-one-foot-single-arm' })) { assert.equal(load, base); continue }
    const m = resolveMedia(id, load, '/', MEDIA, { candidates: true, side: 'left', legacy3d: false })
    assert.ok(m.kind === 'video' || m.kind === 'image', `${id} ${load.setupId}`)
    assert.deepEqual(withDemoMedia(ex, base, data.bands[0].id, false), load, 'звичайна збірка пропонує той самий спосіб')
    if (base?.bandId && getExercise(id).variants.find((v) => v.id === load.variantId)?.usesBand) assert.equal(load.bandId, base.bandId)
  }
})

test('MHR-збірка: у звичайній збірці кандидати не показуються', () => {
  const off = MEDIA.map((m) => ({ ...m, approved: false }))
  const ex = getExercise('band-curl'), l = { variantId: 'band', bandId: 'x', setupId: 'under-feet' }
  assert.equal(resolveMedia('band-curl', l, '/', off, { candidates: false, legacy3d: false }).kind, 'placeholder')
  assert.equal(resolveMedia('band-curl', l, '/', off, { candidates: true, legacy3d: false }).kind, 'video')
  assert.ok(isLoadAllowed(ex, l))
})
