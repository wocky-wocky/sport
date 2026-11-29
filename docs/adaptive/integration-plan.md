# План інтеграції (нічого з цього не виконано)

## Стан
- Worktree: `/home/wocky/projects/sport-adaptive-ux`, гілка `adaptive-training-ux`.
- Перший коміт гілки — знімок незакоміченого веб-застосунку з `~/projects/sport` на 29.11.2026 (файли збігаються байт у байт). Далі — зміни.
- Контрольні точки: тег `adaptive-ux-v1` (до UX.2). Перевірка на телефоні — `phone-testing.md`; анімації — `mhr-integration.md`.
- `main` не має комітів; усе в основній папці untracked. Тому звичайний `git merge` там відмовиться перезаписувати untracked-файли.

## Кроки після затвердження
1. Дочекатися, поки сесія F.2.8 закінчить, і домовитись, хто комітить `main`.
2. Перевірити, чи не змінився веб-застосунок в основній папці після знімка:
   ```
   cd ~/projects/sport-adaptive-ux
   base=$(git rev-list --max-parents=0 adaptive-training-ux)
   for f in $(git ls-tree -r --name-only $base); do git show $base:$f | cmp -s - ~/projects/sport/$f || echo "змінено: $f"; done
   ```
3. Варіант А (рекомендую, поки `main` порожній): `main` будується від цієї гілки; `animation-pipeline/` додається окремим комітом пізніше (перевірити великі файли й `.gitignore` — зараз там кілька ГБ). Основну папку переключати лише після резервної копії веб-файлів, бо вони там untracked.
4. Варіант Б (якщо `main` вже отримав коміти): `git diff $base adaptive-training-ux | git apply --3way` у `main`, конфлікти вручну.
5. `npm ci && npm test && npm run build`.
6. CI: у `.github/workflows/deploy.yml` додати `npm test` і підняти `node-version` до 24 (тести запускають `.ts` напряму).
7. Деплой — лише з окремим дозволом (push у `main` запускає Pages). Після деплою: перевірка на iPhone — встановлення, офлайн, звук, wake lock, міграція (той самий origin), експорт.
8. Фінальні MHR-ролики — лише через `src/media/manifest.ts`, після затвердження етапу анімацій.
