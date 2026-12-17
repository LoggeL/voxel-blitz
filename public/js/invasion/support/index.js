/**
 * Invasion support calls, client side: what a called AIRSTRIKE, ORBITAL LANCE,
 * RESUPPLY, SENTRY POD, NAPALM RUN or EMP STRIKE looks like. Targeting and the action itself belong to
 * the hotbar (../build/).
 *
 * Fed by the server's `sup_*` inv_fx entries (layouts atop each file in
 * server/modes/conquest/invasion/support/calls/) and by the `active` rows of
 * match.conquest.invasion.calls (late joiners, expiry). Explosions are the
 * server's `boom` entries, drawn by ../fx/router.js with the styles below.
 */
import * as THREE from '../../vendor/three.module.js';
import { createAirstrikes } from './airstrike.js';
import { createCrates } from './crate.js';
import { createEmps } from './emp.js';
import { createLances } from './lance.js';
import { createNapalm } from './napalm.js';
import { createSentries } from './sentry.js';

export function create(ctx) {
  const root = new THREE.Group();
  root.name = 'invasion-support';
  ctx.root?.add(root);
  const materials = {
    solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66, metalness: 0.22 }),
    cloth: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }),
  };
  ctx.fx?.registerStyle?.('airstrike', { color: '#ffb060', blast: 'bomb' });
  ctx.fx?.registerStyle?.('lance', { color: '#ffd27a', blast: 'bomb' });
  ctx.fx?.registerStyle?.('sentry', { color: '#8fe4ff', width: 2.3, len: 26, blast: 'shell' });
  ctx.fx?.registerStyle?.('napalm', { color: '#ff7a1c', blast: 'bomb' });
  ctx.fx?.registerStyle?.('emp', { color: '#8fd6ff', blast: 'pulse' });

  const air = createAirstrikes(ctx, root, materials);
  const lances = createLances(ctx, root);
  const crates = createCrates(ctx, root, materials);
  const sentries = createSentries(ctx, root, materials);
  const napalm = createNapalm(ctx, root, materials);
  const emps = createEmps(ctx, root);
  const systems = [air, lances, crates, sentries, napalm, emps];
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
    },
    onEvent(entry) {
      handlers[entry[0]]?.(entry);
    },
    onState(state) {
      if (!state) { for (const system of systems) system.clear(); return; }
      const calls = state.calls;
      if (!calls) return;
      const now = clock(), serverNow = ctx.serverTime?.() ?? ctx.snapshot?.serverNow ?? null;
      crates.sync(calls.resupply?.active ?? null, now, serverNow);
      sentries.sync(calls.sentry?.active ?? null, now, serverNow);
      napalm.sync(calls.napalm?.active ?? null, now, serverNow);
      emps.sync(calls.emp?.active ?? null, now, serverNow);
    },
    dispose() {
      for (const system of systems) system.dispose();
      for (const material of Object.values(materials)) material.dispose();
      root.parent?.remove(root);
    },
  };
}
