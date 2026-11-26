import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

declare const process: { env?: Record<string, string | undefined> };

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'واژه‌یار',
        short_name: 'واژه‌یار',
        lang: 'fa',
        dir: 'rtl',
        display: 'standalone',
        start_url: '.',
        theme_color: '#087f72',
        background_color: '#f4f8f7',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
      },
    }),
  ],
  base: process.env?.GITHUB_ACTIONS ? './' : '/',
});