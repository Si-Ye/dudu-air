import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createClubServer } from '../server/index.mjs';
import { Match } from '../server/match.mjs';
import { createFlightState } from '../src/club/shared/flight.js';
import { ZONES } from '../src/club/shared/world.js';
import { launchBrowser } from './browser.mjs';

const out = resolve(process.env.DUDU_TEST_OUTPUT || 'test-results/v14/airspace');
await mkdir(out, { recursive:true });
const server = createClubServer({ countdownMs:200, staticDir:resolve('dist/pages-v14') });
const {port} = await server.listen(0, '127.0.0.1');
const browser = await launchBrowser();
const zone = ZONES['open-water'];
let match;
const step = Match.prototype.step;
// Stage repeatable flight paths inside this test process. Both clients receive regular network packets.
Match.prototype.step = function(now) {
  if (!match) {
    match = this;
    [...this.players.values()].forEach((p,i) => { p.flight = createFlightState(zone.x-105, 58, zone.z+i*18, 0); });
  }
  return step.call(this,now);
};
try {
  const pages = [], errors = [];
  let soloBar;
  const barStyle = () => {
    const style = node => {
      const css = getComputedStyle(node);
      return [css.backgroundColor,css.border,css.padding,css.gap,css.font,css.borderRadius];
    };
    const bar = document.querySelector('.flightHint');
    const rect = bar.getBoundingClientRect();
    const cap = [...bar.querySelectorAll('kbd')].find(key => key.offsetWidth);
    return { rect:[rect.x,rect.y,rect.width,rect.height], bar:style(bar), cap:style(cap) };
  };
  for (const name of ['航区房主','航区僚机']) {
    const mobile = pages.length > 0;
    const viewport = mobile ? {width:844,height:390} : {width:1000,height:650};
    const page = await browser.newPage({viewport,deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
    pages.push(page);
    page.on('pageerror', e=>errors.push(e.message));
    page.on('console', e=>{if (e.type()==='error') errors.push(e.text());});
    await page.addInitScript(()=>{
      localStorage.setItem('dudu-quality','1');
      localStorage.setItem('dudu-air-pilot', JSON.stringify({schemaVersion:1,onboarded:true,lighting:'ultra'}));
      window.__THREE_DEVTOOLS__ = new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail})=>{
        if (detail.isScene && !window.flightScene) window.flightScene=detail;
      });
    });
    await page.goto('http://127.0.0.1:'+port+'/');
    if (!mobile) {
      await page.locator('#clubHome [data-route=solo]').click();
      await page.locator('#keyboardHints kbd').first().waitFor();
      soloBar = await page.evaluate(barStyle);
      await page.locator('#clubEntry').click();
    }
    await page.locator('#clubHome [data-route=multi]').click();
    await page.locator('#clubConnectButton').filter({hasText:'重新连接'}).waitFor();
    await page.locator('#clubPilot').fill(name);
  }
  const [host,peer]=pages;
  await host.locator('#clubCreate summary').click();
  const create=host.locator('#clubCreateForm');
  const slider=create.getByRole('slider',{name:'最大人数'});
  await slider.press('End');
  assert.equal(await slider.inputValue(),'8');
  await slider.press('Home'); await slider.press('ArrowRight');
  assert.match(await slider.getAttribute('aria-valuetext'),/3/);
  assert.match(await create.locator('[data-capacity-value]').innerText(),/3/);
  await create.locator('[name=name]').fill('航区验收');
  await create.locator('[name=duration]').selectOption('0');
  await create.locator('[name=zone]').selectOption('open-water');
  await create.locator('[type=submit]').click();
  await host.locator('#clubRoomInfo').filter({hasText:'不限时'}).waitFor();
  await host.locator('#clubEdit summary').click();
  const edit=host.locator('#clubEditForm');
  assert.equal(await edit.locator('[name=duration]').inputValue(),'0');
  await edit.getByRole('slider').press('Home');
  await edit.locator('[type=submit]').click();
  await host.locator('#clubRoomInfo').filter({hasText:'1/2 人'}).waitFor();
  const room=await host.locator('#clubRoomCode').innerText();
  await peer.locator('#clubJoin [name=roomId]').fill(room);
  await peer.getByRole('button',{name:'按房间号加入'}).click();
  await peer.locator('#clubMemberList tbody tr').nth(1).waitFor();
  for (const page of pages) await page.getByRole('button',{name:'准备',exact:true}).click();
  await host.getByRole('button',{name:'开始对局'}).click();
  for (const page of pages) await page.locator('#clubHud[data-alive=true]').waitFor();
  assert.equal(await host.locator('#clubClock').innerText(),'不限时');
  const onlineBar = await host.evaluate(barStyle);
  assert.deepEqual(onlineBar,soloBar);
  assert.equal(await host.locator('#phase').innerText(),'团队对抗');
  assert.equal(await host.locator('#clubInputHints kbd').count(),13);
  for (const button of ['lock','flare']) assert.equal(await host.locator('[data-hud='+button+']').isVisible(),false);
  await host.locator('#dismissHints').click();
  const choices = host.locator('#hintChoices');
  assert.ok(await choices.evaluate(el => {
    const underPointer = button => {
      const rect = button.getBoundingClientRect();
      return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === button;
    };
    return el.matches(':popover-open') && el.firstElementChild === document.activeElement
      && [...el.children].every(underPointer);
  }), '战斗 HUD 上方的两个确认选项均可点击，首项获得焦点');
  await host.screenshot({path:resolve(out,'desktop-hints-confirm.png')});
  await host.keyboard.press('Escape');
  assert.equal(await choices.isVisible(),false);
  assert.equal(await host.locator('#dismissHints').evaluate(el=>el===document.activeElement),true);
  assert.equal(await host.locator('#clubPanel').isVisible(),false);
  await host.locator('#controlHints').focus();
  await host.keyboard.press('End');
  assert.ok(await host.locator('#controlHints').evaluate(el=>el.scrollWidth<=el.clientWidth || el.scrollLeft>0));
  await host.keyboard.press('Home');
  await host.locator('#controlHints').blur();
  assert.equal(await peer.locator('.flightHint').isVisible(),false);
  const peerCDP = await peer.context().newCDPSession(peer);
  const point = async (selector,id) => {
    const r=await peer.locator(selector).boundingBox();
    return {id,x:Math.floor(r.x+r.width/2),y:Math.floor(r.y+r.height/2)};
  };
  const touch = (type,touchPoints) => peerCDP.send('Input.dispatchTouchEvent',{type,touchPoints});
  const board = host.locator('#clubScoreboard');
  assert.equal(await host.locator('.club-hud-top-actions').count(),0);
  await host.keyboard.down('w');
  await host.keyboard.down('Tab');
  await host.keyboard.down('Tab');
  await board.getByRole('heading',{name:'对局战绩'}).waitFor();
  assert.equal(await board.locator('tbody tr').count(),2);
  assert.equal(await host.locator('#clubPanel').isVisible(),false);
  // Keyboard events precede the client's next network input and the server's next tick.
  const pitchReceived = () => [...match.players.values()].some(p => Math.abs(p.frameInput.pitch) > .5);
  const inputDeadline = performance.now() + 2000;
  while (!pitchReceived() && performance.now() < inputDeadline) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.ok(pitchReceived(), '打开战绩板时服务端继续收到俯仰输入');
  await host.screenshot({path:resolve(out,'scoreboard-desktop.png')});
  await host.keyboard.up('Tab');
  await board.waitFor({state:'hidden'});
  await host.keyboard.up('w');
  await host.keyboard.down('Tab');
  await board.waitFor();
  await host.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await board.waitFor({state:'hidden'});
  await host.keyboard.up('Tab');
  await host.locator('#toolsMenu summary').click();
  await host.locator('#clubLobby').click();
  await host.locator('#clubPanel[open]').waitFor();
  await host.keyboard.press('Tab');
  assert.equal(await board.isVisible(),false);
  assert.ok(await host.locator('#clubPanel').evaluate(p=>p.contains(document.activeElement)));
  await host.getByRole('button',{name:'继续飞行'}).click();
  const scoreTouch = await point('#clubScore',5);
  await touch('touchStart',[scoreTouch]);
  await peer.locator('#clubScoreboard tbody tr').nth(1).waitFor();
  await peer.screenshot({path:resolve(out,'scoreboard-touch.png')});
  await touch('touchEnd',[]);
  await peer.locator('#clubScoreboard').waitFor({state:'hidden'});
  const stick = await point('#joystick',1), lock = await point('[data-hud=lock]',2);
  await touch('touchStart',[stick]);
  stick.x+=15;
  await touch('touchMove',[stick]);
  await touch('touchStart',[stick,lock]);
  await touch('touchEnd',[lock]);
  await peer.locator('[data-hud=lock][aria-pressed=true]').waitFor();
  const flare = await point('[data-hud=flare]',3);
  await touch('touchStart',[stick,flare]);
  await touch('touchEnd',[flare]);
  await peer.locator('#clubFlareState').filter({hasText:'释放中'}).waitFor();
  await touch('touchEnd',[]);
  await peer.screenshot({path:resolve(out,'combat-landscape.png')});
  await peer.setViewportSize({width:390,height:844});
  await peer.screenshot({path:resolve(out,'combat-portrait.png')});
  const wall=await host.evaluate(()=>{
    const w=flightScene.getObjectByName('交战航区边界');
    return {visible:w.visible, scale:w.scale.toArray(), warning:w.material.uniforms.warning.value};
  });
  assert.ok(wall.visible);
  assert.deepEqual(wall.scale,[zone.radius,zone.height,zone.radius]);
  const [a,b]=match.players.values();
  a.hp=26;
  await host.locator('#clubHealth[data-state=critical] #clubHp').filter({hasText:'26'}).waitFor();
  assert.equal(await host.locator('#clubHpBar').evaluate(m=>m.value),26);
  await host.keyboard.press('k');
  await host.locator('#clubMissileCount').filter({hasText:'1/2'}).waitFor();
  await host.keyboard.press('n');
  await host.locator('#clubFlareRead').filter({hasText:'释放中'}).waitFor({state:'attached'});
  const flarePoints=()=>flightScene.getObjectByName('干扰弹光迹').geometry.drawRange.count;
  for (const page of pages) await page.waitForFunction(()=>flightScene.getObjectByName('干扰弹光迹').geometry.drawRange.count>0);
  await host.waitForTimeout(1100);
  await host.screenshot({path:resolve(out,'boundary-and-flares.png')});
  const local=[...match.players.values()][0], until=local.flareUntil;
  await host.waitForTimeout(Math.max(0,until-match.simTime-260));
  const tails=await Promise.all(pages.map(p=>p.evaluate(flarePoints)));
  assert.ok(tails.every(n=>n>0));
  await host.keyboard.press('m');
  await host.locator('#navDialog[open] #clubChartBoundary circle').first().waitFor();
  assert.equal(Number(await host.locator('#clubChartBoundary circle').first().getAttribute('r')),zone.radius);
  await host.screenshot({path:resolve(out,'navigation-circle.png')});
  await host.keyboard.press('Escape');
  for (const page of pages) await page.waitForFunction(()=>!flightScene.getObjectByName('干扰弹光迹').visible);
  await host.keyboard.down('Tab');
  await board.waitFor();
  a.flight=createFlightState(zone.x,70,zone.z,0);
  b.flight=createFlightState(zone.x+8,70,zone.z,Math.PI);
  for (const page of pages) await page.locator('#clubHud[data-alive=false]').waitFor();
  assert.equal(await board.isVisible(),true);
  await host.keyboard.up('Tab');
  await board.waitFor({state:'hidden'});
  assert.equal(await host.locator('#clubCombatRead').isVisible(),false);
  assert.match(await host.locator('#clubInputHints').textContent(),/等待自动复飞/);
  assert.equal(a.stat.deaths,1); assert.equal(b.stat.deaths,1);
  for (const page of pages) await page.locator('#clubHud[data-alive=true]').waitFor();
  assert.equal(a.lifeId,2); assert.equal(b.lifeId,2);
  await host.locator('#clubHealth[data-state=normal] #clubHp').filter({hasText:'100'}).waitFor();
  await host.locator('#dismissHints').click();
  await host.getByRole('button',{name:'关闭一次',exact:true}).click();
  assert.equal(await host.locator('.flightHint').isVisible(),false);
  assert.deepEqual(errors,[]);
  const report={browser:browser.version(),zone,wall,tails,soloBar,onlineBar,mobileSecondFinger:['lock','flare'],endsAt:match.endsAt,deaths:[a.stat.deaths,b.stat.deaths],
    newLives:[a.lifeId,b.lifeId],errors};
  await writeFile(resolve(out,'two-pilots.json'),JSON.stringify(report,null,2));
  console.log(report);
} finally {
  Match.prototype.step=step;
  await browser.close();
  await server.close();
}
