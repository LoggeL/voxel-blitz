import { UNIT_FLAG } from '../../../../../shared/invasion/wire.js';
import { UNIT_STATE as S } from '../kit.js';
import { fittings, gun, breakSparks } from './_sortie.js';

function build(kit) {
  const { geo, tube, cyl, box, ring, part } = fittings(kit);
  const hull = [
    box('steel',[0,2.19,0],[2.5,1.3,3.8],undefined,.21),
    box('ceramic',[0,2.83,0],[2.9,.86,3.7],undefined,.19),
    box('brass',[0,3.22,.08],[3.1,.19,3.89]),
    geo.arch(2.39,2.33,.32,{ mat:'ceramic', at:[0,2.86,1.28], frame:.36 }),
    geo.arch(1.78,1.98,.37,{ mat:'brass', at:[0,2.89,1.23], frame:.14 }),
    geo.cross(.98,{ at:[0,4.35,1.24],mat:'brass',bevel:0 }),
    cyl('dark',[0,2.46,-1.89],.74,.35,'z'),
    ring('brass',[0,2.46,-2.05],.61,'z',.092),
    cyl('core',[0,2.46,-2.11],.48,.21,'z'),
    ...[-1,0,1].map(x => box('steel',[x*.23,2.46,-2.25],[.072,.99,.1])),
  ];
  const parts = [part('shrine',[0,2.35,0],hull,-1), part('cargo',[0,4.11,0],gun(kit,0,4.11,-.03))];
  for (const s of [-1,1]) {
    const x = s*1.35;
    hull.push(box('cloth',[s*1.15,2.35,1.95],[.58,2.1,.12]),
      box('brass',[s*1.16,1.55,2.03],[.56,.09,.04]),cyl('brass',[s*1.05,4.16,1.49],.16,1.99));
    const grip = [];
    for (const z of [-1.22,.38]) grip.push(
      cyl('brass',[x,3.44,z],.41,.63,'x'),
      tube('brass',[x,3.36,z],[s*1.02,4.67,z],.31,.2),
      tube('brass',[s*1.02,4.67,z],[s*.46,4.53,z],.19,.1),
      cyl('core',[x,3.44,z-.32],.24,.4,'z'),
      tube('core',[s*1.52,3.72,z-.21],[s*1.21,4.53,z-.21],.081));
    parts.push(part(s<0?'clawL':'clawR',[x,3.3,0],grip));
  }
  for (const x of [-1,1]) for (const z of [-1,1]) {
    const h = [x*1.13,2.15,z*1.12], knee = [x*2.08,1.47,z*1.69];
    parts.push(part('strut'+x+z, h, [
      tube('steel',h,knee,.42,.3), tube('ceramic',[x*1.34,2.24,z*1.25],knee,.4,.32),
      cyl('brass',knee,.42,.73,'x'),cyl('dark',[x*2.47,1.47,z*1.69],.21,.06,'x'),
      tube('brass',knee,[x*1.85,.34,z*1.49],.23,.29),
      box('ceramic',[x*1.89,.83,z*1.65],[.67,.82,.8],[.13*z,0,-.17*x]),
      box('steel',[x*1.83,.24,z*1.51],[1.03,.47,1.46],undefined,.15),
      box('brass',[x*1.83,.28,z*1.51-.72],[.98,.17,.1]),
    ]));
  }
  // A stolen human railgun has two parallel rails, in contrast to the
  // round ceramic STILT barrel. The cargo bit persists for late joiners.
  const rail=[box('steel',[0,4.11,0],[1.39,.98,1.53]),box('dark',[0,4.14,-1],[.98,.83,1.5])];
  for (const sign of [-1,1]) {
    rail.push(box('steel',[sign*.33,4.16,-2.61],[.31,.57,3.8]),
      box('core',[sign*.15,4.23,-2.61],[.082,.27,3.72]));
    for (const z of [-1.77,-2.36,-2.98,-4.32]) rail.push(box('brass',[sign*.33,4.16,z],[.4,.66,.23]));
  }
  parts.push(part('rail',[0,4.11,0],rail));
  return { parts };
}
export default {
  id: 'pallbearer', build,
  pose(p,u,t) {
    const phase = u.walk * 2.45, walking = u.state === S.MOVE || u.state === S.SPECIAL;
    p.move(0,0,walking ? .07*Math.sin(phase*2) : 0,0);
    for (let i=0; i<4; i++) {
      const a = phase + (i===1 || i===2 ? Math.PI : 0);
      if (walking) p.move(i+4,0,.39*Math.max(0,Math.sin(a)),.52*Math.cos(a));
    }
    const l=u.lost('clawL'), r=u.lost('clawR');
    if (l) p.hide(2);
    if (r) p.hide(3);
    const cargo = u.flags & UNIT_FLAG.markA ? 8 : 1;
    p.hide(cargo===1 ? 8 : 1);
    if ((l && r) || u.flags & UNIT_FLAG.markB || u.state === S.SPECIAL) p.hide(cargo);
    else {
      p.rot(cargo,Math.max(-.55,Math.min(.62,u.aimPitch)),Math.max(-.67,Math.min(.67,u.aimYaw)),0);
      if (u.state === S.ATTACK) p.move(cargo,0,0,.39*Math.exp(-u.shotTime*18));
    }
    p.glow(0,u.state===S.WINDUP ? 2+.7*Math.sin(t*21) : 1);
  },
  custom: breakSparks,
};
