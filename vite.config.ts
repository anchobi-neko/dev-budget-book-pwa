import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const base = '/dev-budget-book-pwa/'

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon-v2.png'],
      manifest: {
        name: '余白 — 予算と支出の管理',
        short_name: '余白',
        description: '今月あといくら使えるかを、静かに見渡せる家計予実管理アプリ',
        theme_color: '#173b35',
        background_color: '#f5f3ee',
        display: 'standalone',
        orientation: 'portrait-primary',
        scope: base,
        start_url: base,
        lang: 'ja',
        icons: [
          { src: 'pwa-192x192-v2.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512-v2.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512x512-v2.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        navigateFallback: 'index.html',
        globPatterns: ['**/*.{js,css,html,ico,png,webmanifest}']
      }
    })
  ]
})
