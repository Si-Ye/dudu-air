import { build } from 'vite';
import { copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const publish = process.argv.includes('--public');
const outDir = publish ? 'dist/pages-v14-public' : 'dist/pages-v14';
const publicRoutes = {
  'dudu-club-page': 'https://si-ye.github.io/dudu-air/',
  'dudu-club-endpoint': 'wss://duduair-ws.syyun.space/v14/ws',
};
await build({
  base: './',
  plugins: publish ? [{
    name: 'dudu-pages-routes',
    transformIndexHtml(html) {
      const marker = '<meta name="dudu-local-build" content="14" />';
      if (html.split(marker).length !== 2) throw new Error('Expected one local release marker');
      return {
        html: html.replace(marker, '<meta name="dudu-local-build" content="public" />'),
        tags: Object.entries(publicRoutes).map(([name, content]) => ({tag:'meta', attrs:{name, content}, injectTo:'head'})),
      };
    },
  }] : [],
  build: {target:'esnext', minify:publish ? 'esbuild' : false, outDir, assetsInlineLimit:0, emptyOutDir:true},
});
await copyFile('assets/audio/manifest.json', join(outDir, 'audio-credits.json'));
await copyFile('node_modules/three/LICENSE', join(outDir, 'three-license.txt'));
if (publish) await writeFile(join(outDir, '.nojekyll'), '');
