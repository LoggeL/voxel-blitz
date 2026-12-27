// Codex copy for the Iron Choir: role, one-line description, kill tip and weak-point names.
// Every number on the page is derived here from shared/invasion/; this file only adds words.
import { UNIT_DEFS } from '../../../../shared/invasion/units/index.js';
import { ARMOR_FACTOR } from '../../../../shared/invasion/wire.js';
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';

export { UNIT_DEFS, ARMOR_FACTOR, INVASION_RULES };

const COPY = {
  mite: {
    role: 'Swarm crawler',
    blurb: 'Skitters in by the dozen, bites, and climbs over low walls.',
    tip: 'Sweep the swarm with automatic fire or buckshot before it reaches the wall top.',
  },
  acolyte: {
    role: 'Line rifleman',
    blurb: 'Advances in firing lines and holds at mid range with a volley rifle.',
    tip: 'Put a short burst into the glowing core on its chest.',
    zones: { core: 'Chest core' },
  },
  scythe: {
    role: 'Blade sprinter',
    blurb: 'Sprints in behind two blades and hacks at soldiers and walls.',
    tip: 'Open fire early and track the chest core; it closes the gap in seconds.',
    zones: { core: 'Chest core' },
  },
  moth: {
    role: 'Arc drone',
    blurb: 'A small flyer that circles the line and stings with arcs of light.',
    tip: 'No armor and no core: lead it and spray, or let the MG turrets do it.',
  },
  bellringer: {
    role: 'Walking bomb',
    blurb: 'Carries a bell charge to your wall and sets it off.',
    tip: 'Shoot the bell while it is still far from your wall and close to its friends.',
    zones: { bell: 'Bell charge' },
  },
  warden: {
    role: 'Shield bearer',
    blurb: 'Walks in behind a tower shield that eats fire from the front.',
    tip: 'Never shoot the shield: flank it and hit the core on its back.',
    zones: { core: 'Back core', shield: 'Tower shield' },
  },
  hound: {
    role: 'Leaping flanker',
    blurb: 'A four-legged runner that leaps over walls and runs soldiers down.',
    tip: 'Catch it as it lands and put the burst into the core at its neck.',
    zones: { core: 'Neck core' },
  },
  cantor: {
    role: 'Rocket infantry',
    blurb: 'Fires homing rockets from a rack of organ pipes, often at your turrets.',
    tip: 'Aim high: the pipe rack above its shoulders is the soft spot.',
    zones: { rack: 'Pipe rack' },
  },
  deacon: {
    role: 'Jump infantry',
    blurb: 'Jets over the line and sets down behind your walls.',
    tip: 'Let it pass, turn around and burn out the halo thruster on its back.',
    zones: { thruster: 'Halo thruster' },
  },
  sexton: {
    role: 'Wall borer',
    blurb: 'Two heavy drills that chew straight through walls and whoever holds them.',
    tip: 'While it drills, get behind it and empty the magazine into the back core.',
    zones: { core: 'Back core' },
  },
  stilt: {
    role: 'Gun walker',
    blurb: 'Fires long bursts over the walls from high up and kicks them in up close.',
    tip: 'Shoot out the knee cores or put anti-tank rounds into the belly core.',
    zones: { core: 'Belly core', kneeL: 'Knee core', kneeR: 'Knee core' },
  },
  ark: {
    role: 'Dropship',
    blurb: 'A flying transport that circles and unloads squads behind the wall.',
    tip: 'Focus the glowing engines with rockets or AT turrets before it unloads again.',
    zones: { engineL: 'Engine', engineR: 'Engine' },
  },
  censer: {
    role: 'Mortar carrier',
    blurb: 'Stays back and lobs shells over your walls. Watch for the ground marker.',
    tip: 'Get in under its arc and shoot the censer core at its back.',
    zones: { core: 'Censer core' },
  },
  carillon: {
    role: 'Flak carriage',
    blurb: 'Rolls behind the front rank and fills the sky with tracers as soon as an aircraft shows itself.',
    tip: 'In the air: keep changing course, or stay behind a hill. On the ground: shoot the glowing magazine at its back, or the pipes off its cradle.',
    zones: { core: 'Magazine', pipes: 'Flak pipes', trackL: 'Track', trackR: 'Track' },
  },
  matins: {
    role: 'Skip bomber',
    blurb: 'A brass bell skips across three marks. The fourth impact blows the gate.',
    tip: 'Cut the glowing sling before release to drop it on the column. A trench can catch the bell.',
    zones: { rack: 'Bomb sling', eye: 'Pilot eye' },
  },
  pallbearer: {
    role: 'Salvage walker',
    blurb: 'Recovers the last weapon abandoned in retreat. Otherwise carries a STILT cannon.',
    tip: 'Break both gold clamps to save the gun. A lethal core shot destroys the cargo.',
    zones: { clawL: 'Left clamp', clawR: 'Right clamp', core: 'Furnace' },
  },
  gargoyle: {
    role: 'Turret jammer',
    blurb: 'Seizes a turret or wedges the gate open. Its ceramic wings deflect frontal shots.',
    tip: 'Shoot the left talon to release the turret or hit its glowing back from the yard.',
    zones: { clawL: 'Locking talon', back: 'Exposed spine' },
  },
  aerodrome: {
    role: 'Forge airstrip',
    blurb: 'Radar and fuel for the strike jets. Damaged aircraft return here for repairs.',
    tip: 'Silence the top gun. Break the orange feed pipe to ground the next wave of VESPERs.',
    zones: { flak: 'Flak battery', fuel: 'Fuel pipe', valve: 'Pressure valve' },
  },
  clapper: {
    role: 'Live bell',
    blurb: 'A MATINS bomb trapped in a trench. The fuse is still live.',
    tip: 'Shoot the orange fuse before it goes off. Recover a disarmed bell for the junk catapult.',
    zones: { fuse: 'Fuse' },
  },
  vesper: {
    role: 'Strike jet',
    blurb: 'Sweeps through the line twice. Its cannons follow the marked lane, even when the target moves away.',
    tip: 'Step sideways. Break one engine to force a retreat, both for a crash. Tag a column with ECHO-9 or call DECOY REGIMENT before the rings appear.',
    zones: { engineL: 'Left turbine', engineR: 'Right turbine' },
  },
  seraph: {
    role: 'Gunship',
    blurb: 'Orbits the line on four rotors and fires homing rockets.',
    tip: 'Shoot out two rotors and it falls out of the sky.',
    zones: { fanFL: 'Rotor', fanFR: 'Rotor', fanRL: 'Rotor', fanRR: 'Rotor' },
  },
  plowshare: {
    role: 'Siege ram',
    blurb: 'Takes a run-up behind its blade and tears a wide breach into the line.',
    tip: 'Step out of the run-up, ignore the blade and hit the radiator at its rear.',
    zones: { blade: 'Ram blade', radiator: 'Rear radiator' },
  },
  abbot: {
    role: 'Siege tank',
    blurb: 'A heavy gun carrier that shells the line and sheds Mites as it comes.',
    tip: 'Circle behind the hull and put everything you have into the rear core.',
    zones: { core: 'Rear core' },
  },
  organist: {
    role: 'Siege artillery',
    blurb: 'Six-legged artillery that drops announced salvos on walls and command posts.',
    tip: 'Break the pipes to silence it; an airstrike works best while it stands to fire.',
    zones: { pipes: 'Pipe core' },
  },
  basilica: {
    role: "Mobile fortress",
    blurb: "A tracked fortress with heavy guns that builds new machines while it rolls.",
    tip: "Strip its guns, then shoot into the furnace core whenever the gate drops.",
    zones: { gunL: 'Gun turret', gunR: 'Gun turret', howitzer: 'Howitzer', core: 'Factory core' },
  },
  refectory: {
    role: 'Walking kitchen',
    blurb: 'A dining hall on six legs. Every few steps the ovens open and a tray of fresh machines comes down.',
    tip: 'Shoot into the open ovens, break a leg to bring it down, or board the roof: a grenade in the hatch or four seconds at the valve blow the boiler.',
    zones: { legL1: 'Leg', legL2: 'Leg', legL3: 'Leg', legR1: 'Leg', legR2: 'Leg', legR3: 'Leg', gunL: 'Broadside gun', gunR: 'Broadside gun', oven: 'Ovens', hatch: 'Roof hatch' },
  },
  vigil: {
    role: "Field turret",
    blurb: "A gun the Choir bolts into ground it has taken.",
    tip: "It cannot move: break it from cover or with explosives.",
  },
  aegis: {
    role: 'Shield generator',
    blurb: 'A mast beside a fabricator. All of them together feed the dome that stops shots from outside.',
    tip: 'Shoot the open coil with anything. When the last one falls, so does the dome.',
    zones: { core: 'Coil' },
  },
  bulwark: {
    role: 'Point defence',
    blurb: 'Shoots rockets, missiles, grenades and shells out of the air around a fabricator. Never fires at soldiers.',
    tip: 'Four rounds, then a long reload: fire a volley, blind it with smoke, or jam it with a burst into the lens.',
    zones: { core: 'Tracking lens' },
  },
  pod: {
    role: 'Drop pod',
    blurb: 'Comes down from orbit onto the ground marked by a ring and lets a squad out.',
    tip: 'Leave the ring. Shoot it before the doors open: part of its load dies with every hit.',
    zones: { core: 'Braking engine' },
  },
  tithe: {
    role: 'Collection box',
    blurb: 'Waddles in beside a push, fills its belly from ammo crates, lying cores or the command post, and runs home with it.',
    tip: 'Drop everything and chase it. Every hit knocks coins out, a kill gives it all back with interest. The whistle makes it dodge, the legs make it slow.',
    zones: { drawer: 'Coin drawer', pipe: 'Whistle', lid: 'Lid', legs: 'Legs' },
  },
  rosary: {
    role: 'Chain of beads',
    blurb: 'Rolls down the lanes as one, bowls over whoever stands there and curls up around towers to crush them.',
    tip: 'Shoot a coupling or a single bead. Both halves roll on out of control, also through the Choir. Two beads or fewer blow up by themselves.',
    zones: { core: 'Burning seam', link: 'Coupling' },
  },
  mimic: {
    role: 'False crate',
    blurb: 'Folds itself into an ammo crate or a stretch of sandbags near the line and bites whoever comes to use it.',
    tip: 'Ours stand straight and do not breathe. A shot from a distance opens it up and leaves it stunned.',
    zones: { throat: 'Throat', lid: 'Upper jaw', legsL: 'Left legs', legsR: 'Right legs' },
  },
  mason: {
    role: "Combat engineer",
    blurb: "Rebuilds bridges, levels the road for the big machines and raises field turrets.",
    tip: "Kill it first and the heavies stay stuck.",
  },
  candle: {
    role: 'Suicide drone',
    blurb: 'A small, fast flyer that arcs in on the nearest soldier, hull or wall and goes off on contact.',
    tip: 'Shoot it early and shoot it in swarms; a pod shot off sends it wide, both bring it down.',
    zones: { wingL: 'Fan pod', wingR: 'Fan pod' },
  },
  zealot: {
    role: 'Spray infantry',
    blurb: 'Sprints at the line spraying a belt-fed rifle: loud, wild and cheap, and it bites up close.',
    tip: 'Shoot the ammunition pack on its back to trip it, or the rifle to leave it with its teeth.',
    zones: { gun: 'Rifle', pack: 'Ammo pack' },
  },
  templar: {
    role: 'Siege knight',
    blurb: 'Walks behind a cathedral door and pins a whole position with a rotary cannon. The burst starts short and walks in.',
    tip: 'The shield turns to whoever hurts it most: hit it from two sides, or rush the open furnace while it vents.',
    zones: { shield: 'Shield', gun: 'Rotary cannon', drum: 'Ammo drum', legL: 'Leg', legR: 'Leg', head: 'Helm', core: 'Furnace' },
  },
  evensong: {
    role: 'Organ airship',
    blurb: 'Crosses the front twice a match, playing. Its lights lay the guns on you, its bells fall on the trench, singers come down on ropes.',
    tip: 'Rifles only make it leak. Fire on a leak lights the cell, three burnt cells bring it down. Hit the bell rack while it is open.',
    zones: { enginePF: 'Engine', enginePA: 'Engine', engineSF: 'Engine', engineSA: 'Engine', lampBow: 'Searchlight', lampAft: 'Searchlight',
      rack: 'Bell rack', gondola: 'Gondola', cell1: 'Gas cell', cell2: 'Gas cell', cell3: 'Gas cell', cell4: 'Gas cell', cell5: 'Gas cell' },
  },
  requiem: {
    role: 'Battleship',
    blurb: 'A vanguard descends in Wave 9 and a two-ship battle squadron joins the CATHEDRAL in the finale. Three twin guns shell defenses, its keel eye fires a thermal laser that carves straight through walls and terrain, and it drops infantry whenever the field clears.',
    tip: 'Shoot out its three guns and it falls. Fire into the eye while it is open to blind it for eight seconds before the beam slices your walls apart.',
    zones: { gunA: 'Main gun', gunB: 'Main gun', gunC: 'Main gun', flakP: 'Flak', flakS: 'Flak', eye: 'Eye' },
  },
  gravitor: {
    role: 'Gravity generator',
    blurb: 'Hangs over the middle fabricator while LOW GRAVITY is sung, and is the reason for it. A violet beacon shows where.',
    tip: 'The dome under it covers it: break the pylons first, then the orange core. With it gone everything in the air comes down, and the litany is over.',
    zones: { core: 'Core', crown: 'Crown', base: 'Drum' },
  },
  cathedral: {
    role: 'Titan',
    blurb: 'The last hymn: four guns, shell salvos, fresh infantry, and no wall stops it.',
    tip: 'Break the four knee cores first, then pour everything into the heart.',
    zones: {
      heart: 'Heart core',
      kneeFL: 'Knee core', kneeFR: 'Knee core', kneeRL: 'Knee core', kneeRR: 'Knee core',
      turretFL: 'Gun turret', turretFR: 'Gun turret', turretRL: 'Gun turret', turretRR: 'Gun turret',
    },
  },
};

