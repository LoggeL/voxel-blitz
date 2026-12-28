// Run with node tools/invasion/sortie-test.mjs. Real Longwatch geometry,
// GameEngine, damage path, build, crew and wave state. No browser required.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GameEngine } from '../../server/game.js';
import { getMapMeta, createMapState } from '../../shared/world/templates.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { hurtUnit } from '../../server/modes/conquest/invasion/support/blast.js';
import { trace } from '../../server/modes/conquest/invasion/extras/sortie/targeting.js';
import { UNIT_STATE as S } from '../../shared/invasion/wire.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';
import { AIR, PALE, METAL } from '../../shared/world/blocks.js';
import { FIELD_TOOLS, STRIP } from '../../shared/invasion/extras/sortie.js';
import { actionsFor, describe, flightCue } from '../../public/js/invasion/extras/sortie/actions.js';
import { bombImpactCue, seatWeapons } from '../../public/js/ui/conquest-hud-state.js';
import { upgradeCode } from '../../shared/vehicle-upgrades.js';

let checks=0;
function ok(value,message) { assert.ok(value,message); checks++; }
function eq(a,b,message) { assert.deepEqual(a,b,message); checks++; }
const mapMeta=getMapMeta('longwatch');
function scenario(test) {
  const events=[], world=createMapState('longwatch');
  const game=new GameEngine({mode:'conquest',conquestVariant:'invasion',world,mapMeta,
    broadcast(s){events.push(...s.events);}});
  const policy=game.mode.policy, units=policy.units, fleet=game.vehicles.vehicles;
  const run=ms=>{for(let i=0;i<ms-1e-6;i+=TICK_MS)game.step(TICK_MS);};
  run(300);
  policy.waves.phaseEndsAt=1e15;
  game.addClient('pilot','pilot');
  const p=game.entities.get('pilot'),api=units.api;
  const go=(x,z,y=api.topY(x,z))=>Object.assign(p,{x,y,z,hp:100,state:'alive',vx:0,vy:0,vz:0,spawnProtected:false,spawnProtectedUntil:0});
  go(752.5,160.5,34);
  const input=data=>game.applyInput(p.id,{keys:{},yaw:-Math.PI/2,pitch:0,...data});
  const act=(verb,who=p,args=[])=>policy.invasionAction(who,{type:'x',id:'sortie',verb,args});
  function aim(x,y,z) {
    input({yaw:Math.atan2(p.eyeX-x,p.eyeZ-z),pitch:Math.atan2(y-p.eyeY,Math.hypot(p.eyeX-x,p.eyeZ-z))});
    return trace(policy,p,175);
  }
  const get=()=>policy.extras.snapshot()?.x?.sortie??{};
  const sortie=policy.extras.get('sortie');
  const hull=id=>fleet.get(id);
  const spawn=(type,x,z,h=0)=>units.spawn(type,x,api.topY(x,z)+h,z,{force:true,yaw:Math.PI/2});
  const dummy=(type,x,z,y=api.topY(x,z))=>{
    const u=units.spawn(type,x,y,z,{force:true,yaw:Math.PI/2});
    u.behavior={...u.behavior,update(){}}; // stationary, damage/death hooks still live
    return u;
  };
  const hit=(u,dmg,zone)=>hurtUnit({engine:game},u,dmg,p,'test',{cls:'he',zone});
  function place(kind,x,z,y=api.topY(x,z)) {
    const r=policy.structures.place(kind,{x,z,y},0,null,{free:true,instant:true});
    ok(r.ok,kind+' '+r.reason);return r.structure;
  }
  const sit=id=>{
    const v=hull(id);go(v.x+1.5,v.z,v.y);
    ok(game.vehicles.enter(p,id,'driver'),'take '+id);
  };
  const build=n=>{
    Object.assign(policy.waves,{wave:n-1,phase:'build',phaseEndsAt:1e15});run(1500);
  };
  const fx=key=>events.filter(e=>e.kind==='inv_fx').flatMap(e=>e.list).filter(row=>row[0]===key);
  test({game,world,policy,p,units,api,hull,run,go,aim,input,act,get,sortie,spawn,dummy,hit,place,sit,build,fx});
  eq(units.errors,0,'unit hooks');
  eq(policy.extras.lastError,null,'extra hooks');
}

