/**
 * Other soldiers with a relic: the thing itself in both hands instead of the gun, and a short version of every move.
 * Poses are in the avatar's own frame (it faces -z); runs after the roster has posed the bodies.
 */
import * as THREE from '../../../vendor/three.module.js';
import { poseOperatorArm } from '../../../avatar/operator-model.js';
import { buildRelic, hangChain } from './forge.js';

const POSE = Object.freeze({
  clapper: { at: [0.2, 1.08, -0.24], turn: [-0.42, 0, -0.5], r: [0, 0.03, 0], l: [0, -0.18, 0] },
  organ: { at: [0.27, 1.34, -0.2], turn: [0.03, 0, -0.18], r: [0, -0.06, 0.01], l: [-0.1, -0.05, -0.27] },
  saw: { at: [0.08, 1.02, -0.5], turn: [0.95, 0, 0.12], r: [0.07, 0, 0.09], l: [-0.07, 0, 0.09] },
  censer: { at: [0.32, 1.3, -0.34], turn: [0, 0, 0], r: [0, 0, 0], l: null },
});
const _v = new THREE.Vector3(), _e = new THREE.Euler();
const smooth = t => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

export function createCarriers(ctx, forge) {
  const shown = new Map();

  function remove(row) { row.relic.dispose(); shown.delete(row.id); }

  function pose(row, avatar, dt) {
    const P = POSE[row.relic.id], root = row.relic.root;
    row.t += dt;
    row.clock += dt;
    root.position.set(...P.at);
    root.position.y -= (avatar.crouchPose || 0) * 0.3;
    _e.set(P.turn[0], P.turn[1], P.turn[2], 'YXZ');
    if (row.relic.id === 'clapper') {
      if (row.move === 'a' && row.t < 0.5) {
        const k = smooth(row.t / 0.08) * (1 - smooth((row.t - 0.32) / 0.18));
        _e.set(P.turn[0] + (-1.4 - P.turn[0]) * k, (1.3 - 2.9 * smooth((row.t - 0.05) / 0.22)) * k * row.side, P.turn[2] * (1 - k));
      } else if (row.move === 'b' && row.t < 0.95) {
        const up = smooth(row.t / 0.28), down = smooth((row.t - 0.3) / 0.12), back = 1 - smooth((row.t - 0.7) / 0.25);
        _e.set((0.75 * up - 2.7 * down) * back - 0.42 * (1 - back), 0, -0.1);
        root.position.y += (0.45 * up - 0.75 * down) * back; root.position.x -= 0.18 * back;
      }
      let y = row.relic.tailAt;
      for (let i = 0; i < row.relic.tail.count; i++, y -= 0.042) row.relic.tail.userData.link(i, 0, y, 0.004 * i * i, 0, -1, 0.1 * i);
      row.relic.tail.userData.commit();
    } else if (row.relic.id === 'organ') {
      const on = row.move === 'a' ? Math.min(6, 1 + Math.floor(row.t / 0.17)) : 0;
      for (let i = 0; i < 6; i++) row.relic.set(i < on ? 2 : 0.15, i);
      if (row.move === 'r' && row.t < 0.3) root.position.z += 0.14 * (1 - row.t / 0.3);
    } else if (row.relic.id === 'saw') {
      root.visible = !row.away;
      row.relic.rotor.rotation.z -= dt * (row.move === 'b' && row.on ? 40 : 5);
      if (row.move === 'b' && row.on) { root.position.z -= 0.16; _e.set(0.1, -1.2, 0); }
      else if (row.move === 'c' && row.t < 0.3) root.position.z += 0.16 * (1 - row.t / 0.3);
    } else {
      const s = Math.sin(row.clock * 2.6) * 0.18;
      hangChain(row.relic.chain, 0, -0.03, 0, s * 0.4, -0.38, 0, 0);
      row.relic.pot.position.set(s * 0.62, -0.62, 0);
      row.relic.pot.visible = row.relic.chain.visible = !row.away;
    }
    root.quaternion.setFromEuler(_e);
    if (avatar.weaponModel?.root) avatar.weaponModel.root.visible = false;
    const model = avatar.weaponModel?.modelRoot;
    if (!model) return;
    avatar.group.updateMatrixWorld(true);
    for (const [side, at] of [[1, P.r], [-1, P.l]]) {
      if (!at) continue;
      _v.fromArray(at);
      root.localToWorld(_v);
      model.worldToLocal(_v);
      poseOperatorArm(avatar, side, _v);
    }
  }

  return {
    get size() { return shown.size; },
    /** `list`: rows [player id, code, charge, level] of everybody else. */
    onState(list) {
      for (const row of shown.values()) row.seen = false;
      for (const { id, relic } of list) {
        let row = shown.get(id);
        if (row && row.relic.id !== relic) { remove(row); row = null; }
        if (!row) shown.set(id, row = { id, relic: buildRelic(relic, forge), move: '', t: 9, side: 1, on: false, away: false, clock: 0, avatar: null });
        row.seen = true;
      }
      for (const row of [...shown.values()]) if (!row.seen) remove(row);
    },
    act(id, move, on = true) {
      const row = shown.get(id);
      if (!row) return;
      if (move === 'a') row.side = -row.side;
      row.move = move; row.t = 0; row.on = on;
    },
    away(id, away) { const row = shown.get(id); if (row) row.away = away; },
    update(dt) {
      if (!shown.size) return;
      for (const row of shown.values()) {
        const avatar = ctx.app.roster?._avatars?.get(row.id);
        if (!avatar?.group || avatar.dead) { row.relic.root.visible = false; continue; }
        if (row.avatar !== avatar) { row.avatar = avatar; avatar.group.add(row.relic.root); }
        row.relic.root.visible = true;
        pose(row, avatar, dt);
      }
    },
    dispose() { for (const row of [...shown.values()]) remove(row); },
  };
}
