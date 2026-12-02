/**
 * Перемикачі медіа. `legacy3d` — стара 3D-демонстрація (Quaternius) як запасний варіант, коли затвердженого
 * ролика немає. Вимкнення: `VITE_LEGACY_3D=0` при збірці. Файли моделі й код не видаляються (відкат).
 * Після затвердження F.4 вимкни перемикач: тоді без ролика буде лише текстова інструкція.
 */
export const MEDIA_CONFIG = {
  legacy3d: (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_LEGACY_3D !== '0',
}