for (const def of UNIT_DEFS.slice(35)) {
  const path=new URL('../../public/assets/invasion/icons/'+def.id+'.svg',import.meta.url);
  ok(readFileSync(path,'utf8').includes('viewBox="0 0 24 24"'),def.id+' has a kill-feed icon');
}
eq(actionsFor(null,false,{},null),FIELD_TOOLS);
eq(actionsFor({id:'falke-1',type:'plane',x:52,z:132,grounded:false},true,null,null),['land']);
eq(actionsFor({id:'falke-1',type:'plane',x:750,z:132,grounded:false},true,null,null),[]);
eq(actionsFor({id:'keiler'},true,null,null),['shield','plate']);
eq(actionsFor({id:'biber'},false,null,null),[]);
const jetRow={id:'falke-2',type:'plane',x:550,y:50,z:150,grounded:false,sel:{driver:1},mounts:[null,[0,0,2],[0,0,2]]};
eq(flightCue(jetRow,null,[{x:530,y:51,z:158,name:'VESPER'}]).label,'VESPER');
eq(flightCue({...jetRow,sel:{driver:2}},[1,953.5,33,64.5]).label,'AIRSTRIP');
eq(flightCue({...jetRow,mounts:[null,[0,0,0]]}).label,'KEEP');
const stripCue=[75,953.5,33,64.5,0,0,0,933.5,33,64.5,310];
eq(flightCue(jetRow,stripCue,[]).label,'FORGE');
ok(flightCue(jetRow,stripCue,[]).note.includes('310 m'));
eq(flightCue(jetRow,[...stripCue.slice(0,10),0],[]),null,'spent interception');
eq(flightCue(jetRow,stripCue,[{x:530,y:51,z:158,name:'VESPER'}]).label,'VESPER');
const cannon={...jetRow,sel:{driver:0}};
eq(flightCue(cannon,stripCue,[],null,null,null,true).label,'FORGE');
eq(flightCue(cannon,stripCue,[]),null,'gun points to the front in later waves');
const bomber={...jetRow,sel:{driver:2}};
const reloading={...bomber,mounts:[null,[0,0,0],[0,0,0,0,80]]};
const [,missiles,bombs]=seatWeapons(reloading,'driver');
ok(missiles.needsPad && !bombs.needsPad,'only the missile row should point to the Keep');
eq(bombs.reload,.8,'show the server timer on the bomb row');
const countdown=row=>bombImpactCue(row,'driver',bombs,{projector:{}}).rearmSeconds;
eq(countdown(reloading),8,'empty bomb sight shows seconds until the next drop');
eq(countdown({...reloading,upg:upgradeCode('plane','quick_rearm')}).toFixed(1),'4.8','countdown uses the active upgrade');
eq(countdown({...reloading,id:'alpha-plane'}),undefined,'keep the standard Conquest sight');
eq(flightCue(reloading,stripCue).label,'AIRSTRIP','stay on course while bombs reload');
const tagged=new Map([[4,{present:true,x:622,z:164,hp:1,def:{name:'STILT',nav:'heavy'}}]]);
const marks=[[4,'scout']];
eq(flightCue(reloading,stripCue,[],null,marks,tagged).label,'STILT','keep the marked ground target during reload');
eq(flightCue(bomber,[1,953.5,33,64.5],[],null,marks,tagged).label,'STILT');
eq(flightCue(jetRow,null,[],null,marks,tagged),null,'ground marks do not distract an AA pilot');
tagged.get(4).hp=0;
eq(flightCue(bomber,[1,953.5,33,64.5],[],null,marks,tagged).label,'AIRSTRIP','discard spent marks');
eq(describe('fuge',null,[0,0,0,0,0,0,1])[0],'FUGE 2');

