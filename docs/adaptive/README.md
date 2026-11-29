# Adaptive training + UX — матеріали для затвердження

- Worktree: `/home/wocky/projects/sport-adaptive-ux`
- Гілка: `adaptive-training-ux` (локальна; без merge, push, деплою)
- Запуск: `cd ~/projects/sport-adaptive-ux && npm run dev` → `http://sport:3220` (або `http://100.102.161.121:3220`)
- Перевірка офлайн/PWA: `npm run build && npm run preview` → `http://localhost:3221`
- Тести: `npm test`
- Змінені файли: `git diff --stat $(git rev-list --max-parents=0 HEAD) HEAD`, список — `changed-files.txt`

Документи: [architecture](architecture.md) · [training-algorithm](training-algorithm.md) · [data-schema](data-schema.md) · [qa-report](qa-report.md) · [known-limitations](known-limitations.md) (що працює / частково / iOS, Android / рішення / ризики) · [integration-plan](integration-plan.md) · [screenshots](screenshots/)
