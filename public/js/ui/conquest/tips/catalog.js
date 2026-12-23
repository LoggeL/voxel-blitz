/**
 * The Conquest tips: when each is useful, when it is done, and its words. In order of
 * precedence; the tracker shows the first one that fits. `s` is the situation read by
 * index.js. `when` returns the thing the tip is about (or null), `text` turns it into parts
 * for renderHint (public/js/ui/coaching.js) for a device: keyboard | touch | pad.
 */
const key = name => ({ key: name });
const bind = action => ({ bind: action });
/** The way to do it on this device: the bound key, the pad's button, or the words for the touch button. */
const press = (device, { action, pad, touch }) => (device === 'touch' ? [touch] : [device === 'pad' ? key(pad) : bind(action)]);
const button = name => ['Tap ', key(name)];

const slot = (d, name) => (d === 'touch' ? button(name) : d === 'pad' ? ['Hold ', key('Y'), ' and pick the gadget'] : ['Press ', bind('slot3')]);
const draw = (d, name) => (d === 'touch' ? [`Hold the weapon card and pick the ${name}.`] : d === 'pad' ? ['Hold ', key('Y'), ` and pick the ${name}.`] : ['Press ', bind('slot3'), ` for the ${name}.`]);
const pouch = (d, name, verb) => (d === 'touch' ? [`Pick the ${name} in the grenade pouch and ${verb} it.`]
  : ['Press ', d === 'pad' ? key('D-PAD \u2193') : bind('grenadeType'), ` until the ${name} is ready, `, d === 'pad' ? key('RB') : bind('grenade'), ` ${verb}s it.`]);

/** How the gadget is used, per gadget id of shared/conquest-kits.js. `raise`: it is a weapon, drawing it is enough. */
const GADGETS = {
  rocket: { raise: true, text: d => [...draw(d, 'RX-8 HAVOC'), ' Its rockets break tanks and jeeps.'] },
  stinger: { raise: true, text: d => [...draw(d, 'AX-9 STINGER'), ' Aim down its sight at an aircraft until it locks, then fire.'] },
  fpv: { text: d => [...slot(d, 'FPV'), ' to launch your drone. Fly it into a vehicle and fire to set it off.'] },
  ammocrate: { text: d => [...slot(d, 'AMMO'), ' to put down an ammo crate. Mates next to it refill.'] },
  medcrate: { text: d => [...slot(d, 'MED'), ' to put down a medical crate. Mates next to it heal.'] },
  mortar: { text: d => [...slot(d, 'MORTAR'), ' to set up your mortar. Enemies your team has spotted show on its map.'] },
  beacon: { text: d => [...pouch(d, 'SPAWN BEACON', 'place'), ' Your squad can then deploy there.'] },
  sensor: { text: d => [...pouch(d, 'MOTION SENSOR', 'throw'), ' It shows enemies running near it.'] },
};

export const TIPS = Object.freeze([
  { id: 'squad', deploy: true,
    when: s => s.mates > 0 && !s.squadSpawn,
    done: s => s.squadSpawn,
    text: () => ['Pick a mate under SQUAD to start next to them instead of at the base.'] },
  { id: 'revive',
    when: s => (s.kit === 'medic' && !s.seated ? s.downed : null),
    text: (mate, d) => [`${mate.name} is down close by. `, ...(d === 'touch' ? ['Hold ', key('REVIVE')] : ['Hold ', ...press(d, { action: 'interact', pad: 'D-PAD ←' })]), ' next to them to revive.'] },
  { id: 'vehicle',
    when: s => (s.seated ? null : s.vehicle),
    done: s => s.seated,
    text: (hull, d) => [`${hull.name} close by. `, ...(d === 'touch' ? ['Tap ', key('ENTER')] : ['Press ', ...press(d, { action: 'interact', pad: 'D-PAD ←' })]), ' next to it to get in.'] },
  { id: 'flag',
    when: s => (s.airborne ? null : s.flag),
    done: s => s.capturing,
    text: flag => [`Flag ${flag.id} is close. Stand at it: the side with more people there takes it.`] },
  { id: 'spot',
    when: s => s.enemy,
    text: (_, d) => ['Enemy ahead. ', ...(d === 'touch' ? button('SPOT') : ['Press ', ...press(d, { action: 'spot', pad: 'D-PAD →' })]), ' with your sight on them to show them to your team.'] },
  ...Object.entries(GADGETS).map(([id, gadget]) => ({ id: `kit:${id}`,
    when: s => s.gadget === id && !s.seated,
    done: s => gadget.raise === true && s.weapon === id,
    text: (_, d) => gadget.text(d) })),
  // Breakthrough counts the attackers' tickets only and drains nobody: the sentence would be wrong there.
  { id: 'tickets',
    when: s => s.lowTickets && !s.breakthrough,
    text: () => ['Your tickets are low. Each death costs one; holding most of the flags drains theirs.'] },
].map(tip => Object.freeze({ deploy: false, done: () => false, ...tip })));

export const TIP_IDS = Object.freeze(TIPS.map(tip => tip.id));

/** The tip an own gameplay event completes, or null. `spot` counts once it marked somebody. */
export function tipDoneBy(ev, selfId) {
  const own = id => id != null && String(id) === String(selfId);
  switch (ev?.kind) {
    case 'spot': return own(ev.by) && ev.ids?.length > 0 ? 'spot' : null;
    case 'revive': return own(ev.by) ? 'revive' : null;
    case 'supply_crate': return own(ev.owner) && ev.state !== 'refused' ? `kit:${ev.crate}` : null;
    case 'recon_gadget': return own(ev.owner) && ev.state === 'placed' ? `kit:${ev.gadget}` : null;
    case 'mortar': return own(ev.id) && ev.state === 'placed' ? 'kit:mortar' : null;
    case 'fpv': return own(ev.id) && ev.state === 'launched' ? 'kit:fpv' : null;
    default: return null;
  }
}
