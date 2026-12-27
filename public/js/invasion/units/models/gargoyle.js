import { UNIT_STATE as S } from '../kit.js';
import { fittings, breakSparks } from './_sortie.js';

function build(kit) {
  const { geo, box, tube, ring, cyl, part } = fittings(kit);
  const body = [
    tube('dark',[0,.48,.07],[0,1.85,-.22],.34,.6),
    box('ceramic',[0,1.38,-.21],[1.31,1.29,.94],[-.2,0,0],.22),
    geo.plate(1.11, .65,.18,{ at:[0,1.41,-.73],bend:1.04,mat:'brass' }),
    geo.sphere(.52,{ mat:'core',at:[0,1.51,.59],scale:[.85,1.3,.8] }),
    ring('brass',[0,1.51,.79],.46),
    box('ceramic',[0,2.11,-.62],[.99,.84,.96],undefined,.2),
    geo.slit(.75,.14,{ at:[0,2.12,-1.11] }),
    tube('brass',[0,2,-.89],[0,1.74,-1.41],.26,.025),
  ];
  const parts = [part('chest',[0,1.24,0],body,-1)];
  for (const s of [-1,1]) {
    body.push(tube('brass',[s*.33,2.33,-.49],[s*.64,2.87,-.08],.13,.01));
    const wing = [tube('brass',[s*.46,1.7,-.11],[s*1.77,2.67,.31],.19,.09)];
    for (let i=0;i<5;i++) {
      const x = s*(.88 + i*.385), z = -.47 + i*.2, len = 1.64 - i*.12;
      wing.push(box(i%2 ? 'shade' : 'ceramic',[x,1.78+i*.145,z],[.54,len,.35],[.36,s*.36,-s*(.12+i*.11)],.1),
        tube('brass',[x,1.23+i*.18,z-.29],[x+s*.21,2.55+i*.067,z+.03],.054,.02));
    }
    parts.push(part('wing'+s,[s*.52,1.63,0],wing));
  }
  for (const s of [-1,1]) {
    const x = s*.63;
    body.push(tube('steel',[s*.33,.79,.07],[x,.44,-.16],.22));
    parts.push(part(s<0?'clawL':'clawR',[x,.5,0],[
      cyl(s<0?'core':'brass',[x,.39,-.29],.32,.37,'x'),
      ...[-1,0,1].map(i=>tube('brass',[x+.16*i,.43,-.36],[x+.26*i,.08,-1.1+.08*Math.abs(i)],.117,.027)),
      box('brass',[x,.21,-.51],[.81,.22,.46]),
    ]));
  }
  return { parts };
}
export default {
  id: 'gargoyle', build,
  pose(p,u,t) {
    const f = u.state===S.SPECIAL ? -.83 : .68*Math.sin(11*t+u.seed);
    for (const s of [-1,1]) p.rot(s<0?1:2,0,f*s*.54,s*f*.83);
    if (u.lost('clawL')) p.hide(3);
    if (u.state===S.DYING) p.rot(0,-u.stateTime*4,0,0);
    else if (u.state!==S.SPECIAL) p.rot(0,-.23,0,0);
  },
  custom: breakSparks,
};
