import { bindingLabel, matchesBinding, isTypingTarget } from '../../../keybindings.js';
import { FIELD_TOOLS } from '../../../../../shared/invasion/extras/sortie.js';
import { ARROW, aimArrow } from '../../hud/aim.js';
import { describe, actionsFor, flightCue, REASONS } from './actions.js';

const ICON = {
  echo:'M4 23l10-10m-3 0 3-4 5 5-4 3z M9 5Q4 8 6 14 M6 2Q0 6 2 15 M19 6q6 3 3 10 M20 2q10 5 6 16',
  anker:'M4 22L20 6m-8 0h8v8M4 15v7h7M12 24l12-12',
  fuge:'M2 5h23v7H12L8 22H3l3-10H2zM13 16h4l2-4M7 8h13',
  korken:'M3 19l10-9 5 7zM14 9q-2-7 5-5 5-3 5 3 6 4-1 7l-4 1M4 23h21',
  bridge:'M2 9h23M3 17q5-13 12 0 5-13 10 0M3 6v14m22 0V6M3 23h22',
  shield:'M14 2l10 4v8q-2 7-10 10Q5 21 4 14V6zM14 6v13',
  land:'M3 20h22M3 5l4 9 15 3 3-2-8-4-3-7-3-1 1 7-5-1z',
  mirror:'M14 3l8 7-4 11H9L5 10zM1 4l8 5m10 3 8-7M14 21v3',
  winch:'M4 3h20v7H4zM8 3v7m4-7v7m4-7v7m4-7v7m-6 0v5q9 3 3 7-6 4-9-3',
};
const success = {echo:'Beacon armed for the next run',anker:'Cable attached',fuge:'Seam cut',korken:'Plug set',
  winch:'Gun mounted',wall:'Turret online',lever:'Bridge released',detach:'Railgun dropped'};
const set = (el,msg) => { if (el.textContent!==msg) el.textContent=msg; };

