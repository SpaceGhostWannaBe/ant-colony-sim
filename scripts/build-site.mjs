// Builds the public teacher website (GitHub Pages) into site/.
// Run after `npm run build`:  node scripts/build-site.mjs
//
//   site/index.html            teacher landing page (docs/site/index.html)
//   site/play/index.html       the sim (dist/index.html)
//   site/ant-colony.html       the same file, offered as an offline download
//   site/teacher/*.html        docs/teacher rendered from Markdown
//   site/study/**              docs/study rendered from Markdown
//
// The workflow (.github/workflows/pages.yml) adds site/teacher-kit.zip.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execSync } from 'node:child_process';
import { marked } from 'marked';

const root = new URL('..', import.meta.url).pathname;
const out = join(root, 'site');
const dist = join(root, 'dist', 'index.html');
if (!existsSync(dist)) throw new Error('dist/index.html is missing: run `npm run build` first');

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'play'), { recursive: true });
cpSync(dist, join(out, 'play', 'index.html'));
cpSync(dist, join(out, 'ant-colony.html'));
cpSync(join(root, 'docs', 'site', 'hero.jpg'), join(out, 'hero.jpg'));

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
let commit = process.env.GITHUB_SHA ?? '';
try { commit ||= execSync('git rev-parse HEAD', { cwd: root }).toString().trim(); } catch {}
const updated = new Date().toISOString().slice(0, 10);
const repoUrl = `https://github.com/${process.env.GITHUB_REPOSITORY ?? 'SpaceGhostWannaBe/ant-colony-sim'}`;

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function page(title, body, depth) {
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
<nav><a href="${up}index.html">Ant Colony</a> <a href="${up}play/">Open the simulation</a> <a href="${up}teacher/index.html">Teacher kit</a></nav>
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

function renderTree(srcDir, dstDir, depth) {
  for (const name of readdirSync(srcDir)) {
    const src = join(srcDir, name);
    if (statSync(src).isDirectory()) {
      mkdirSync(join(dstDir, name), { recursive: true });
      renderTree(src, join(dstDir, name), depth + 1);
    } else if (name.endsWith('.md')) {
      const md = readFileSync(src, 'utf8');
      const title = (md.match(/^#\s+(.+)$/m)?.[1] ?? name).replace(/[*_`]/g, '');
      const base = name === 'README.md' ? 'index' : name.slice(0, -3);
      writeFileSync(join(dstDir, base + '.html'), page(title, finish(marked.parse(md)), depth));
    } else {
      cpSync(src, join(dstDir, name));
    }
  }
}

for (const dir of ['teacher', 'study']) {
  mkdirSync(join(out, dir), { recursive: true });
  renderTree(join(root, 'docs', dir), join(out, dir), 1);
}

cpSync(join(root, 'docs', 'site', 'doc.css'), join(out, 'doc.css'));
mkdirSync(join(out, 'fonts'));
for (const [pkgName, file] of [
  ['pixelify-sans', 'pixelify-sans-latin-600-normal.woff2'],
  ['atkinson-hyperlegible', 'atkinson-hyperlegible-latin-400-normal.woff2'],
  ['atkinson-hyperlegible', 'atkinson-hyperlegible-latin-700-normal.woff2'],
]) cpSync(join(root, 'node_modules', '@fontsource', pkgName, 'files', file), join(out, 'fonts', file));
const landing = readFileSync(join(root, 'docs', 'site', 'index.html'), 'utf8')
  .replaceAll('{{version}}', esc(pkg.version))
  .replaceAll('{{updated}}', updated)
  .replaceAll('{{commit}}', esc(commit.slice(0, 7)))
  .replaceAll('{{repo}}', repoUrl);
writeFileSync(join(out, 'index.html'), landing);
writeFileSync(join(out, '.nojekyll'), '');

const files = [];
(function walk(d) { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : files.push(relative(out, p)); } })(out);
console.log(`site/: ${files.length} files`);
