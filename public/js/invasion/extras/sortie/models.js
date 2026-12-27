// Coordinates are hull-local metres, nose -Z. Small fittings use the same
// two instance buffers as the markers, even on a full server.
const graphite=0x202c36, steel=0x586673, armour=0x344c51, gold=0xcb8536;
const ice=0xe7eeed, ceramic=0xe3d3b2, dusk=0x6a3642;
export const cyan=0x52e6fa, amber=0xffac37, hot=0xff4a27;

export function falke(box,two) {
  for (const s of [-1,1]) {
    // Identification stripe and the individual chevrons on the twin fins.
    box(s*2.15,1.31,1.17,.23,.235,1.61,ice);
    box(s*2.37,1.31,1.22,.11,.24,1.46,amber,true);
    for (let i=0;i<=(two?1:0);i++) box(s*.7,2.88-i*.31,3.54,.244,.16,.84,ice);
    box(s*1.6,1.5,3.99,.23,.247,.75,gold);
    box(s*.81,1.65,.85,.25,.13,1.28,graphite);
    box(s*.81,1.74,1.32,.19,.08,.28,cyan,true);
  }
}

export function winch(box) {
  box(0,.66,-2.16,1.32,.3,.38,graphite);
  box(0,.93,-2.16,.77,.34,.36,steel);
  for (let i=-3;i<=3;i++) box(i*.103,.93,-2.16,.034,.36,.38,graphite);
  for (const s of [-1,1]) {
    box(.49*s,.88,-2.16,.19,.53,.42,gold);
    box(1.02*s,1.03,.96,.13,.24,1.35,gold);
    box(.84*s,2.15,1.39,.24,.18,.24,amber,true);
  }
  box(0,.67,-2.43,.11,.32,.11,hot);
  box(.062,.48,-2.43,.23,.11,.11,hot);
}

export function pontoon(box,stowed) {
  for (const s of [-1,1]) {
    box(1.77*s,1.35,.04,.45,.56,4.87,armour);
    box(1.77*s,1.55,-2.22,.48,.56,.47,gold);
    box(1.77*s,1.55,2.32,.48,.56,.32,amber,true);
    if (!stowed) continue;
    const x=1.84*s;
    for (const z of [-2.3,0,2.3]) box(x,2.34,z,.79,1.49,.18,steel);
    for (let i=0;i<4;i++) {
      const y=1.89+i*.36;
      box(x,y,.23,.68,.26,6.54,armour);
      box(x+s*.36,y,.23,.09,.13,6.42,i%2?steel:gold);
      for (const z of [-3,3.45]) box(x,y,z,.72,.28,.26,ice);
    }
    for (let z=-2.7;z<3.36;z+=.55) box(x,3.15,z,.76,.14,.21,steel);
  }
}

export function shield(box,t,deployed) {
  box(0,1.09,-2.67,3.42,1.84,.61,graphite);
  for (const s of [-1,1]) {
    box(1.47*s,.87,-2.97,.28,1.94,.4,gold);
    if (deployed) continue;
    // Slide and fan out from the nose, leaving the tank sight clear.
    for (let j=0;j<4;j++) {
      const x=s*(.8+t*1.41*j), h=1.83+t*(j===3?1.32:2.06), z=-3.85+(1-t)*j*.26;
      box(x,h/2,z,1.42,h,.25,armour);
      box(x,h-.16,z,1.4,.29,.34,steel);
      box(x,h/2,z,1.03,h-.56,.34,graphite);
      box(x,h/2,z,.94,h-.73,.39,armour);
      box(x,.49,z,1.28,.21,.42,j===3?gold:ice);
      box(x,h-.45,z,.65,.085,.425,cyan,true);
    }
  }
}

export function barrel(box,rail) {
  box(0,-.25,0,.76,.34,1,steel);
  box(0,.01,0,1,.6,1.29,graphite);
  box(0,.24,.02,1.1,.3,1.53,rail?armour:ceramic);
  for (const s of [-1,1]) {
    box(.55*s,-.07,0,.24,.52,1.14,rail?steel:dusk);
    box(.64*s,0,0,.13,.27,.39,gold);
    if (rail) {
      box(.22*s,.1,-1.92,.22,.35,3.39,steel);
      box(.10*s,.17,-1.75,.058,.17,3.44,cyan,true);
      for (const z of [-.84,-1.27,-1.7,-3.43]) box(.22*s,.1,z,.29,.45,.2,gold);
    }
  }
  if (rail) return;
  box(0,.04,-1.59,.38,.38,2.45,graphite);
  box(0,.04,-1.46,.51,.51,1.55,ceramic);
  for (const z of [-.85,-1.37,-2.2,-2.67]) box(0,.04,z,.6,.6,.16,gold);
  box(0,.04,-2.82,.31,.31,.09,amber,true);
}

export function trailer(box) {
  box(0,.69,-2.12,.22,.23,4.25,steel);
  box(0,.73,0,1.93,.36,2.85,armour);
  box(0,1.01,0,1.12,.34,1.3,graphite);
  for (const s of [-1,1]) {
    box(1.08*s,.54,.25,.37,1.02,1.05,graphite);
    box(1.29*s,.52,.25,.08,.45,.46,steel);
    box(.84*s,.9,1.43,.21,.2,.17,hot,true);
    box(.81*s,1.06,0,.14,.4,2.4,gold);
  }
}
export function latch(box,weld) {
  box(0,-.55,0,.51,1.19,.44,graphite);
  box(0,-.13,0,.68,.48,.7,steel);
  box(0,.29,0,.1,.75,.11,ice);
  box(0,.76,0,.58,.24,.21,weld?gold:hot,true);
  if (weld) box(0,.49,0,.64,.27,.3,gold);
}
export function optics(box,raised) {
  if (raised) {
    box(0,-1.14,0,2.3,.51,1.48,graphite);
    box(0,-.61,0,.43,1.2,.35,steel);
  }
  box(0,0,0,2.55,1.84,.31,gold);
  box(0,0,0,2.36,1.65,.36,0x29697b);
  for (const x of [-.88,0,.88]) box(x,0,0,.075,1.65,.42,cyan,true);
  box(0,0,0,2.36,.1,.41,cyan,true);
}

export function strip(box,t,servicing) {
  box(0,-.135,0,37,.17,13,graphite);
  for (let j=-8;j<=8;j++) {
    box(j*2,-.032,0,1.12,.07,.29,ice);
    for (const s of [-1,1]) {
      box(j*2,-.034,s*5.31,1.99,.08,.21,ceramic);
      box(j*2,.031,s*6,.53,.22,.3,(j+Math.floor(t*8))%4?gold:hot,true);
    }
  }
  for (const s of [-1,1]) {
    box(-13,-.028,s*2.8,4,.09,.47,ice);
    box(-13,-.028,s*1.6,4,.09,.47,ice);
    box(0,.011,s*5.74,8,.35,.72,steel);
    if (servicing) {
      const x=Math.sin(t*2.3)*3.54;
      box(x,2.44,s*5.74,.5,4.86,.51,gold);
      box(x,4.88,s*2.87,.6,.59,6,graphite);
      box(x,4.59,s*2.87,.25,.12,5.74,amber,true);
    }
  }
}
