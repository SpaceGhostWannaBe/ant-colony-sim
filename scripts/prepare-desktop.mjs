// Copies the single-file web build into the desktop app folder, and keeps the
// desktop app's version number the same as the web app's.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

mkdirSync('desktop/app', { recursive: true });
copyFileSync('dist/index.html', 'desktop/app/index.html');

const version = (file) => JSON.parse(readFileSync(file, 'utf8')).version;
const now = version('package.json');
for (const file of ['desktop/package.json', 'desktop/package-lock.json']) {
  const old = version(file);
  if (old === now) continue;
  // The app's own version comes first in both files (twice in the lock file).
  let text = readFileSync(file, 'utf8');
  for (let i = file.includes('lock') ? 2 : 1; i > 0; i--) text = text.replace(`"version": "${old}"`, `"version": "${now}"`);
  writeFileSync(file, text);
}
console.log(`Desktop app folder is ready (version ${now})`);
