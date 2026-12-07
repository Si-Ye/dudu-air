import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const outputDir = join(root, 'dist');
const filename = 'dudu-flight-v15.html';
const result = await build({
  absWorkingDir: root,
  stdin: { contents: "import './src/styles/launch.css'; import './src/main.js';", resolveDir: root },
  bundle: true,
  write: false,
  outdir: outputDir,
  format: 'iife',
  loader: { '.webp': 'dataurl', '.ogg': 'dataurl', '.png': 'dataurl', '.bin': 'dataurl' },
  target: 'es2022',
  minify: true,
  charset: 'utf8',
  legalComments: 'none',
  metafile: true,
});
const script = result.outputFiles.find(file => file.path.endsWith('.js'));
const styles = result.outputFiles.find(file => file.path.endsWith('.css'));
if (result.outputFiles.length !== 2 || !script || !styles ||
    Object.values(result.metafile.outputs).some(asset => asset.imports.some(
      item => !(item.kind === 'url-token' && item.path.startsWith('data:image/webp;base64,'))))) {
  throw new Error('单文件交付只允许一个内联脚本和一份样式，请检查新增的资源引用。');
}
const template = (await readFile(join(root, 'index.html'), 'utf8')).replace(/\r\n/g, '\n');
const entry = /<script\s+type="module"\s+src="\/src\/main\.js"><\/script>/g;
if ([...template.matchAll(entry)].length !== 1) throw new Error('index.html 缺少唯一的游戏入口。');
const license = await readFile(join(root, 'node_modules/three/LICENSE'), 'utf8');
const js = script.text.replace(/<\/script/gi, '<\\/script');
const stylesheet = '<link rel="stylesheet" href="/src/styles/launch.css" />';
if (template.split(stylesheet).length !== 2) throw new Error('缺少唯一的首页样式入口。');
const html = template.replace(stylesheet, () => '<style>\n' + styles.text + '\n</style>')
  .replace(entry, () => '<script>\n/* Three.js\n' + license.trimEnd() + '\n*/\n' + js + '\n</script>');
await mkdir(outputDir, { recursive: true });
const destination = join(outputDir, filename);
const temp = destination + '.' + randomUUID() + '.tmp';
try {
  await writeFile(temp, html, { flag: 'wx' });
  await rename(temp, destination);
} finally {
  await rm(temp, { force: true });
}
console.log('已生成 dist/' + filename + '，' + Buffer.byteLength(html) + ' 字节。');
