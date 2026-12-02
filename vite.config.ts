import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// base './' permite publicar en cualquier subcarpeta (ej. usuario.github.io/arboles/)
export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      // 'prompt': la app avisa (o se actualiza sola en el mapa) cuando hay versión nueva; ver Actualizacion.tsx
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Arbolado Guaymallén',
        short_name: 'Arbolado',
        description: 'Relevamiento georreferenciado del arbolado',
        lang: 'es-AR',
        theme_color: '#1f5c35',
        background_color: '#f6f7f4',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Teselas del mapa: se cachean las que ya viste, para cuando hay poca señal
        runtimeCaching: [{
          urlPattern: /^https:\/\/(tile\.openstreetmap\.org|server\.arcgisonline\.com)\//,
          handler: 'CacheFirst',
          options: { cacheName: 'teselas', expiration: { maxEntries: 3000, maxAgeSeconds: 60 * 60 * 24 * 30 } }
        }]
      }
    })
  ],
  build: { chunkSizeWarningLimit: 700 },
  test: { environment: 'node' }
} as any);
