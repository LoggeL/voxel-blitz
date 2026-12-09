// One cumulative upgrade ladder per weapon/throwable. Authority owns purchases.
export const CHAOS_START_CREDITS = 600;
export const CHAOS_KILL_CREDITS = 300;
const CHAOS_PRICES = Object.freeze([300, 600, 900]);
const ladder = (...rows) => Object.freeze(rows.map(([name, description], i) => Object.freeze({ name, description, price: CHAOS_PRICES[i] })));
const HOLDFAST_MS = 10000;
const LONG_STITCH_SPAN = 26;
const BROAD_WEAVE_RADIUS_MULTIPLIER = 1.5;
export const CHAOS_UPGRADES = Object.freeze({
  rifle: ladder(['Tesla rounds', 'Hits arc to 2 nearby enemies.'], ['Forklift lightning', 'Lightning forks to 4 enemies and kicks them into the air.'], ['Thunder tax', 'Every third shot also launches a ricocheting energy bolt.']),
  smg: ladder(['Pocket pinball', 'Every third shot spits out a bouncing energy bolt.'], ['Double trouble', 'Every third shot spits out two bolts in a fan.'], ['Bee problem', 'Every sixth shot also launches a homing rocket.']),
  shotgun: ladder(['Confetti cannon', 'Twice the pellets. Hits launch enemies backwards.'], ['Bowling alley', 'Every blast also fires three ricocheting bolts.'], ['Personal space', 'Each trigger pull detonates a forward shockwave.']),
  sniper: ladder(['Wall appointment', 'Rail rounds punch through 3 blocks and 4 bodies.'], ['Exit wound', 'Body hits detonate an explosive charge.'], ['Orbital complaint', 'Each shot fires a three-rocket fan above the sightline.']),
  lmg: ladder(['Belt-fed fireworks', 'Every fifth round launches a rocket.'], ['Demolition subscription', 'Every third round launches a rocket.'], ['Factory recall', 'Those rockets become a three-way homing salvo.']),
  revolver: ladder(['Debt collector', 'Hits chain to 2 nearby enemies.'], ['Six feet under', 'Body hits also explode.'], ['High noon everywhere', 'Each shot spits 6 bolts in a full circle.']),
  longarc: ladder(['Pinball wizard', 'Bolts ricochet 8 times.'], ['Multiball', 'Fire three bolts per shot, each with 8 bounces.'], ['Bumper bombs', 'Every wall bounce emits an explosive shockwave.']),
  rocket: ladder(['Family size', 'Giant rockets carve larger craters and blast a wider area.'], ['Bad GPS', 'Rockets steer toward visible enemies ahead.'], ['Custody battle', 'Detonations scatter six live cluster grenades.']),
  lance: ladder(['Tunnel licence', 'Triple rail penetration power and pierce up to 16 bodies.'], ['Tesla tunnel', 'Hits arc to 4 nearby enemies.'], ['Public transport', 'Each shot adds a ring of 8 ricocheting bolts.']),
  knife: ladder(['Air guitar', 'Every pickaxe swing launches a forward shockwave.'], ['Beyblade permit', 'The shockwave surrounds you and throws enemies skyward.'], ['Excavator tantrum', 'Swings also launch three bouncing energy bolts.']),
  minigun: ladder(['Queue shredder', 'Rounds punch through 3 bodies, losing 20% damage per body.'], ['Spin cycle', 'Every tenth round also fires 3 ricocheting bolts.'], ['Rotor riot', 'Every twentieth round also throws 8 bolts in a full circle.']),
  flamethrower: ladder(['Three-alarm fire', 'Two extra travelling flame jets widen every burst.'], ['Backdraft', 'Every tenth burst also erupts in a forward shockwave.'], ['Dragon breath', 'Every twentieth burst also launches a rocket.']),
  glaive: ladder(['Third plate', 'Carry a third disc.'], ['Razor wake', 'Every wall contact and every catch emits a shockwave.'], ['Long tether', 'Discs fly out 27 metres and pierce 5 bodies.']),
  bubble: ladder(['Double bubble', 'Every trigger pull blows a free second bubble off to the side.'], ['Clingfilm', 'Bubbles that touch a wall or ceiling stick for 5 seconds as proximity mines.'], ['Foam party', 'Every pop scatters five mini bubbles.']),
  mgl: ladder(['Extra seed', 'Bursts scatter one extra seedlet.'], ['Wide burst', 'Seedlets gain 15% damage and 0.3 metres of radius.'], ['Spare chamber', 'Carry one additional DANDELION pod.']),
  doppler: ladder(['Triplet', 'Every pull fires a third round.'], ['Echo', 'Every pull is answered by two ricocheting bolts.'], ['Sonic boom', 'Every third pull detonates a forward shockwave.']),
  selvedge: ladder(
    ['Holdfast', `The first pin holds for ${HOLDFAST_MS / 1000} seconds.`],
    ['Long stitch', `Stretch a seam across gaps up to ${LONG_STITCH_SPAN} metres wide.`],
    ['Broad weave', `The pulse sweeps a ${BROAD_WEAVE_RADIUS_MULTIPLIER}× wider path along the seam.`]),
  frag: ladder(['Kinder surprise', 'Detonation scatters 6 live mini-frags.'], ['Extended family', '12 mini-frags scatter over a wider area.'], ['Popcorn ceiling', 'Mini-frags erupt with extra launch force and larger craters.']),
  limpet: ladder(['Long wire', 'The wall mine laser reaches 7 metres.'], ['Quick setup', 'The mine arms in 0.45 seconds.'], ['Heavy charge', 'A stronger blast reaches farther and hits harder.']),
  pulse: ladder(['Reverse sneeze', 'The grenade pulls nearby enemies inward before impact.'], ['Space programme', 'Impact launches players high into the air.'], ['Afterparty', 'Impact scatters 8 bouncing pulse bombs with a delayed second launch.']),
  smoke: ladder(['Cloud cover', 'Smoke grows to a 5 metre radius.'], ['Long forecast', 'Smoke lasts 16 seconds.'], ['Fog bank', 'Smoke grows to a 6 metre radius.']),
  molotov: ladder(['Spill zone', 'Ground fire spreads to a 4.2 metre radius.'], ['Closing time', 'The wider ground fire lasts 10 seconds.'], ['Heat complaint', 'The wider, longer fire deals 32 damage per second.']),
});
function isChaosItem(id) { return typeof id === 'string' && Object.hasOwn(CHAOS_UPGRADES, id); }
export function chaosLevel(player, id) {
  return player?.chaosUpgrades && isChaosItem(id) ? Math.max(0, Math.min(3, player.chaosUpgrades[id] | 0)) : 0;
}
export function chaosPurchaseId(id, level) { return `chaos:${id}:${level + 1}`; }
export function parseChaosPurchase(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split(':');
  if (parts.length !== 3 || parts[0] !== 'chaos' || !isChaosItem(parts[1]) || !/^[1-3]$/.test(parts[2])) return null;
  return { item: parts[1], level: Number(parts[2]) };
}

