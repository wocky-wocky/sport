/** Політика кешу роликів: одне місце для service worker (vite.config.ts), прогріву й тестів. Без залежностей від середовища. */
export const MEDIA_CACHE_NAME = 'sport-media'

/**
 * Лише MP4 із теки media/ (з будь-яким base). Зображення WebP потрапляють у precache разом зі збіркою.
 * Саме RegExp, не функція: workbox вставляє функцію в sw.js текстом, і імпортовані імена там не існують.
 */
export const MEDIA_VIDEO_RE = /\/media\/[^/?#]+\.mp4(\?.*)?$/
export const isMediaVideo = (url: string) => MEDIA_VIDEO_RE.test(url)
