// RAILGUN: the long gun against heavy and siege units and bosses. It charges in the
// open (['rail_charge', id, ms], ms 0: cancelled), then fires one beam through up to
// three units (['rail_beam', ...], server/sim/vehicles-invasion.js).
import { railStrike } from '../../../../../sim/vehicles-invasion.js';
import { provoke, turretKind } from './mgturret.js';

export const RAIL_SPEC = Object.freeze({
  weapon: 'railgun', cls: 'at', range: 140, minRange: 6, pivotY: 3.7, muzzle: 4.3,
  pitch: Object.freeze([-0.5, 0.95]), turn: 1.5, aligned: 0.06,
  spread: 0, burst: 1, burstGapMs: 0, intervalMs: 5200, chargeMs: 1300, speed: 0,
  weakFirst: true, splash: null, bossWeight: 0.22,
  weight: Object.freeze({ light: 14, medium: 4, heavy: 0.5, siege: 0.3 }),
  beam: Object.freeze({ weapon: 'railgun', damage: 1900, cls: 'at', range: 155, pierce: 3, falloff: 0.7, radius: 0.3 }),
});

export default turretKind('railgun', RAIL_SPEC, {
  fire(s, ctx, t, { solid, owner, credit }) {
    const cp = Math.cos(t.pitch), m = RAIL_SPEC.muzzle;
    const dir = [-Math.sin(t.yaw) * cp, Math.sin(t.pitch), -Math.cos(t.yaw) * cp];
    const origin = [t.x, t.y, t.z];
    railStrike(ctx.engine, ctx.engine.contexts.combat, owner, origin, dir, RAIL_SPEC.beam, s.id, {
      credit, solid, from: origin.map((n, i) => n + dir[i] * m),
      onSurvive: body => { const u = ctx.units.get(body.id); if (u) provoke(u, s, ctx.engine.now); },
    });
  },
});
