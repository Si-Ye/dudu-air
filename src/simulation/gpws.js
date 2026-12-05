// Arcade collision warning. All distances and velocities here are in game units (8 m per unit).
// Only the aircraft's swept path matters; a nearby mountain to the side cannot trigger the voice.
export function imminentImpact(point, velocity, noseY, ground, elevation) {
  const {x:vx,y:vy,z:vz}=velocity;
  if (![vx,vy,vz,point.x,point.y,point.z,ground].every(Number.isFinite)) return Infinity;
  const clearance=point.y-ground-.20;
  const diving=noseY < -.88 && vy < -1.2;
  const descending=vy < -.38;
  const horizon=diving?3.2:2.15;
  const seaTime=(point.y-.20)/-vy;
  if(descending && seaTime>=0 && seaTime<=horizon)return seaTime;
  if(Math.hypot(vx,vz)<.75)return descending && clearance>=0 && clearance/-vy<=horizon?clearance/-vy:Infinity;
  for(let t=.15;t<=horizon;t+=.15){
    const h=elevation(point.x+vx*t,point.z+vz*t);
    // A level sea pass has no closure. A ridge actually crossing the flight path does.
    if(point.y+vy*t-.20<=h && (descending || h>ground+.40))return t;
  }
  return Infinity;
}

export class ImpactWarning {
  constructor(){this.reset();}
  reset(){this.active=false;this.danger=0;this.safe=0;this.cooldown=0;this.spoken=false;}
  step(eta,dt){
    if(!Number.isFinite(dt) || dt<=0 || dt>.65){this.reset();return {lamp:false,speak:false};}
    this.cooldown=Math.max(0,this.cooldown-dt);
    if(Number.isFinite(eta)){
      this.danger+=dt;this.safe=0;
      if(eta<.6 || this.danger>=.12)this.active=true;
    }else{
      this.danger=0;this.safe+=dt;
      if(this.safe>=.20){this.active=false;this.spoken=false;}
    }
    const speak=Number.isFinite(eta) && this.active && !this.spoken && !this.cooldown;
    if(speak){this.spoken=true;this.cooldown=7;}
    return {lamp:this.active,speak};
  }
}
