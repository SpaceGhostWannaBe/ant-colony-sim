import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained index.html: works offline, from a USB stick, or inside the desktop app.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: { target: 'es2022', assetsInlineLimit: 100_000_000 },
  // Some tests run the sim for many days (~4-5 s locally); CI runners are slower than
  // that, so the 5 s default timed out and blocked the Pages deploy.
  test: { environment: 'node', testTimeout: 30_000 },
});
