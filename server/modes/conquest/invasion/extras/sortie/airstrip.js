import { isFalke } from '../../../../../../shared/invasion/flight.js';
import { STRIP, isHomeMap, xyz, flat } from '../../../../../../shared/invasion/extras/sortie.js';
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

const ALARM_RANGE = 310;

// A static enemy is a normal shootable target but never part of a wave's
// mobile count. Cut the next flight out of the roster before it queues.
export function createAirstrip(policy) {
  let station, skip, pad, hangar, booked, scrambled, scan;
  const active = () => isHomeMap(policy.mapMeta);
  const api = () => policy.units.api;
  const banner = (tag, title, detail, p) => api().fx('banner', tag, title, detail, 'own', 3900, p.x, p.z, 0, 3);

  function open(wave) {
    if (!active() || station?.alive || wave <= skip || wave < 1) return;
    const { x,z,padX,padZ } = STRIP;
    pad = { x:padX, y:api().topY(padX,padZ)+.24, z:padZ };
    station = policy.units.spawn('aerodrome', x, api().topY(x,z), z, { yaw: Math.PI/2, elite:false });
  }
  // A volunteer interceptor can start a dogfight on the very first
  // flight. The ordinary infantry game still gets its first run on wave 7.
  // One alarm per match, with no free strafing run against the defenders.
  function alarmReady() {
    return !scrambled && station?.alive && pad && policy.waves.wave<7 &&
      !hangar && !api().partLost(station,'flak') && !policy.units.countOf('vesper');
  }
  function alarm() {
    if (api().now<scan) return;
    scan=api().now+200;
    if (!alarmReady()) return;
    for (const v of policy.engine.vehicles?.vehicles?.values()??[]) {
      if (!isFalke(v) || !v.occupantId || v.hp<=0 || v.grounded || v.flaresUntil>api().now || flat(v,station)>ALARM_RANGE) continue;
      const pilot=policy.engine.entities.get(String(v.occupantId));
      if (!pilot || pilot.bot || pilot.state!=='alive') continue;
      const jet=policy.units.spawn('vesper',pad.x,pad.y+7,pad.z,
        {yaw:Math.atan2(pad.x-v.x,pad.z-v.z),elite:false,data:{scramble:v.id}});
      if (!jet) return;
      scrambled=true;
      banner('scramble','VESPER • INTERCEPT','TARGETING '+v.id.replace('-',' ').toUpperCase(),pad);
      return;
    }
  }
  function abort(u) {
    if (hangar === u) { hangar = null; booked = 0; }
  }
  function book(u) {
    if (!station?.alive || !pad || u.data.scramble || u.data.refitted || hangar?.alive || flat(u,pad)>320 || u.data.passes>=2) return false;
    hangar = u; booked = 0;
    u.data.phase = 'return';
    u.data.expires = api().now + 33300;
    api().setState(u,S.SPECIAL);
    banner('repairs', 'VESPER • ONE ENGINE', 'RETURNING TO THE FORGE', pad);
    return true;
  }
  function service(u, dt) {
    if (hangar !== u || !station?.alive || !pad) { abort(u); api().kill(u, { silent:true }); return; }
    const a=api(), d=u.data, now=a.now;
    if (flat(u,pad)>1.6) {
      a.hover(u,dt,{...pad,altitude:flat(u,pad)<23 ? 5 : 20,speed:39});
      return;
    }
    u.x=pad.x; u.z=pad.z; u.vx=u.vz=0;
    u.yaw = Math.PI/2;
    u.aimYaw=u.yaw; u.aimPitch=0;
    if (u.y>pad.y+.05) { u.vy=-10; u.y=Math.max(pad.y, u.y-10*dt); return; }
    u.vy=0;
    if (!booked) {
      booked=now+STRIP.repairMs;
      banner('repairs', 'VESPER • GROUNDED', 'HIT THE HANGAR NOW', pad);
      return;
    }
    if (now<booked) return;
    // Keep id, accumulated hull damage and kill credit. Only the missing
    // turbine comes back, with half its original health. One final sortie.
    u.hpZones.forEach((zone, i) => {
      if (!(u.parts & (1<<i))) return;
      u.parts &= ~(1<<i);
      u.partHp[zone.id]=zone.hp*u.hpScale*.5;
    });
    Object.assign(d, { refitted:true, passes:1, phase:'inbound', setup:null, expires:now+21000 });
    a.setState(u,S.MOVE);
    abort(u);
  }
  function onUnitDead(u, { silent }) {
    abort(u);
    if (u !== station) return;
    station=null;
    if (silent) return;
    // A very early raid banks its reward for the first scheduled flight.
    skip=Math.max(7,policy.waves.wave+1);
    if (hangar?.alive) {
      const victim=hangar;
      if (booked || flat(victim,pad)<18) api().crash(victim,{radius:5,damage:50,units:250});
      abort(victim);
    }
    banner('airstrip', 'FORGE • FUEL CUT', 'NO VESPER THROUGH WAVE ' + skip, u);
    api().explode(u.x,u.y+1,u.z,{radius:8,damage:38,units:455,owner:u,terrain:2,style:'rocket'});
  }
  function onPlan(plan) {
    if (!skip || plan.wave>skip) return;
    for (const push of plan.pushes) push.units=push.units.filter(id=>id!=='vesper');
    if (plan.fresh) plan.fresh=plan.fresh.filter(id=>id!=='vesper');
  }
  return {
    reset() { station=null; skip=0; pad=null; hangar=null; booked=0; scrambled=false; scan=0; },
    onWave(n) { open(n); },
    tick() {
      alarm();
      if (hangar && (!hangar.alive || hangar.motion?.kind==='crash')) abort(hangar);
    },
    onPlan, onUnitDead, book, service, abort,
    blocked: wave => skip>0 && wave<=skip,
    station: () => station,
    snapshot() {
      if (!active() || (!station && !skip)) return null;
      return station?.alive ? [station.n,...xyz(station),station.parts,hangar?.n??0,Math.round(booked),...xyz(pad),alarmReady()?ALARM_RANGE:0] : [0,skip];
    },
  };
}
