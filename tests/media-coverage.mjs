// `node tests/media-coverage.mjs` — покриття всіх варіантів і способів демонстраціями → docs/adaptive/mhr-integration.md
import fs from 'node:fs'
const { EXERCISES } = await import('../src/domain/catalog.ts')
const { isSetupAllowed, isVariantAllowed } = await import('../src/domain/availability.ts')
const { MEDIA } = await import('../src/media/manifest.ts')
const { MODEL_3D } = await import('../src/media/adapter.ts')
const rows = []
let planned = 0, open = 0, none = 0
for (const ex of EXERCISES) {
  for (const v of ex.variants) {
    for (const s of v.usesBand ? ex.setups : [{ id: 'none', name: '—' }]) {
      const spec = MEDIA.find((m) => m.exerciseId === ex.id && m.variantId === v.id && m.setupIds.includes(s.id))
      const maybe = MEDIA.find((m) => m.exerciseId === ex.id && m.variantId === v.id && !m.setupIds.length)
      const legacy = MODEL_3D[`${ex.id}|${v.id}|${s.id}`]
      let f29
      if (spec) { planned++; f29 = `\`${spec.sourceId}\`${spec.kind === 'static' ? ' (статична)' : ''}` } else if (maybe) { open++; f29 = `\`${maybe.sourceId}\`? — підтвердити` } else { none++; f29 = '**не покрито**' }
      const allowed = isVariantAllowed(ex, v) && isSetupAllowed(ex, v.id, s.id)
      rows.push(`| ${ex.name} \`${ex.id}\` | ${v.name} \`${v.id}\` | ${s.name} \`${s.id}\` | ${f29} | ${allowed ? 'доступний' : 'прихований'} | ${legacy ? `3D \`${legacy}\`` : 'заглушка'} |`)
    }
  }
}
const text = `# Інтеграція MHR-анімацій (нічого не підключено)

Джерело звірки: специфікації F.2.9 (\`animation-pipeline/pilot/f29/config/exercises\`, лише читання). Таблиця генерується \`node tests/media-coverage.mjs\`.

## Покриття: ${rows.length} комбінацій «варіант + спосіб»
Покриється F.2.9 після затвердження: **${planned}**. Чекає підтвердження відповідності: **${open}**. Не покрито: **${none}**.

| Вправа · exerciseId | Варіант · variantId | Спосіб · setupId | media sourceId (F.2.9) | У програмі | Зараз показується |
|---|---|---|---|---|---|
${rows.join('\n')}

## Потрібні рішення перед підключенням
${MEDIA.filter((m) => m.note).map((m) => `- \`${m.sourceId}\`: ${m.note}.`).join('\n')}
- Типовий спосіб у застосунку для жиму — «під обома стопами», а F.2.9 знімає «під однією»; для присідання типовий варіант — з резинкою, а F.2.9 — без. Вирішити: донімати ролики чи змінити типові.
- Для узгодження з F.2.9 у каталог додано способи \`band-triceps/under-one-foot\` і \`band-calf-raise/feet-hands-down\`.
- Список м'язів у каталозі застосунку грубіший за F.2.9 і не звірявся анатомічно.

## Доступність у програмі
Список прихованого — \`HIDDEN_OPTIONS\` у \`src/domain/availability.ts\` (\`{ exerciseId, variantId?, setupId? }\`). **Зараз порожній**: остаточний перелік затверджується після F.2.9. Приховане не пропонується в калібруванні, планах і тестах; вправа з прихованим поточним варіантом чекає калібрування доступного; історія й назви лишаються.

## Кроки
1. Затвердити етап анімацій; отримати фінальні файли.
2. \`public/media/<sourceId>-v1.mp4\` (H.264, yuv420p, без звуку, перший = останній кадр, ≤6 с, ≤15 МБ), \`<sourceId>-v1.webp\` (перший кадр), \`<sourceId>-v1-alt.webp\` (другий ракурс). Для планки — лише зображення. Нова версія файлу = нова назва (кеш не оновлює той самий URL).
3. У \`src/media/manifest.ts\`: шляхи, перевірені \`setupIds\`, \`approved: true\`. Оновити тест «нічого не затверджено».
4. Постери потрапляють у precache; MP4 — у кеш \`sport-media\` (прогрівається при запуску, часткові запити офлайн перевірені на тестовому файлі).
5. Перевірити на iPhone: autoplay, цикл, офлайн, відсутність обрізання у вікні 31–55% висоти екрана (\`object-fit: contain\`).
6. Після повного покриття — прибрати \`viewer3d/\` і three.js.
`
fs.writeFileSync(new URL('../docs/adaptive/mhr-integration.md', import.meta.url), text)
console.log({ combos: rows.length, planned, open, none })
