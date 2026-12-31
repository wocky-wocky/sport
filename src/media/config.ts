/**
 * Перемикачі медіа. `legacy3d` — стара 3D-демонстрація (Quaternius) як запасний варіант, коли ролика немає.
 * Вимкнення: `VITE_LEGACY_3D=0`. Файли моделі й код не видаляються (відкат до остаточного приймання).
 *
 * `mhrTest` — тестова збірка з демонстраціями MHR F.4 (`VITE_MHR_TEST=1`): показує кандидатні (`approved: false`)
 * ролики, вимикає Quaternius, відкриває незатверджені способи (одноручний жим), використовує окрему базу даних
 * і пише «Тест MHR» у шапці. У звичайній збірці цього немає, а `approved` у маніфесті не змінюється.
 */
const env = (import.meta as { env?: Record<string, string | undefined> }).env
export const MHR_TEST = env?.VITE_MHR_TEST === '1'
export const MEDIA_CONFIG = {
  legacy3d: !MHR_TEST && env?.VITE_LEGACY_3D !== '0',
  candidates: MHR_TEST,
}
/** Окрема база даних тестової збірки: дані не змішуються з основними, навіть якщо збірки відкрито на одній адресі. */
export const DB_NAME = MHR_TEST ? 'sport-mhr-test' : 'sport'
