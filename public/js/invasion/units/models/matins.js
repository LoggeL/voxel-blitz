// Wide flying abbey with a drop cradle, four jets and organ-pipe fins.
import { UNIT_STATE as S } from '../kit.js';
import { bell, fittings, breakSparks } from './_sortie.js';

function build(kit) {
  const { geo, tube, cyl, box, ring, part } = fittings(kit);
  const hull = [
    cyl('steel', [0,2.44,-.06], 1.11, 8.48, 'z', .85),
    box('ceramic', [0,2.57,-.2], [2.78,1.74,7.36], undefined,.41),
    cyl('ceramic', [0,2.49,-4.01], .64, 1.77, 'z', 1.21),
    cyl('dark', [0,2.49,-4.83], .72, .37, 'z'),
    ring('brass', [0,2.49,-5.01], .65),
    geo.sphere(.52, { at: [0,2.49,-4.98], scale: [1,.75,.55], mat: 'core' }),
    ring('brass', [0,3.54,.9], .89, 'z', .096),
    geo.cross(.94, { at: [0,3.78,.9], mat: 'brass', bevel: 0 }),
    box('ceramic', [0,3.65,3.56], [.43,1.93,2.21], [.32,0,0]),
    box('cloth', [0,4.14,3.94], [.48,.47,1.92], [.32,0,0]),
  ];
  const payload = bell(kit);
  const parts = [part('fuselage', [0,2.35,0], hull, -1), part('rack', [0,1.65,0], payload)];
  for (const s of [-1,1]) {
    const along = [0,-.23*s,.033*s];
    hull.push(box('steel', [s*4.85,2.27,.48], [8.14,.54,3.43], along,.19),
      box('ceramic', [s*4.93,2.56,.31], [8.17,.25,3.04], along,.11),
      box('brass', [s*5.2,2.36,-1.23], [7.6,.33,.24], along),
      box('cloth', [s*7.38,2.69,.93], [.87,.11,3.24], along),
      geo.cross(.85, { at:[s*7.35,2.88,.97], rot:[-Math.PI/2,0,0], bevel:0 }),
      tube('brass', [s*8.95,2.42,.78],[s*8.99,2.91,3.42],.15,.06),
      box('ceramic',[s*1.6,2.51,3.95],[2.5,.29,1.47],along),
      tube('core', [s*.53,1.55,-1.26], [s*.57,.45,-.58],.115),
      tube('brass',[s*.84,1.58,1.15],[s*.61,.23,.47],.085));
    for (const [j,x] of [3.45,5.86].entries()) {
      const r = j ? .46 : .81, z = j ? .61 : -.16;
      hull.push(cyl('steel',[s*x,2.13,z],r,4.54,'z'), cyl('ceramic',[s*x,2.15,z-.54],r+.08,2.92,'z'),
        cyl('dark',[s*x,2.15,z-2.27],r,.11,'z'), ring('brass',[s*x,2.15,z-2.36],r*.86),
        cyl('amber',[s*x,2.15,z-2.33],r*.46,.05,'z'), ring('amber',[s*x,2.14,z+2.25],r*.81));
      parts.push(part('plume'+s+j,[s*x,2.13,z+2.24],
        geo.cone(.78*r,1.96,{ mat:'flame', axis:'z',at:[s*x,2.13,z+3.22],seg:8 })));
    }
  }
  return { parts };
}
export default {
  id: 'matins', build,
  pose(p, u, t) {
    p.rot(0, Math.atan2(u.vy, 120), 0, u.state === S.DYING ? u.stateTime*2.5 : .043*Math.sin(t*1.4));
    if (u.state === S.SPECIAL || u.state === S.DYING || u.lost('rack')) p.hide(1);
    else p.glow(1, u.state === S.WINDUP ? 2 + Math.sin(t * 15) : 1);
    for (let i=2; i<6; i++) p.scale(i, .89+.12*Math.sin(43*t+i));
  },
  custom: breakSparks,
};
