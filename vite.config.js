import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  server: { cors: true },
  preview: { cors: true },
  build: {
    rollupOptions: {
      input: Object.fromEntries(['index', 'background', 'detail', 'quick-button'].map((page) => [
        page,
        fileURLToPath(new URL(`${page}.html`, import.meta.url)),
      ])),
    },
  },
});
