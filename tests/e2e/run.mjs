/**
 * Наскрізні перевірки в headless Chromium проти production-збірки.
 *
 *   npm run build -- --outDir /tmp/sport-dist --emptyOutDir
 *   npx vite preview --outDir /tmp/sport-dist --port 3221 --strictPort
 *   PW=<тека пакета playwright-core> EXE=<chrome-headless-shell> DIST=/tmp/sport-dist OUT=/tmp/sport-e2e node tests/e2e/run.mjs
 *
 * Сценарій ux4 (незатверджені способи) потребує ще збірки з прапорцем і її адреси в PREVIEW_BASE:
 *   VITE_PREVIEW_UNAPPROVED=1 npm run build -- --outDir /tmp/sport-dist-preview --emptyOutDir
 *   npx vite preview --outDir /tmp/sport-dist-preview --port 3222 --strictPort
 *   PREVIEW_BASE=http://localhost:3222 …
 *
 * Playwright не є залежністю проєкту, тому шляхи передаються змінними.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { makeProfiles } from './profiles.ts'

const { PW, EXE, DIST, OUT = '/tmp/sport-e2e', BASE = 'http://localhost:3221', PREVIEW_BASE, ONLY } = process.env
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
    'офлайн: вправа, відео, шрифт, старт': (r) => r.offline.video === 1 && r.offline.font && r.offline.workoutStarts,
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
    'чужа анімація не показується': (r) => r.media.pressPlaceholder === 1,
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

expect.ux4 = {
  'підготовка: перша рука, ролик саме лівої руки': (r) => { const p = r.flow.prep; return p.first === 1 && /press_single-left/.test(p.video) && p.placeholder === 0 },
  'перша сторона: план заповнено, підписано руку': (r) => /Ліва рука 1 з 2/.test(r.flow.first.side) && Number(r.flow.first.value) > 0 && /press_single-left/.test(r.flow.first.video),
  'подвійний тап: лише перехід, другу сторону не зараховано': (r) => r.flow.swap.screen === 1 && r.flow.swap.sets.startsWith('0/') && r.flow.swap.countdown === 1,
  'друга сторона стартує сама': (r) => r.flow.second.auto && /Права рука 2 з 2/.test(r.flow.second.side),
  'повний відпочинок після обох сторін': (r) => r.flow.rest.sets.startsWith('1/') && /^(2:0[01]|1:5\d)$/.test(r.flow.rest.timer) && r.flow.rest.perHand >= 1,
  'друга сторона не більше за слабшу першу': (r) => r.capped.prefill === r.capped.target - 1 && r.capped.hint === 1,
  'пропуск сторони, перезавантаження між сторонами, перехід далі': (r) => r.skip.label === 1 && r.skip.restored === 1 && r.skip.transition === 1,
  'двостороння вправа без елементів сторін': (r) => r.skip.bilateral.sidebar === 0 && r.skip.bilateral.skipSide === 0,
  'підсумок: незарахований підхід не рахується, сторони збережені': (r) => /2\/\d+/.test(r.summary.stats) && r.summary.both >= 1 && r.summary.missing >= 1 && r.summary.sides.length === 3 && r.summary.sides[2].left === null && r.summary.reason >= 1,
  'історія, сторінка вправи, прогрес показують сторони': (r) => r.history.detail >= 1 && r.detail.perHand >= 1 && r.detail.tests >= 1 && r.detail.technique >= 1 && r.progress.cards >= 1,
  'калібрування: техніка способу, обидва поля порожні й обов’язкові': (r) => { const c = r.calibration; return c.technique === 1 && c.empty[0] === '' && c.empty[1] === '' && c.empty[2] && c.oneOnly[0] && c.oneOnly[1] === 'Введи обидві руки' },
  'калібрування: чернетка, слабша рука, різниця як інформація': (r) => { const c = r.calibration; return c.draft.join() === '14,9' && c.result.weaker === 1 && c.result.gap === 1 && c.result.perHand === 1 },
  'калібрування: збережено обидві сторони, старе лишається окремим': (r) => { const s = r.calibration.saved; return s.value === 9 && s.sides.left === 14 && s.sides.right === 9 && s.setup === 'under-one-foot-single-arm' && s.old === 2 },
  'тест: порожньо, без пропуску сторони, чекає підтвердження': (r) => r.test.empty === '' && r.test.skipSide === 0 && r.test.waits.join() === '1,1',
  'біль між сторонами: пауза, тест не зараховано, сторона збережена': (r) => { const p = r.test.pain; return p.hold && p.calibrations === 1 && p.sets.length === 1 && p.sets[0].left === 15 && p.sets[0].right === null },
  '320/390/430/1440: кнопки на екрані, активний підхід вміщається': (r) => r.layout.length === 16 && r.layout.every((x) => !x.bad),
  'звичайна збірка: одноручний доступний, історія лишається': (r) => r.gate.startButton >= 0 && r.gate.chip === 1 && r.gate.other === 1 && r.gate.hidden === 0 && r.gate.history >= 1,
  'звичайна збірка: інструкція замість заглушки на підготовці й підході': (r) => { const g = r.gate.guide; return g.preparation === 1 && g.focusable && g.active === 1 && g.placeholder === 0 && g.steps === 4 && g.sides === 0 && g.small.height >= 100 },
  'без помилок сторінки': (r) => r.errors.length === 0,
}

expect.ux41 = {
  'чистий запуск: чотири резинки з діапазоном і шириною, додавання не вимагається': (r) => { const f = r.first; return f.home.calibrate === 1 && f.home.add === 0 && f.rows.join('|') === 'Червона|7–16 кг · 13 мм|Чорна|11–30 кг · 22 мм|Фіолетова|16–45 кг · 32 мм|Зелена|25–65 кг · 45 мм' },
  'кнопка «Додати резинку» лише в налаштуваннях обладнання': (r) => r.first.addInEquipment === 1 && r.first.addInCalibration === 0 && r.first.home.add === 0 && r.first.viaSettings === 1,
  'калібрування: пропонується рекомендована для вправи, є ручна заміна, діапазони видно': (r) => r.calibration.preselected === 'Зелена' && r.calibration.specs === 4 && r.calibration.saved.every((b) => b === 'pb-22-black'),
  'тренування: резинка, колір і заявлений опір на підготовці та підході': (r) => { const w = r.workout; return [w.preparation, w.active].every((s) => /Чорна/.test(s.text) && /Заявлений опір 11–30 кг/.test(s.text) && s.color === 'rgb(17, 17, 17)') },
  'редагування, вимкнення й видалення переживають перезапуск': (r) => r.edit.after.join() === 'pb-13-red:Червона моя:available,pb-22-black:Чорна:available,pb-45-green:Зелена:unavailable',
  'експорт та імпорт переносять каталог без дублікатів': (r) => r.transfer.same && r.transfer.twice === 3,
  'оновлення даних UX.4 у браузері: резинки додано, решта без змін': (r) => r.upgrade.added === 4 && r.upgrade.unchanged && r.upgrade.again === r.upgrade.total && r.upgrade.total === r.upgrade.before + 4,
  'імпорт копії UX.4 додає стандартні резинки': (r) => r.upgrade.imported === r.upgrade.total,
  'офлайн: перезапуск і редагування працюють': (r) => r.offline.rows === 4 && r.offline.saved === 'Офлайн' && r.offline.afterReload === 'Офлайн',
  'усі резинки вимкнено: шлях веде в налаштування обладнання': (r) => r.none.home === 1 && r.none.calibration >= 1 && r.none.add === 0,
  '320/390/430: без горизонтального прокручування, тренування вміщається': (r) => r.layout.length >= 15 && r.layout.every((x) => !x.bad),
  'без помилок сторінки': (r) => r.errors.length === 0,
}

expect.ux8 = {
  'вихід хрестиком з введеним числом питає про збереження': (r) => r.asked === 1,
  '«Зберегти й вийти» справді зберігає; переживає перезавантаження': (r) => /\n25 · /.test(r.saved) && r.saved === r.reloaded,
  'максимум і ціль підписані у списку вправ': (r) => /тест 25/.test(r.list) && /ціль \d+/.test(r.list),
  'резинку названо в списку й на першому екрані; стара порожня чернетка її не підміняє': (r) => /Зелена/.test(r.bandInList) && /Візьми цю резинку/i.test(r.take) && /Зелена/.test(r.take),
  'жим: відео для обох рук і червона; двома руками — чорна': (r) => /Червона/.test(r.press.take) && r.press.video === 1 && r.press.sides === 2 && /Чорна/.test(r.press.two),
  'закрито без збереження: список нагадує про введене число': (r) => /введено 18, але не збережено/.test(r.draft),
  'без помилок сторінки': (r) => r.errors.length === 0,
}

const profiles = await makeProfiles()
const browser = await chromium.launch({ executablePath: EXE, args: ["--disable-audio-output"] })
let failed = 0, total = 0
for (const name of Object.keys(expect).filter((n) => !ONLY || ONLY.split(',').includes(n))) {
  if (name === 'ux4' && !PREVIEW_BASE) { console.log('\n## ux4\nFAIL  потрібна збірка попереднього перегляду: задай PREVIEW_BASE'); total++; failed++; continue }
  const source = fs.readFileSync(path.join(import.meta.dirname, `${name}.js`), 'utf8').replaceAll('__OUT__', OUT).replaceAll('__REPO__', repo).replaceAll('http://localhost:3221', BASE)
  const scenario = (0, eval)(source.slice(source.indexOf('async (page')))
  const context = await browser.newContext({ acceptDownloads: true, locale: 'uk-UA' })
  const page = await context.newPage()
  console.log(`\n## ${name}`)
  try {
    const result = await scenario(page, { base: BASE, previewBase: PREVIEW_BASE, out: OUT, profiles, clock })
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
