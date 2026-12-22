/**
 * Extra 'relics', client side: weapons torn out of dead machines, carried in both hands instead of the gun. The server
 * decides (server/modes/conquest/invasion/extras/relics/); this shows it and starts the own moves at once, so a swing
 * is under way when the button goes down.
 *
 *   forge.js     the four models            hands.js     first person: poses, gloves, hit-stop, kick
 *   field.js     lying in the field         carriers.js  on other soldiers
 *   flight.js    whatever is in the air     card.js      the card left of the weapon card
 */
import { RELICS, RELIC_RULES, notesFor, relicOf } from '../../../../../shared/invasion/extras/relics.js';
import { matchesBinding } from '../../../keybindings.js';
import { displaySettings } from '../../../ui/display-settings.js';
import { Forge } from './forge.js';
import { createField } from './field.js';
import { createCarriers } from './carriers.js';
import { NOTES, createFlight } from './flight.js';
import { RelicCard } from './card.js';
import { RelicHands } from './hands.js';

const ACT = 'inv:x:relics:';
/** One press of AIM, one blow; with the others it is held (organ: all on one, saw: cut). */
const AIM_TAPS = new Set(['clapper', 'censer']);
/** A blow asked for this long before the hands are free still comes. */
const WISH_S = 0.45;

export function create(ctx) {
  const forge = new Forge();
  const field = createField(ctx, forge), carriers = createCarriers(ctx, forge), flight = createFlight(ctx, forge), card = new RelicCard();
  let hands = null, clock = 0, own = null, drain = 0;
  /** The own moves: when the next one is possible, what is held, what is still to land. Clock seconds. */
  const my = { ready: 0, fire: false, ads: false, side: 1, blow: null, since: 0, note: 0, thrown: -9, out: false, back: false, reached: false, focus: false, grind: false, spark: 0, wish: -9 };
  const sound = (name, pos, options) => ctx.sound?.(name, pos, options);
  const mine = id => String(id) === String(ctx.selfId);
  const act = what => ctx.act(ACT + what);

  const offKey = ctx.onKey?.(event => { if (own && !event.repeat && matchesBinding(event, 'dropWeapon') && ctx.input?.handsTaken) act('drop'); });

  function idle() { Object.assign(my, { fire: true, ads: true, wish: -9, blow: null, since: 0, note: 0, out: false, back: false, reached: false, focus: false, grind: false, thrown: -9 }); }

  // ------------------------------------------------------------------ the own moves
  /** What a sweep will meet, seen from here: the strongest machine in the arc, for the jolt in the hands. */
  function meets(yaw) {
    const S = RELICS.clapper.sweep, p = ctx.player?.physics?.pos ?? ctx.camera.position, out = { small: 0, big: null, x: 0, y: 0, z: 0 };
    for (const u of ctx.units.units.values()) {
      if (u.die || !u.present) continue;
      const dx = u.x - p.x, dz = u.z - p.z, d = Math.hypot(dx, dz);
      if (d > S.reach + u.def.radius || Math.abs(u.y - p.y) > 4) continue;
      const off = Math.atan2(-dx, -dz) - yaw;
      if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > S.halfArc + 0.3) continue;
      const big = u.def.armor === 'heavy' || u.def.armor === 'siege';
      if (big) out.big = u; else out.small++;
      const reach = Math.max(0.6, d - u.def.radius * 0.7) / (d || 1);
      out.x = p.x + dx * reach; out.y = Math.min(u.y + u.def.height * 0.6, p.y + 1.5); out.z = p.z + dz * reach;
    }
    return out;
  }

  function land(reduced) {
    const { what, side } = my.blow;
    my.blow = null;
    if (what === 'toll') {
      hands.stop(1);
      hands.jolt(-1.5, 0.35 * side);
      if (!reduced) ctx.fx?.shake?.(0.55);
      return;
    }
    const hit = meets(ctx.player.view.yaw);
    if (!hit.small && !hit.big) { hands.jolt(-0.12, 0.35 * side); return; }
    const weight = hit.big ? 1 : Math.min(0.85, 0.45 + hit.small * 0.13);
    hands.stop(weight);
    hands.jolt(-0.35 * weight, (hit.big ? -0.9 : 1.25) * side * weight);
    ctx.fx?.sparks?.(hit.x, hit.y, hit.z, hit.big ? 30 : 16, { color: 0xffd08a, speed: 11, life: 0.4 });
    if (hit.big) ctx.fx?.plates?.(hit.x, hit.y, hit.z, { count: 3, size: 0.16 });
    if (!reduced) ctx.fx?.shake?.(0.22 + weight * 0.3);
    sound(hit.big ? 'relicsStrikeBig' : 'relicsStrike', [hit.x, hit.y, hit.z], { gain: 0.9, priority: 1 });
  }

  const MOVES = {
    clapper(now, fire, held, pressed, aimed) {
      const R = RELICS.clapper;
      if (aimed) my.wish = now;
      const ads = now - my.wish < WISH_S;
      if (now < my.ready || !(fire || ads) || own.charge <= 0) return;
      const what = ads ? 'toll' : 'sweep', rule = R[what];
      if (!act(ads ? 'use:b' : 'use:a')) return;
      my.ready = now + rule.everyMs / 1000;
      if (ads) my.wish = -9;
      hands.play(ads ? 'toll' : my.side > 0 ? 'sweepR' : 'sweepL');
      my.blow = { what, side: my.side, at: now + rule.hitMs / 1000 };
      if (!ads) my.side = -my.side;
      sound(ads ? 'relicsHeave' : 'relicsSwing', null, { gain: ads ? 0.7 : 0.62 });
    },
    organ(now, fire, ads, pressed) {
      const R = RELICS.organ;
      if (ads !== my.focus && act(ads ? 'use:b' : 'use:b:0')) my.focus = ads;
      if (my.since) {
        const notes = Math.min(notesFor((now - my.since) * 1000), Math.max(1, Math.floor(own.charge / R.cost)));
        while (my.note < notes) sound('relicsNote', null, { args: [NOTES[my.note], my.note++], gain: 0.5 });
        if (fire) return;
        if (!act('use:r')) return;
        my.since = 0;
        my.ready = now + R.everyMs / 1000;
        hands.play('play');
        const w = notes / R.notes;
        hands.kick.push.v += 1.6 + w * 1.6;
        hands.jolt(0.35 + w * 0.8, 0.25 * w);
        sound('relicsVolley', null, { args: [notes], gain: 0.8, priority: 1 });
        return;
      }
      if (!(pressed || fire) || now < my.ready || own.charge <= 0 || !act('use:a')) return;
      my.since = now;
      my.note = 0;
    },
    saw(now, fire, ads, pressed) {
      const R = RELICS.saw, flying = flight.sawOf(String(ctx.selfId));
      if (flying) my.out = true;
      // Neither seen flying nor caught: the throw never happened.
      else if (my.out && now - my.thrown > 1.2) my.out = false;
      const away = my.out && now - my.thrown > R.throwMs / 1000;
      if (away !== hands.away) hands.away = away;
      const cut = ads && !my.out && own.charge > 0;
      if (cut !== my.grind && act(cut ? 'use:b' : 'use:b:0')) {
        my.grind = cut;
        if (cut) hands.play('grind'); else if (hands.playing === 'grind') hands.move = null;
      }
      if (!pressed) return;
      if (my.out) {
        if (!away || !flying || (flying.back && my.reached)) return;
        act('use:a');
        if (flying.back) { my.reached = true; hands.jolt(0, -0.12); }
        return;
      }
      if (now < my.ready || own.charge <= 0 || !act('use:a')) return;
      my.ready = now + R.throwMs / 1000 + 0.06;
      my.thrown = now;
      my.out = true;
      my.reached = my.grind = false;
      hands.play('throw');
      hands.jolt(-0.5, 0.5);
      sound('relicsThrow', null, { args: [own.level], gain: 0.75 });
    },
    censer(now, fire, ads, pressed, aimed) {
      const R = RELICS.censer, pot = flight.tether(String(ctx.selfId));
      if (pot) my.out = true;
      else if (my.out && now - my.thrown > 1.2) my.out = false;
      if (my.out) {
        if (pot && pot.mode !== 'home' && (pressed || aimed)) act('use:a');
        return;
      }
      if (!pressed || now < my.ready || own.charge <= 0 || !act('use:a')) return;
      my.ready = now + R.everyMs / 1000;
      my.thrown = now;
      my.out = true;
      hands.play('throw');
      hands.jolt(-0.35, -0.35);
      sound('relicsLob', null, { gain: 0.7 });
    },
  };

  /** One line for the card about what the hands are doing. */
  function stateLine(now) {
    if (own.relic.id === 'organ' && my.since) return my.note >= RELICS.organ.notes ? 'FULL CHORD' : `NOTE ${my.note} / ${RELICS.organ.notes}`;
    if (own.relic.id === 'saw' && my.out && now - my.thrown > 0.15) return flight.sawOf(String(ctx.selfId))?.back ? (my.reached ? 'HAND OUT' : 'FIRE TO CATCH') : 'FIRE CALLS IT BACK';
    if (own.relic.id === 'censer' && my.out) return flight.tether(String(ctx.selfId))?.mode === 'well' ? 'FIRE LETS GO' : '';
    return '';
  }

  function grindSparks(dt, reduced) {
    my.spark -= dt;
    if (my.spark > 0) return;
    my.spark = 0.05;
    const a = ctx.camera, G = RELICS.saw.grind, e = a.matrixWorld.elements, dx = -e[8], dy = -e[9], dz = -e[10], p = a.position;
    for (const u of ctx.units.units.values()) {
      if (u.die || !u.present) continue;
      const x = u.x - p.x, z = u.z - p.z, y = Math.max(u.y + 0.2, Math.min(u.y + u.def.height, p.y + dy * 1.6)) - p.y, d = Math.hypot(x, y, z) || 1;
      if (d - u.def.radius > G.reach || (x * dx + y * dy + z * dz) / d < G.dot - Math.min(0.5, u.def.radius / d)) continue;
      const r = Math.max(0.9, d - u.def.radius * 0.8);
      ctx.fx?.sparks?.(p.x + dx * r, p.y + dy * r - 0.1, p.z + dz * r, 7, { color: 0xffc061, speed: 9, life: 0.35 });
      if (!reduced) { hands.jolt((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.45); ctx.fx?.shake?.(0.06); }
      if (!(my.grindSound > clock)) { my.grindSound = clock + 0.32; sound('relicsGrind', null, { gain: 0.65 }); }
      return;
    }
    if (!(my.grindSound > clock)) { my.grindSound = clock + 0.45; sound('relicsSpin', null, { gain: 0.34 }); }
  }

  const frame = { visible: false, speed: 0, yaw: 0, pitch: 0, aspect: 1.6, grounded: true, reduced: false, sprint: false, busy: false, held: false, heldMs: 0, grind: false, level: 0, tether: null, empty: false };
  const _tether = new ctx.THREE.Vector3();

  function ownHands(dt) {
    const input = ctx.input, player = ctx.player, self = ctx.self, reduced = !!displaySettings().reducedMotion;
    const active = !!own && !!player?.alive && self?.state === 'alive' && !self.vehicleId && !(player.physics?.chute > 0) && !player.physics?.vault;
    input?.setHandsTaken?.(!!own && !!player?.alive);
    if (own && !hands && ctx.app.rig?.root) hands = new RelicHands(ctx.app.rig.root, forge);
    if (!hands) return;
    if (own && hands.id !== own.relic.id || own && !hands.relic || own && hands.leaving) { hands.show(own.relic.id); idle(); hands.setCosmetics(self?.cosmetics ?? null); my.ready = clock + 0.35; }
    if (!own && hands.relic && !hands.leaving) hands.hide();
    if (active) {
      const raw = input?.hands ?? { fire: false, ads: false }, tap = input?.consumeHandsTap?.() ?? false;
      const free = ctx.app.session?.gameplayInputEnabled !== false, fire = free && raw.fire, ads = free && raw.ads;
      const pressed = free && ((fire && !my.fire) || (tap && !fire));
      if (input?.consumeHandsDrop?.()) act('drop');
      const aimed = ads && !my.ads;
      MOVES[own.relic.id](clock, fire, ads, pressed, aimed);
      my.fire = fire; my.ads = ads;
      // A latched aim would swallow the next press.
      if (aimed && AIM_TAPS.has(own.relic.id)) input.wantAdsHeld = false;
      if (my.blow && clock >= my.blow.at) land(reduced);
      if (my.grind) grindSparks(dt, reduced);
      // Between two states the charge runs on, so the bar does not jump.
      drain += dt * RELIC_RULES.drain;
    }
    const P = player ?? {}, pot = own?.relic.id === 'censer' ? flight.tether(String(ctx.selfId)) : null;
    Object.assign(frame, { visible: !!player?.alive && !player.scoped, speed: P.speedXZ || 0, yaw: P.view?.yaw ?? 0, pitch: P.view?.pitch ?? 0, aspect: ctx.camera?.aspect ?? 1.6,
      grounded: P.physics?.grounded !== false, reduced, sprint: !!P.keys?.sprint && P.speedXZ > 4.6, busy: clock < my.ready || my.since > 0 || my.grind || my.out,
      held: my.since > 0 || my.grind, heldMs: my.since ? (clock - my.since) * 1000 : 0, grind: my.grind, level: own?.level ?? 0,
      tether: pot && my.out ? _tether.set(pot.x, pot.y, pot.z) : null, empty: my.out && clock - my.thrown > 0.18 });
    if (pot?.mode === 'well' && hands.playing !== 'pull' && hands.id === 'censer') { hands.play('pull'); }
    if (pot?.mode === 'well') { frame.held = true; if (!reduced) ctx.fx?.shake?.(0.03); }
    hands.update(dt, frame);
    if (ctx.camera && hands.relic) hands.shakeCamera(ctx.camera, dt, reduced);
  }

  // ------------------------------------------------------------------ events
  const EVENTS = {
    drop([, id, , fx, fy, fz]) { field.drop(id, [fx, fy, fz]); sound('relicsTorn', [fx, fy, fz], { gain: 0.9, ref: 14, max: 200 }); },
    take([, id, code, who]) {
      const row = field.rows.get(id), at = row ? [row.x, row.y + 1, row.z] : null;
      if (at) ctx.fx?.sparks?.(at[0], at[1], at[2], 20, { color: 0xffb45a, speed: 6 });
      if (mine(who)) {
        sound('relicsTake', null, { gain: 0.85, priority: 1 });
        ctx.hud?.powerup?.({ type: 'ammo', label: `${relicOf(code)?.name ?? 'RELIC'} · ${relicOf(code)?.a ?? ''}` });
      } else sound('relicsTake', at, { gain: 0.6, ref: 8, max: 90 });
    },
    gone([, id]) { const row = field.rows.get(id); if (row) sound('relicsGone', [row.x, row.y, row.z], { gain: 0.5, ref: 9, max: 80 }); },
    spent([, who, , x, y, z]) {
      ctx.fx?.shards?.(x, y + 1, z, 10, 0.07);
      ctx.fx?.sparks?.(x, y + 1, z, 16, { color: 0xffb45a, speed: 5 });
      ctx.fx?.emit?.('smoke', [x, y + 1, z], { count: 4, scale: 0.5 });
      sound('relicsSpent', mine(who) ? null : [x, y + 1, z], { gain: 0.75, priority: 1 });
    },
    use([, who, code, what, on]) {
      if (mine(who)) return;
      const id = String(who), at = flight.handsOf(id, _tether);
      carriers.act(id, what, on !== 0);
      if (!at) return;
      const relic = relicOf(code)?.id, pos = [at.x, at.y, at.z];
      if (relic === 'clapper') sound(what === 'b' ? 'relicsHeave' : 'relicsSwing', pos, { gain: 0.6, ref: 6, max: 60 });
      else if (relic === 'organ' && what === 'r') sound('relicsVolley', pos, { args: [4], gain: 0.7, ref: 10, max: 140 });
      else if (relic === 'saw' && what === 'a') sound('relicsThrow', pos, { args: [0], gain: 0.6, ref: 8, max: 90 });
      else if (relic === 'censer' && what === 'a') sound('relicsLob', pos, { gain: 0.6, ref: 7, max: 70 });
    },
    toss: ([, ...a]) => flight.toss(...a),
    land: ([, ...a]) => flight.landed(...a),
    far([, who, metres]) {
      if (!mine(who)) return;
      card.say(`FLEW ${Math.round(metres)} M`, clock * 1000);
      sound('relicsFar', null, { args: [Math.min(1, metres / 60)], gain: 0.7, priority: 1 });
    },
    toll([, , x, y, z]) { flight.toll(x, y, z); },
    volley: entry => flight.volley(entry),
    pop: ([, ...a]) => flight.pop(...a),
    chord: ([, ...a]) => flight.chord(...a),
    saw([, who, ...a]) { flight.saw(String(who), ...a); carriers.away(String(who), true); },
    ping: ([, who, ...a]) => flight.ping(String(who), ...a),
    catch([, who, clean]) {
      const id = String(who), at = flight.handsOf(id, _tether);
      flight.endSaw(id);
      carriers.away(id, false);
      carriers.act(id, 'c');
      if (!mine(who)) { if (at) sound(clean ? 'relicsCatch' : 'relicsFumble', [at.x, at.y, at.z], { gain: 0.5, ref: 6, max: 60 }); return; }
      my.out = my.reached = false;
      my.ready = clock + (clean ? 0.05 : RELICS.saw.fumbleMs / 1000);
      if (!hands) return;
      hands.away = false;
      hands.play(clean ? 'catch' : 'fumble');
      hands.kick.push.v += clean ? 2.2 : 1.2;
      hands.jolt(clean ? 0.5 : 0.25, clean ? -0.7 : 0.9);
      sound(clean ? 'relicsCatch' : 'relicsFumble', null, { args: [own?.level ?? 0], gain: 0.8, priority: 1 });
    },
    lob([, who, ...a]) { flight.lob(String(who), ...a); carriers.away(String(who), true); },
    well([, who, ...a]) { flight.well(String(who), ...a); },
    crush([, who, ...a]) {
      flight.crush(String(who), ...a);
      carriers.away(String(who), false);
      if (!mine(who) || !hands) return;
      hands.play('wrench');
      hands.jolt(0.5, 0.4);
      my.ready = Math.max(my.ready, clock + 0.3);
    },
  };

  return {
    /** Read by the invasion client: the gun is away while this is true. */
    get handsFull() { return !!own; },
    /** AIM is a blow of its own here, not something to hold. */
    get aimTaps() { return !!own && AIM_TAPS.has(own.relic.id); },
    onState(state) {
      const x = state?.x?.relics;
      field.onState(x?.l);
      const others = [];
      let row = null;
      for (const [who, code, charge, level] of x?.c ?? []) {
        const relic = relicOf(code);
        if (!relic) continue;
        if (mine(who)) row = { relic, charge, level }; else others.push({ id: String(who), relic: relic.id });
      }
      carriers.onState(others);
      if (!row) own = null;
      else { if (!own || own.relic !== row.relic) own = row; else { if (row.charge !== own.charge) drain = 0; own.charge = row.charge; own.level = row.level; } }
    },
    onEvent(entry) {
      if (entry[0] === 'refused' && mine(entry[1])) { my.refused = entry[3]; return; }
      if (typeof entry[0] === 'string' && entry[0].startsWith('x_relics_')) EVENTS[entry[0].slice(9)]?.(entry);
    },
    avatars(dt) { carriers.update(dt); },
    update(dt, { serverTime, camera }) {
      clock += dt;
      if (!own && !hands?.relic && !field.rows.size && !carriers.size && !flight.busy()) { if (ctx.input?.handsTaken) ctx.input.setHandsTaken(false); card.render(null); return; }
      forge.update(clock);
      field.update(dt, { serverTime, camera });
      flight.update(dt);
      ownHands(dt);
      card.render(own?.relic ?? null, own ? { charge: Math.max(0, own.charge - Math.min(1, drain)), level: own.level, state: stateLine(clock) } : undefined, clock * 1000);
    },
    dispose() {
      ctx.input?.setHandsTaken?.(false);
      offKey?.();
      card.dispose();
      hands?.dispose();
      carriers.dispose();
      flight.dispose();
      field.dispose();
      forge.dispose();
    },
  };
}
