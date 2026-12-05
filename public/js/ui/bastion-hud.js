import { bindingLabel, hintDevice, promptLabel } from '../keybindings.js';
import { BASTION_ENEMIES, BASTION_RULES, bastionRepairStatus } from '../../../shared/bastion.js';
import { BASTION_BREAK_PHASES, buyWindowOpen } from '../../../shared/modes.js';
import { el } from './hud-support.js';

/** Transient banner override (vehicle inbound, tier sighted, breach, structure lost). */
export const BASTION_BANNER_MS = 4000;

const mmss = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Lane id -> display name from `mapMeta.bastion.lanes`; unknown ids print upper-cased. */
export function bastionLaneName(laneNames, id) {
  return laneNames?.[id] || String(id || '').toUpperCase().replace(/-/g, ' ');
}

/** `b.vehicles` grouped as `APC ×1 · BUGGY ×2`. */
export function bastionVehicleSummary(vehicles) {
  if (!Array.isArray(vehicles) || !vehicles.length) return '';
  const counts = new Map();
  for (const v of vehicles) { const k = BASTION_ENEMIES[v?.kind]?.name || String(v?.kind || '').toUpperCase(); counts.set(k, (counts.get(k) || 0) + 1); }
  return [...counts].map(([k, n]) => `${k} ×${n}`).join(' · ');
}

/** Banner copy for the bastion events that deserve a 4 s HUD read; null for the rest. */
export function bastionEventBanner(event) {
  const name = role => BASTION_ENEMIES[role]?.name || String(role || '').toUpperCase();
  switch (event?.kind) {
    // `kind` is the event id on the wire; the unit kind travels as `type` (BastionPolicy.emit).
    case 'bastion_vehicle': return event.phase === 'spawn' ? `VEHICLE INBOUND · ${name(event.type ?? event.vehicle ?? event.role)}` : null;
    case 'bastion_tier': return `${name(event.role)} SIGHTED`;
    case 'bastion_breach': return 'BREACH AT THE LINE';
    case 'bastion_structure': return event.destroyed ? 'STRUCTURE LOST' : null;
    case 'bastion_regroup': return event.next?.name ? `FALL BACK TO ${event.next.name}` : null;
    case 'bastion_extract': return 'EXTRACTION CALLED · HOLD THE BEACON';
    case 'bastion_stragglers': return 'LAST HOSTILES MARKED';
    case 'bastion_withdraw': {
      const n = Number.isFinite(event.count) ? event.count : event.ids?.length;
      return n > 0 ? `${n} ${n === 1 ? 'HOSTILE' : 'HOSTILES'} WITHDREW` : null;
    }
    default: return null;
  }
}

/**
 * Server clock of the next straggler withdrawal (the countdown, then the forced
 * deadline for marked hostiles still fighting) while it is ahead (hold rows only), else null.
 */
export function bastionWithdrawClock(match, now) {
  const b = match?.bastion, at = b?.withdrawAt;
  return match?.phase === 'live' && b?.stage?.kind !== 'extract' && Number.isFinite(at) && at > now ? at : null;
}

/** Marker text for a revealed straggler: `‹ RUNNER · 38 m` at the screen edge, `◇ RUNNER · 38 m` in view. */
export function bastionStragglerLabel(kind, meters, edge, side) {
  const name = BASTION_ENEMIES[kind]?.name || String(kind || '').toUpperCase();
  return `${edge ? (side === 'left' ? '‹' : '›') : '◇'} ${name} · ${Math.round(meters)} m`;
}

/** The three build limits, one element each so the touch portrait strip can set them side by
 *  side (styles/mode-hud.css); read as text they stay one line. Rebuilt only on change. */
