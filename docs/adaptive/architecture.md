# Архітектура

Стек не змінився: React 19, TypeScript, Vite 8, HashRouter, PWA (vite-plugin-pwa), GitHub Pages.
Backend, акаунтів і зовнішніх сервісів немає. Нова залежність одна: `@fontsource/montserrat` (шрифт офлайн замість Google Fonts).

## Шари

```
pages/ ui/ App.tsx          React: лише показ і виклики
        │
app/    store.ts            репозиторій ↔ React
        workoutController   події → reducer → збереження → сигнали → завершення; цикл таймера
        ops.ts              чисті зміни даних (резинки, заміри, нагадування)
        │
workout/ machine.ts         state machine активного тренування (чистий reducer)
         cues.ts            які сигнали дати при зміні стану
         finalize.ts        підсумок → історія, калібрування з тестів, прогресія
engine/  calibration.ts     результат тесту → робочі цілі
         progression.ts     подвійна прогресія, зниження, біль, техніка
         planner.ts         план тренування: адаптація, перерви, тести, скорочений режим
         schedule.ts        графік і перенесення
         stats.ts reasons.ts
domain/  types, config (усі пороги), catalog (10 вправ), load, dates
storage/ backend (IndexedDB / localStorage / пам'ять), repo, schema, validate, migrate, backup
services/ audio (Web Audio), wakeLock, uid
media/   adapter.ts + ExerciseMedia.tsx
viewer3d/ наявні тимчасові 3D-демонстрації (рух і фізику не змінено)
```

`domain`, `engine`, `workout`, `storage`, `app/ops.ts` не залежать від React і DOM (крім `backend.ts` з IndexedDB) і тестуються в Node.

## Стан тренування

`idle` = `data.active === null`. Фази: `warmup → preparation → activeSet → (setConfirmation) → rest | transition → … → completed`, плюс `paused`, `interrupted`.

- Час: у стані лежать позначки (`deadline`, `phaseAt`, `pausedAt`), залишок = `deadline − now`. `setInterval` (250 мс) лише будить перерахунок.
- «Свіжий» тік = вкладка видима й минуло ≤ 2.5 с. Після фону стан оновлюється без сигналів; підхід на час не зараховується без підтвердження; відлік підготовки не запускає вправу.
- Кожна дія з підходом несе ключ `тренування:вправа:підхід` — повтор ігнорується. Додатково кнопки нового екрана 450 мс не приймають тапів.
- Паузи, переривання та розриви понад 30 хв не входять у тривалість.
- Стрибок системного годинника під час безперервної роботи компенсується; переведення назад обмежує залишок тривалістю таймера.
- Пішов з екрана тренування (або перезапустив застосунок деінде) → `interrupted`.
- `completed` одразу фіналізується; фіналізація ідемпотентна за id тренування.

## Media adapter

`media/adapter.ts` вирішує: MP4 з `VIDEOS` → наявна 3D-демонстрація → нейтральний placeholder. Для варіантів, де загальна демонстрація показала б інший рух, — placeholder. Фінальні MHR-ролики: покласти у `public/media/`, додати рядок у `VIDEOS` і розширення `mp4` у `workbox.globPatterns` (`vite.config.ts`) з лімітом розміру.

Карта м'язів (`ui/components/MuscleMap.tsx`) приймає тільки числа на м'яз, тож SVG можна замінити рендерами аватара без зміни статистики.