scenario(({p,act,aim,run,dummy,spawn,fx,get,sortie,units})=>{
  const w=dummy('warden',763.5,160.5);
  eq(aim(w.x,w.y+1,w.z).zone,'shield');
  ok(!act('echo',p,['1','2','3']).ok,'the client cannot supply an impact point');
  run(180);
  ok(act('echo').ok); ok(sortie.hasEcho());
  eq(get().field.tags[0][0],'echo');
  run(200);eq(act('echo').reason,'cooldown');
  const attacker=spawn('vesper',849.5,162,20);
  run(2700);
  ok(fx('x_sortie_echo').some(([,n,x,,z])=>n===attacker.n && Math.hypot(x-w.x,z-w.z)<1.1),'the inbound jet accepts the decoy');
  ok(!sortie.hasEcho(),'only one run per beacon');
  units.kill(attacker,{silent:true});
  aim(w.x,w.y+1,w.z-.2);ok(act('fuge').first);run(450);
  aim(w.x,w.y+1,w.z+.28);ok(act('fuge').ok);
  ok(get().field.tags.some(([k])=>k==='bare'));
  ok(w.data._baredUntil>0);
  run(250);
  aim(w.x,w.y+1,w.z);ok(act('anker').first);run(460);
  aim(756,32,158);ok(act('anker').ok);
  ok(get().field.tags.some(([k])=>k==='rope'));
  const hp=w.hp;
  run(1250);
  ok(w.hp<hp,'the cable pulls and hurts its anchor');
  ok(!get().field.tags.some(([k])=>k==='rope'));
});

scenario(({api,act,aim,run,dummy,sortie,get,world,policy})=>{
  const c=dummy('carillon',768.5,160.5);
  aim(c.x,c.y+1,c.z);eq(act('korken').reason,'closed');run(200);
  api.setState(c,S.WINDUP,5000);
  eq(aim(c.x,c.y+2.6,c.z)?.zone,'pipes');
  const hp=c.hp;
  ok(act('korken').ok);eq(get().field.tags[0][0],'korken');
  ok(sortie.backfire(c));ok(c.hp<hp);ok(!sortie.backfire(c),'one backfire only');
  run(8500);
  const spot=aim(758,33,160).wall;
  ok(act('korken').ok,'seal a firing slit');
  eq(world.getBlock(spot.x,spot.y+1,spot.z),PALE);
  policy.structures.setBlock(spot.x,spot.y+1,spot.z,AIR);
  run(100);eq(world.getBlock(spot.x+1,spot.y+1,spot.z),AIR,'breaking foam opens the patch');
});

scenario(({api,run,place,spawn,units})=>{
  const tower=place('mgturret',766,160);
  const g=spawn('gargoyle',772.5,160.5,8);
  run(1700);
  eq(tower.data.gargoyle,g.id,'jammed turret');
  api.hurtPart(g,'clawL',999);
  ok(!tower.data.gargoyle);
  tower.data.turret.yaw+=1;
  run(200);eq(g.motion?.kind,'crash','the freed turntable flings it off');
  units.kill(g,{silent:true});
  const other=spawn('gargoyle',772.5,160.5,8);run(1600);
  eq(tower.data.gargoyle,other.id);
  units.kill(other,{silent:true});
  ok(!tower.data.gargoyle,'cleanup also frees the ring');
});

scenario(({spawn,units,run})=>{
  const plane=spawn('matins',881.5,160.5,16);run(100);
  eq(plane.data.marks.length,4);
  const bounces=new Set();
  for(let i=0;i<55;i++){
    run(100);
    const bell=units.list().find(u=>u.type==='clapper');
    if(bell) bounces.add(bell.data.i);
  }
  eq([...bounces],[0,1,2,3]);
  ok(plane.data.empty&&!units.list().some(u=>u.type==='clapper'),'fourth contact detonates');
});
scenario(({place,spawn,units,policy,run,hit,fx})=>{
  const catapult=place('trebuchet',821,160), pile=catapult.data.gun.pile;
  const count=pile.length;
  const b=spawn('matins',881.5,160.5,16);run(300);
  const q=b.data.marks[0];
  for(let x=829;x<=831;x++)for(let z=159;z<=161;z++)for(let y=q.y-4;y<q.y;y++)policy.structures.setBlock(x,y,z,AIR);
  run(3500);
  const m=units.list().find(u=>u.type==='clapper');
  ok(m?.data.fuse>policy.now);
  ok(fx('banner').some(row=>row[2]==='BELL CAUGHT'));
  ok(hit(m,260,'fuse'));
  eq(pile.length,count+1);eq(pile.at(-1),2,'disarmed bell becomes a heavy load');
});

