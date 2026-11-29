/**
 * Наскрізні перевірки в headless Chromium проти production-збірки.
 *
 *   npm run build -- --outDir /tmp/sport-dist --emptyOutDir
 *   npx vite preview --outDir /tmp/sport-dist --port 3221 --strictPort
 *   PW=<тека пакета playwright-core> EXE=<chrome-headless-shell> DIST=/tmp/sport-dist OUT=/tmp/sport-e2e node tests/e2e/run.mjs
 *
 * Playwright не є залежністю проєкту, тому шляхи передаються змінними.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { makeProfiles } from './profiles.ts'

const { PW, EXE, DIST, OUT = '/tmp/sport-e2e', BASE = 'http://localhost:3221', ONLY } = process.env
if (!PW || !EXE || !DIST) { console.error('Потрібні змінні PW, EXE і DIST (див. коментар у run.mjs)'); process.exit(2) }
const repo = path.resolve(import.meta.dirname, '../..')
const { chromium } = await import(path.join(PW, 'index.mjs'))
for (const d of ['flow', 'extra', 'screens']) fs.mkdirSync(path.join(OUT, d), { recursive: true })
// крихітний ролик лише в тестовій збірці: перевірка часткових запитів офлайн
fs.mkdirSync(path.join(DIST, 'media'), { recursive: true })
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=1', '-pix_fmt', 'yuv420p', path.join(DIST, 'media/e2e-test.mp4')])

/** Віртуальний годинник тестового браузера: прискорення без зміни коду чи параметрів застосунку. */
const clock = () => {
  const realDate = Date.now.bind(Date), realPerf = performance.now.bind(performance)
  const t0 = realDate() - realPerf()
  let speed = 1, anchorReal = realPerf(), anchorVirtual = anchorReal
  const now = () => anchorVirtual + (realPerf() - anchorReal) * speed
  performance.now = now
  Date.now = () => Math.round(t0 + now())
  const interval = window.setInterval.bind(window)
  window.setInterval = (f, ms, ...a) => interval(f, ms === 250 ? 25 : ms, ...a)
  window.__setSpeed = (n) => { anchorVirtual = now(); anchorReal = realPerf(); speed = n }
}

const expect = {
  flow: {
    'старт без вікна паузи': (r) => r.sheetsAfterStart === 0,
    'подвійний тап: один підхід, відпочинок триває': (r) => r.afterDoubleTap.sets === '1/6' && r.afterDoubleTap.stillResting === 1,
    'перезавантаження: прогрес і таймер збережені': (r) => r.afterReload.sets === '1/6' && /^1:5\d$/.test(r.afterReload.timer),
    'продовження після виходу': (r) => r.sheetsAfterContinue === 0,
    'був екран переходу': (r) => r.transitionShot,
    '«Втома» перераховує рішення й назад; «Нормально» підвищує одразу': (r) => r.fatigueHold >= 1 && r.waitRestored >= 1 && r.increasedByRating >= 1,
    'без горизонтального переповнення': (r) => r.overflow.length === 0,
    'на 320×568 головна кнопка видима': (r) => r.primaryVisible,
    'біль ставить вправу на паузу': (r) => r.painHold === 1,
    'service worker активний': (r) => r.serviceWorker,
    'офлайн: вправа, 3D, шрифт, старт': (r) => r.offline.canvas === 1 && r.offline.font && r.offline.workoutStarts,
    'лише очікувані помилки консолі': (r) => r.errors.every((e) => e.includes('AudioContext')),
  },
  extra: {
    'міграція v1 зі збереженням старих даних': (r) => r.migrated.history === 1 && r.migrated.oldKept,
    'секундомір — довідка, поле порожнє': (r) => r.holdSeconds >= 3 && r.holdSeconds <= 6 && r.emptyAfterStopwatch === '',
    'контрольний тест на час: порожньо й не зберігається без введення': (r) => r.testInputEmpty && r.saveBlocked,
    'перенесення тесту': (r) => r.postponed.testButton === 0 && r.postponed.regular === 1,
    'контрольний тест стає базою й не змінює цілі': (r) => r.testResult === 1,
    'заміри та фото переживають перезавантаження': (r) => r.body.photos === 2 && r.body.chart >= 1,
    'без помилок сторінки': (r) => r.errors.length === 0,
  },
  ux2: {
    'натискання: старт 1': (r) => r.taps.start === 1 && r.taps.warmup === 0,
    'натискання: «Готовий» по одному на вправу (4)': (r) => r.taps.ready === 4 && r.taps.exercises === 4,
    'натискання: один тап на підхід на повторення (9), планка без тапів': (r) => r.taps.completeSet === 9 && r.taps.timedSaves === 0,
    'натискання: між підходами й на завершенні 0, вихід 1': (r) => r.taps.betweenSets === 0 && r.taps.finish === 0 && r.taps.exit === 1 && /12\/12/.test(r.taps.summaryStats),
    'окремі назви тестів': (r) => r.heavierName >= 1 && r.monthlyName >= 1,
    'тест на повторення: порожньо, заблоковано, довідка окремо': (r) => r.testEmpty.value === '' && r.testEmpty.disabled && r.testEmpty.reference === 1 && r.testEnabled,
    'біль: повернення лише після підтвердження': (r) => r.pain.blockedWithoutConfirm && r.pain.resumed && r.pain.eased >= 1,
    'калібрування: порожньо, чернетка, прогрес, «на сьогодні»': (r) => r.calibration.calEmpty === '' && r.calibration.restored === '14' && r.calibration.progress === 1 && r.calibration.finishLater === 1,
    'заміна гуми вимагає калібрування': (r) => r.bands.dialog === 1 && r.bands.needsCalibration >= 1,
    'статистика розділена': (r) => r.stats.control === 1 && r.stats.work === 1 && r.stats.changes === 1 && r.stats.hold === 1,
    'чужа анімація не показується': (r) => r.media.tricepsPlaceholder === 1,
    'розміри 320/390/430/1440: нічого не вилазить і активний підхід вміщається': (r) => !r.layout.some((x) => x.bad),
    'дві вкладки синхронні': (r) => r.twoTabs.first === r.twoTabs.second,
    'відео офлайн: частковий запит 206': (r) => r.rangeOffline.status === 206 && r.rangeOffline.bytes === 100 && r.offlineHome,
    'без помилок сторінки': (r) => r.errors.length === 0,
  },
}

