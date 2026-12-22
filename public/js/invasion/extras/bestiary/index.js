/**
 * Extra 'bestiary', client side: what the three beasts leave around them. Their bodies are drawn like every other unit
 * (units/models/tithe.js, rosary.js, mimic.js); here are the coins, the marker and light of a loaded thief, the cables
 * between the beads, and the effects, sounds and banners of `x_bestiary_*`. State: ctx.state.x.bestiary { t, r, c }
 * (shared/invasion/extras/bestiary.js).
 */
import { isPosed } from '../../../../../shared/invasion/extras/bestiary.js';
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';
import { createCoins } from './coins.js';
import { createCables } from './cables.js';
import { createThieves } from './thief.js';

const GOLD = 0xffb63a, AMBER = 0xff8a2a, CLOTH = 0xb9a374;
const EMPTY = Object.freeze({});
/** Picked-up coins are added up for this long before the pickup line shows them. */
const COUNT_S = 0.45;

export function create(ctx) {
  const say = (name, pos, options) => ctx.sound?.(name, pos, options);
  const coins = createCoins(ctx, { onLand: coin => say('bestiaryCoin', [coin.x, coin.y, coin.z], { args: [coin.value], gain: 0.4, ref: 5, max: 45, priority: 0.5 }) });
  const cables = createCables(ctx), thieves = createThieves(ctx);
  let time = 0, mine = 0, mineAt = 0, rattleAt = 0, breathAt = 0;
  const state = () => ctx.state?.x?.bestiary ?? EMPTY;
  const banner = item => ctx.announce?.({ ms: 3600, priority: 3, detail: '', ...item });
  const covered = () => {
    const cq = ctx.app?.conquestHud;
    return !ctx.state || ctx.match?.phase === 'post' || !!ctx.hud?.settingsOpen || !!cq?.deploy?.open || !!cq?.bigMap?.open || !!ctx.app?.killcam?.active;
  };
  const near = (x, y, z, reach) => {
    const eye = ctx.camera?.position;
    return eye ? Math.max(0, 1 - Math.hypot(x - eye.x, y - eye.y, z - eye.z) / reach) : 0;
  };

  const handlers = {
    x_bestiary_coin(entry) { if (entry.every((v, i) => i === 0 || Number.isFinite(v))) coins.drop(entry); },
    x_bestiary_take(entry) {
      coins.take(entry);
      if (String(entry[2]) !== String(ctx.selfId)) return;
      mine += entry[3] | 0;
      mineAt = time + COUNT_S;
      say('bestiaryTake', null, { gain: 0.42, cat: 'alert', priority: 1.5 });
    },
    x_bestiary_rob([, , amount, x, y, z, post]) {
      ctx.fx?.sparks(x, y + 1, z, 26, { color: GOLD, speed: 5, size: 1.1, life: 0.7 });
      say('bestiaryRob', [x, y + 1, z], { gain: 0.9, ref: 16, max: 160, priority: 3 });
      banner({ key: 'bestiary:thief', tone: 'enemy', title: `${amount} SUPPLY STOLEN`, detail: post ? 'TITHE · OUT OF THE COMMAND POST' : 'TITHE · SHOOT IT BEFORE IT GETS HOME', priority: 4, ms: 4200, target: { x, z } });
    },
    x_bestiary_away([, , loot, x, y, z]) {
      ctx.fx?.emit('smoke', [x, y + 0.6, z], { count: 8, scale: 0.8 });
      if (!(loot > 0)) return;
      say('bestiaryAway', [x, y + 1, z], { gain: 0.9, ref: 40, max: 400, priority: 3 });
      banner({ key: 'bestiary:thief', tone: 'warn', title: 'THE TITHE GOT AWAY', detail: `${loot} SUPPLY LOST`, priority: 3 });
    },
    x_bestiary_burst([, x, y, z, total]) {
      ctx.fx?.explosion(x, y, z, 2.2, 'core');
      for (const [count, speed, size] of [[46, 9, 1.4], [30, 5, 1.9]]) ctx.fx?.sparks(x, y + 0.3, z, count, { color: GOLD, speed, size, life: 1.1 });
      ctx.fx?.plates?.(x, y, z, { count: 9, size: 0.5, force: 1.1, up: 1.3 });
      say('bestiaryBurst', [x, y, z], { gain: 1, ref: 18, max: 200, priority: 4 });
      banner({ key: 'bestiary:thief', tone: 'own', title: 'THE TITHE BURST', detail: `${total} SUPPLY ON THE GROUND`, priority: 4, target: { x, z } });
    },
    x_bestiary_bowl([, x, y, z]) {
      ctx.fx?.emit('dust', [x, y + 0.2, z], { count: 6, scale: 0.9 });
      ctx.fx?.sparks(x, y + 0.8, z, 9, { color: AMBER, speed: 6, size: 0.9, life: 0.35 });
      ctx.fx?.shake(0.35 * near(x, y, z, 9));
      say('bestiaryBowl', [x, y + 0.6, z], { gain: 0.85, ref: 9, max: 100, priority: 2.5 });
    },
    x_bestiary_knock([, x, y, z]) {
      ctx.fx?.sparks(x, y, z, 11, { color: AMBER, speed: 5, size: 0.9, life: 0.3 });
      ctx.fx?.emit('dust', [x, y - 0.4, z], { count: 5, scale: 1 });
      ctx.fx?.shake(0.22 * near(x, y, z, 14));
      say('bestiaryKnock', [x, y, z], { gain: 0.8, ref: 11, max: 130, priority: 1.6 });
    },
    x_bestiary_coil([, x, y, z]) { say('bestiaryCoil', [x, y + 1.5, z], { gain: 0.9, ref: 13, max: 140, priority: 2.5 }); },
    x_bestiary_snap([, x, y, z]) {
      ctx.fx?.explosion(x, y, z, 1.6, 'bell');
      ctx.fx?.sparks(x, y, z, 40, { color: 0xffe2a0, speed: 13, size: 1, life: 0.45 });
      ctx.fx?.plates?.(x, y, z, { count: 5, size: 0.35, force: 1.2 });
      say('bestiarySnap', [x, y, z], { gain: 1, ref: 18, max: 220, priority: 4 });
    },
    x_bestiary_unfold([, n, x, y, z]) {
      const bags = ((ctx.units?.get(n)?.flags ?? 0) & 16) !== 0;
      ctx.fx?.emit('dust', [x, y + 0.2, z], { count: 12, scale: 1.1 });
      ctx.fx?.sparks(x, y + 0.8, z, 16, { color: bags ? CLOTH : AMBER, speed: 4.5, size: 1, life: 0.45 });
      ctx.fx?.shake(0.3 * near(x, y, z, 6));
      say('bestiaryUnfold', [x, y + 0.8, z], { gain: 1, ref: 9, max: 90, priority: 4 });
    },
    x_bestiary_caught([, , by, x, y, z]) {
      say('bestiaryYelp', [x, y + 0.8, z], { gain: 0.9, ref: 14, max: 130, priority: 3 });
      if (by && String(by) === String(ctx.selfId)) ctx.hud?.powerup?.({ type: 'ammo', label: 'MIMIC CAUGHT · STUNNED' });
    },
  };

  /** Small noises of what stands or runs near the listener. */
  function murmur() {
    const list = state().t;
    if (list?.length && time >= rattleAt) {
      rattleAt = time + 0.34;
      for (const [n] of list) {
        const u = ctx.units?.get(n);
        if (!u?.present || !(u.speed > 1)) continue;
        if (near(u.x, u.y, u.z, 60) > 0) ctx.fx?.sparks(u.x, u.y + 1.1, u.z, 2, { color: GOLD, speed: 2.6, size: 0.8, life: 0.8 });
        say('bestiaryRattle', [u.x, u.y + 1, u.z], { gain: 0.6, ref: 12, max: 95, priority: 1.4 });
      }
    }
    if (time < breathAt) return;
    breathAt = time + 3.1;
    // Ours do not breathe. Whoever stands close enough hears it.
    for (const u of ctx.units?.units.values() ?? []) {
      if (!isPosed(u.def?.id, u.flags) || !u.present || u.state === UNIT_STATE.DYING || !(near(u.x, u.y, u.z, 15) > 0)) continue;
      say('bestiaryBreath', [u.x, u.y + 0.6, u.z], { gain: 0.5, ref: 3.5, max: 15, priority: 1.2 });
    }
  }

  return {
    coins, cables, thieves,
    warm() { coins.build(); cables.build(); thieves.build(); },
    update(dt, frame) {
      const step = Math.min(0.1, Math.max(0, dt || 0)), camera = frame?.camera ?? ctx.camera, now = state();
      time = (time + step) % 36000;
      coins.update(step, time);
      cables.update(now.r, camera);
      if (camera) thieves.update(now.t, camera, time, covered());
      murmur();
      if (mine > 0 && time >= mineAt) { ctx.hud?.powerup?.({ type: 'ammo', label: `+${mine} SUPPLY RECOVERED` }); mine = 0; }
    },
    onEvent(entry) { if (Object.hasOwn(handlers, entry[0])) handlers[entry[0]](entry); },
    onState(match) { coins.sync(match?.x?.bestiary?.c); },
    dispose() { coins.dispose(); cables.dispose(); thieves.dispose(); },
  };
}