export const ARMOR_ORDER = ['light', 'medium', 'heavy', 'siege'];

export function copyFor(def) {
  return COPY[def.id] ?? { role: 'Iron Choir unit', blurb: '', tip: '' };
}

/** `weak` = bonus-damage core, `shield` = soaks bullets, `part` = breaks off without a bonus. */
export function zoneKind(zone) {
  if (zone.bullets !== undefined) return 'shield';
  if (zone.weak) return 'weak';
  if (zone.hp) return 'part';
  return null;
}

/** The hit zones worth pointing at, grouped by name (both knees are one entry). */
export function markedZones(def) {
  const names = copyFor(def).zones ?? {};
  const groups = new Map();
  for (const zone of def.zones ?? []) {
    const kind = zoneKind(zone);
    if (!kind) continue;
    const label = names[zone.id] ?? zone.id.replace(/([a-z])([A-Z])/g, '$1 $2');
    const key = `${kind}:${label}`;
    let group = groups.get(key);
    if (!group) groups.set(key, group = { key, kind, label, weak: zone.weak ?? null, hp: zone.hp ?? null, bullets: zone.bullets ?? null, zones: [] });
    group.zones.push(zone);
  }
  const rank = { weak: 0, part: 1, shield: 2 };
  return [...groups.values()].sort((a, b) => rank[a.kind] - rank[b.kind]);
}

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const fmt = (value) => number.format(value);
export const percent = (value) => `${number.format(value * 100)}%`;

/** Short effect line of one zone group, e.g. "x3 damage" or "bullets 5%". */
export function zoneEffect(group) {
  if (group.kind === 'shield') return `bullets ${percent(group.bullets)}`;
  if (group.kind === 'weak') return `×${fmt(group.weak)} damage`;
  return 'destructible';
}

/** Badge for the two scripted appearances of the director. */
export function bossNote(def, rules = INVASION_RULES) {
  const d = rules.director;
  if (def.id === d.boss) return `Final boss · wave ${d.bossWave}`;
  if (def.id === d.miniboss) return `Miniboss · wave ${d.minibossWave}`;
  if (def.boss) return `Boss · wave ${def.unlockWave}`;
  if (def.static) return 'Emplacement';
  return '';
}