expect.ux3 = {
  'прострочений тест: «Вже час» на сторінці вправи й головній': (r) => r.overdue.detail === 1 && r.overdue.home === 1,
  'контрольний тест не знижує цілі': (r) => r.control.purpose === 1 && r.control.message === 1 && r.control.before === r.control.after,
  'біль: калібрування закрите, на паузі й під час повернення': (r) => r.pain.blockedPaused === 1 && r.pain.noInput === 0 && r.pain.disclaimer === 1 && r.pain.blockedReturning === 1,
  'загальна оцінка не переписує окрему': (r) => r.rating.individualKept && r.rating.overallOn && r.rating.persisted,
  'копія перед імпортом: опис, підтвердження, відновлення': (r) => r.restore.card === 1 && /резинок \d+, калібрувань \d+/.test(r.restore.text) && r.restore.unchangedBeforeConfirm && r.restore.restored,
  'пошкоджене фото в імпорті відхиляється без змін': (r) => r.restore.corruptRejected === 1 && r.restore.noConfirm === 0,
  'без помилок сторінки': (r) => r.errors.length === 0,
}

expect.ux31 = {
  'справжній декодер відхиляє підроблене фото до запису': (r) => r.photos.fakeRejected === 1 && r.photos.confirm === 0 && r.photos.blobsAfterFake === r.photos.blobsBefore,
  'справжні JPEG і PNG імпортуються': (r) => r.photos.goodImported && r.photos.blobsAfterGood === r.photos.blobsBefore + 2,
  'IndexedDB: помилка запису копії скасовує все': (r) => r.atomic.stash.failed === 1 && r.atomic.stash.unchanged,
  'IndexedDB: помилка запису даних скасовує і копію': (r) => r.atomic.data.failed === 1 && r.atomic.data.unchanged,
  'після помилки імпорт і відновлення працюють': (r) => r.atomic.recovered,
  'без помилок сторінки': (r) => r.errors.length === 0,
}

const profiles = await makeProfiles()
const browser = await chromium.launch({ executablePath: EXE })
let failed = 0, total = 0
for (const name of Object.keys(expect).filter((n) => !ONLY || ONLY.split(',').includes(n))) {
  const source = fs.readFileSync(path.join(import.meta.dirname, `${name}.js`), 'utf8').replaceAll('__OUT__', OUT).replaceAll('__REPO__', repo).replaceAll('http://localhost:3221', BASE)
  const scenario = (0, eval)(source.slice(source.indexOf('async (page')))
  const context = await browser.newContext({ acceptDownloads: true, locale: 'uk-UA' })
  const page = await context.newPage()
  console.log(`\n## ${name}`)
  try {
    const result = await scenario(page, { base: BASE, out: OUT, profiles, clock })
    for (const [label, ok] of Object.entries(expect[name])) {
      let pass = false
      try { pass = !!ok(result) } catch { /* відсутнє поле — провал */ }
      total++; if (!pass) failed++
      console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}`)
    }
    console.log(JSON.stringify(result))
  } catch (e) {
    total++; failed++
    console.log(`FAIL  сценарій не завершився: ${e.message.split('\n').slice(0, 4).join(' | ')}`)
    await page.screenshot({ path: path.join(OUT, `fail-${name}.png`) }).catch(() => {})
  }
  await context.close()
}
await browser.close()
console.log(`\nПідсумок e2e: ${total - failed}/${total} PASS`)
process.exit(failed ? 1 : 0)
