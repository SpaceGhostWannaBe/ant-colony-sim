// Copies the single-file web build into the desktop app folder.
import { copyFileSync, mkdirSync } from 'node:fs';
mkdirSync('desktop/app', { recursive: true });
copyFileSync('dist/index.html', 'desktop/app/index.html');
console.log('Copied dist/index.html -> desktop/app/index.html');
