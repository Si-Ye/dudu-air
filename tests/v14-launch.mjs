import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { launchBrowser } from './browser.mjs';

const exec = promisify(execFile);
const output = resolve(process.env.DUDU_TEST_EVIDENCE || 'test-results/v14/repair');
const launches = [
  { command: 'npm run lan', lan: true },
  ...(process.platform === 'win32' ? [{ command: 'call "启动局域网.cmd"', lan: true }] : []),
  { command: 'npm run lan:local', lan: false },
];
const results = [];
const localAddress = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
process.env.DUDU_TEST_NO_FORWARD_PROXY = '1';
await mkdir(output, { recursive: true });
const env = { ...process.env, DUDU_PORT: '0' };
for (const key of ['DUDU_HOST', 'DUDU_STATIC_DIR', 'DUDU_ORIGINS']) delete env[key];

for (const { command, lan } of launches) {
  const windows = process.platform === 'win32';
  const child = windows
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', command], {
      env, windowsHide: true, windowsVerbatimArguments: true, stdio: ['pipe', 'pipe', 'pipe'],
    })
    : spawn('sh', ['-c', command], { env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  const exited = once(child, 'exit');
  child.stdout.on('data', data => { stdout += data.toString('utf8'); });
  child.stderr.on('data', data => { stderr += data.toString('utf8'); });
  const check = { command, expectedBinding: lan ? 'all IPv4 interfaces' : 'loopback only' };
  let browsers = [];
  try {
    const urls = await new Promise((accept, reject) => {
      const timer = setTimeout(() => reject(new Error('Did not receive V14 startup banner: ' + stderr)), 10000);
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', code => { clearTimeout(timer); reject(new Error('Launcher exited with ' + code)); });
      child.stdout.on('data', () => {
        if (!stdout.includes(lan ? '同一局域网的设备' : '本机模式')) return;
        clearTimeout(timer);
        accept([...stdout.matchAll(/^http:\/\/[0-9.]+:\d+\/\r?$/gm)].map(match => new URL(match[0].trim())));
      });
    });
    assert.match(stdout, /Dudu Air V14 \| 房间协议 13/);
    const loopback = urls.find(url => url.hostname === '127.0.0.1');
    const localNic = urls.find(url => localAddress(url.hostname));
    assert.ok(loopback);
    assert.equal(Boolean(localNic), lan);
    const pages = [loopback, ...(localNic ? [localNic] : [])];
    const opened = [];
    for (const [index, url] of pages.entries()) {
      const browser = await launchBrowser();
      browsers.push(browser);
      const page = await browser.newPage();
      const res = await page.goto(url.href).catch(() => {
        throw new Error('Unable to load the V14 page over ' + (index === 0 ? 'loopback' : 'the local IPv4 adapter'));
      });
      assert.equal(res.status(), 200);
      const title = await page.title();
      assert.match(title, /V14/);
      opened.push({ interface: index === 0 ? 'loopback' : 'local IPv4 adapter', title, http: res.status() });
    }
    if (!lan) {
      const { networkInterfaces } = await import('node:os');
      const adapter = Object.values(networkInterfaces()).flat().find(record => record?.family === 'IPv4' && localAddress(record.address));
      assert.ok(adapter, 'local NIC for binding cross-check');
      await assert.rejects(fetch('http://' + adapter.address + ':' + loopback.port + '/', {
        signal: AbortSignal.timeout(2000),
      }));
    }
    check.pages = opened;
    check.passed = true;
  } finally {
    await Promise.all(browsers.map(browser => browser.close()));
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      if (windows) await exec('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
      else process.kill(-child.pid, 'SIGTERM');
    }
    const [code, signal] = await exited;
    check.childAfterTestShutdown = { code, signal };
    results.push(check);
    await writeFile(resolve(output, 'launch-paths.json'), JSON.stringify(results, null, 2) + '\n');
  }
}
console.log('V14 npm 局域网、Windows 快捷脚本与回环入口验证通过。');