export function createPanel(ctx) {
  const doc=globalThis.document;
  if (!doc?.body || !doc.createElement || !globalThis.window) return {};
  const make=(tag,name,parent)=>{
    const node=doc.createElement(tag); node.className=name; parent.appendChild(node); return node;
  };
  const sheet=make('link','',doc.head??doc.body);
  sheet.rel='stylesheet'; sheet.href='/styles/invasion-x-sortie.css';
  const root=make('div','inv-sortie',doc.body);
  root.hidden=true;
  const tip=make('div','ivs-tip',root);
  tip.setAttribute('role','status');
  const use=make('button','ivs-use',root), icon=make('span','ivs-icon',use);
  const key=make('kbd','',use), name=make('b','',use), secs=make('span','ivs-sec',use);
  const next=make('button','ivs-next',root), cycle=make('kbd','',next);
  make('b','',next).textContent='NEXT';
  const pips=make('span','ivs-dots',root);
  const dots=Array.from({length:8},()=>make('i','',pips));
  let measure=0;
  let current=null, list=[], signature='', hint='', until=0, state, user, expires=0, lastIcon, passive=false;
  const vc=()=>ctx.app.vehicleController;
  const available=()=>{
    const input=ctx.input, app=ctx.app;
    return !!ctx.state && ctx.self?.state==='alive' && ctx.player?.alive && !ctx.self?.downed &&
      !['victory','defeat'].includes(ctx.state.phase) && ctx.match?.phase!=='post' && !ctx.cameraOverride &&
      !app.killcam?.active && !app.conquestHud?.bigMap?.open && !app.hud?.settingsOpen && !app.hud?.isBuyMenuOpen?.() &&
      app.session?.gameplayInputEnabled!==false && !input?.wheelActive && !input?.uiCaptured &&
      !input?.handsTaken && !input?.isBuildMode?.() && !input?.isGrenadePouchOpen?.();
  };
  function say(message,ms=2300,error=false) {
    set(tip,message); tip.classList.toggle('is-error',error);
    until=performance.now()+ms;
  }
  function press(change) {
    if (root.hidden || !current || passive || !available()) return;
    if (change) {
      if (list.length<2) return;
      current=list[(list.indexOf(current)+1)%list.length];
      say(describe(current,state,user)[1]);
      return;
    }
    if (current==='land') {
      const c=vc();
      c.falkeDock=c.falkeDock ? null : c.vehicle?.id;
      say(c.falkeDock?'Landing at the Keep':'Manual flight');
      return;
    }
    if (expires>(ctx.serverTime()??0)) return say('Recharging',750);
    ctx.act('inv:x:sortie:'+current);
  }
  function keydown(event) {
    if (root.hidden || passive || event.defaultPrevented || isTypingTarget(event.target) ||
        event.metaKey || event.ctrlKey || event.altKey || !available() || ctx.input?._canReadGameplay?.()===false) return;
    const change=matchesBinding(event,'slot10');
    if (!change && !matchesBinding(event,'slot9') || change && list.length<2) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (!event.repeat) press(change);
  }
  // Take only the two unused kit digits, before Input queues a weapon swap.
  window.addEventListener('keydown',keydown,true);
  for (const button of [use,next]) {
    button.type='button';
    button.addEventListener('pointerdown',e=>{ e.stopPropagation(); e.preventDefault(); if (e.button===0) press(button===next); });
    button.addEventListener('click',e=>{ e.stopPropagation(); if (e.detail===0) press(button===next); });
  }
  return {
    ack(verb,code) {
      if (code==='first') say(verb==='anker'?'Now pin the cable to another target':'Place a second bolt in the same plate');
      else if (code==='ok') say(success[verb]??'Ready',1200);
      else say(REASONS[code]??'Out of reach',2000,true);
    },
    update(now,time,s) {
      const c=vc(), v=c?.vehicle, gun=c?.sortieGun;
      if (!available()) { root.hidden=true; return; }
      state=s; user=s?.field?.users.find(r=>r[0]===String(ctx.selfId));
      const cue=flightCue(v,s?.air,c?.sortieTargets,ctx.mapMeta?.invasion?.lines?.find(o=>o.n===ctx.state.front),
        ctx.state.marks,ctx.units,ctx.state.wave===0);
      passive=!!cue || !!(v?.id==='elster' && gun);
      list=actionsFor(v,c?.isDriver,ctx.player?.pos,s,gun);
      if (!list.length && !passive) { root.hidden=true; signature=''; return; }
      const sig=cue ? cue.label+'|'+cue.note : list.join('|')+':'+passive;
      const changed=sig!==signature;
      if (changed) {
        signature=sig;
        current=list[0]??'gun';
        root.hidden=false;
        root.classList.toggle('ivs-passive',passive);
        root.classList.toggle('ivs-vehicle',!!v);
        next.hidden=pips.hidden=list.length<2;
      }
      root.hidden=false;
      if (changed || now>=measure) {
        measure=now+350;
        const touch=doc.documentElement?.classList?.contains('vb-touch-mode');
        const hud=!touch && doc.querySelector?.(v?'.cq-vehicle':'#ammo')?.getBoundingClientRect?.();
        const offset=hud?.height && hud.top>80 ? Math.round(window.innerHeight-hud.top+10)+'px' : '';
        if (root.style.bottom!==offset) root.style.bottom=offset;
      }
      const [text,note]=cue ? [cue.label,cue.note] : passive ? [(gun[1]==='rail'?'RAIL':'STILT')+'  × '+gun[2],c.soloSalvage?'Fire to brake and shoot':'Gunner controls the weapon'] :
        describe(current,state,user,!!c?.falkeDock);
      if (changed && (v || !FIELD_TOOLS.includes(current))) {
        if (note) say(note,cue?.label==='FORGE'?3900:2400); else until=0;
      }
      hint=note;
      const iconId=cue?'bearing':passive?'fuge':current==='plate'?'shield':current==='lever'?'bridge':current;
      if (lastIcon!==iconId) {
        lastIcon=iconId;
        icon.turn=null;
        icon.innerHTML=cue?ARROW:'<svg viewBox="0 0 28 26" aria-hidden="true"><path d="'+(ICON[iconId]??ICON.winch)+'"/></svg>';
      }
      set(key,passive?'':'['+bindingLabel('slot9')+']');
      set(cycle,'['+bindingLabel('slot10')+']');
      set(name,text);
      if (use.title!==hint) use.title=hint;
      const i=FIELD_TOOLS.indexOf(current);
      expires=(i>=0 && user?.[i+1])||0;
      const seconds=Math.max(0,Math.ceil((expires-time)/1000));
      set(secs,cue ? aimArrow(icon,ctx.camera,v,cue.at)+' M' : seconds?seconds+'s':'');
      root.classList.toggle('ivs-cooling',seconds>0);
      tip.hidden=now>=until;
      for (let j=0;j<dots.length;j++) {
        const d=dots[j], off=j>=list.length;
        if (d.hidden!==off) d.hidden=off;
        d.classList.toggle('is-active',list[j]===current);
      }
    },
    dispose() { window.removeEventListener('keydown',keydown,true); root.remove(); sheet.remove(); },
  };
}