function paintBudget(m, budget) {
  const cells=[['WALLS',budget.barricadeVoxels],['TURRETS',budget.turrets],['CRATE',budget.crates]]
    .map(([label,row])=>[label,`${row?.used??0}/${row?.max??0}`]);
  const key=cells.join();
  // The build-mode line sets another state, so coming back from it repaints.
  if(m.buildPrompt.dataset.state==='budget'&&m.budgetKey===key) return;
  m.budgetKey=key;m.buildPrompt.textContent='';m.buildPrompt.dataset.state='budget';
  cells.forEach(([label,value],i)=>{
    if(i) el('span','vb-budget-sep',m.buildPrompt).textContent=' · ';
    const cell=el('span','vb-budget-cell',m.buildPrompt);
    cell.textContent=`${label} `;el('b','',cell).textContent=value;
  });
}

/**
 * @param {object} m         MatchHud dom bag
 * @param {object} match     match snapshot (mode bastion)
 * @param {object} self      own row
 * @param {number} now       server clock
 * @param {{laneNames?:object, banner?:{text:string,until:number}|null, build?:object, localNow?:number}} ctx
 */
export function updateBastionHud(m,match,self,now,ctx={}) {
  const b=match.bastion, phase=match.phase;
  if(!b)return;
  const core=b.core||{}, stage=b.stage||null, maxHp=core.maxHp||1;
  const stageCount=stage?.count||1, stageNo=(stage?.index??0)+1, stageName=stage?.name||'OBJECTIVE';
  const extract=stage?.kind==='extract';
  const alive=b.alive|0, remaining=b.remaining|0;
  m.alphaBlock.style.display=m.bravoBlock.style.display='flex';
  m.alphaName.textContent=core.name||'OBJECTIVE';m.alphaRole.textContent='OBJECTIVE HP';m.alphaScore.textContent=String(Math.ceil(core.hp||0));
  const vehicles=bastionVehicleSummary(b.vehicles);
  m.bravoName.textContent='HOSTILES';
  m.bravoRole.textContent=extract&&phase==='live'?`${alive} ACTIVE · CONTINUOUS${vehicles?' · '+vehicles:''}`:`${alive} ACTIVE / ${Math.max(0,remaining-alive)} INBOUND${vehicles?' · '+vehicles:''}`;
  m.bravoScore.textContent=String(remaining);
  const waves=stage?.waves||b.waves||0, stageWave=stage?.wave||0;
  let label;
  if(phase==='post') label='RUN COMPLETE';
  else if(phase==='prep') label=`STAGE ${stageNo} / ${stageCount} · ${stageName} · PREPARE`;
  else if(phase==='supply') label=stage?.transition==='regroup'?`STAGE HELD · FALL BACK TO ${stageName}`:`STAGE ${stageNo} / ${stageCount} · WAVE ${Math.min(waves,stageWave+1)} / ${waves} · SUPPLY`;
  else if(extract) {
    const left=Number.isFinite(stage?.holdEndsAt)?stage.holdEndsAt-now:null;
    label=left===null?`EXTRACTION · ${stageName}`:left>0?`EXTRACTION · ${mmss(left)}`:'SHUTTLE HERE · GET TO THE BEACON';
    m.phaseLabel.classList.toggle('vb-bastion-urgent',left!==null&&left<=15000);
  } else label=`STAGE ${stageNo} / ${stageCount} · ${stageName} · WAVE ${stageWave} / ${waves}`;
  if(!extract||phase!=='live') m.phaseLabel.classList.remove('vb-bastion-urgent');
  m.phaseLabel.textContent=label;m.phaseLabel.dataset.compact=label;
  // Breaks count down to the next wave; a live hold row counts down to the straggler withdrawal.
  const withdrawAt=bastionWithdrawClock(match,now), endsAt=BASTION_BREAK_PHASES.includes(phase)?match.phaseEndsAt:withdrawAt;
  m.clock.style.display=endsAt!=null?'block':'none';
  m.clock.textContent=`${Math.max(0,Math.ceil((endsAt-now)/1000))}s`;
  m.clock.classList.toggle('vb-clock-urgent',withdrawAt!=null&&withdrawAt-now<=10000);
  const marked=phase==='live'&&b.stragglers?.length?` · ${b.stragglers.length} HOSTILES MARKED`:'';
  const laneName=bastionLaneName(ctx.laneNames,stage?.lane||b.lanes?.[0]);
  const repairStatus=bastionRepairStatus(match,self);
  const waiting=self?.bastion?.waiting;
  const localNow=Number.isFinite(ctx.localNow)?ctx.localNow:(typeof performance!=='undefined'?performance.now():Date.now());
  const transient=ctx.banner&&ctx.banner.until>localNow?ctx.banner.text:null;
  m.bombBanner.textContent=waiting?'JOINING AT NEXT BREAK':b.returnAt?`EMERGENCY RETURN · ${Math.max(0,Math.ceil((b.returnAt-now)/1000))}s`
    :transient?transient
    :phase==='post'?stageName:phase==='live'?`${laneName} BREACH${b.supply?.active&&!self?.bastion?.supplyUsed?' · SUPPLY OPEN':''}${marked}`
    :repairStatus==='ok'?`HOLD ${promptLabel('interact',{touch:'USE'})} TO REPAIR ($${BASTION_RULES.repairPrice})`
    :repairStatus==='limit'?`REPAIRS USED · ${BASTION_RULES.repairLimit} PER BREAK`
    :repairStatus==='credits'?`REPAIR NEEDS $${BASTION_RULES.repairPrice}`
    :hintDevice()==='touch'?`${b.ready}/${b.defenders} READY · TAP BUY${ctx.build?.active?'':' OR BUILD'}`
    :`${b.ready}/${b.defenders} READY · [${bindingLabel('buy')}] SUPPLY · [${bindingLabel('build')}] BUILD`;
  // After the run the line would only repeat the stage name, so no plate then.
  m.bombBanner.style.display=phase==='post'&&!waiting&&!b.returnAt&&!transient?'none':'block';
  m.bombBanner.className='vb-match-bomb-banner vb-bastion-banner';
  // Colour follows the same precedence as the copy above: the return countdown is an alarm,
  // breaches and event reads are warnings, break hints stay calm.
  m.bombBanner.dataset.urgency=waiting?'info':b.returnAt?'critical':transient||phase==='live'?'warning':'info';
  m.creditsBox.style.display='flex';m.creditsVal.textContent=`$ ${b.credits}`;
  const buildable=buyWindowOpen(match.mode,phase)&&self?.state==='alive';
  m.buyPrompt.style.display=buildable?'block':'none';
  if(!m.buildPrompt) m.buildPrompt=el('div','vb-build-prompt',m.buyPrompt.parentNode);
  const build=ctx.build;
  if(build?.active) {
    // Touch: the buttons themselves read PLACE, ROTATE and NEXT in build mode.
    m.buildPrompt.textContent=hintDevice()==='touch'
      ?`BUILD · ${build.name} $${build.price} · ${build.reason||'TAP PLACE'}`
      :`BUILD · ${build.name} $${build.price} · ${build.reason||'CLICK TO PLACE'} · [${bindingLabel('reload')}] ROTATE · [${bindingLabel('build')}] NEXT · [ESC] EXIT`;
    m.buildPrompt.dataset.state=build.reason?'blocked':'ok';
  } else if(buildable&&b.budget) {
    paintBudget(m,b.budget);
  }
  m.buildPrompt.style.display=build?.active||(buildable&&b.budget)?'block':'none';
  const repair=self?.interaction?.kind==='repair';m.interactBar.style.display=repair?'block':'none';
  m.interactLabel.textContent=`REPAIRING ${core.name||'OBJECTIVE'}`;m.interactFill.style.width=`${Math.round((self?.interaction?.progress||0)*100)}%`;
  if(!m.coreBar) { m.coreBar=el('div','vb-core-health',m.alphaBlock);m.coreFill=el('div','',m.coreBar); }
  m.coreBar.hidden=false;m.coreFill.style.width=`${Math.max(0,(core.hp||0)/maxHp)*100}%`;
  m.coreBar.dataset.warning=core.hp<=maxHp*0.25?'critical':core.hp<=maxHp*0.5?'damaged':'healthy';
}
