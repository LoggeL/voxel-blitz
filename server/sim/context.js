import { worldDimensions } from '../../shared/world/dimensions.js';
import { isTitanfall } from '../../shared/modes.js';
import { computeConeDeg, damageBlock, destroyBlockDirect } from './combat.js';
import { canChipCell } from './damage-surfaces.js';

/**
 * Room-scoped ports into the engine. Callbacks are allocated once, including
 * terrain operations called hundreds of times by a blast. Live getters keep a
 * retained context current when the clock, mode, or engine state changes.
 */
export function createSimulationContexts(engine) {
  // Objectives participate in damage queries, never player movement, firing,
  // suppression, lobby counts or avatar snapshots. Iterate live collections.
  const targets = {
    *values() {
      yield* (engine.combatants || engine.entities).values();
      if (engine.objectives) yield* engine.objectives.values();
      // Invasion units (server/modes/conquest/invasion/units/system.js).
      const choir = engine.mode?.policy?.choir;
      if (choir) yield* choir.bodies();
    },
    get(id) { return (engine.combatants || engine.entities).get(id) || engine.objectives?.get(id) || engine.mode?.policy?.choir?.body(id) || undefined; },
    has(id) { return (engine.combatants || engine.entities).has(id) || engine.objectives?.has(id) === true || !!engine.mode?.policy?.choir?.body(id); },
  };
  // Block and shape together (shared/world/voxel-shapes.js: support travels with the getter).
  // Ad-hoc worlds may lack shapes.
  const shapeAt = (x, y, z) => engine.world.shapeAt?.(x, y, z) ?? null;
  const getBlock = (x, y, z) => engine.world.getBlock(x, y, z);
  getBlock.shapeAt = shapeAt;
  getBlock.hasShapes = () => engine.world.hasShapes === true;
  // The smooth battlefield ground (shared/world/ground-field.js) travels with the getters.
  const groundField = () => engine.world.groundField?.() ?? null;
  getBlock.groundField = groundField;
  const combat = {
    targets,
    get vehicles() { return engine.vehicles; },
    get now() { return engine.now; },
    get entities() { return engine.combatants || engine.entities; },
    get blockHp() { return engine.blockHp; },
    get blockMining() { return engine.blockMining; },
    get flames() { return engine.flames; },
    get flyingRounds() { return engine.flyingRounds; },
    get mapMeta() { return engine.mapMeta; },
    solidAt: engine.solidAt,
    getBlock,
    groundField,
    setBlock: (x, y, z, value) => engine.world.setBlock(x, y, z, value),
    shapeAt,
    setShape: (x, y, z, shape) => engine.world.setShape(x, y, z, shape),
    setCell: (x, y, z, value, shape) => engine.world.setCell(x, y, z, value, shape),
    templateBlock: (x, y, z) => (engine.world.templateBlock ? engine.world.templateBlock(x, y, z) : engine.world.getBlock(x, y, z)),
    templateShape: (x, y, z) => engine.world.templateShape?.(x, y, z) ?? null,
    pushShapeDelta: (x, y, z) => engine.pushShapeDelta(x, y, z),
    onShapeChange: (x, y, z, before, after, cause) => engine.structure?.onShapeChange?.(x, y, z, before, after, cause),
    get blockGlass() { return engine.blockGlass; },
    /** True on maps whose damage removes sub-voxels. */
    get fineDamage() { return engine.world?.fineDamage === true; },
    get preserveCellBalance() { return engine.world?.meta?.voxelShapes?.preserveCellBalance === true; },
    canChipCell: (x, y, z, type) => canChipCell(engine, x, y, z, type),
    inMap: (x, z) => {
      const { sx, sz } = worldDimensions(engine.world);
      return x >= 0 && z >= 0 && x < sx && z < sz;
    },
    nearestClaymore: (...args) => engine.projectiles.nearestClaymore(...args),
    shootClaymore: (mine, shooter) => engine.projectiles.shootMine(mine, shooter?.id, projectiles),
    // Conquest Recon gadgets (server/modes/conquest/recon-gadgets.js); other modes have none.
    // Supply crates (server/modes/conquest/supply-crates.js) stop rounds too: the nearer of the two wins.
    nearestGadget: (shooter, origin, d, limit, minT, radius) => {
      const policy = engine.mode?.policy;
      const recon = policy?.reconGadgets?.nearest(shooter, origin, d, limit, minT, radius) ?? null;
      const gadget = policy?.supplyCrates?.nearest(shooter, origin, d, recon?.t ?? limit, minT, radius) ?? recon;
      // An Invasion shield dome in front of all that stops the round.
      return policy?.outposts?.shieldRay(shooter, origin, d, gadget?.t ?? limit) ?? gadget;
    },
    /** The same for a mounted gun, which meets no other gadget. */
    shieldRay: (shooter, origin, d, limit) => engine.mode?.policy?.outposts?.shieldRay(shooter, origin, d, limit) ?? null,
    shootGadget: (hit, shooter, damage) => (hit.gadget?.kind === 'dome'
      ? engine.mode?.policy?.outposts?.shootShield(hit.gadget, damage, shooter)
      : hit.gadget?.kind === 'ammocrate' || hit.gadget?.kind === 'medcrate'
      ? engine.mode?.policy?.supplyCrates?.damage(hit.gadget, damage, shooter)
      : engine.mode?.policy?.reconGadgets?.damage(hit.gadget, damage, shooter)),
    // A melee swing that meets no body may strike an enemy supply crate.
    meleeGadget: (shooter, origin, d, reach) => engine.mode?.policy?.supplyCrates?.nearest(shooter, origin, d, reach, 0, 0.15) ?? null,
    canFire: (player) => engine.mode.canFire(player),
    canMelee: (player) => engine.mode.canMelee(player),
    canBurn: () => engine.mode.phase === 'live',
    canUseWeapon: (player, weapon) => engine.mode.canUseWeapon(player, weapon),
    canDamage: (attacker, target) => engine.mode.canDamage(attacker, target),
    killPlayer: (victim, killer, weapon, headshot, markers) => (
      engine.killPlayer(victim, killer, weapon, headshot, markers)
    ),
    pushBlockDelta: (x, y, z, value) => engine.pushBlockDelta(x, y, z, value),
    attributeBlocks: (cause) => engine.structure?.attribute(cause),
    pushBlockDamage: (x, y, z, value, progress) => engine.pushBlockDamage(x, y, z, value, progress),
    pushEvent: (event) => engine.tickEvents.push(event),
    // Mounted hitscan voxel hits reach the mode as radius-0 blasts (combat.fireMountedRay).
    onBlast: (origin, blast) => engine.mode?.onBlast?.(origin, blast),
    computeConeDeg,
    chaosBlast: (player, origin, type, radius, damage, knockback, weaponKey) => (
      engine.projectiles.chaosBlast(player, origin, type, radius, damage, knockback, projectiles, weaponKey)
    ),
    launchRocket: (player, dir, source) => engine.projectiles.launchRocket(player, projectiles, dir, source),
    launchQuarry: (player, dir, block) => engine.projectiles.launchQuarry(player, projectiles, dir, block),
    launchStinger: (player, dir, targetId) => engine.projectiles.launchStinger(player, projectiles, dir, targetId),
    stingerTarget: (player) => engine.vehicles?.locks?.lockedTarget?.(player, 'stinger') ?? null,
    launchBolt: (player, dir, charge, source) => engine.projectiles.launchBolt(player, projectiles, dir, charge, false, source),
    launchGlaive: (player, dir) => engine.projectiles.launchGlaive(player, projectiles, dir),
    canThrowGlaive: (player) => engine.projectiles.canThrowGlaive(player),
    launchBubble: (player, dir, charge) => engine.projectiles.launchBubble(player, projectiles, dir, charge),
    popBubblesOnRay: (shooter, origin, dir, t0, t1, pad) => (
      engine.projectiles.popBubblesOnRay(shooter, origin, dir, t0, t1, pad, projectiles)
    ),
    returnDiscs: (player) => engine.projectiles.returnDiscs(player, projectiles),
  };
  const projectiles = {
    targets,
    get vehicles() { return engine.vehicles; },
    get dimensions() { return engine.world.dimensions; },
    /** Metres of airspace apron beyond the map (shared/world/airspace.js). */
    get airLimit() { return engine.world.apron?.limit ?? 0; },
    get now() { return engine.now; },
    get entities() { return engine.combatants || engine.entities; },
    get grenadeDamage() { return engine.mode.mode !== 'gungame'; },
    solidAt: combat.solidAt,
    getBlock: combat.getBlock,
    groundField: combat.groundField,
    shapeAt: combat.shapeAt,
    setShape: combat.setShape,
    setCell: combat.setCell,
    templateBlock: combat.templateBlock,
    templateShape: combat.templateShape,
    pushShapeDelta: combat.pushShapeDelta,
    onShapeChange: combat.onShapeChange,
    get blockGlass() { return engine.blockGlass; },
    get fineDamage() { return engine.world?.fineDamage === true; },
    get preserveCellBalance() { return combat.preserveCellBalance; },
    canChipCell: combat.canChipCell,
    get blockHp() { return engine.blockHp; },
    attributeBlocks: combat.attributeBlocks,
    canAffectWorld: combat.canBurn,
    canThrow: (player) => !player.vehicleId && !player.vault && (engine.mode.canThrow?.(player) ?? engine.mode.canFire(player)),
    canDamage: combat.canDamage,
    killPlayer: combat.killPlayer,
    pushEvent: combat.pushEvent,
    // A placed mine set off by a round or blast: Conquest pays an enemy clearing it.
    mineCleared: (mine, by) => engine.mode?.policy?.onMineCleared?.(mine, by),
    // Conquest Recon gadgets: the pouch beacon is laid and a settled sensor handed over (else refused).
    placeBeacon: (player, dir, index) => engine.mode?.policy?.reconGadgets?.placeBeacon(player, dir, index) ?? null,
    deploySensor: (projectile) => engine.mode?.policy?.reconGadgets?.deploySensor(projectile) ?? false,
    destroyBlock: (x, y, z, cause = null) => destroyBlockDirect(x, y, z, null, combat, cause),
    dropBlastRubble: (cells, seed) => engine.structure?.dropBlastRubble?.(cells, seed) ?? 0,
    // `impact` ({ sub, mat, d }) names the sub-voxel struck on fine-damage maps.
    damageBlock: (x, y, z, type, damage, cause = null, impact = null) => damageBlock(x, y, z, type, damage, combat, cause, impact),
    // Every blast reaches the mode (Conquest wears the Iron Bridge supports down).
    onBlast: (origin, blast) => engine.mode?.onBlast?.(origin, blast),
    // Invasion: what is thrown lands on the roof of a walking REFECTORY (extras/strider).
    deckHolds: (x, y, z) => engine.mode?.policy?.extras?.get?.('strider')?.holds(x, y, z) ?? false,
    // Invasion: true when a fabricator's shield dome set this projectile off on its way.
    guardProjectile: (projectile, seconds) => engine.mode?.policy?.outposts?.guard(projectile, seconds) ?? false,
  };
  const movement = {
    get vehicles() { return engine.vehicles?.vehicles?.values() ?? []; },
    get now() { return engine.now; },
    get mapMeta() { return engine.mapMeta; },
    solidAt: combat.solidAt,
    fluidAt: engine.fluidAt,
    movementLocked: false,
    // Conquest flies parachutes and ejection seats and applies fall damage.
    get airRules() { return engine.mode?.airborneRules?.() === true; },
    // Conquest weather: the wind an open canopy drifts with (`drift {x, z}`, shared/conquest-weather.js).
    get chuteDrift() { return engine.mode?.weatherEffects?.()?.drift ?? null; },
    // Titanfall pilot movement hooks (shared/pilot-movement.js).
    get pilotRules() { return isTitanfall(engine.mode?.mode); },
    // Invasion: { gravity, grip } factors of a wave's litany, or null (client: player-physics.js bodyRules).
    get bodyRules() { return engine.mode?.policy?.bodyRules ?? null; },
    onLand: (entity, speed) => engine.mode?.fallDamage?.(entity, speed),
    onFall: (entity, reason) => {
      if (reason === 'invalid') engine.forceRespawn(entity);
      else engine.killPlayer(entity, null, 'world', false);
    },
  };
  return { combat, projectiles, movement };
}
