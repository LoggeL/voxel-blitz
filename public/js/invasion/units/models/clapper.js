import { UNIT_STATE as S } from '../kit.js';
import { bell, fittings, breakSparks } from './_sortie.js';
export default {
  id: 'clapper',
  build(kit) { return { parts: [fittings(kit).part('bell', [0, .8, 0], bell(kit), -1)] }; },
  pose(p, u, t) {
    if (u.state === S.JUMP) p.rot(0, -u.stateTime * 6.8, 0, u.stateTime*2.7);
    else p.glow(0, 1.8 + Math.sin(t * 18));
  },
  custom: breakSparks,
};
