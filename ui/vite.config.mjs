/**
 * Vite config of the approval UI (ui/), shared by `yarn ui:build`
 * (ui/build.mjs) and `yarn ui:dev`. Dev mode proxies /api to a running
 * Pacioli server: PACIOLI_URL, else http://127.0.0.1:$PACIOLI_PORT (7430).
 */
import vue from '@vitejs/plugin-vue';
import autoprefixer from 'autoprefixer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwind from 'tailwindcss';

const uiDir = path.dirname(fileURLToPath(import.meta.url));
const target =
  process.env.PACIOLI_URL ||
  `http://127.0.0.1:${process.env.PACIOLI_PORT || 7430}`;

export default {
  configFile: false,
  root: uiDir,
  base: './',
  plugins: [vue()],
  // Dev-only behaviour (a missing translation warns in the console):
  // true under `yarn ui:dev`; ui/build.mjs sets it false for the build.
  define: { __PACIOLI_DEV__: 'true' },
  css: {
    postcss: {
      plugins: [
        tailwind(path.join(uiDir, 'tailwind.config.cjs')),
        autoprefixer(),
      ],
    },
  },
  server: {
    host: '127.0.0.1',
    port: Number(process.env.VITE_PORT || 7461),
    strictPort: true,
    proxy: { '/api': { target, changeOrigin: false } },
  },
  build: {
    outDir: path.join(uiDir, 'dist'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2020',
    reportCompressedSize: false,
  },
};
