import { build } from 'vite';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const publish = process.argv.includes('--public');
const outDir = publish ? 'dist/pages-v15-public' : 'dist/pages-v15';
await build({
  base: './',
  plugins: publish ? [{
    name: 'dudu-pages-routes',
    transformIndexHtml(html) {
      const marker = '<meta name="dudu-local-build" content="15" />';
      if (html.split(marker).length !== 2) throw new Error('Expected one local release marker');
      return {
        html: html.replace(marker, '<meta name="dudu-local-build" content="public-15" />'),
        tags: [{ tag: 'meta', attrs: { name: 'dudu-club-page', content: 'https://si-ye.github.io/dudu-air/v15/' }, injectTo: 'head' }],
      };
    },
  }] : [],
  build: { target: 'esnext', minify: 'esbuild', outDir, assetsInlineLimit: 0, emptyOutDir: true },
});
const index = join(outDir, 'index.html');
const html = await readFile(index, 'utf8');
if (html.includes('\r\n')) await writeFile(index, html.replace(/\r+\n/g, '\n'));
await copyFile('assets/audio/manifest.json', join(outDir, 'audio-credits.json'));
await copyFile('node_modules/three/LICENSE', join(outDir, 'three-license.txt'));
if (publish) await writeFile(join(outDir, '.nojekyll'), '');
