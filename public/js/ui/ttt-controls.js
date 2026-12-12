import { TTT_GRENADE_CAP } from '../../../shared/ttt.js';
import { TRAP_RULES } from '../../../shared/world/traps.js';
import { GRENADE_TYPE_IDS } from '../../../shared/grenade-rules.js';
import { TttRadar } from './ttt-radar.js';
import { el, WEAPON_NAMES, THROWABLE_NAMES } from './hud-support.js';
import { bindingLabel, promptLabel, matchesBinding } from '../keybindings.js';
export class TttControls {
  constructor(game) {
    this.game=game;
    this.radar=new TttRadar();
    // The root is only the role chip; key prompts are a separate, contextual stack.
    this.root=el('div','vb-ttt-controls',document.body);
    this.root.id='ttt-controls';
    this.roleLabel=el('strong','vb-ttt-role',this.root);
    this.info=el('p','vb-ttt-objective',this.root);
    this.gearInfo=el('p','vb-ttt-gear-status',this.root);
    this.trapInfo=el('p','vb-ttt-trap-list',this.root,'ttt-trap-list');this.trapInfo.setAttribute('aria-live','polite');
    this.prompts=el('div','vb-ttt-prompts',this.root);
    this.report=el('p','vb-ttt-body-report',this.prompts,'ttt-body-report');
    this.report.setAttribute('aria-live','polite');
    const prompt=(id,onclick)=>{
      const button=el('button','vb-ttt-prompt',this.prompts,id);button.onclick=onclick;
      return {button,key:el('kbd','',button),label:el('span','',button)};
    };
    this.prompt={inspect:prompt('ttt-inspect',()=>this.examine()),pickup:prompt('ttt-pickup',()=>this.take()),
      // Traitor traps: the nearest button in reach (traitors only).
      trap:prompt('ttt-trap',()=>this.fire()),drop:prompt('ttt-drop',()=>this.send('ttt:drop'))};
    this.inspect=this.prompt.inspect.button;this.pickup=this.prompt.pickup.button;
    this.trapButton=this.prompt.trap.button;this.drop=this.prompt.drop.button;
    this.key=event=>{
      if(event.repeat||event.target?.closest('input,textarea,select')||!game.session.gameplayInputEnabled||game.hud.isBuyMenuOpen())return;
      if(matchesBinding(event,'interact')){
        const act=this.interactAction();
        if(act==='inspect')this.examine();
        else if(act==='pickup')this.take();
        else if(act==='trap')this.fire();
      }
      if(matchesBinding(event,'dropWeapon'))this.send('ttt:drop');
    };
    document.addEventListener('keydown',this.key);
  }
  /** What the interact key does right now; an unidentified body goes before a pickup. */
  interactAction() {
    if(this.body&&!this.inspect.disabled&&(!this.body.identified||this.pickup.disabled))return 'inspect';
    if(this.nearest&&!this.pickup.disabled)return 'pickup';
    return this.trap&&!this.trapButton.disabled?'trap':'';
  }
  send(request) {
    const g=this.game;
    if(g.input?.wheelActive)return;
    if(g.running&&g.selfRow?.state==='alive'&&g.matchState?.mode==='ttt'&&['prep','live'].includes(g.matchState.phase))g.net?.buyWeapon(request);
  }
  examine() { if(this.body&&!this.inspect.disabled)this.send(`ttt:inspect:${this.body.id}`); }
  take() { if(this.nearest&&!this.pickup.disabled)this.send(`ttt:pickup:${this.nearest.id}`); }
  /**
   * The browser's only trap path: outside S&D and Bastion repair the client
   * zeroes `keys.interact`, so examine/pickup presses near a button never fire
   * it. The server's raw interact-edge path serves protocol clients and tests.
   */
  fire() { if(this.trap&&!this.trapButton.disabled)this.send(`ttt:trap:${this.trap.id}`); }
  trapTriggered(event) { if(this.game.selfRow?.ttt?.role==='traitor'){this.note=`${event.name} ausgelöst`;this.noteUntil=Date.now()+4000;} }
  sync(match,self,players) {
    this.root.hidden=match?.mode!=='ttt'||match.phase==='post';
    if(this.root.hidden)return;
    // A spectator keeps the chip for his standing, karma and damage factor. His row still sits at the
    // death spot, so nothing there is in reach: no prompt or body report follows him.
    const spectator=self?.state==='dead',actor=spectator?null:self;
    this.root.dataset.role=spectator?'spectator':self?.ttt?.role||'';
    const rows=match.weaponPickups||[];
    const usable=p=>p.grenade?(self?.grenades?.[GRENADE_TYPE_IDS.indexOf(p.grenade)]||0)<TTT_GRENADE_CAP:!self?.owned?.length;
    this.nearest=actor?rows.filter(p=>Math.hypot(p.x-self.x,p.y-self.y,p.z-self.z)<=2.4)
      .sort((a,b)=>Number(usable(b))-Number(usable(a))||Math.hypot(a.x-self.x,a.z-self.z)-Math.hypot(b.x-self.x,b.z-self.z))[0]:null;
    this.body=actor?(match.corpses||[]).filter(p=>Math.hypot(p.x-self.x,p.y-self.y,p.z-self.z)<=2.4)
      .sort((a,b)=>Math.hypot(a.x-self.x,a.z-self.z)-Math.hypot(b.x-self.x,b.z-self.z))[0]:null;
    this.inspect.disabled=!this.body||self?.state!=='alive'||match.phase!=='live';
    this.inspect.hidden=this.inspect.disabled;
    const setPrompt=(name,label)=>{this.prompt[name].label.textContent=label;};
    setPrompt('inspect',`${this.body?.identified?this.body.name:'Unbekannte Leiche'} untersuchen`);
    this.report.hidden=!this.body?.identified;
    this.report.textContent=this.body?.identified?`${this.body.name} · ${this.body.role==='traitor'?'TRAITOR':'INNOCENT'} · Todesursache: ${(this.body.weapon==='c4'?'C4':this.body.weapon==='trap'?'Falle':WEAPON_NAMES[this.body.weapon]||THROWABLE_NAMES[this.body.weapon]||'Umgebung')}`:'';
    const traps=self?.ttt?.traps||[];
    this.trap=actor?traps.filter(t=>Math.hypot(t.x+.5-self.x,t.z+.5-self.z)<=TRAP_RULES.useRange&&Math.abs(t.y-self.y)<=1.2)
      .sort((a,b)=>Math.hypot(a.x+.5-self.x,a.z+.5-self.z)-Math.hypot(b.x+.5-self.x,b.z+.5-self.z))[0]:null;
    const trapState=t=>t.state==='ready'?'bereit':t.state==='cooldown'?`in ${t.cooldown} s`:'verbraucht';
    this.trapButton.hidden=!this.trap;
    this.trapButton.disabled=!this.trap||this.trap.state!=='ready'||self?.state!=='alive'||match.phase!=='live';
    setPrompt('trap',this.trap?`Falle: ${this.trap.name} · ${trapState(this.trap)}`:'');
    const note=this.note&&Date.now()<this.noteUntil?this.note:'';
    this.trapInfo.hidden=!traps.length;
    // The full roster with details lives in the traitor shop; the chip only counts.
    this.trapInfo.textContent=traps.length?note||`Fallen: ${traps.filter(t=>t.state==='ready').length}/${traps.length} bereit`:'';
    const weapon=self?.owned?.[0];
    const allies=self?.ttt?.allies?.filter(id=>id!==self.id).map(id=>players.find(p=>p.id===id)?.name).filter(Boolean);
    const role=spectator?'spectator':match.phase==='prep'?'':self?.ttt?.role||'';
    this.roleLabel.textContent={traitor:'TRAITOR',innocent:'INNOCENT',spectator:'ZUSCHAUER'}[role]||'';
    this.roleLabel.hidden=!role;
    // A death before the roles exist costs nothing: the server brings him back at the round start.
    this.info.textContent=spectator?(match.phase==='prep'?'Rundenstart abwarten':'Nächste Runde abwarten'):match.phase==='prep'?(players.filter(p=>p.state==='alive').length<2?'Waffen suchen. Mindestens 2 Spieler für die Rollenvergabe.':'Waffen suchen. Noch keine Rollen, noch kein Schaden.'):
      role==='traitor'?'Eliminiere die Innocents.':'Finde und stoppe die Traitors.';
    const gear=[];
    if(role==='traitor')gear.push(`${self.ttt.credits} Credits`);
    gear.push(`Karma: ${self?.karma ?? 1000}`,`Schaden: ${Math.round((self?.ttt?.damageFactor ?? 1) * 100)} %`);
    if(role==='traitor'&&allies?.length)gear.push(`Verbündete: ${allies.join(', ')}`);
    // Touch has no key to name: the gear opens from the BUY button.
    const buyKey=promptLabel('buy',{touch:'BUY'});
    if(self?.ttt?.c4)gear.push(`C4 bereit · ${buyKey} zum Platzieren`);
    if(self?.ttt?.equipment?.includes('fakebody'))gear.push(self.ttt.fakeBodies?`Fake-Leiche bereit · ${buyKey} zum Legen`:'Fake-Leiche gelegt');
    if(self?.ttt?.equipment?.includes('disguiser'))gear.push(self.ttt.disguised?'Identität verborgen':'Identität sichtbar');
    if(self?.ttt?.teleporter)gear.push(`Teleporter: ${self.ttt.teleporter.uses} Ladungen · ${buyKey} für Steuerung`);
    this.gearInfo.textContent=gear.join(' · ');
    this.pickup.disabled=!this.nearest||(this.nearest.grenade?(self?.grenades?.[GRENADE_TYPE_IDS.indexOf(this.nearest.grenade)]||0)>=TTT_GRENADE_CAP:!!weapon)||self?.state!=='alive';
    this.pickup.hidden=this.pickup.disabled;
    setPrompt('pickup',this.nearest?`${THROWABLE_NAMES[this.nearest.grenade]||WEAPON_NAMES[this.nearest.weapon]||this.nearest.weapon} aufheben`:'Keine Waffe in Reichweite');
    this.drop.disabled=!weapon||self?.state!=='alive';
    this.drop.hidden=this.drop.disabled;
    setPrompt('drop',`${weapon?WEAPON_NAMES[weapon]||weapon:'Waffe'} ablegen`);
    // A key cap only appears on the action that key currently performs (same order as the handler above).
    const act=this.interactAction();
    for(const [name,p] of Object.entries(this.prompt)){
      const key=name==='drop'?bindingLabel('dropWeapon'):name===act?bindingLabel('interact'):'';
      p.key.textContent=key;p.key.hidden=!key;
    }
  }
  update(){this.radar.update(this.game);}
  dispose(){this.radar.dispose();document.removeEventListener('keydown',this.key);this.root.remove();}
}