export function chaosWeaponDef(p, base) {
  const level = chaosLevel(p, base.id);
  if (!level) return base;
  if (base.id === 'shotgun') return { ...base, pellets: base.pellets * 2 };
  if (base.id === 'minigun') return { ...base,
    pierce: { players: 3, playerFalloff: 0.8 } };
  if (base.id === 'sniper' || base.id === 'lance') return { ...base, penetration: base.penetration * 3,
    pierce: { players: base.id === 'lance' ? 16 : 4, playerFalloff: 1 } };
  // Cumulative ladder: the third disc stays once the tether lengthens.
  if (base.id === 'glaive') return { ...base, magSize: 3,
    glaive: level >= 3 ? Object.freeze({ ...base.glaive, outMs: 800, pierce: 5 }) : base.glaive };
  if (base.id === 'mgl' && level >= 3) return { ...base, magSize: base.magSize + 1 };
  if (base.id === 'doppler') return { ...base, bonusRounds: 1 };
  if (base.stitch) return { ...base, stitch: { ...base.stitch,
    anchorMs: HOLDFAST_MS,
    maxSpan: level >= 2 ? LONG_STITCH_SPAN : base.stitch.maxSpan,
    radius: level >= 3 ? base.stitch.radius * BROAD_WEAVE_RADIUS_MULTIPLIER : base.stitch.radius,
  } };
  return base;
}
