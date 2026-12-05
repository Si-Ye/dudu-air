import assert from 'node:assert/strict';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';

const site = 'https://si-ye.github.io/dudu-air/';
const endpoint = 'wss://duduair-ws.syyun.space/v14/ws';
const root = resolve('dist/pages-v14-public');
const { WebSocket } = createRequire(new URL('../server/package.json', import.meta.url))('ws');

test('WebGL-disabled pilots see a focused retry action and the flight HUD stays hidden', async t => {
  const browser=await launchBrowser();
  t.after(()=>browser.close());
  const page=await browser.newPage({offline:true,viewport:{width:390,height:844}});
  await page.addInitScript(() => {
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args) {
      return type==='webgl2' ? null : get.call(this,type,...args);
    };
  });
  const {pathToFileURL}=await import('node:url');
  await page.goto(pathToFileURL(resolve('dist/dudu-flight-v14.html')).href);
  await page.locator('#retryFlight').waitFor();
  assert.match(await page.locator('#error').textContent(),/WebGL 2/);
  assert.equal(await page.locator(':focus').getAttribute('id'),'retryFlight');
  assert.equal(await page.locator('#flightHeader').isVisible(),false);
});

test('public Pages candidate serves from its project path and creates a room through protocol 13', async t => {
  const browser = await launchBrowser();
  const server = createClubServer({staticDir:null, allowedOrigins:[new URL(site).origin]});
  const address = await server.listen(0);
  t.after(async () => { await browser.close(); await server.close(); });
  const context = await browser.newContext({viewport:{width:1130,height:730}, reducedMotion:'reduce', serviceWorkers:'block'});
  const page = await context.newPage();
  const errors = [], opened = [];
  page.on('pageerror', error => errors.push(error.message));
  const publicFiles = new Set(['index.html','audio-credits.json',...(await readdir(join(root,'assets'))).map(file=>'assets/'+file)]);
  await context.route('**/*', async route => {
    const url = route.request().url();
    const key = url.startsWith(site) ? url.slice(site.length).split(/[?#]/)[0] || 'index.html' : null;
    if (!publicFiles.has(key)) {
      errors.push('Unexpected asset outside the build');
      return route.abort();
    }
    await route.fulfill({path:join(root,key)});
  });
  // Exercise the real frontend and server without contacting the production origin.
  await context.routeWebSocket('**/*', route => {
    opened.push(route.url());
    if (route.url() !== endpoint) return route.close();
    const wire = new WebSocket('ws://127.0.0.1:'+address.port+'/ws', {origin:new URL(site).origin});
    wire.on('error', err => errors.push(err.message));
    wire.on('message', data => route.send(data.toString()));
    route.onMessage(data => wire.send(data));
    route.onClose(() => wire.close());
    wire.on('close', () => route.close());
  });
  await page.addInitScript(() => {
    localStorage.setItem('dudu-air-pilot',JSON.stringify({schemaVersion:1,name:'试飞员',onboarded:true}));
  });
  await page.goto(site);
  for (const [name,value] of Object.entries({'dudu-local-build':'public','dudu-club-page':site,'dudu-club-endpoint':endpoint})) {
    assert.equal(await page.locator('meta[name="'+name+'"]').getAttribute('content'),value);
  }
  await page.locator('#clubHome [data-route=multi]').click();
  await page.locator('#clubPanel[data-connection=connected]').waitFor();
  assert.equal(await page.locator('#clubConnect select[name=connection]').inputValue(),'public');
  await page.locator('#clubCreate summary').click();
  await page.locator('#clubCreateForm input[name=name]').fill('候选版联飞');
  await page.getByRole('button',{name:'创建并加入房间'}).click();
  await page.locator('#clubRoomCode').waitFor();
  assert.match(await page.locator('#clubRoomCode').textContent(),/^[A-Z2-9]{6}$/);
  assert.deepEqual(opened,[endpoint]);
  assert.deepEqual(errors,[]);
  const evidence=resolve(process.env.DUDU_TEST_EVIDENCE || 'test-results/v14/release-review');
  await mkdir(evidence,{recursive:true});
  await page.screenshot({path:join(evidence,'public-room.png')});
  const local = await readFile('dist/pages-v14/index.html','utf8');
  assert.match(local,/<meta name="dudu-local-build" content="14"/);
  assert.doesNotMatch(local,/name="dudu-club-endpoint"/);
});
