import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const DEFAULT_CLOUDFLARE_API_URL = 'https://johny7d-kyum.hf.space';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const apiTarget = env.VITE_DEV_API_TARGET || 'http://127.0.0.1:7860';
  const isCloudflarePagesBuild = env.CF_PAGES === '1' && env.WORKERS_CI !== '1';
  const hasExplicitApiUrl = Object.prototype.hasOwnProperty.call(env, 'VITE_API_URL');
  // Cloudflare Workers builds stay same-origin so client/worker.mjs proxies
  // /api/v1 and /socket.io to the HF Space without cross-origin CORS cookies.
  const defaultApiUrl = mode === 'production' && isCloudflarePagesBuild && !hasExplicitApiUrl
    ? DEFAULT_CLOUDFLARE_API_URL
    : undefined;

  return {
    ...(defaultApiUrl ? { define: { 'import.meta.env.VITE_API_URL': JSON.stringify(defaultApiUrl) } } : {}),
    plugins: [
      react(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['favicon.svg', 'offline.html', 'icons/icon-192.png', 'icons/icon-512.png'],
        manifest: {
          name: 'QuizBlast — Play together',
          short_name: 'QuizBlast',
          description: 'Quick, lively quizzes for classrooms and friends.',
          theme_color: '#f8f4eb',
          background_color: '#f8f4eb',
          display: 'standalone',
          orientation: 'any',
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
          ]
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,jpg,woff2}', 'audio/v1/{click,tick,correct,wrong,streak,podium}.mp3'],
          additionalManifestEntries: [{ url: '/offline.html', revision: '1' }],
          cleanupOutdatedCaches: true,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/socket\.io\//, /^\/assets\//, /^\/audio\//, /^\/images\//, /^\/icons\//, /\/[^/?]+\.[^/]+$/],
          runtimeCaching: [
            {
              urlPattern: ({ url, request }) => request.method === 'GET' && !request.headers.has('Authorization') && (url.pathname === '/api/v1/quizzes' || url.pathname === '/api/v1/categories'),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'quizblast-api-v1',
                expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 4 },
                cacheableResponse: { statuses: [0, 200] }
              }
            },
            {
              urlPattern: ({ url }) => /\.(?:png|jpe?g|webp|avif)$/i.test(url.pathname) && (/(?:^|\.)ibb\.co$/i.test(url.hostname) || /imgbb|quizblast/i.test(url.hostname + url.pathname)),
              handler: 'CacheFirst',
              options: {
                cacheName: 'quizblast-images-v1',
                expiration: { maxEntries: 150, maxAgeSeconds: 60 * 60 * 24 * 30, purgeOnQuotaError: true },
                cacheableResponse: { statuses: [0, 200] }
              }
            },
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/images/') || url.pathname.startsWith('/avatars/'),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'quizblast-art-v1',
                expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 30, purgeOnQuotaError: true },
                cacheableResponse: { statuses: [0, 200] }
              }
            },
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/audio/'),
              handler: 'CacheFirst',
              options: {
                cacheName: 'quizblast-audio-v1',
                expiration: { maxEntries: 24, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] }
              }
            },
            {
              urlPattern: ({ request }) => request.destination === 'font',
              handler: 'CacheFirst',
              options: { cacheName: 'quizblast-fonts-v1', expiration: { maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 365 } }
            }
          ]
        },
        devOptions: { enabled: false }
      })
    ],
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      allowedHosts: ['.e2b.app'],
      proxy: {
        '/api/v1': { target: apiTarget, changeOrigin: true },
        '/socket.io': { target: apiTarget, changeOrigin: true, ws: true }
      }
    },
    preview: { host: '0.0.0.0', port: 4173, allowedHosts: ['.e2b.app'] },
    build: { sourcemap: false, target: 'es2022', cssCodeSplit: true }
  };
});
