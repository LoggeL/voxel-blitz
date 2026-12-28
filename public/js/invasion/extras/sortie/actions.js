import { FIELD_TOOLS, TOOLS, DROP } from '../../../../../shared/invasion/extras/sortie.js';
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';
import { FALKE_PADS, isFalke, nearKeep } from '../../../../../shared/invasion/flight.js';

const near = (pos, row, r, i=0) => !!row && !!pos &&
  Math.hypot(pos.x-row[i], pos.y-row[i+1], pos.z-row[i+2]) < r;

// Actions are suggestions only. All hits, inventory, ranges and cooldowns
// are resolved again on the server. An empty list leaves the number keys alone.
export function actionsFor(v, driver, pos, s, gun) {
  const b=s?.gear?.b, story=s?.story;
  if (v) {
    if (v.id==='elster' && !gun) return ['winch','wall'];
    if (!driver) return [];
    if (v.id==='biber') return ['bridge'];
    if (v.id==='keiler') return s?.gear?.p ? ['plate'] : ['shield','plate'];
    if (v.id==='last-haul' && story?.t) return ['detach'];
    if (isFalke(v) && nearKeep(v) && v.grounded===false) return ['land'];
    return [];
  }
  const a=[];
  if (near(pos,b,5.25,5)) a.push('lever');
  if (story?.r || near(pos,story?.o,7) || near(pos,story?.m,6)) a.push('mirror');
  if (s?.loot?.d.some(row=>near(pos,row,6.5,2))) {
    if (!gun) a.push('winch');
    a.push('wall');
  }
  return a.concat(FIELD_TOOLS);
}

// The bearing uses only contacts already presented by the game. It
// does not grant a lock. Immediately on entering the Keep, LAND replaces it.
export function flightCue(v,air,targets,front,marks,units,opening=false) {
  if (!isFalke(v) || v.grounded!==false || nearKeep(v)) return null;
  const slot=v.sel?.driver??0;
  if (slot===1 && v.mounts?.[slot]?.[2]===0) return {at:FALKE_PADS[v.id],label:'KEEP',note:'Return to the Keep for missiles'};
  // A spotter can steer a friendly pilot onto a priority target. A mark
  // is a bearing only. The weapon still needs its usual aim or lock.
  let marked, proximity=Infinity;
  for (const [n] of marks??[]) {
    const u=units?.get(n);
    if (!u?.present || u.state===UNIT_STATE.DYING || !(u.hp>0)) continue;
    const flying=u.def.nav==='air';
    if ((slot===1 && !flying) || (slot===2 && flying)) continue;
    const d=Math.hypot(u.x-v.x,u.z-v.z);
    if (d<proximity) { marked=u; proximity=d; }
  }
  if (marked) return {at:marked,label:marked.def.name,note:'Squad target'};
  if (slot!==2) {
    let best=null, nearest=Infinity;
    for (const target of targets??[]) {
      const d=Math.hypot(target.x-v.x,target.y-v.y,target.z-v.z);
      if (d>=nearest || slot===0 && d>340) continue;
      nearest=d; best=target;
    }
    if (best) return {at:best,label:best.name,note:slot===1?'Hold the trigger to lock and fire':''};
  }
  // Only advertise an interception while the actual strip can launch it.
  // Active contacts and squad marks above have priority over a new sortie.
  if (air?.[10]>0 && (slot===1 || (slot===0 && opening))) {
    return {at:{x:air[1],z:air[3]},label:'FORGE',note:slot===1
      ? 'Fly within '+air[10]+' m to draw a VESPER'
      : 'VESPER inside '+air[10]+' m • Select AA missiles'};
  }
  if (slot===2 && air?.[0]) return {at:{x:air[1],z:air[3]},label:air[5]?'HANGAR':'AIRSTRIP',note:'Line up the bomb sight with the fuel tanks'};
  if (front) return {at:front.post,label:front.name,note:''};
  return null;
}

export function describe(action,s,user,recovering) {
  const gear=s?.gear, story=s?.story;
  switch (action) {
    case 'winch': return ['WINCH','Bring ELSTER within '+DROP.range+' m of a dropped gun'];
    case 'wall': return ['MOUNT','Fit the gun on a wall or gate within 55 m'];
    case 'bridge': return gear?.b ? ['RETRACT',gear.b[8]?'Kill the MASON at the latch first':'Pull the deck out from under them']
      : ['BRIDGE','Stop at a gap and point the hull across'];
    case 'lever': return ['PULL PIN','Retract the bridge'];
    case 'shield': return gear?.k ? ['FOLD','Stow the moving shield'] : ['SHIELD','Drive slowly to cover your squad'];
    case 'plate': return gear?.p ? ['RECALL','Recover the steel barricade'] : ['PLANT','Stop to leave the shield in place'];
    case 'detach': return ['UNHITCH','Drop the railgun for the Choir'];
    case 'mirror': return story?.o ? ['OPTICS','Recover VESPER glass'] :
      [story?.m?'REALIGN':'MIRROR','Face an AEGIS pylon in the build zone'];
    case 'land': return recovering ? ['ABORT','Resume manual flight'] : ['LAND','Dock and rearm at the Keep'];
    case 'anker': if (user?.[5]) return ['ANKER 2','Pin it to the ground or a vehicle']; break;
    case 'fuge': if (user?.[6]) return ['FUGE 2','Hit the same plate a little further along']; break;
  }
  return [TOOLS[action]?.name,TOOLS[action]?.hint];
}

export const REASONS = Object.freeze({
  aim:'Aim at terrain or a machine', wall:'No free wall within 55 m', jeep:'Bring an empty ELSTER closer',
  reach:'Move closer',stop:'Stop the vehicle first',gap:'Needs clear space',deployed:'Recall the plate first',
  seat:'Take the driver seat',glass:'Find the crashed VESPER optics',zone:'Stay inside the build zone',
  hands:'Free your hands first',cooldown:'Recharging',welded:'Kill the MASON at the pin first',
  closed:'Wait for the barrel to open',machine:'First hit a moving enemy',anchor:'Pick another anchor closer by',
  blocked:'Winch line blocked',loot:'No gun in range',plate:'Aim at an armour plate',
  barrel:'Aim at a barrel or a gap',ground:'Aim at a ground target',action:'Unavailable',
});
