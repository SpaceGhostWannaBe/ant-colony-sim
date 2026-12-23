// Builds the public teacher website (GitHub Pages) into site/, and the teacher
// kit to download into dist/ant-colony-teacher-kit/.
// Run after `npm run build`:  node scripts/build-site.mjs
//
//   site/index.html            teacher landing page (docs/site/index.html)
//   site/play/index.html       the sim (dist/index.html)
//   site/ant-colony.html       the same file, offered as an offline download
//   site/teacher/*.html        docs/teacher rendered from Markdown
//   site/study/**              docs/study rendered from Markdown
//
// The kit holds the same pages, the app, and a page to start from. Its links
// work from a folder, without internet. The workflow zips it: pages.yml as
// site/teacher-kit.zip, release.yml as a release download.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'site');
const kit = join(root, 'dist', 'ant-colony-teacher-kit');
const dist = join(root, 'dist', 'index.html');
if (!existsSync(dist)) throw new Error('dist/index.html is missing: run `npm run build` first');

for (const dir of [out, kit]) rmSync(dir, { recursive: true, force: true });
mkdirSync(join(out, 'play'), { recursive: true });
mkdirSync(kit, { recursive: true });
cpSync(dist, join(out, 'play', 'index.html'));
for (const dir of [out, kit]) cpSync(dist, join(dir, 'ant-colony.html'));
cpSync(join(root, 'docs', 'site', 'hero.jpg'), join(out, 'hero.jpg'));

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
let commit = process.env.GITHUB_SHA ?? '';
try { commit ||= execSync('git rev-parse HEAD', { cwd: root }).toString().trim(); } catch {}
const updated = new Date().toISOString().slice(0, 10);
const repoUrl = `https://github.com/${process.env.GITHUB_REPOSITORY ?? 'SpaceGhostWannaBe/ant-colony-sim'}`;

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Links at the top of every page, from the top folder. */
const SITE_NAV = [['Ant Colony', 'index.html'], ['Open the simulation', 'play/'], ['Teacher kit', 'teacher/index.html']];
const KIT_NAV = [['Teacher kit', 'teacher/index.html'], ['Open the simulation', 'ant-colony.html']];

function page(title, body, depth, nav) {
  const up = '../'.repeat(depth);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Ant Colony</title>
<link rel="stylesheet" href="${up}doc.css">
</head>
<body>
<nav>${nav.map(([name, to]) => `<a href="${up}${to}">${name}</a>`).join(' ')}</nav>
<main>
${body}
</main>
<footer>Version ${esc(pkg.version)} · updated ${updated}</footer>
</body>
</html>
`;
}

// Rewrites links between Markdown files to the rendered .html pages, and puts
// each table in a box that scrolls on its own on small screens.
function finish(html) {
  return html.replaceAll('<table>', '<div class="scroll"><table>').replaceAll('</table>', '</table></div>').replace(/href="([^"#:]+?)\.md(#[^"]*)?"/g, (_m, p, hash = '') => {
    const target = p.endsWith('README') ? p.replace(/README$/, 'index') : p;
    return `href="${target}.html${hash}"`;
  });
}

function renderTree(srcDir, dstDir, depth, nav) {
  mkdirSync(dstDir, { recursive: true });
  for (const name of readdirSync(srcDir)) {
    const src = join(srcDir, name);
    if (statSync(src).isDirectory()) {
      renderTree(src, join(dstDir, name), depth + 1, nav);
    } else if (name.endsWith('.md')) {
      const md = readFileSync(src, 'utf8');
      const title = (md.match(/^#\s+(.+)$/m)?.[1] ?? name).replace(/[*_`]/g, '');
      const base = name === 'README.md' ? 'index' : name.slice(0, -3);
      writeFileSync(join(dstDir, base + '.html'), page(title, finish(marked.parse(md)), depth, nav));
    } else {
      cpSync(src, join(dstDir, name));
    }
  }
}

for (const [dir, nav] of [[out, SITE_NAV], [kit, KIT_NAV]]) {
  for (const docs of ['teacher', 'study']) renderTree(join(root, 'docs', docs), join(dir, docs), 1, nav);
  cpSync(join(root, 'docs', 'site', 'doc.css'), join(dir, 'doc.css'));
  mkdirSync(join(dir, 'fonts'));
  for (const [pkgName, file] of [
    ['pixelify-sans', 'pixelify-sans-latin-600-normal.woff2'],
    ['atkinson-hyperlegible', 'atkinson-hyperlegible-latin-400-normal.woff2'],
    ['atkinson-hyperlegible', 'atkinson-hyperlegible-latin-700-normal.woff2'],
  ]) cpSync(join(root, 'node_modules', '@fontsource', pkgName, 'files', file), join(dir, 'fonts', file));
}
writeFileSync(join(kit, 'Start here.html'), '<!DOCTYPE html>\n<html lang="en"><meta charset="utf-8"><title>Ant Colony teacher kit</title><meta http-equiv="refresh" content="0; url=teacher/index.html"><p><a href="teacher/index.html">Open the teacher kit</a></p></html>\n');
const landing = readFileSync(join(root, 'docs', 'site', 'index.html'), 'utf8')
  .replaceAll('{{version}}', esc(pkg.version))
  .replaceAll('{{updated}}', updated)
  .replaceAll('{{commit}}', esc(commit.slice(0, 7)))
  .replaceAll('{{repo}}', repoUrl);
writeFileSync(join(out, 'index.html'), landing);
writeFileSync(join(out, '.nojekyll'), '');

const count = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;
for (const dir of [out, kit]) console.log(`${basename(dir)}/: ${count(dir)} files`);
