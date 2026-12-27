import { UNIT_STATE as S } from '../kit.js';
import { fittings, breakSparks } from './_sortie.js';

function build(kit) {
  const { geo, box, tube, cyl, ring, part } = fittings(kit);
  const base = [
    box('steel',[0,.36,0],[8.2,.72,4.52]),
    box('dark',[0,2.52,0],[7.54,4.34,3.98],undefined,.25),
    box('steel',[0,4.8,0],[7.79,.65,4.41]),
    tube('core',[-3.72,1.3,-2.61],[3.72,1.3,-2.61],.48),
    tube('brass',[-3.1,4.38,2.47],[3.1,4.38,2.47],.26),
    cyl('core',[0,4.36,2.5],.82,.9,'z'),
    ring('brass',[0,4.36,3.03],.73,'z',.13),
    geo.cross(1.54,{ at:[0,3.32,-2.1],mat:'brass',bevel:0 }),
  ];
  const head = [cyl('brass',[0,5.51,0],1.26,.83),box('ceramic',[0,6.35,0],[2.46,1.54,2.13]),
    cyl('core',[0,6.39,-1.07],.42,.24,'z'),ring('brass',[0,7.23,0],.72)];
  for (const s of [-1,1]) {
    const x = s*4.74;
    base.push(box('ceramic',[x,3.1,0],[1.27,6.2,2.52],undefined,.17),
      geo.cone(.78,1.62,{ mat:'brass',at:[x,6.83,0],seg:6 }),
      box('cloth',[x,4.17,-1.32],[.81,3.53,.1]),
      geo.cross(.77,{at:[x,5,-1.4],bevel:0}),
      tube('brass',[3.61*s,1.29,-2.61],[3.61*s,1.29,.21],.52),
      cyl('ceramic',[s*2.35,2.35,-1.26],1.16,4.18),
      ring('brass',[s*2.35,3.93,-1.26],1.16,'y',.15),
      ring('brass',[s*2.35,2.54,-1.26],1.16,'y',.13));
    for (const r of [.49,1.48,2.95]) base.push(cyl('steel',[s*r,1.3,-2.61],.56,.19,'x'));
    head.push(cyl('steel',[s*1.27,6.37,-1],.35,3.68,'z'),
      cyl('brass',[s*1.27,6.37,-2.64],.4,.51,'z'),cyl('amber',[s*1.27,6.37,-2.91],.24,.05,'z'));
  }
  return { parts:[part('forge',[0,0,0],base,-1),part('flak',[0,6.15,0],head)] };
}
export default {
  id:'aerodrome', build,
  pose(p,u,t) {
    if (u.lost('flak')) p.hide(1);
    else {
      p.rot(1,Math.max(0,Math.min(.8,u.aimPitch)),u.state===S.IDLE?t*.37:u.aimYaw,0);
      if (u.state===S.WINDUP) p.glow(1,2.5+Math.sin(t*21));
    }
  },
  custom:breakSparks,
};
