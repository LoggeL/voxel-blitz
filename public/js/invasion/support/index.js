/**
 * Invasion support calls, client side: what a called AIRSTRIKE, ORBITAL LANCE,
 * RESUPPLY, SENTRY POD, NAPALM RUN, EMP STRIKE, BELL DROP, FREIGHT 404, DECOY REGIMENT or HORNETS looks like. Targeting and the action itself belong to
 * the hotbar (../build/).
 *
 * Fed by the server's `sup_*` inv_fx entries (layouts atop each file in
 * server/modes/conquest/invasion/support/calls/) and by the `active` rows of
 * match.conquest.invasion.calls (late joiners, expiry). Explosions are the
 * server's `boom` entries, drawn by ../fx/router.js with the styles below.
 */
import * as THREE from '../../vendor/three.module.js';
import { createAirstrikes } from './airstrike.js';
import { createBells } from './bell.js';
import { createCrates } from './crate.js';
import { createDecoys } from './decoys.js';
import { createEmps } from './emp.js';
import { createFinish } from './forge.js';
import { createFreights } from './freight.js';
import { createHornets } from './hornets.js';
import { createLances } from './lance.js';
import { createNapalm } from './napalm.js';
import { createSentries } from './sentry.js';
import { createTolls } from './toll.js';

export function create(ctx) {
  const root = new THREE.Group();
  root.name = 'invasion-support';
  ctx.root?.add(root);
  const materials = {
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66, metalness: 0.22 }),
    cloth: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }),
    finish: createFinish(),
  };
  ctx.fx?.registerStyle?.('airstrike', { color: '#ffb060', blast: 'bomb' });
  ctx.fx?.registerStyle?.('lance', { color: '#ffd27a', blast: 'bomb' });
  ctx.fx?.registerStyle?.('sentry', { color: '#8fe4ff', width: 2.3, len: 26, blast: 'shell' });
  ctx.fx?.registerStyle?.('napalm', { color: '#ff7a1c', blast: 'bomb' });
  ctx.fx?.registerStyle?.('emp', { color: '#8fd6ff', blast: 'pulse' });
  ctx.fx?.registerStyle?.('bell', { color: '#ffc05a', blast: 'bomb' });
  ctx.fx?.registerStyle?.('freight', { color: '#ffb021', blast: 'bomb' });
  ctx.fx?.registerStyle?.('decoytank', { color: '#ffd27a', blast: 'bomb' });
  ctx.fx?.registerStyle?.('hornets', { color: '#ffe14a', blast: 'frag' });

  const air = createAirstrikes(ctx, root, materials);
  const lances = createLances(ctx, root);
  const crates = createCrates(ctx, root, materials);
  const sentries = createSentries(ctx, root, materials);
  const napalm = createNapalm(ctx, root, materials);
  const emps = createEmps(ctx, root);
  const bells = createBells(ctx, root, materials);
  const tolls = createTolls(ctx, root);
  const freights = createFreights(ctx, root, materials);
  const decoys = createDecoys(ctx, root, materials);
  const hornets = createHornets(ctx, root, materials);
  const systems = [air, lances, crates, sentries, napalm, emps, bells, tolls, freights, decoys, hornets];
  const clock = () => performance.now() / 1000;

  const handlers = {
    sup_air: e => air.spawn(e, clock()),
    sup_lance: e => lances.warn(e, clock()),
    sup_beam: e => lances.strike(e, clock()),
    sup_drop: e => crates.drop(e, clock()),
    sup_land: e => crates.land(e, clock()),
    sup_take: e => crates.take(e),
    sup_pod: e => sentries.pod(e, clock()),
    sup_slam: e => sentries.slam(e, clock()),
    sup_shot: e => sentries.shot(e, clock()),
    sup_gone: e => { if (!sentries.gone(e[1])) crates.gone(e[1], clock()); },
    sup_napalm: e => napalm.spawn(e, clock()),
    sup_empw: e => emps.warn(e, clock()),
    sup_emp: e => emps.strike(e, clock()),
    sup_bellw: e => bells.warn(e, clock()),
    sup_bell: e => bells.strike(e, clock()),
    sup_bellx: e => bells.burst(e),
    sup_toll: e => { tolls.toll(e, clock()); bells.rung(e, clock()); },
    sup_fling: e => tolls.fling(e, clock()),
    sup_thud: e => tolls.thud(e, clock()),
    sup_rails: e => freights.lay(e, clock()),
    sup_late: e => freights.late(e),
    sup_slap: e => freights.slap(e),
    sup_derail: e => freights.derailed(e, clock()),
    sup_decoyw: e => decoys.warn(e, clock()),
    sup_decoys: e => decoys.stand(e, clock()),
    sup_poke: e => decoys.poke(e, clock()),
    sup_pop: e => decoys.pop(e, clock()),
    sup_fuse: e => decoys.fuse(e, clock()),
    sup_decoytank: e => decoys.tankGone(e),
    sup_sag: e => decoys.sag(e, clock()),
    sup_hivew: e => hornets.warn(e, clock()),
    sup_hive: e => hornets.land(e, clock()),
    sup_sting: e => hornets.sting(e),
    sup_hivex: e => hornets.end(e, clock()),
  };

  // Compile the materials up front: the first call of a match must not hitch.
  let warmed = false;
  function warm() {
    const renderer = ctx.renderer, scene = ctx.scene, camera = ctx.camera;
    if (warmed || !renderer?.compileAsync || !scene || !camera) return;
    warmed = true;
    const group = new THREE.Group();
    for (const system of systems) system.warm(group);
    void renderer.compileAsync(group, camera, scene).catch(() => {});
  }

  return {
    update(dt) {
      warm();
      const now = clock();
      air.update(now);
      lances.update(now);
      crates.update(now);
      sentries.update(now, dt);
      napalm.update(now);
      emps.update(now);
      bells.update(now);
      tolls.update(now);
      freights.update(now);
      decoys.update(now, dt);
      hornets.update(now, dt);
    },
    onEvent(entry) {
      handlers[entry[0]]?.(entry);
    },
    onState(state) {
      if (!state) { for (const system of systems) system.clear(); return; }
      const calls = state.calls;
      if (!calls) return;
      // The presented server time is an estimate that runs ahead of a server which cannot keep its tick rate; never go
      // past the snapshot in hand, or a train passes before it hits.
      const newest = ctx.snapshot?.serverNow ?? null, presented = ctx.serverTime?.() ?? newest;
      const now = clock(), serverNow = Number.isFinite(newest) ? Math.min(presented, newest) : presented;
      crates.sync(calls.resupply?.active ?? null, now, serverNow);
      sentries.sync(calls.sentry?.active ?? null, now, serverNow);
      napalm.sync(calls.napalm?.active ?? null, now, serverNow);
      emps.sync(calls.emp?.active ?? null, now, serverNow);
      bells.sync(calls.bell?.active ?? null, now);
      freights.sync(calls.freight?.active ?? null, now, serverNow);
      decoys.sync(calls.decoys?.active ?? null, now);
      hornets.sync(calls.hornets?.active ?? null, now, serverNow);
    },
    dispose() {
      for (const system of systems) system.dispose();
      for (const material of Object.values(materials)) material.dispose();
      root.parent?.remove(root);
    },
  };
}
