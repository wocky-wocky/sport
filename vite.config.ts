import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { MEDIA_CACHE_NAME, MEDIA_VIDEO_RE } from './src/media/cachePolicy.ts'

// GitHub Pages віддає сайт з /sport/, локально — з кореня
const base = process.env.GITHUB_ACTIONS ? '/sport/' : '/'
// локальна перевірка спільної бази: VITE_SYNC=1 npm run dev + server/sport_server.py на 3225
const proxy = { '/api': 'http://127.0.0.1:3225' }

export default defineConfig({
  base,
  server: { allowedHosts: true, proxy },
  plugins: [
    react(),
    VitePWA({
      // оновлення застосовується лише за згодою — не перезавантажуємо посеред тренування
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      workbox: {
        // тестова збірка MHR: нова версія діє одразу, старий кеш не лишається (інакше iPhone може показувати попередню збірку)
        ...(process.env.VITE_MHR_TEST === '1' ? { skipWaiting: true, clientsClaim: true, cleanupOutdatedCaches: true } : {}),
        globPatterns: ['**/*.{js,css,html,svg,png,glb,webp,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // ролики — окремий кеш із підтримкою часткових запитів (потрібно для відео в iOS Safari)
        runtimeCaching: [{
          urlPattern: MEDIA_VIDEO_RE,
          handler: 'CacheFirst',
          options: { cacheName: MEDIA_CACHE_NAME, rangeRequests: true, cacheableResponse: { statuses: [200] } },
        }],
      },
      manifest: {
        name: 'Sport',
        short_name: 'Sport',
        description: 'Тренування з фітнес-резинками та прогрес',
        lang: 'uk',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#1D1B1C',
        theme_color: '#1D1B1C',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
    }),
  ],
})
