import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron/simple';
import { resolve } from 'node:path';

const PROD_CONNECT_SRC = [
  "'self'",
  'https://token-plan-cn.xiaomimimo.com',
].join(' ');

const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  `connect-src ${PROD_CONNECT_SRC}`,
  "media-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function prodCspPlugin(): Plugin {
  return {
    name: 'dyc-pointer-prod-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        /<meta http-equiv="Content-Security-Policy"[^>]*>/i,
        `<meta http-equiv="Content-Security-Policy" content="${PROD_CSP}" />`,
      );
    },
  };
}

export default defineConfig({
  root: resolve(__dirname, 'renderer'),
  base: './',
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    target: 'chrome120',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'renderer/index.html'),
        settings: resolve(__dirname, 'renderer/settings.html'),
        chat: resolve(__dirname, 'renderer/chat.html'),
        album: resolve(__dirname, 'renderer/album.html'),
        skills: resolve(__dirname, 'renderer/skills.html'),
        notebook: resolve(__dirname, 'renderer/notebook.html'),
      },
    },
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, 'renderer'),
      '@shared': resolve(__dirname, 'electron'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      // 排除 Electron userData 目录，防止 LevelDB/Session Storage 临时文件导致文件监控溢出闪退
      ignored: ['**/AppData/**', '**/dyc-pointer/**'],
    },
  },
  plugins: [
    react(),
    prodCspPlugin(),
    electron({
      main: {
        entry: resolve(__dirname, 'electron/main.ts'),
        vite: {
          build: {
            outDir: resolve(__dirname, 'dist-electron'),
            rollupOptions: {
              // BUG-21 fix: externalize native/runtime deps that should not be bundled.
              // electron-store ships ESM/CJS that breaks under Vite bundling;
              // react-markdown pulls in many ESM-only deps that inflate the bundle.
              external: ['uiohook-napi', 'electron-store', 'electron', 'react-markdown', 'better-sqlite3'],
            },
          },
        },
      },
      preload: {
        input: resolve(__dirname, 'electron/preload.ts'),
        vite: {
          build: {
            outDir: resolve(__dirname, 'dist-electron'),
            rollupOptions: {
              external: ['electron'],
            },
          },
        },
      },
    }),
  ],
});
