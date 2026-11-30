import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Penny 记账',
        short_name: 'Penny',
        description: '本地优先、AI 驱动的学生记账本',
        lang: 'zh-CN',
        theme_color: '#faf9f7',
        background_color: '#faf9f7',
        display: 'standalone',
        id: '/',
        start_url: '/',
        scope: '/',
        // Android: Penny appears in the system share sheet (payment screenshots, text)
        share_target: {
          action: '/share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { title: 'title', text: 'text', url: 'url', files: [{ name: 'images', accept: ['image/*'] }] },
        },
        shortcuts: [
          { name: '记一笔', short_name: '记一笔', url: '/add?amount=', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
          { name: '一句话记账', short_name: 'AI 记账', url: '/add', icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
        ],
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        importScripts: ['/sw-extra.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks: app deploys don't invalidate these caches.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'charts', test: /node_modules[\\/](recharts|d3-[^/\\]+|victory-vendor|@reduxjs|redux|reselect|immer|es-toolkit|decimal\.js-light|eventemitter3|react-redux|use-sync-external-store|tiny-invariant|clsx)[\\/]/, priority: 20 },
            { name: 'motion', test: /node_modules[\\/](motion|motion-dom|motion-utils|framer-motion)[\\/]/, priority: 20 },
            { name: 'data', test: /node_modules[\\/](dexie|dexie-react-hooks|dayjs|zustand)[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
})