scenario(({api,run,get,spawn,hit,sortie,policy})=>{
  eq(get().air[10],310,'airport can scramble');
  const jet=spawn('vesper',915,78,22);
  eq(get().air[10],0,'no interception while another jet is out');
  hit(jet,180,'hull');
  const hp=jet.hp, engine=jet.partHp.engineL;
  api.hurtPart(jet,'engineL',999);
  eq(jet.data.phase,'return');
  eq(get().air[5],jet.n);
  run(2250);
  eq(jet.x,STRIP.padX);
  const remaining=get().air[6]-policy.now;
  ok(remaining>2000&&remaining<STRIP.repairMs);
  run(remaining+240);
  eq(jet.hp,hp,'no health reset');
  eq(jet.partHp.engineL,engine/2);
  eq(jet.data.refitted,true);
  eq(get().air[5],0);
  const hasFlight=n=>policy.waves._plan(n).pushes.some(s=>s.units.includes('vesper'));
  ok(hasFlight(7));
  const station=sortie.airstrip.station();
  hit(station,8000,'fuel');
  eq(get().air,[0,7]);
  ok(!hasFlight(7),'early raid suppresses first air attack');
  // Later waves draw from a weighted roster. Check that the shut-down
  // rule itself does not erase the next eligible draw.
  const next={wave:8,pushes:[{units:['moth','vesper']}]};
  sortie.airstrip.onPlan(next);
  eq(next.pushes[0].units,['moth','vesper'],'the schedule continues');
  sortie.airstrip.onWave(7);ok(!sortie.airstrip.station());
  sortie.airstrip.onWave(8);ok(sortie.airstrip.station()?.alive);
});

scenario(({api,aim,act,run,p,go,hit,get,sortie,spawn,dummy,units})=>{
  const first=spawn('vesper',766,160,20);
  units.kill(first,{attacker:p});run(200);
  const o=get().story?.o;
  ok(o && !act('mirror').ok,'must collect optics in person');
  run(220);go(o[0],o[2]);ok(act('mirror').ok);
  ok(get().story.r);
  go(620.5,160.5);run(220);eq(act('mirror').reason,'zone');
  go(803.5,160.5);run(220);
  const target=dummy('aegis',860.5,156.5);
  aim(target.x,target.y+1,target.z);
  ok(act('mirror').ok);eq(get().story.m[6],1);
  const m=sortie.aimLine();ok(m);
  ok(!sortie.redirect(m.x+10,m.z),'near miss leaves the mirror');
  ok(sortie.redirect(m.x,m.z));
  eq(target.hp,0);ok(!sortie.redirect(m.x,m.z),'single use');
  units.kill(spawn('vesper',768,160,20),{attacker:p});
  ok(!get().story?.o,'one optic per match');
});

scenario(({game,api,hit,dummy,sit,input,p,act,get,fx,run,hull})=>{
  const disarm=(z,barrel=false)=>{
    const u=dummy('stilt',762.5,z);
    for(const id of ['kneeL','kneeR',...(barrel?['gun']:[])]) api.hurtPart(u,id,999);
    ok(hit(u,6000,'core'));return u;
  };
  disarm(183.5,true);ok(!get().loot,'broken cannon cannot be mounted');
  disarm(179.5);eq(get().loot.d.length,1);
  eq(act('winch').reason,'loot'); // too far on foot
  run(220);sit('elster');
  ok(act('winch').ok);eq(get().loot.g[0][2],36);
  const w=dummy('warden',768.5,179.5),hp=w.hp;
  for(let i=0;i<10;i++){input({pitch:-.095,wantFire:true});run(100);}
  const n=fx('x_sortie_gun').length;
  ok(w.hp<hp && n>=2,'solo driver fires the recovered gun');
  eq(get().loot.g[0][2],36-n);
  ok(hull('elster').sortieLimit<1);
  disarm(185.5);eq(get().loot.d.length,0,'one salvage per wave');
  game.addClient('crew','crew');
  const crew=game.entities.get('crew'),jeep=hull('elster');
  Object.assign(crew,{x:jeep.x+1.5,y:jeep.y,z:jeep.z,hp:100,state:'alive'});
  ok(game.vehicles.enter(crew,jeep.id,'gunner'));
  const ammo=get().loot.g[0][2];
  for(let i=0;i<8;i++){input({wantFire:true});run(100);}
  eq(get().loot.g[0][2],ammo,'the driver yields to the gunner');
  eq(jeep.sortieLimit,0);
  for(let i=0;i<5;i++){
    game.applyInput(crew.id,{keys:{},yaw:-Math.PI/2,pitch:-.095,wantFire:true});run(100);
  }
  ok(get().loot.g[0][2]<ammo);
});

