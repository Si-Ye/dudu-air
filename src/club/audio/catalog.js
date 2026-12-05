import cruiseUrl from '../../../assets/audio/engine/cruise.ogg';
import boostUrl from '../../../assets/audio/engine/boost.ogg';
import windUrl from '../../../assets/audio/environment/wind.ogg';
import cloudUrl from '../../../assets/audio/environment/cloud.ogg';
import flybyUrl from '../../../assets/audio/environment/flyby.ogg';
import aheadUrl from '../../../assets/audio/environment/terrain-ahead.ogg';
import aheadPrefixUrl from '../../../assets/audio/environment/ahead-prefix.ogg';
import sinkRateUrl from '../../../assets/audio/environment/sink-rate.ogg';
import terrainUrl from '../../../assets/audio/environment/terrain.ogg';
import lowUrl from '../../../assets/audio/environment/low.ogg';
import seaUrl from '../../../assets/audio/environment/sea.ogg';
import splashUrl from '../../../assets/audio/environment/splash.ogg';
import collisionUrl from '../../../assets/audio/environment/collision.ogg';
import gunUrl from '../../../assets/audio/combat/gun.ogg';
import missileUrl from '../../../assets/audio/combat/missile.ogg';
import missileFlightUrl from '../../../assets/audio/combat/missileFlight.ogg';
import explosionUrl from '../../../assets/audio/combat/explosion.ogg';
import flareUrl from '../../../assets/audio/combat/flare.ogg';
import lockUrl from '../../../assets/audio/combat/lock.ogg';
import lockedUrl from '../../../assets/audio/combat/locked.ogg';
import targetedUrl from '../../../assets/audio/combat/targeted.ogg';
import incomingUrl from '../../../assets/audio/combat/incoming.ogg';
import divertUrl from '../../../assets/audio/combat/divert.ogg';
import failedUrl from '../../../assets/audio/combat/failed.ogg';
import hitUrl from '../../../assets/audio/combat/hit.ogg';
import hurtUrl from '../../../assets/audio/combat/hurt.ogg';
import killUrl from '../../../assets/audio/combat/kill.ogg';
import crashUrl from '../../../assets/audio/combat/crash.ogg';
import jumpUrl from '../../../assets/audio/character/jump.ogg';
import openUrl from '../../../assets/audio/character/open.ogg';
import landUrl from '../../../assets/audio/character/land.ogg';
import stepUrl from '../../../assets/audio/character/step.ogg';
import paddleUrl from '../../../assets/audio/character/paddle.ogg';
import clickUrl from '../../../assets/audio/ui/click.ogg';
import joinUrl from '../../../assets/audio/ui/join.ogg';
import leaveUrl from '../../../assets/audio/ui/leave.ogg';
import readyUrl from '../../../assets/audio/ui/ready.ogg';
import countdownUrl from '../../../assets/audio/ui/countdown.ogg';
import startUrl from '../../../assets/audio/ui/start.ogg';
import respawnUrl from '../../../assets/audio/ui/respawn.ogg';
import winUrl from '../../../assets/audio/ui/win.ogg';
import lossUrl from '../../../assets/audio/ui/loss.ogg';
import drawUrl from '../../../assets/audio/ui/draw.ogg';
import disconnectUrl from '../../../assets/audio/ui/disconnect.ogg';
import reconnectUrl from '../../../assets/audio/ui/reconnect.ogg';
import stuntUrl from '../../../assets/audio/ui/stunt.ogg';
import ringUrl from '../../../assets/audio/ui/ring.ogg';

export const clips = {
  cruise: [cruiseUrl, 'engine'],
  boost: [boostUrl, 'engine'],
  wind: [windUrl, 'environment'],
  cloud: [cloudUrl, 'environment'],
  flyby: [flybyUrl, 'environment'],
  terrainAhead:[aheadUrl,'environment'],
  aheadPrefix:[aheadPrefixUrl,'environment'],
  pullUp: [lowUrl, 'environment'],
  sinkRate: [sinkRateUrl, 'environment'],
  terrain: [terrainUrl, 'environment'],
  sea: [seaUrl, 'environment'],
  splash: [splashUrl, 'environment'],
  collision: [collisionUrl, 'environment'],
  gun: [gunUrl, 'combat'],
  missile: [missileUrl, 'combat'],
  missileFlight: [missileFlightUrl, 'combat'],
  explosion: [explosionUrl, 'combat'],
  flare: [flareUrl, 'combat'],
  lock: [lockUrl, 'combat'],
  locked: [lockedUrl, 'combat'],
  targeted: [targetedUrl, 'combat'],
  incoming: [incomingUrl, 'combat'],
  divert: [divertUrl, 'combat'],
  failed: [failedUrl, 'combat'],
  hit: [hitUrl, 'combat'],
  hurt: [hurtUrl, 'combat'],
  kill: [killUrl, 'combat'],
  crash: [crashUrl, 'combat'],
  jump: [jumpUrl, 'character'],
  open: [openUrl, 'character'],
  land: [landUrl, 'character'],
  step: [stepUrl, 'character'],
  paddle: [paddleUrl, 'character'],
  click: [clickUrl, 'ui'],
  join: [joinUrl, 'ui'],
  leave: [leaveUrl, 'ui'],
  ready: [readyUrl, 'ui'],
  countdown: [countdownUrl, 'ui'],
  start: [startUrl, 'ui'],
  respawn: [respawnUrl, 'ui'],
  win: [winUrl, 'ui'],
  loss: [lossUrl, 'ui'],
  draw: [drawUrl, 'ui'],
  disconnect: [disconnectUrl, 'ui'],
  reconnect: [reconnectUrl, 'ui'],
  stunt: [stuntUrl, 'ui'],
  ring: [ringUrl, 'ui'],
};
