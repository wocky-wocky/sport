// `node tests/examples.mjs` — приклади алгоритму викликом справжнього двигуна → docs/adaptive/progression-examples.md
import fs from 'node:fs'
const { calibrate, session, withBands, record } = await import('./fixtures.ts')
const { applyCalibration } = await import('../src/engine/calibration.ts')
const { buildPlan } = await import('../src/engine/planner.ts')
const { increaseOne } = await import('../src/engine/progression.ts')
const { reassess } = await import('../src/workout/finalize.ts')
const { resumeAfterPain } = await import('../src/app/ops.ts')
const out = []
const p = (s = '') => out.push(s)
const row = (d) => d.exercises['band-row']
const t = (a) => a.join(' / ')
const why = (list) => list.map((x) => `\`${x.code}\` — ${x.text}`).join('<br>') || '—'
const L = (b) => ({ variantId: 'band', bandId: b, setupId: 'feet' })
const seasoned = (value = 18, opts) => {
  const d = calibrate(withBands(), 'band-row', value, '2026-02-01', opts)
  return { ...d, exercises: { 'band-row': { ...row(d), successes: 5, lastPerformed: '2026-02-27', lastCalibrationDate: '2026-02-20' } } }
}
let n = 0
function step(d, s) {
  if (s.resume) {
    d = resumeAfterPain(d, 'band-row', new Date(`${s.date}T09:00:00`))
    p(`| ${s.date} | *людина підтвердила, що біль минув* | — | — | ${row(d).load.bandId}: ${t(row(d).targets)}; тимчасово ×${row(d).rampFactor} | ${why(d.decisions.slice(-1))} |`)
    return d
  }
  const item = buildPlan(d, 'upper', s.mode ?? 'full', s.date).items.find((x) => x.exerciseId === 'band-row')
  if (!item) { p(`| ${s.date} | **не планується** | — | — | ${row(d).load.bandId}: ${t(row(d).targets)} | вправа на паузі |`); return d }
  const id = `ex-${++n}`
  d = session(d, 'upper', s.date, (target, w) => (s.value ?? ((x) => x ?? 12))(target, w), { id, mode: s.mode })
  if (s.feedback || s.wellbeing) d = reassess(d, id, s.feedback ? { 'band-row': s.feedback } : {}, s.wellbeing ?? null)
  const sets = d.history.at(-1).sets.filter((x) => x.exerciseId === 'band-row').map((x) => x.value)
  const st = row(d)
  const plan = item.kind === 'test' ? `**тест ${item.testType}** (${item.load.bandId})` : `${item.load.bandId}: ${t(item.targets)}${item.adjust < 1 ? ` (тимчасово ×${item.adjust})` : ''}`
  const next = `${st.load.bandId}: ${t(st.targets)}${st.rampFactor ? `; далі ×${st.rampFactor}` : ''}${st.restBonusSec ? `; відпочинок +${st.restBonusSec} с` : ''}${st.pendingTest ? `; далі тест ${st.pendingTest.reason} (${st.pendingTest.load.bandId})` : ''}${st.heavierBlockedUntil ? `; важче не раніше ${st.heavierBlockedUntil}` : ''}${st.painHold ? '; ПАУЗА' : ''}`
  p(`| ${s.date}${s.mode === 'short' ? ' (скорочене)' : ''} | ${plan} | ${t(sets) || '—'} | ${s.note ?? '—'} | ${next} | ${why(d.decisions.filter((x) => x.workoutId === id && x.exerciseId === 'band-row'))} |`)
  return d
}
function series(title, d, steps) {
  p(''); p(`## ${title}`); p('| Дата | План | Виконано | Додатково | Стан після | Рішення |'); p('|---|---|---|---|---|---|')
  return steps.reduce(step, d)
}
const D = ['2026-03-02', '2026-03-05', '2026-03-09', '2026-03-12', '2026-03-16', '2026-03-19', '2026-03-23', '2026-03-26']
const test = (v) => (x, w) => (w.plan.items[w.itemIndex].kind === 'test' ? v : x)

