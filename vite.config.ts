import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { gunzipSync } from 'node:zlib';

export default defineConfig(({ mode }) => ({
  build: {
    outDir: mode === 'android' ? 'dist-android' : 'dist',
    rollupOptions: {
      output: {
        // Tesseract appends a fixed filename to the language directory.
        assetFileNames: asset => asset.names.includes('eng.traineddata.gz')
          ? (mode === 'android' ? 'assets/[hash]/eng.traineddata' : 'assets/[hash]/[name][extname]')
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
  plugins: [
    react(),
    // Android's asset packager expands .gz files and strips the suffix.
    // Do that explicitly so the URL in the app matches the installed asset.
    mode === 'android' && {
      name: 'android-receipt-model',
      generateBundle(_, bundle) {
        for (const item of Object.values(bundle)) {
          if (item.type === 'asset' && item.fileName.endsWith('/eng.traineddata')) {
            item.source = gunzipSync(item.source);
          }
        }
      },
    },
    // The APK ships the complete bundle. A service worker could keep an older
    // interface installed after Android updates the app.
    mode !== 'android' && VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Khata · Expense Tracker',
        short_name: 'Khata',
        description: 'Offline-first personal expense tracker',
        theme_color: '#101010',
        background_color: '#101010',
        display: 'standalone',
        start_url: '/',
        shortcuts: [
          { name: 'Add expense', url: '/#/add-expense' },
          { name: 'Add income', url: '/#/add-income' },
        ],
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webp,woff2,gz}'],
      },
    }),
  ],
}));