scenario(({place,sortie,dummy,go,run,act,fx,get,policy})=>{
  const wall=place('wall',758,155), drop=sortie.dropGun({x:755.5,y:34,z:155.5});
  const enemy=dummy('carillon',768.5,160.5),hp=enemy.hp;
  go(drop.x,drop.z);ok(act('wall').ok);eq(get().loot.g[0][3],1);
  run(900);ok(fx('x_sortie_gun').length>=1 && enemy.hp<hp,'wall mount fires autonomously');
  policy.structures.remove(wall.id);run(200);ok(!get().loot,'destroyed wall loses its mount');
});

scenario(({world,game,policy,dummy,p,act,get,sit,run,build,hull,sortie})=>{
  ok(hull('biber').padInactive && hull('keiler').padInactive);
  build(2);ok(hull('biber').hp>0 && hull('keiler').padInactive);
  build(3);ok(hull('keiler').hp>0);
  // A real trench, even though a full line is still in defenders' hands.
  for(let x=775;x<782;x++)for(let z=132;z<139;z++)for(let y=29;y<=37;y++)policy.structures.setBlock(x,y,z,AIR);
  eq(act('bridge').reason,'seat');run(200);sit('biber');
  ok(act('bridge').ok);
  eq(world.getBlock(778,32,135),METAL);
  const b=get().gear.b;
  const welder=dummy('mason',b[5],b[7]);
  run(870);eq(act('bridge').reason,'welded');
  policy.units.kill(welder,{silent:true});run(420);
  const invader=dummy('warden',778.5,135.5,33);
  ok(act('bridge').ok);eq(invader.hp,0);
  eq(world.getBlock(778,32,135),AIR);
  ok(game.vehicles.exit(p));sit('keiler');run(900);
  const k=hull('keiler');
  ok(act('shield').ok);eq(k.sortieLimit,3.2);
  ok(sortie.covers(k.x+15,k.y+2,k.z,k.x-4,k.y+2,k.z)>0);
  eq(sortie.covers(k.x-15,k.y+2,k.z,k.x+8,k.y+2,k.z),null,'back remains exposed');
  eq(sortie.covers(k.x+15,k.y+2,k.z+8,k.x-4,k.y+2,k.z+8),null,'the enemy can flank');
  const attacker=dummy('stilt',k.x+15,k.z);
  const missile=policy.units.api.missile(attacker,{from:[k.x+12,k.y+2,k.z],target:[k.x-4,k.y+2,k.z],speed:32,radius:1,damage:20});
  run(900);
  ok(!policy.units.ordnance.includes(missile) && Math.abs(missile.x-k.x-3.85)<.3, 'plate intercepts a live rocket');
  ok(act('plate').ok);eq(k.sortieLimit,0);
  eq(world.getBlock(743,35,179),METAL);
  run(900);ok(act('plate').ok);eq(world.getBlock(743,35,179),AIR);
});

scenario(({policy,get,hull,sit,run,api,act,spawn})=>{
  policy.lines.front=3;run(1450);
  eq(get().story.t,1);
  sit('last-haul');ok(act('detach').ok);
  const [x,,z]=get().story.lost;
  eq(hull('last-haul').sortieLimit,0);
  ok(policy.waves._plan(5).pushes.some(q=>q.units.includes('pallbearer')));
  const walker=spawn('pallbearer',x+2,z);
  run(350);eq(walker.data.weapon,'rail');ok(!get().story?.lost);
  api.hurtPart(walker,'clawL',999);ok(!get().loot);
  api.hurtPart(walker,'clawR',999);
  eq(get().loot.d[0][1],'rail');eq(walker.data.weapon,null);
});
scenario(({policy,get,hull,sit,run})=>{
  policy.lines.front=3;run(1450);sit('last-haul');
  const v=hull('last-haul');
  Object.assign(v,{x:485.5,y:policy.units.api.topY(485.5,142.5),z:142.5});
  run(130);eq(get().story?.t,0);
  eq(get().loot.d[0][1],'rail','northern crossing saves the railgun');
});

console.log('Invasion sorties:',checks,'checks on Longwatch');