p('# Алгоритм: приклади (UX.3)'); p('')
p('Згенеровано `node tests/examples.mjs` з коду гілки. Усі значення тестові. Тяга резинки: 3 підходи, діапазон 10–15, резинки b1 < b2 < b3.')
p(''); p('## 1. Порядок додавання повторень')
let seq = [12, 11, 10]; const seen = [t(seq)]
for (let i = 0; i < 6; i++) { seq = increaseOne(seq, 3, 1, 15); seen.push(t(seq)) }
p(seen.join(' → '))
p(''); p('## 2. Калібрування'); p('| Результат | Тип | Техніка / відпочинок | Цілі | Рішення |'); p('|---|---|---|---|---|')
for (const [v, testType, technique, rested, bandId] of [[18, 'max', 'good', true, 'b1'], [15, 'submax', 'good', true, 'b1'], [18, 'max', 'degraded', true, 'b1'], [30, 'max', 'good', true, 'b1'], [30, 'max', 'good', false, 'b1'], [7, 'max', 'good', true, 'b2']]) {
  const base = withBands()
  const r = record(base, 'band-row', v, '2026-02-01', { testType, technique, load: L(bandId) })
  const d = applyCalibration(base, { ...r, conditions: { ...r.conditions, rested } })
  p(`| ${v} (${bandId}) | ${testType} | ${technique} / ${rested ? 'відпочивший' : 'втомлений'} | ${t(row(d).targets)}${row(d).pendingTest ? `; тест ${row(d).pendingTest.reason} (${row(d).pendingTest.load.bandId})` : ''} | ${why(d.decisions)} |`)
}
series('3. Без відгуку: приріст після кожного другого успіху', seasoned(), D.slice(0, 6).map((date) => ({ date })))
series('4. «Нормально» чи «легко»: приріст одразу', seasoned(), D.slice(0, 4).map((date) => ({ date, feedback: { difficulty: 'ok' }, note: 'нормально' })))
series('5. Невиконання', seasoned(), D.slice(0, 2).map((date) => ({ date, value: (x) => x - 2 })))
const top = series('6. Верхня межа двічі → тест важчої', seasoned(), D.slice(0, 2).map((date) => ({ date, value: () => 15 })))
series('6a. Тест важчої пройдено', top, [{ date: D[2], value: test(16) }])
series('6b. Результат достатній, але техніка порушена → відмова', top, [{ date: D[2], value: test(16), feedback: { technique: 'degraded' }, note: 'техніка' }])
const rejected = series('6c. Тест провалено → пауза 14 днів', top, [{ date: D[2], value: test(8) }])
rejected.exercises['band-row'].lastCalibrationDate = '2026-03-22'
series('6d. Верхня межа під час паузи, далі — повторна пропозиція тесту', rejected, [D[3], D[4], '2026-03-24'].map((date) => ({ date, value: () => 15 })))
series('7. Скорочене тренування (постійні цілі не змінюються)', seasoned(), [{ date: D[0], mode: 'short' }, { date: D[1], mode: 'short', value: (x) => x - 3 }, { date: D[2], mode: 'short', value: (x) => x - 3 }])
{
  const { createWorkout, reduce, setKey } = await import('../src/workout/machine.ts')
  const { finalizeWorkout } = await import('../src/workout/finalize.ts')
  const d0 = seasoned()
  let w = createWorkout('partial', buildPlan(d0, 'upper', 'full', D[0]), 10, Date.parse(`${D[0]}T12:00:00`))
  let now = w.startedAt
  for (const e of [{ type: 'WARMUP_DONE' }, { type: 'READY' }]) w = reduce(w, e, ++now)
  w = reduce(w, { type: 'COMPLETE_SET', key: setKey(w), value: 12 }, ++now)
  w = reduce(w, { type: 'FINISH' }, ++now)
  const d = finalizeWorkout({ ...d0, active: w })
  p(''); p('## 8. Часткове тренування: 1 підхід із 3, далі завершено')
  p(`Цілі ${t(row(d0).targets)} → ${t(row(d).targets)}. ${why(d.decisions.filter((x) => x.workoutId === 'partial'))}`)
}
{
  const { createWorkout, reduce, setKey } = await import('../src/workout/machine.ts')
  const { finalizeWorkout } = await import('../src/workout/finalize.ts')
  // дві вправи в плані: перша виконана повністю, другу не почато
  const d0 = calibrate(seasoned(), 'band-curl', 18, '2026-02-01'); d0.exercises['band-row'] = { ...d0.exercises['band-row'], successStreak: 1 }
  let w = createWorkout('early', buildPlan(d0, 'upper', 'full', D[0]), 10, Date.parse(`${D[0]}T12:00:00`))
  let now = w.startedAt
  const send = (e) => { w = reduce(w, e, ++now) }
  send({ type: 'WARMUP_DONE' }); send({ type: 'READY' })
  for (const v of [12, 11, 10]) { if (w.phase === 'rest') send({ type: 'SKIP_REST', key: setKey(w) }); send({ type: 'COMPLETE_SET', key: setKey(w), value: v }) }
  send({ type: 'FINISH' })
  const d = finalizeWorkout({ ...d0, active: w })
  p(''); p('## 8a. Вправу виконано повністю, але тренування завершено достроково (до цього був 1 успіх)')
  p(`Цілі ${t(row(d0).targets)} → ${t(row(d).targets)}, лічильник успіхів ${row(d0).successStreak} → ${row(d).successStreak}. ${why(d.decisions.filter((x) => x.workoutId === 'early' && x.exerciseId === 'band-row'))}`)
}
series('9. Перерва 19 днів: тимчасово легше, постійні цілі ті самі', seasoned(), [{ date: '2026-03-18' }, { date: '2026-03-21' }])
series('10. Перерва понад 28 днів', seasoned(), [{ date: '2026-04-10' }, { date: '2026-04-13' }, { date: '2026-04-16', value: test(18) }])
series('11. Біль: пауза, ручне повернення (це не медичне підтвердження)', seasoned(), [{ date: D[0], feedback: { pain: true }, note: 'біль' }, { date: D[2] }, { date: D[3], resume: true }, { date: D[3] }, { date: D[4] }])
series('12. Складне калібрування → тест легшої', calibrate(withBands(), 'band-row', 7, '2026-03-01', { load: L('b2') }), [{ date: '2026-03-03', value: test(16) }])
const grown = () => { const d = seasoned(); d.exercises['band-row'] = { ...d.exercises['band-row'], targets: [15, 15, 14], lastPerformed: '2026-03-28' }; return d }
series('13. Контрольний тест після прогресу (цілі 15/15/14, попередній максимум 18): 19', grown(), [{ date: '2026-03-30', value: test(19) }])
series('13a. Незначний спад (17 після 18): навантаження збережено', grown(), [{ date: '2026-03-30', value: test(17) }])
series('13b. Значний спад (14): тимчасово легше, постійні цілі лишаються', grown(), [{ date: '2026-03-30', value: test(14) }, { date: '2026-04-02' }])
series('13c. Контрольний тест у непридатних умовах', grown(), [{ date: '2026-03-30', value: test(30), wellbeing: 'tired', note: 'втома' }])
const noBase = seasoned(15, { testType: 'submax' })
noBase.exercises['band-row'] = { ...noBase.exercises['band-row'], lastPerformed: '2026-03-22' }
series('13d. Немає зіставного попереднього тесту (старт був «із запасом»)', noBase, [{ date: '2026-03-25', value: test(16) }])
{
  const d = grown()
  for (const [v, label] of [[16, '16'], [30, '30']]) {
    const r = record(d, 'band-row', v, '2026-05-01', { testType: 'return', load: d.exercises['band-row'].load })
    const after = applyCalibration(d, r)
    p(''); p(`## 14. Контроль після довгої перерви: ${label}`)
    p(`Цілі ${t(row(d).targets)} → ${t(row(after).targets)}. ${why(after.decisions.slice(-1))}`)
  }
  const redo = applyCalibration(d, record(d, 'band-row', 19, '2026-05-01', { testType: 'max', load: d.exercises['band-row'].load }))
  p(''); p('## 15. Свідоме перекалібрування тим самим навантаженням: 19 (обрано «Перерахувати»)')
  p(`Цілі ${t(row(d).targets)} → ${t(row(redo).targets)}. ${why(redo.decisions.slice(-1))}`)
}
fs.writeFileSync(new URL('../docs/adaptive/progression-examples.md', import.meta.url), out.join('\n') + '\n')
console.log('ok', out.length)
