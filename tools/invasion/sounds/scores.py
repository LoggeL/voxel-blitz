"""One score per cue. The decorator gives the group, take count, length and mix target (LUFS)."""
import numpy as np
from studio import SR, TAU, envelope, phase, time, unit, hp, lp
from foundry import (BELL, BREECH, BURN, DIRT, DRONE, ENGINE, GEAR, GRIT, LATCH, ROCK, STEAM,
                     STEEL, THRUST, TRACK, VENT, bore, brass_note, church_bell, pawl, pulse,
                     ratchet, seat, shell_ring, skid, wheels)

BANK = {}
STONE = 'explosions/debris-stone-'
GLASS = 'explosions/debris-glass-'
WOOD = 'explosions/debris-wood-'
SCRAP = 'explosions/debris-metal-2'
CREAK = 'atmosphere/industrial-creak-clank'
JET = 'vehicles/jet-engine-ext'
FIRE = 'vehicles/jet-afterburner-loop'


def cue(name, count, seconds, level, loop=False):
    def register(fn):
        BANK[name] = (count, seconds, level, loop, fn)
        return fn
    return register


def mechanism(m, at, level, speed=1):
    key, start = m.pick([(122103, 0), (755495, 1.41), (370344, 5.04), (725401, 4.195),
                         (755495, 4.74), (370344, 7.562)])
    m.cut(key, level, at, start, .105/speed, speed, release=.025/speed)


def fragments(m, at, level, span, count, material='stone', speed=1):
    for i in range(count):
        t = m.rand(.002, 1)**1.45
        r = speed * m.rand(.56, 1.45)
        g = level * m.rand(.55, 1.2) * (1 - .72*t)
        if material == 'metal':
            key, start = m.pick([(164572, .016), (680841, .49), (210102, 2.317),
                                 (182263, 4.45), (205126, .442), (492177, 6.43)])
        elif material == 'ceramic':
            key, start = m.pick([(GLASS+'2', .03), (144444, .707), (144444, 1.20), (164572, .025)])
        else:
            key, start = f'explosions/bullet-{material}-{m.pick([1, 2, 3])}', 0
        m.cut(key, g, at+t*span, start, .17/r, r, (125, 10200), release=.061/r)


def gong(m, at, level, f, dur):
    m.modes(at, level, f, dur, 'bell')
    m.cut(164572, .6*level, at, .02, min(dur, 1.5), f/660, (100, 5500), release=dur*.3)
    m.cut(406197, .32*level, at, .28, .36, .86, (80, 1350))


# Guns. The first pressure wave, bolt returning and resonating case have separate clocks.
def report(m, at, level, dur, speed, take, high=13000):
    key, start = [(159710, .066), (233044, .014), (710084, .826), (723532, .617)][take % 4]
    m.cut(key, level, at, start, dur, speed, (55, high), release=.38*dur)


@cue('shot-bolt', 4, .71, -18)
def bolt(m):
    m.outdoor([.34, .27, .38, .32][m.i], .83, [.061, .043, .092, .074][m.i])
    key, p, r = [(854641, .06, .87), (433858, .001, 1.07),
                 (855654, 0, .79), (159710, .074, 1.11)][m.i]
    m.cut(key, 1, 0, p, .64, r, release=.23)
    m.cut([162402, 163458, 450837, 187542][m.i], .71, .002, 0, .39,
          [.84, .98, .78, 1.02][m.i], (57, 2790), release=.16)
    if m.i == 0:
        pawl(m, .067, .53, 1, .77)
    elif m.i == 1:
        m.cut(318964, .33, .122, 16.86, .5, .76)
    elif m.i == 2:
        m.cut(680841, .18, .046, .5, .37, .88, (410, 6400))
        pawl(m, .15, .41, 3, 1.23)
    else:
        m.cut(144444, .43, .014, 1.184, .17, .81)
        m.cut('vehicles/feed-tray-clack', .38, .052, .32, .28, 1.25)
    bore(m, .001, .43, [178, 165, 139, 192][m.i], .39)
    shell_ring(m, 0, .31, [469, 529, 418, 374][m.i], .31)


@cue('shot-shell', 3, 1.92, -16)
def shell(m):
    m.outdoor(.42, 1.89, [.123, .171, .092][m.i])
    m.cut('vehicles/tank-cannon-near-'+str(m.i+1), 1, 0, 0, 1.89, [.84, 1.12, .98][m.i],
          (37, 9170), release=.75)
    m.cut([668071, 473846, 710084][m.i], .87, .001, [0, 0, .82][m.i], .94, .74)
    bore(m, .001, .64, [83, 106, 92][m.i], .91)
    if m.i == 0:
        m.cut(BREECH+'2', .43, .204, .021, 1.24, .73)
        m.cut(210102, .26, .568, 4.076, .87, .47)
    elif m.i == 1:
        m.cut(854478, .55, .096, 0, 1.7, .73, (69, 3100), release=.81)
        m.cut(164572, .43, .052, 0, .97, .35, release=.45)
    else:
        m.cut(127845, .63, .009, .01, 1.8, .83, (40, 3500), release=.95)
        m.cut(386798, .4, .31, 0, .89, .54, release=.5)
        church_bell(m, .018, .41, 270, 1.36, True)


@cue('shot-rocket', 2, 1.72, -19)
@cue('missile-launch', 3, 2.06, -17)
def rocket(m):
    guided = m.name == 'missile-launch'
    m.outdoor(.36, 1.72, .119 if guided else .09)
    seat(m, 0, .77, ([2, 1, 4] if guided else [5, 0])[m.i])
    pawl(m, .001, .75, ([0, 2, 4] if guided else [5, 6])[m.i], .8)
    if guided:
        # Rail release, booster, then sustained exhaust.
        t = [.046, .103, .017][m.i]
        m.cut('vehicles/aa-missile-launch-'+str(1+m.i%2), 1, t, 0, 1.89,
              [.98, .72, 1.16][m.i], (49, 10100), release=.83)
        m.cut(THRUST, .9, t+.023, .04, 1.77, (1.13, .59), (50, 5750), .086, 1.07, False)
        if m.i == 0:
            m.cut(680841, .22, .046, .48, .42, .78)
        elif m.i == 1:
            m.cut(725401, .69, .008, 6.27, .64, .62)
            m.cut(450837, .84, .11, .049, .46, .71)
        else:
            m.cut(260555, .81, .235, .09, 1.12, .84, release=.57)
            m.cut(812592, .55, .207, .03, .57, .81)
    else:
        t = [.009, .04][m.i]
        m.cut('vehicles/rocket-pod-'+str(1+2*m.i), .76, t, 0, 1.63, [.81, .94][m.i], release=.55)
        m.cut(FIRE, .72, t+.03, .84, 1.31, .75, (47, 5800), .074, .74, False)
        m.cut('vehicles/aa-missile-launch-'+str(1+m.i), .93, t+.06, .23, 1.6,
              [1.32, .99][m.i], (71, 4900), .115, .65, False)
        m.cut(BURN+'1', .49, .113, 2.3, 1.3, .92, (240, 6800), .052, .89, False)
        if m.i == 0:
            m.cut(187542, .64, .002, 0, .77, .77)
        else:
            m.cut(450837, .68, .196, .05, .69, .73)
            m.cut(244926, .7, .187, .116, 1.21, .78, release=.52)
        church_bell(m, .024, .47, [227, 324][m.i], 1.35)
    bore(m, t, .47 if guided else .64, [91, 117, 127][m.i], 1.17)


def arc(m, at, level, dur, speed, contact):
    """A transformer driving a real high-voltage discharge. Keep the line hum stationary."""
    t = time(dur)
    p = TAU*60*t
    body = np.tanh(1.37*np.sin(2*p) + .43*np.sin(4*p+.46) + .25*np.sin(p))
    m.put(body*(.89+.3*m.noise(dur, 9, 47)), level*.42, at, .009, min(.12, dur*.38))
    m.cut(415962, level, at, [7.346, 9.69, 10.858, 2.92][contact], dur, speed,
          (198, 7470), .001, dur*.32)
    m.cut(145506, (.35 if m.name in ('weld', 'arc-zap') else .65)*level, at+.003, 5+contact*4.11, dur, speed*.7,
          (85, 2760), .022, dur*.31, False)


@cue('arc-zap', 2, .79, -22)
def zap(m):
    m.outdoor(.2, .69, .045)
    pawl(m, 0, .63, [1, 0][m.i], .79)
    seat(m, .004, .72, 5)
    if m.i:
        arc(m, .012, .89, .44, .54, 2)
        m.cut(512471, .77, .39, 0, .25, .94)
        m.cut(318964, .36, .445, 13.08, .27, .73)
    else:
        arc(m, .012, 1, .196, .78, 1)
        m.cut(853286, .73, .034, .504, .59, .54, (770, 9700))
        arc(m, .278, .86, .31, .75, 0)
        m.cut(396240, .54, .221, .74, .41, .81)
    shell_ring(m, 0, .44, [191, 242][m.i], .68)


@cue('weld', 3, .92, -24)
def weld(m):
    m.outdoor(.16, .63, .042)
    m.cut([489924, 164572, 182263][m.i], .59, 0, [.44, .02, 7.27][m.i], .35, .59)
    m.cut(125401, .37, 0, 7.1, .82, .33, (81, 770), .007, .17, False)
    pattern = [[(.016, .26), (.29, .41)], [(.043, .62)], [(0, .14), (.212, .195), (.5, .25)]]
    for j, (at, dur) in enumerate(pattern[m.i]):
        arc(m, at, .7, dur, .53+m.i*.09, (m.i+j)%4)
        m.cut(396240, 1.28, at, [.381, 1.54, .713][(m.i+j)%3], dur, .72,
              (210, 10800), release=.044)
    m.cut(569609, .43, .21, 2.46+.41*m.i, .67, .69, (336, 7150), .16, .27)
    shell_ring(m, 0, .29, [177, 229, 298][m.i], .86)


@cue('impact-hot', 3, .55, -24)
def hot(m):
    m.outdoor(.23, .62, .047)
    m.cut(STEEL+str(1+m.i), .84, 0, 0, .39, [.76, 1.14, .61][m.i])
    seat(m, .003, .71, [5, 2, 1][m.i], 1.38)
    arc(m, .002, .84, [.12, .26, .197][m.i], [.85, .58, .69][m.i], m.i)
    if m.i == 0:
        m.cut(853286, .69, .054, .5, .36, .8)
    elif m.i == 1:
        m.cut(569609, .57, .025, 3.2, .45, .68, release=.21)
    else:
        m.cut(512471, .61, .127, .011, .22, 1.15)
        fragments(m, .021, .37, .246, 4, 'ceramic')
    shell_ring(m, .002, .31, [440, 235, 324][m.i], .47)


@cue('shot-arc', 3, .84, -20)
def moth(m):
    m.outdoor(.32, .91, .062)
    m.cut([450837, 855654, 162402][m.i], .84, 0, 0, .42, [.94, .87, .83][m.i])
    m.cut(512471, .69, .004, 0, .31, [.83, .91, .7][m.i])
    arc(m, .004, .99, [.23, .38, .185][m.i], [.91, .63, .74][m.i], m.i)
    if m.i == 0:
        m.cut(136542, .5, .028, .077, .37, 1.15)
    elif m.i == 1:
        pawl(m, .17, .46, 3, .86)
    else:
        arc(m, .213, .78, .21, .94, 3)
        m.cut(396240, .57, .22, .39, .31, .79)
    pulse(m, 'vehicles/parachute-descent', .035, .65, 1+.43*m.i, .54, .81,
          [31, 24, 37][m.i], .94, (190, 4500), release=.26)
    bore(m, .007, .67, [203, 169, 256][m.i], .67)
    church_bell(m, .022, .36, [583, 491, 518][m.i], .8)
    m.cut(TRACK, .33, .029, .4+.66*m.i, .53, 1.3, (440, 7400))


@cue('shot-beam', 3, .99, -19)
def beam(m):
    m.outdoor(.38, 1.06, .081)
    m.cut([163458, 450837, 162402][m.i], .77, 0, 0, .46, [.58, .72, .76][m.i])
    m.cut(785400, .58, .004, 0, .74, .67, (61, 1100), .014, .26)
    m.cut(STEAM, .43, .022, 1.45, .77, .75, (340, 5750), .036, .43)
    for i, (at, d) in enumerate([[(0, .51)], [(0, .23), (.232, .36)], [(0, .68)]][m.i]):
        arc(m, at, .54, d, [.65, .71, .59][m.i], m.i+i)
        bore(m, at, .76, [105, 127, 93][m.i], d+.19)
    if m.i == 2:
        church_bell(m, .026, .33, 368, .92)
    else:
        pawl(m, [.341, .06][m.i], .47, [3, 5][m.i], .52)
    shell_ring(m, .01, .37, [306, 379, 273][m.i], .84)


@cue('shot-core', 2, 1.49, -18)
def core(m):
    m.outdoor(.49, 1.62, .135)
    m.cut([162260, 127845][m.i], .81, 0, 0, 1.4, [.87, .72][m.i], release=.57)
    m.cut([854641, 855608][m.i], .91, 0, 0, .78, .87)
    arc(m, .012, .66, [.43, .27][m.i], .72, m.i)
    if m.i:
        m.cut(516914, .81, .121, .33, 1.34, .94, release=.71)
        arc(m, .23, .46, .38, .91, 3)
    else:
        m.cut(799184, .49, .043, 0, 1.41, .48, release=.86)
    bore(m, .009, .76, [82, 98][m.i], 1.11)
    church_bell(m, .023, .51, [246, 302][m.i], 1.44, True)


@cue('shot-flame', 2, 1.42, -19)
def flame(m):
    m.outdoor(.28, 1.29)
    seat(m, 0, .73, [1, 2][m.i], 1.17)
    m.cut(348767, .64, .001, .031, 1.32, .81, (192, 7970), release=.66)
    taps = [[(.023, 1.16)], [(.018, .38), (.311, .93)]][m.i]
    for j, (at, dur) in enumerate(taps):
        m.cut([260555, 244926][m.i], 1.08, at, .11+j*1.04, dur, .77,
              (41, 5360), .012, dur*.5)
        m.cut('explosions/cookoff-'+str(2+m.i), .69, at, 0, dur, .58,
              (48, 770), .015, dur*.64)
    m.cut(BURN+str(m.i+1), .78, .063, 1.64, 1.29, .73, (71, 4900), .099, .53, False)
    m.cut(363093, .59, .081, [10.26, 17.02][m.i], 1.24, .76, (280, 11000), .098, .29, False)
    bore(m, 0, .34, [86, 93][m.i], 1.12)


@cue('shot-mortar', 2, 1.29, -18)
def tube(m):
    m.outdoor(.43, 1.44, [.104, .146][m.i])
    m.cut([163458, 162402][m.i], 1, 0, 0, .67, [.72, .56][m.i])
    m.cut(187542, .73, .004, [0, 1.999][m.i], [.87, .473][m.i], [.71, .85][m.i], release=.27)
    m.cut('vehicles/smoke-launcher-'+str(m.i+1), .67, .003, 0, 1.26,
          .88, (50, 2450), release=.51)
    bore(m, 0, .83, [103, 87][m.i], .71)
    if m.i:
        m.cut(318964, .28, .171, 16.86, .72, .69, (330, 4900))
        pawl(m, .118, .46, 1, .63)
    else:
        m.cut(STEAM, .43, .008, 1.42, .78, .89, (314, 4710), .045, .48)
        m.cut(164572, .34, .028, .028, .62, .39)


@cue('lob-launch', 3, 1.05, -18)
def mortar(m):
    m.kick(0, .94, m.rand(74, 84), .42, 2.4)
    m.cut(450837, .72, 0, .051, .19, m.rand(.39, .6), (83, 4100))
    m.cut(547979, .33, .009, 1.785, .37, .49, (86, 1820))
    m.puff(.009, .77, .32, 180, 860)
    m.pipe(.014, .25, m.rand(197, 250), .34, 'flue', -.08, .018, .29)
    report(m, 0, .57, .41, .56, m.i, 3800)
    m.cut(406197, .38, .021, .296, .52, .97, (40, 1000), release=.2)
    m.cut(348767, .32, .02, .055, .71, .66, release=.5)
    m.puff(.085, .34, .81, 650, 3100, .13, 2.2)
    t = time(.81)
    w = phase(m.rand(355, 437) * (1 + t*.89 + .09*m.noise(.81, 2, 15)))
    m.put((.16+m.noise(.81, 1, 142))*np.sin(w), .31, .06, .126, .55)
    m.cut(244926, .36, .038, .12, .84, (.51, 1.58), release=.56)


@cue('shot-bell', 2, 1.47, -20)
def bell(m):
    gong(m, 0, 1, 369 if m.i else 392, 1.47)
    m.kick(0, .57, 82, .46)
    report(m, .002, .61, .28, .64, m.i)


@cue('impact-cold', 4, .44, -24)
def impact(m):
    m.outdoor(.23, .53, .046)
    m.cut(ROCK+str(1+m.i%3), .89, 0, 0, .23, [.77, 1.18, .92, .63][m.i])
    m.cut(144444, .71, .002, [.714, 1.19, 1.51, 2.433][m.i], .147, 1.11)
    seat(m, .003, .71, [5, 2, 1, 4][m.i], 1.43)
    shell_ring(m, 0, .52, [695, 821, 934, 543][m.i], .28)
    if m.i == 0:
        m.cut(GLASS+'2', .41, .018, 0, .32, .97, release=.15)
    elif m.i == 1:
        m.cut(148840, .42, .016, .45, .343, 1.02)
    elif m.i == 2:
        m.cut(182263, .42, .042, 10.557, .29, .75)
        m.cut(489924, .34, .133, .44, .21, 1.11)
    else:
        m.cut(STONE+'2', .47, .02, 0, .387, 1.29, release=.19)


# The main game owns the front of the explosion. These layers supply weight and character.
@cue('boom', 3, 2.26, -18)
def boom(m):
    m.outdoor([.41, .32, .47][m.i], 2.37, [.15, .12, .176][m.i])
    key, p, r = [(177556, 7.52, .94), (854478, 0, .66), (516914, .302, .91)][m.i]
    m.cut(key, 1, 0, p, 2.19, r, (35, 1830), release=.78)
    m.cut([127845, 151076, 162260][m.i], .62, .002, 0, 1.15, .71, (37, 780), release=.61)
    m.kick(0, .54, [47, 55, 42][m.i], .76, .86)
    if m.i == 0:
        m.cut('explosions/distant-boom-1', .58, .195, .17, 1.98, 1.3, (49, 420), .13, 1.11)
    elif m.i == 1:
        m.cut(567945, .62, .09, 2.2, 1.94, .94, (39, 945), .069, .89, False)
        m.cut(STONE+'2', .27, .189, 0, 1.27, .48, (167, 1740))
    else:
        m.cut(840628, .63, .314, .643, 1.91, .87, (42, 812), release=.88)


@cue('boom-lance', 1, 4.53, -16)
def lance(m):
    m.outdoor(.5, 3.11, .219)
    # A rupturing air column and its ground return, followed by a much longer pressure wave.
    m.cut(840628, .86, 0, .64, 4.48, .79, (39, 8700), release=1.6)
    m.cut(855608, .92, .002, .005, 1.51, .76)
    m.cut(162260, .89, .017, .014, 2.41, .88, release=1.04)
    m.cut(177556, 1.25, .085, 7.51, 4.35, .76, release=1.83)
    m.cut('vehicles/jet-flyby-2', .56, .016, 2.78, 1.61, 1.07, (144, 6900), .024, .97, False)
    m.cut(475780, .82, .101, 2.19, 4.36, .86, (31, 430), .12, 2.67, False)
    m.kick(.086, .79, 45, 1.45, .94)
    m.cut(STONE+'1', .51, .387, 0, 1.88, .37)
    fragments(m, .28, .26, 2.32, 13, 'metal', .54)
    bore(m, .041, .46, 71, 2.04)


@cue('boom-arc', 2, 1.31, -19)
def electrical_blast(m):
    m.outdoor(.44, 1.24, .117)
    m.cut('explosions/rocket-airburst-'+str(m.i+1), 1, 0, 0, 1.29, .75, release=.54)
    m.cut([163458, 127845][m.i], .82, .003, 0, .79, .64, (45, 1560))
    arc(m, 0, .94, [.51, .36][m.i], [.82, .64][m.i], m.i)
    if m.i:
        arc(m, .265, .56, .5, .76, 2)
        m.cut(GLASS+'2', .37, .19, 0, .79, .68)
    else:
        m.cut(853286, .57, .025, .48, .9, .8)
    shell_ring(m, 0, .43, [138, 192][m.i], 1.16)


@cue('boom-bell', 2, 2.42, -18)
def blast(m):
    m.kick(0, .83, m.rand(44, 58), min(1.48, m.dur))
    m.cut(475780, .82, .011, 1.97+m.rand(0, .44), m.dur-.05, m.rand(.75, 1.1),
          (35, 550), .025, m.dur*.65, False)
    m.cut(840628, .66, .004, .62, m.dur*.92, m.rand(.61, 1), (45, 1800), release=m.dur*.6)
    gong(m, 0, .91, m.rand(241, 266), 2.39)
    fragments(m, .1, .21, 1.12, 9, 'ceramic', .83)


@cue('snap-by', 4, .45, -19)
def snap(m):
    # Positive / negative shock and ground bounce. The game positions the passing round.
    m.outdoor(.22, .58, [.047, .035, .066, .029][m.i])
    n = round(SR*[.00064, .00104, .00086, .00123][m.i])
    wave = lp(hp(np.r_[np.linspace(1, -1, n), np.zeros(420)], 92), 15300)
    m.put(wave, 1, 0, .000045, .002)
    m.put(-wave, .57, [.008, .015, .005, .021][m.i], .000045, .002)
    m.cut([854641, 855654, 484036, 854186][m.i], .87, 0, 0, .105, 1.37, (213, 14700))
    m.cut(423301, .72, .002, [.077, .425, 1.13, 1.527][m.i], .19, 1.11, (110, 5100))
    m.cut(148840, [.51, .34, .58, .39][m.i], [.017, .029, .008, .045][m.i],
          [0, .422, .853, 1.406][m.i], .31, (1.43, .81), (350, 8100), release=.166)
    # A turbulent, narrow wake as the projectile recedes from the listener.
    t = time(.249)
    speed = np.sqrt(1+(t/[.048, .032, .063, .041][m.i])**2)
    p = phase([1710, 1230, 2180, 1560][m.i]*(.31+.69/speed))
    wake = (m.noise(.249, 15, 235)+.13)*np.sin(p) + .36*m.noise(.249, 242, 1650)
    m.put(unit(wake/speed**1.15), .76, .009, .011, .082)
    if m.i == 1:
        m.cut(DIRT+'3', .38, .042, 0, .28, .9)
    if m.i == 3:
        m.cut(30932, .33, .104, .521, .27, 1.46)


@cue('far-gun', 3, 1.55, -19)
def far(m):
    m.outdoor(.55, 1.92, [.104, .168, .091][m.i])
    key, p, r = [(723532, .61, .63), (855608, 0, .77), (710084, .82, .71)][m.i]
    m.cut(key, .87, 0, p, 1.52, r, (92, 4720), release=.47)
    m.cut(['vehicles/tank-cannon-distant', 854478, 127845][m.i], .83, .005, 0, 1.51,
          [1.32, .94, 1.19][m.i], (50, 1170), release=.62)
    if m.i == 1:
        m.cut(723532, .36, .21, 4.8, .83, .86, (150, 2600))
    elif m.i == 2:
        m.cut(567945, .53, .077, 2.21, 1.34, .93, (80, 890), .027, .65)


@cue('flak-burst', 4, 1.65, -16)
def flak(m):
    m.outdoor([.46, .38, .51, .34][m.i], 1.72, [.14, .115, .181, .088][m.i])
    m.cut(f'explosions/rocket-airburst-{1+m.i%2}', 1, 0, 0, 1.61,
          [.89, .72, 1.24, 1.14][m.i], (45, 8960), release=.53)
    m.cut([854478, 668071, 405504, 151076][m.i], .81, .003, 0, 1.39, .87, release=.58)
    m.cut([127845, 162260, 516914, 177556][m.i], .65, .006, [0, .014, .31, 7.49][m.i],
          1.59, .87, (38, 880), release=.79)
    if m.i == 0:
        m.cut(30932, .43, .129, .01, .62, 1.31)
        fragments(m, .05, .24, .71, 7, 'metal')
    elif m.i == 1:
        m.cut(148840, .42, .05, .419, .39, .93)
        m.cut(404999, .44, .14, 11.84, 1.33, .69, release=.49)
    elif m.i == 2:
        m.cut('explosions/autocannon-impact-3', .68, .156, 0, .82, .61)
        m.cut(STONE+'2', .33, .39, 0, 1.14, .63)
    else:
        m.cut('explosions/ricochet-1', .41, .081, 0, .8, 1.06)
        m.cut(318964, .31, .315, 21.01, 1.08, .68)


@cue('battery', 3, 2.35, -16)
def battery(m):
    m.room = (.32, 1.7)
    m.kick(0, .81, m.rand(42, 52), 1.33, 1.07)
    m.cut(516914, .89, .004, .353, 1.89, m.rand(.58, .92), (30, 660), release=1.15)
    report(m, 0, .56, .53, .47, m.i, 890)
    m.cut(475780, .82, .048, m.rand(1.96, 2.63), 2.23, .99, (30, 370), .13, 1.58, False)
    m.cut(567945, .5, .15, 1.91, 2.1, .92, (59, 930), release=1.1)


# Warnings end at the instant of impact. The game retimes these scores to the server clock.
@cue('whistle', 3, 2.45, -21)
def whistle(m):
    m.tail = .026
    m.room = (.08, .35)
    t = time(m.dur)
    u = t/m.dur
    air = m.noise(m.dur, 3, 34)
    f = [1470, 1740, 1280][m.i] * (1-.32*u-.49*u**3)
    p = phase(f*(1+.023*air+.009*np.sin(TAU*(6+u*3)*t)))
    reed = np.sin(p)+.31*np.sin(p*1.047)+.18*np.sin(p*2.013)
    wake = np.sin(p*.91)*m.noise(m.dur, 20, 350) + m.noise(m.dur, 180, 8100)
    wind = m.noise(m.dur, 48, 620) * (1+.35*air)
    y = (.17*reed + .39*wake)*(.08+.92*u**1.9) + wind * (u**5 + .023)
    m.put(y, 1, attack=.002, release=.02)
    m.cut('atmosphere/wind-ridge-whistle', .17, 0, m.rand(2, 33), 2.44, (1.51, .6),
          (370, 3400), .28, .064, False)


@cue('charge', 2, 1.94, -21)
@cue('outpost-charge', 1, 1.7, -18)
def charge(m):
    # Pressure builds by opening more stops. Leave the actual impact to the game.
    post = m.name == 'outpost-charge'
    k = 2 if post else m.i
    m.outdoor(.26, .85)
    m.tail = .026
    seat(m, 0, .49, [5, 2, 1][k])
    m.cut(DRONE, .93, 0, 8+3*k, m.dur, .64, (54, 1710), m.dur*.76, .027, False)
    m.cut(STEAM, .72, 0, 1.15, m.dur, .83, (245, 4900), m.dur*.88, .028, False)
    m.cut(ENGINE, .73, .02, .38, m.dur, .75, (40, 371), 1.3, .032, False)
    stops = [[73, 110, 147, 220], [82, 124, 164, 247], [55, 82, 111, 171]][k]
    for j, f in enumerate(stops):
        t = [0, .33, .61, .808][j]*m.dur
        m.pipe(t, .5+j*.093, f, m.dur-t, 'flue', 0, (m.dur-t)*.65, .017)
        pawl(m, t, .36 if j else .28, [2, 1, 3, 0][j], .72 if k else .85)
    if post:
        for i, at in enumerate([.19, .46, .74, 1.07, 1.28, 1.47, 1.58]):
            m.cut([450837, 163458, 405504][i%3], .71+i*.096, at, 0, .29, .71, (69, 5100))
        m.cut(260555, 1.33, 1.38, .13, .32, .63, (39, 3600), .18, .018)
        seat(m, 1.56, 1, 0)
    elif m.i:
        wheels(m, .09, .36, .68, .47)
        arc(m, 1.22, .67, .72, .49, 3)
    else:
        church_bell(m, .86, .59, 291, 1.08, True)
        ratchet(m, 1.12, .46, [.055, .19, .162, .129, .105, .086], .69)
    m.x *= np.linspace(.59, 1.21, len(m.x))


@cue('bell-ticks', 1, 1.62, -22)
def ticks(m):
    m.outdoor(.29, 1.14, .097)
    m.tail = .032
    m.cut(CREAK, .32, .014, .03, 1.6, .68, (78, 960), .41, .055)
    for i, at in enumerate([0, .381, .688, .935, 1.128, 1.271, 1.39, 1.482, 1.551]):
        church_bell(m, at, .72, 282 if i%2 else 277, .77)
        pawl(m, at, .41+i*.032, [2, 1, 0][i%3], .67)
        seat(m, at, .59, [5, 2][i%2], .84)


@cue('rumble-up', 2, 1.48, -19)
def rumble(m):
    m.tail = .035
    m.cut(475780, 1.13, 0, m.rand(2.1, 3.4), 1.48, (.52, 1.28), (32, 490), 1.24, .014)
    m.cut(CREAK, .4, 0, .1, 1.48, .54, (68, 2100), .63, .026)
    m.puff(0, .21, .89, 49, 237)
    m.pipe(.012, .4, 57, 1.46, 'reed', .65, 1.03, .03)
    fragments(m, .26, .21, 1.15, 11, speed=.7)


@cue('step-mite', 3, .32, -28)
def mite(m):
    m.outdoor(.15, .41, .033)
    m.cut(DIRT+str(1+m.i), .94, 0, 0, .23, [.95, 1.18, 1.32][m.i], (89, 7200))
    m.cut(386798, .8, .001, 0, .21, 1.31, (72, 1520))
    contacts = [[0, .059], [.021, .07, .111], [.005, .092]][m.i]
    for j, at in enumerate(contacts):
        m.cut([489924, 144444, 108793][j], .53-.09*j, at, [.451, 1.195, .21][j],
              .114, [.85, 1.21, 1.06][m.i])
    if m.i == 0:
        skid(m, .029, .58, .22, 1.35)
    elif m.i == 2:
        m.cut(ROCK+'1', .49, .043, 0, .19, 1.13)
    shell_ring(m, 0, .22, [715, 551, 814][m.i], .205)


def boot(m, at, level, r):
    m.cut('explosions/bullet-dirt-'+str(1+m.i%3), .61*level, at, 0, .27, r)
    m.cut(386798, level*.63, at, 0, .23, .97*r, (63, 1800))
    m.kick(at, level*.45, 99*r, .24/r)
    mechanism(m, at+m.rand(.023, .06), level*.49, r*.76)
    m.modes(at+.013, level*.24, 480*r, .27/r, 'plate')


def foot(m, at, level, leg):
    # Strike and chassis move together. The foot can skid or leave a second toe print.
    m.cut(DIRT+str(leg+1), level*1.07, at, 0, .39, [.76, .64, .83, .91][leg], (60, 8900))
    seat(m, at+.003, level*[.67, .89, .72, .46][leg], [2, 5, 5, 1][leg], [1.32, .94, 1.53, 1.21][leg])
    m.cut(386798, .92*level, at+.006, 0, .286, [.83, .64, .91, .73][leg], (39, 670))
    m.cut(ROCK+str(1+leg%3), .56*level, at+.008, 0, .19, .78)
    m.cut(STONE+str(1+leg%2), .64*level, at+.004, 0, .28, .79, (130, 4300), release=.15)
    if leg == 0:
        pawl(m, at+.068, .43*level, 7, .89)
        skid(m, at+.063, .72*level, .27)
    elif leg == 1:
        m.cut(TRACK, .45*level, at+.031, 2.45, .34, .78, (225, 6200), .024, .17, False)
        m.cut(144444, .47*level, at+.112, 2.429, .21, .71)
    elif leg == 2:
        m.cut(STEAM, .26*level, at+.019, 1.36, .34, 1.31, (162, 3900), .028, .21)
        pawl(m, at+.113, .58*level, 0, .84)
        m.cut(489924, .49*level, at+.061, .446, .2, .63)
    else:
        skid(m, at+.021, .57*level, .38, 1.08)
        m.cut(680841, .32*level, at+.023, 1.303, .244, .92)
        m.cut(ROCK+'2', .43*level, at+.151, 0, .211, .77)
    shell_ring(m, at, .21*level, [211, 267, 234, 162][leg], .446)


@cue('step-walk', 4, .55, -25)
@cue('step-gallop', 3, .65, -25)
def step(m):
    m.outdoor(.24, .69, .049)
    if m.name == 'step-gallop':
        foot(m, 0, [.8, 1, .53][m.i], [1, 0, 3][m.i])
        foot(m, [.116, .079, .145][m.i], [1, .61, 1][m.i], [2, 3, 0][m.i])
        m.cut(LATCH, .35, .033, .25, .313, 1.23, (118, 1500), release=.15)
    else:
        foot(m, 0, 1, m.i)


@cue('step-heavy', 3, .78, -21)
def heavy(m):
    boot(m, 0, .82, .61)
    m.cut(406197, .49, .012, .3, .61, m.rand(.65, .89))
    m.cut(813054, .34, .04, .424, .64, m.rand(.79, 1.12))
    m.cut(122103, .49, .124, 0, .34, .42)
    m.puff(.123, .24, .51, 1350, 6550, .064, 3)
    m.cut(492177, .6, .168, [3.646, 6.44, 8.032][m.i], .49, .77)


@cue('step-boss', 3, 2.29, -17)
@cue('stomp-boom', 3, 2.04, -17)
def giant(m):
    m.room = (.24, 1.05)
    m.cut(406197, .94, 0, .29, 1.37, m.rand(.39, .59))
    m.kick(.002, .93, m.rand(41, 49), 1.5, .87)
    m.cut(475780, .93, .009, m.rand(1.95, 2.55), 1.96, .91, (33, 470), .061, 1.39)
    m.cut(STONE+str(1+m.i%2), .67, .027, 0, 1, .52)
    if m.name == 'step-boss':
        gong(m, .16, .79, m.rand(157, 177), 2.1)
        m.cut(813054, .45, .088, .436, 1.62, .53)
        m.puff(.26, .21, 1.31, 620, 4100, .094, 3.3)
        fragments(m, .22, .17, .85, 5, 'metal', .48)
    else:
        m.cut(151076, .71, 0, 0, .8, .57, (87, 3500))
        fragments(m, .13, .32, 1.55, 17, speed=.66)
        m.cut('explosions/bullet-dirt-1', .49, .57, 0, .8, .41)


def wreck(m, at, level, speed):
    m.cut(GLASS+str(1+m.i%2), level*.72, at, 0, .71/speed, speed, (146, 11500))
    m.cut(562198, level*.72, at+.012, .01, .49/speed, speed*.93)
    m.modes(at, level*.59, m.rand(483, 650)*speed, .53/speed, 'pot', -.12)
    m.cut(125401, .31*level, at+.029, 5.2, .65/speed, (.37*speed, .09),
          (80, 3200), .018, .22/speed)
    fragments(m, at+.067, level*.32, .48/speed, 5, 'ceramic', speed)


@cue('death-heavy', 2, 1.93, -18)
def death(m):
    wreck(m, 0, 1, .63)
    m.kick(.018, .88, 61, 1.35)
    m.cut(406197, .74, .236, .3, 1.3, .74)
    m.cut(SCRAP, .57, .328, 0, 1.02, .64)
    m.pipe(.097, .54, 138, 1.49, 'reed', -.55, .094, 1.14)


@cue('death-boss', 1, 7.24, -16)
def boss_death(m):
    m.room = (.37, 2.66)
    m.tail = .78
    wreck(m, 0, .85, .42)
    m.cut(475780, .97, .024, 1.86, 6.73, .84, (26, 1700), .12, 2.41)
    m.cut(CREAK, .72, .11, .073, 4.2, (.61, .28), (55, 1500), .19, 1.21)
    for i, (at, f) in enumerate([(0, 147), (.71, 175), (1.48, 131), (2.21, 196), (3.03, 110), (4.11, 98)]):
        m.kick(at, .88, m.rand(36, 62), 1.7)
        gong(m, at+.13, .77, f, 3.04)
        m.cut(151076 if i%2 else 406197, .63, at, 0 if i%2 else .29, 1.1, .58)
    m.pipe(0, .69, 117, 5.91, 'reed', -.66, .8, 2.8)
    m.pipe(.28, .52, 147, 5.6, 'choir', -.55, .6, 2.5)
    m.cut(SCRAP, .55, 3.86, 0, 2.21, .32)
    fragments(m, .63, .38, 5.27, 21, 'metal', .65)
    m.cut(567945, .75, 4.03, 1.77, 3.18, .64, (43, 2100), release=2.1)


@cue('windup', 2, .92, -24)
def windup(m):
    m.outdoor(.18, .64, .037)
    if m.i == 0:
        seat(m, 0, .68, 5)
        wheels(m, .029, .78, .58, .63)
        ratchet(m, 0, .84, [.085, .12, .122, .16], .83)
        pawl(m, .61, .71, 2, .7)
    else:
        pawl(m, 0, .8, 6, .76)
        m.cut(LATCH, .93, .035, .21, .66, .75)
        ratchet(m, .12, .81, [.045, .078, .198], .61)
        seat(m, .5, .76, 2, 1.18)
    shell_ring(m, 0, .32, [211, 165][m.i], .86)


@cue('blade', 2, 1.07, -21)
def blade(m):
    m.outdoor(.28, 1.04)
    hit = [.206, .314][m.i]
    pawl(m, 0, .32, [0, 3][m.i], .74)
    m.cut('atmosphere/wind-gust-swell', 1.3, .01, 2.8, hit+.067, 1.72,
          (53, 5300), hit*.8, .075, False)
    m.cut([244926, 260555][m.i], 1.37, 0, .103, hit+.19, [1.32, 1.05][m.i],
          (51, 7800), hit*.67, .18, False)
    m.cut(680841, .49, .006, [.81, 1.05][m.i], hit, .66, (216, 6900))
    seat(m, hit, .97, [3, 0][m.i], .89)
    m.cut([812592, 164572][m.i], .87, hit, 0, .78, [.63, .49][m.i])
    shell_ring(m, hit, .48, [294, 379][m.i], .78)
    if m.i:
        m.cut(182263, .45, .405, 4.44, .54, .74)


@cue('bite', 3, .48, -23)
def bite(m):
    m.outdoor(.21, .56, .046)
    close = [.047, .092, .021][m.i]
    pawl(m, 0, .66, [2, 0, 3][m.i], .8)
    seat(m, close, .92, [2, 5, 1][m.i], 1.09)
    m.cut([489924, 144444, 812592][m.i], .85, close, [.44, 1.19, 0][m.i],
          .28, [.74, .82, .91][m.i])
    m.cut(WOOD+str(1+m.i%2), .64, close+.01, 0, .25, 1.17, (126, 7100), release=.13)
    if m.i == 2:
        pawl(m, .141, .59, 1, .77)
    shell_ring(m, close, .34, [315, 241, 400][m.i], .35)


@cue('drill', 1, 2.26, -20)
def drill(m):
    m.outdoor(.22, 1.08)
    seat(m, 0, 1.05, 1)
    # The auger catches twice. The prime mover labours on between bites.
    m.cut(ENGINE, .73, .015, 1.2, 2.12, .81, (34, 610), .077, .37, False)
    for i, (at, dur, speed) in enumerate([(.054, .56, .56), (.66, .41, .43), (1.14, .77, .35)]):
        wheels(m, at, .73, dur, speed)
        pulse(m, 611356, at, .68, 7+i, dur, speed, [23, 18, 14][i], .57, (87, 3200))
        m.cut(STONE+str(1+i%2), .55, at+.01, 0, dur, .83)
        bore(m, at, .29, [90, 83, 73][i], dur)
    seat(m, 1.78, .62, 2, .92)
    pawl(m, 1.84, .42, 0, .63)
    skid(m, 1.73, .42, .49)


@cue('ram', 1, 2.34, -19)
def ram(m):
    m.outdoor(.26, 1.43)
    seat(m, 0, .92, 0, .75)
    m.cut(ENGINE, 1.09, 0, .87, 2.25, .79, (37, 1820), .033, .35, False)
    m.cut(TRACK, .57, .025, 1.4, 2.1, .71, (79, 3800), .073, .37, False)
    skid(m, .14, .74, 1.82, .87)
    for at, d, r in [(.031, .53, .42), (.58, .56, .59), (1.24, .81, .7)]:
        wheels(m, at, .57, d, r)
        seat(m, at, .46, 5, r*1.35)
    m.cut('vehicles/jeep-skid-gravel', .69, 1.27, .16, 1, .71, release=.23)
    m.cut(STONE+'2', .73, 1.72, 0, .61, .7, release=.26)


@cue('jet', 2, 1.48, -20)
def jet(m):
    m.outdoor(.31, 1.4)
    pawl(m, 0, .84, [4, 6][m.i], .76)
    m.cut('vehicles/jet-afterburner-lightoff', .93, .016, 0, 1.41, [.92, .64][m.i],
          (43, 2450), .004, .63)
    m.cut(BURN+str(m.i+1), .78, .057, [1.5, 2.01][m.i], .98, .83, (185, 7200), .08, .45, False)
    if m.i:
        m.cut(450837, .77, .27, .051, .64, .62)
        m.cut(260555, 1, .31, .092, 1.06, .94, release=.56)
    else:
        m.cut(244926, 1, 0, .11, 1.19, .69, release=.47)
        m.cut(348767, .54, .25, 2.41, .86, .73, (340, 8000), .13, .33)
    bore(m, .024, .43, [97, 72][m.i], 1.06)


@cue('scrape', 3, .87, -22)
def scrape(m):
    m.outdoor(.2, .75, .051)
    pawl(m, 0, .49, [5, 2, 3][m.i], .8)
    # A claw stops on a rib, a pair drag together, the last skips on the way out.
    for j, at in enumerate([[.01, .13, .21], [.018, .312], [0, .088, .275, .45]][m.i]):
        start = [.35, .72, .11][m.i]+.13*j
        m.cut(CREAK, .36, at, start*.42, [.23, .36, .17][m.i], [.83, .67, .91][m.i],
              (95, 4900), .016, .084, False)
        m.cut(GEAR, .84, at, .37+.48*j, [.27, .33, .244][m.i], [.84, .66, 1.26][m.i],
              (190, 6450), .008, .075, False)
        m.cut(680841, .44, at+.01, [.61, .85, 1.3, .49][j], .24, .77, (470, 8400))
    m.cut([164572, 812592, 489924][m.i], .64, [.318, .021, .44][m.i],
          [.024, 0, .443][m.i], .51, [.57, .54, .78][m.i])
    shell_ring(m, 0, .38, [359, 267, 427][m.i], .81)


@cue('groan', 2, 1.47, -21)
def groan(m):
    m.cut(CREAK, .75, 0, 0, 1.39, (.92, .47), (110, 3400), .052, .39)
    m.modes(0, .39, 195, .81, 'plate', -.48)
    m.pipe(.018, .79, m.rand(91, 108), 1.32, 'reed', -.49, .16, .69)
    m.pipe(.091, .63, 132, 1.21, 'choir', -.42, .19, .61)
    m.cut(125401, .35, .154, 5, 1.07, (.25, .085), release=.63)


@cue('pipes', 1, 2.91, -20)
def pipes(m):
    m.room = (.38, 1.8)
    mechanism(m, 0, .45, .42)
    for i, f in enumerate([98, 147, 196, 233.1, 295, 392]):
        m.pipe(.08*i, .83-i*.084, f, 2.61-.07*i, 'reed' if i == 1 else 'flue', 0, .24, 1.11)
    m.pipe(.073, .49, 196.8, 2.53, 'flue', 0, .34, 1.12)
    m.pipe(.127, .41, 587, 2.18, 'flue', 0, .41, 1.1)
    m.cut(348767, .22, .042, 2.35, 1.7, .48, (200, 3200), .18, .86)


@cue('toll', 1, 2.86, -21)
def toll(m):
    m.room = (.39, 2.41)
    gong(m, 0, 1, 294, 2.86)


@cue('hatch', 2, 1.45, -21)
def hatch(m):
    m.outdoor(.22, 1, .054)
    if m.i:
        pawl(m, 0, .89, 2, .64)
        m.cut(VENT, .62, .017, .057, .75, .45, (74, 1650), .02, .19)
        m.cut(STEAM, .42, .098, 1.36, .86, .65, (261, 6800), .06, .4)
        m.cut(BREECH+'2', 1, .567, 0, .86, .88)
    else:
        m.cut(LATCH, .93, 0, 0, 1.43, 1.06, release=.34)
        seat(m, .018, .68, 5)
        m.cut(STEAM, .56, .032, .8, 1.19, .89, (114, 8400), .04, .6)
        seat(m, .813, .85, 0)
    shell_ring(m, 0, .27, [134, 190][m.i], 1.36)


@cue('death', 3, 1.34, -21)
@cue('part-break', 3, 1.56, -19)
def pieces(m):
    part = m.name == 'part-break'
    m.outdoor(.31, 1.34, .082)
    # A severed part shears away. A dying frame sheds its shell before falling.
    if part:
        m.cut([812592, 562198, 492177][m.i], .86, 0, [0, .01, 6.42][m.i], .82,
              [.54, .69, .57][m.i], (72, 7160), release=.34)
        m.cut([854641, 163458, 450837][m.i], .72, .001, 0, .38, .79)
        m.cut(CREAK, .58, .018, [.026, .43, .25][m.i], .68, .69, (79, 4300), .016, .24)
        m.cut([164572, SCRAP, LATCH][m.i], .64, [.204, .38, .11][m.i],
              [.023, 0, .81][m.i], 1.06, [.46, .81, .72][m.i], release=.36)
        if m.i == 1:
            m.cut(STEAM, .46, .027, 1.8, .87, .87, (113, 6000), .041, .45)
    else:
        m.cut(WOOD+str(1+m.i%2), .64, 0, 0, .51, .88, (61, 5500))
        m.cut([144444, 489924, 164572][m.i], .77, 0, [1.207, .449, .026][m.i], .39, .87)
        m.cut(STONE+str(1+m.i%2), .68, .01, 0, .73, [.8, .61, .94][m.i])
        seat(m, [.195, .259, .114][m.i], .77, [5, 1, 4][m.i])
        if m.i == 2:
            m.cut(396240, .54, .216, .69, .57, .81)
    seat(m, .008, .93, [2, 0, 5][m.i], .94 if part else 1.14)
    m.cut(GLASS+str(1+m.i%2), .47 if part else .84, [.084, .024, .161][m.i],
          0, 1.12, [.68, .78, .54][m.i], (140, 8900), release=.22)
    shell_ring(m, .004, .41, ([189, 241, 161] if part else [417, 324, 473])[m.i], .61)
    if m.i == 0:
        m.cut(318964, .36, .4, 18.99, .88, .61, release=.27)
    elif m.i == 1:
        m.cut(205126, .37, .369, .439, .94, .59, release=.29)
    else:
        fragments(m, .37, .31, .64, 6, 'ceramic', .83)
        m.cut(386798, .41, .534, 0, .69, .62)


# Construction. Keep the tool rhythm distinct from guns and incoming rounds.
@cue('foundation', 2, .62, -20)
def foundation(m):
    m.cut(386798, .94, 0, 0, .54, .71)
    m.cut(406197, .78, .008, .294, .59, m.rand(.69, .94), (34, 1780), release=.23)
    m.kick(0, .86, 71, .59)
    fragments(m, .048, .32, .31, 7, speed=.83)
    m.cut(164572, .43, .062, .013, .36, .44)


@cue('crane-land', 2, 1.25, -18)
def crane(m):
    m.cut(406197, 1, 0, .28, 1.2, .62, release=.55)
    m.kick(.004, .81, 52, .78)
    m.cut(614062, .56, .021, 0, .75, .73, (100, 4400), release=.36)
    m.modes(.01, .51, m.rand(246, 297), 1.17)
    for i in range(4):
        t = .262+i*.087
        mechanism(m, t, .49, .85)
        m.kick(t, .26, 142, .12)
    m.cut(725401, .43, .65, 3.75, .47, .77)


@cue('servo-run', 1, .72, -22)
def servo(m):
    # The stop stays in the last tenth, even when the game skips the beginning.
    m.outdoor(.15, .41, .033)
    m.tail = .026
    pawl(m, 0, .81, 6, .96)
    wheels(m, .014, .87, .574, .71)
    m.cut(VENT, .41, .04, .25, .48, .57, (123, 1980), .037, .073)
    m.cut('vehicles/tank-turret-stop', .7, .206, 0, .5, 1.08)
    seat(m, .567, 1.06, 2)
    pawl(m, .601, .72, 1)
    shell_ring(m, .084, .27, 128, .62)


@cue('gun-boot', 1, 1.63, -21)
def boot_gun(m):
    m.outdoor(.23, .95)
    seat(m, 0, .86, 1)
    pawl(m, .011, .84, 0, .81)
    m.cut(STEAM, .48, .04, 1.35, 1.04, .82, (79, 4900), .058, .5)
    wheels(m, .076, .77, .43, .48)
    ratchet(m, .146, .58, [.083, .102, .098, .075], .82)
    wheels(m, .53, .64, .52, .69)
    bore(m, .19, .44, 99, 1.14)
    m.cut(BREECH+'1', 1, .866, .32, .76, .93, release=.23)
    seat(m, .995, .63, 0, .77)


@cue('clamp-on', 2, .59, -21)
def clamp(m):
    m.cut(122103, .91, 0, 0, .33, .71)
    m.cut(386798, .68, 0, 0, .31, .76)
    m.modes(.003, .42, m.rand(347, 433), .54)
    m.kick(.002, .68, 101, .26)
    for i in range(3):
        mechanism(m, .18+i*.068, .41, 1.23+i*.09)
    m.cut(492177, .57, .33, 3.635, .22, 1.31)


# Walls, props, war damage
def slab(m, at, level, r, face):
    m.cut(STONE+str(face), level, at, 0, .66/r, r, (58, 7900))
    m.cut(386798, level*.79, at+.006, 0, .44/r, r, (36, 490), release=.22)
    m.cut(DIRT+str(face+1), level*.63, at+.012, 0, .33/r, .94*r, (77, 2600))


@cue('wall-crack-stone', 2, 1.07, -21)
@cue('wall-break-stone', 2, 1.84, -19)
def masonry(m):
    broken = m.name.startswith('wall-break')
    m.outdoor(.31, 1.41 if broken else 1.02, [.064, .096][m.i])
    m.cut(WOOD+str(1+m.i), .84, 0, 0, .47, [.93, 1.28][m.i], (190, 9300), release=.19)
    m.cut(ROCK+str(1+m.i), .76, .001, 0, .29, .74)
    slab(m, .002, .99, .61 if broken else .84, 2-m.i)
    if m.i:
        m.cut(489924, .56, .084, .44, .42, .65)
        skid(m, .11, .56, .74, .91)
    else:
        fragments(m, .089, .39, .738, 6, 'stone', .79)
    if broken:
        for i, t in enumerate([[.287, .516], [.194, .359, .735]][m.i]):
            slab(m, t, 1/(1+.38*i), .52+.08*i, 1+i%2)
            m.cut(406197, .57/(1+i), t, .302, .86, .66, (44, 315), release=.43)
        m.cut('vehicles/jeep-skid-gravel', .46, .623, .174, 1.14, .74, (148, 4720), .11, .47)


@cue('wall-crack-steel', 2, 1.24, -20)
@cue('wall-break-steel', 2, 1.91, -19)
@cue('wall-collapse-steel', 2, 3.03, -18)
def plate(m):
    drop = m.name == 'wall-collapse-steel'
    broken = m.name != 'wall-crack-steel'
    m.outdoor(.38 if drop else .28, 1.91 if drop else 1.18, [.093, .064][m.i])
    if drop:
        m.cut([799184, 614062][m.i], .93, 0, 0, 1.33, [.44, .53][m.i], (45, 4310), release=.53)
        seat(m, .014, 1.06, [4, 1][m.i], .64)
        m.cut(CREAK, .89, 0, .16, 1.47, .44, (60, 1700), .039, .61)
        m.cut(492177, .52, .128, 10.161, 1.19, .73, release=.51)
    elif broken:
        m.cut([182263, 562198][m.i], .89, 0, [7.28, .009][m.i], .63, .78)
        m.cut(547979, .84, .006, [15.46, 1.761][m.i], 1.18, [.69, .48][m.i],
              (78, 5700), release=.49)
        seat(m, .004, .96, [2, 0][m.i], .76)
        m.cut(CREAK, .54, .071, [.35, .065][m.i], 1.12, .59, (98, 2100), .096, .44)
    else:
        m.cut([562198, 812592][m.i], .94, 0, .009, .8, [.63, .49][m.i], (76, 8600))
        seat(m, .004, .92, [0, 2][m.i], .76)
        m.cut(547979, .77, .006, [1.761, 13.431][m.i], 1.18, [.52, .64][m.i],
              (78, 3400), release=.49)
        m.cut(CREAK, .44, .041, [.43, .06][m.i], .98, [.54, .69][m.i], (98, 2500), .096, .44)
        if m.i:
            pawl(m, .109, .51, 2, .53)
            m.cut(210102, .23, .257, 9.91, .79, .59)
        else:
            m.cut(182263, .64, .236, 10.557, .58, .54)
    shell_ring(m, 0, .41, [114, 152][m.i], 1.16)
    if not broken:
        return
    hit = [.371, .59][m.i] if drop else [.291, .179][m.i]
    m.cut([614062, 492177][m.i], .93, hit, [0, 6.42][m.i], 1.34,
          [.64, .56][m.i], (40, 4400), release=.49)
    m.cut(SCRAP, .76, hit+.057, 0, 1.36, [.59, .48][m.i], (136, 7400), release=.38)
    seat(m, hit+.005, .87, [1, 4][m.i], .63)
    if m.i:
        slab(m, hit+.282, .62, .68, 2)
    else:
        m.cut(680841, .49, hit+.277, .473, 1.25, .48, release=.54)
    if drop:
        # The lower edge catches, tips, then lands. Loose bolts carry on bouncing.
        last = [1.083, 1.362][m.i]
        m.cut(GEAR, .51, hit+.045, .05, last-hit, .61, (87, 2200), .068, .18)
        seat(m, last, 1.31, [0, 2][m.i], .57)
        m.cut(177556, .83, last, 7.486, 1.62, .9, (37, 510), release=.87)
        m.cut([492177, 799184][m.i], .83, last, [3.635, 0][m.i], 1.61, .49,
              (62, 3470), release=.67)
        slab(m, last+.036, .74, .56, m.i+1)
        fragments(m, last+.14, .38, 1.07, 8, 'metal', .67)


@cue('wall-mend-steel', 2, 1.25, -23)
@cue('wall-mend-stone', 2, 1.11, -23)
def mend(m):
    m.outdoor(.2, .88, .056)
    if m.name.endswith('steel'):
        seat(m, 0, 1, [1, 0][m.i], .82)
        m.cut([492177, 547979][m.i], .66, .006, [4.52, 3.76][m.i], .95, .7, (97, 4120))
        if m.i:
            ratchet(m, .044, .67, [.09, .106, .09, .056], .86)
            m.cut(BREECH+'2', .99, .421, 0, .79, 1.11)
        else:
            wheels(m, .039, .58, .38, .77)
            for t in [.368, .607]:
                m.cut(182263, .81, t, 4.443, .42, .61)
                seat(m, t, .69, 5, 1.16)
        shell_ring(m, 0, .38, [149, 178][m.i], 1.18)
    else:
        m.cut(STONE+str(2-m.i), .84, 0, 0, .37, [.9, .71][m.i], (117, 7310), release=.19)
        m.cut(386798, 1, .003, 0, .56, .64, (42, 970))
        m.cut(406197, .54, .002, .299, .61, .84, (51, 660))
        skid(m, .107, .61, [.32, .518][m.i], 1.21)
        for t in [[.267, .441], [.492]][m.i]:
            m.cut(ROCK+str(2+m.i), .83, t, 0, .23, .79)
            m.cut(386798, .65, t, 0, .31, .87, (62, 870))
        m.cut(STONE+str(1+m.i), .42, .469, .13, .59, 1.12, (680, 7700), release=.17)


@cue('crush-stone', 2, 1.22, -20)
def crush_stone(m):
    m.outdoor(.25, 1.04)
    m.cut(489924, .8, .001, .459, .33, .77)
    slab(m, 0, 1, [.71, .58][m.i], m.i+1)
    if m.i:
        seat(m, .123, .66, 2, .84)
        m.cut('vehicles/jeep-skid-gravel', .68, .148, .169, .99, .97, release=.41)
    else:
        m.cut(DIRT+'2', .78, .049, 0, .48, .71)
        fragments(m, .144, .47, .848, 9, 'stone', .86)


@cue('crush-hedge', 2, .58, -24)
@cue('crush-wood', 2, .71, -22)
def crush(m):
    if m.name == 'crush-hedge':
        m.cut(WOOD+'1', .86, 0, .02, .32, 1.47, (780, 11400))
        fragments(m, .011, .43, .37, 7, 'wood', 1.63)
        for _ in range(21):
            m.puff(m.rand(0, .38), .26, .15, m.rand(900, 2600), 12000, .023, 2.1)
    else:
        m.cut(WOOD+str(m.i+1), .94, 0, 0, .66, .92)
        m.cut(WOOD+'1', .65, .072, 0, .45, 1.07, (470, 8600))
        m.cut(WOOD+'2', .43, .211, .09, .43, .96, (450, 7100))
        fragments(m, .032, .29, .36, 5, 'wood', 1.18)
        m.kick(.031, .41, 86, .51)


def fall(m, at, level, dur, steel=False):
    m.cut(406197, .78*level, at, .288, 1.38, .52, (28, 1620), release=.62)
    m.kick(at+.007, .76*level, m.rand(43, 61), 1.61)
    m.cut(475780, level, at, m.rand(1.95, 2.64), dur, .93, (32, 870), .092, dur*.66)
    m.cut(567945, .62*level, at+.14, 1.8, dur*.81, .61, (68, 2510), .033, dur*.49)
    for i, t in enumerate([0, .247, .59, .93]):
        key = SCRAP if steel else STONE+str((i+m.i)%2+1)
        r = m.rand(.41, .84)
        if steel:
            m.cut(key, (.95-i*.15)*level, at+t, 0, 1.14, r)
        else:
            m.cut(key, (.82-i*.14)*level, at+t, 0, .87, r+.28, (182, 7200))
            m.cut('explosions/bullet-dirt-'+str(1+i%3), .43*level, at+t+.04, 0, .73, r+.06)
            m.puff(at+t+.012, .54*level, .64, 81, 1460, .02)
    if steel:
        m.cut(CREAK, .49*level, at+.125, 0, dur*.74, .8)
        m.cut(614062, .61*level, at+.38, 0, 1.11, .52, release=.46)
        m.modes(at+.046, .54*level, 171, 1.86, 'plate', -.19)
    fragments(m, at+.076, .46*level, dur*.85, 23, 'metal' if steel else 'stone', .79)
    m.puff(at+.41, .35*level, dur*.79, 550, 5100, .32, 3.3)


@cue('wall-collapse-stone', 2, 2.42, -18)
@cue('building-collapse', 2, 3.61, -17)
@cue('war-cut', 2, 1.89, -20)
@cue('war-collapse', 2, 3.48, -18)
@cue('war-topple', 1, 4.82, -17)
@cue('outpost-collapse', 1, 4.92, -16)
def collapse(m):
    m.room = (.24, 1.15)
    m.tail = .36
    if m.name == 'war-topple':
        m.cut(CREAK, .77, 0, 0, 2.22, (.81, .28), (68, 2400), .04, .36)
        m.modes(0, .41, 191, 1.73, 'plate', -.63)
        m.cut(WOOD+'2', .44, .019, 0, 1.22, .49)
        fragments(m, .14, .32, 1.19, 9, 'wood', .67)
        fall(m, 1.1, .77, 3.54)
        m.kick(2.05, 1.22, 51, 2.31)
        m.cut(151076, 1, 2.052, 0, 1.25, .48)
    elif m.name == 'outpost-collapse':
        fall(m, 0, 1, 4.76, True)
        m.cut(516914, .98, 0, .341, 3.61, .61, release=1.86)
        m.cut(151076, 1.28, 0, 0, 1.16, .86)
        for i, t in enumerate([.35, .75, 1.2, 1.75]):
            report(m, t, .76, .64, .56, i, 6100)
            m.kick(t, .71, m.rand(58, 97), .68)
        gong(m, 1.36, .86, 131, 3.48)
        m.cut(680841, .32, 1.35, .52, 2.95, .29, (200, 3200), release=1.3)
    else:
        fall(m, 0, 1, m.dur)
        if m.name == 'building-collapse':
            m.cut(WOOD+'2', .58, .24, 0, 1.47, .51)
            m.cut(GLASS+'1', .43, .43, 0, 1.14, .63)
            fragments(m, .58, .35, 1.96, 17, 'wood', .69)
            m.kick(1.1, .86, 42, 2.36)
        if m.name == 'war-collapse':
            m.cut(840628, .77, .32, .67, 2.76, .71, (37, 1150), release=1.49)
            m.cut(STONE+'2', .51, .861, 0, 1.1, .61, (215, 6900))
        if m.name == 'war-cut':
            m.cut('explosions/bullet-wood-2', .71, .014, 0, .82, .5)


# Alarms, wave calls and defender signals.
def voices(m, at, level, chord, dur, delay=.04, bend=0):
    for i, f in enumerate(chord):
        for cents in [-9, 8]:
            m.pipe(at+i*delay+m.rand(0, .046), level / (1+.19*i), f*2**(cents/1200),
                   dur, 'choir', bend, dur*.19, dur*.39)


def brass(m, at, level, f, dur, bend=.015):
    for ratio, gain, dt in [(1, 1, 0), (1.009, .65, .021), (2.002, .33, .036)]:
        m.pipe(at+dt, level*gain, f*ratio, dur, 'reed', bend, min(.11, dur*.16), dur*.36)


@cue('siren', 1, 4.39, -21)
def siren(m):
    m.outdoor(.52, 2.26, .184)
    seat(m, 0, .66, 5)
    # A two-row siren. The motor coasts between the two sustained peaks.
    dur = 3.74
    t = time(dur)
    hz = envelope(t, (0, 174), (.33, 368), (.77, 408), (1.34, 312), (1.53, 299),
                  (1.95, 393), (2.34, 412), (2.87, 332), (3.74, 207))
    hz = lp(np.r_[np.full(4800, hz[0]), hz], 11, 2)[4800:]
    for r, amp in [(1, .84), (.75, .86), (.5, .47)]:
        p = phase(r*hz)
        port = np.tanh(2.4*(np.cos(p)-.38))
        y = hp(port, 97)*(.84+.15*np.sin(p/7)+.21*m.noise(dur, 7, 28))
        m.put(lp(y, 1730), amp, 0, .199, .92)
    m.cut(667277, .54, 0, 3.6, dur, .79, (86, 4400), .021, .84, False)
    m.cut(DRONE, .48, 0, 8, dur, .89, (78, 960), .27, .61, False)
    for t in (0, 1.53):
        m.cut(STEAM, .49, t, 1.26, 1.5, 1.08, (250, 4470), .19, .74)
        bore(m, t, .45, 99, 1.62)


@cue('klaxon', 1, 1.92, -21)
@cue('klaxon-low', 1, 2.08, -21)
def klaxon(m):
    m.outdoor(.55, 1.86, .144)
    low = m.name.endswith('low')
    f = 126 if low else 184
    for i, at in enumerate([0, .47 if low else .382]):
        d = (.45 if low else .35) + .13*i
        seat(m, at, .65, 5, .84)
        m.cut(STEAM, .58, at, 1.53+.47*i, d, .72, (95, 4700), .022, .11)
        m.cut(CREAK, .44, at, .04, d, .79, (75, 1100), .023, .16)
        m.pipe(at+.002, .67, f, d, 'reed', -.017, .024, .106)
        for ratio, gain in [(1, 1), (1.48, .74), (.5, .77)]:
            brass_note(m, at, gain, f*ratio, d+.037, 1.2)
        bore(m, at, .45, f*.5, d+.21)
    church_bell(m, .003, .42, f*2, m.dur*.87, True)


def valley(m, pitch, strength):
    """A single mallet in the foreground. All three signals share a distant valley return."""
    m.outdoor(.61, 3.7, .246)
    m.tail = .55
    church_bell(m, 0, strength, pitch, m.dur*.96)
    m.cut('atmosphere/wind-valley-gusty', .19, 0, 21, m.dur, .9, (103, 2730), .1, .81, False)
    m.cut(406197, .29, .003, .29, 1.37, .49, (60, 480), release=.57)


def section(m, at, f, dur, level=1):
    for cents, offset, gain in [(-6, 0, 1), (5, .032, .69), (1, .079, .49)]:
        brass_note(m, at+offset, level*gain, f*2**(cents/1200), dur-offset, m.rand(.45, .74))
    m.cut(STEAM, .18*level, at, 1.26, min(dur, 1.13), .61, (391, 3720), .081, .45, False)


@cue('horn', 1, 2.93, -20)
@cue('horn-heavy', 1, 4.65, -19)
def horn(m):
    m.room = (.43, 2.32)
    heavy = m.name.endswith('heavy')
    f = 73.42 if heavy else 98
    m.kick(0, .45, 54, 1.17)
    m.cut(CREAK, .38, 0, 0, 1.17, .64, release=.41)
    brass(m, 0, .74, f, 3.58 if heavy else 2.29)
    brass(m, .31, .49, 1.499*f, 2.98 if heavy else 1.64)
    m.pipe(.06, .48, 2.005*f, m.dur*.76, 'flue', 0, .53, 1.15)
    if heavy:
        voices(m, .33, .28, [110, 147, 174.61], 3.26)
        for t in (.144, 1.411, 2.707):
            gong(m, t, 1.17, 220, 2.36)
    else:
        m.pipe(.07, .58, 130.81, 1.31, 'reed', -.018, .072, .67)


@cue('all-clear', 1, 3.24, -23)
def clear(m):
    valley(m, 440, 1.09)
    church_bell(m, .594, .69, 587.33, 2.54, True)
    section(m, .041, 110, 1.72, .6)
    section(m, .42, 146.83, 1.62, .68)
    m.pipe(.28, .53, 73.42, 2.14, 'flue', 0, .41, 1.02)


@cue('line-lost', 1, 3.51, -20)
def lost(m):
    m.room = (.32, 1.83)
    m.cut(406197, .81, 0, .29, 1.39, .46)
    for at, f, dur in [(0, 196, .56), (.345, 174.61, .68), (.88, 130.81, 1.97)]:
        brass(m, at, .71, f, dur, -.045)
    gong(m, .946, .78, 98, 2.54)
    voices(m, .65, .28, [130.81, 164.81, 196], 2.12, bend=-.083)


@cue('line-retaken', 1, 3.87, -20)
def retaken(m):
    valley(m, 293.66, .91)
    section(m, .01, 146.83, .91, .88)
    section(m, .57, 196, 1.97)
    section(m, .28, 98, 2.33, .71)
    church_bell(m, .698, .61, 392, 3.02, True)
    m.pipe(.62, .6, 146.83, 2.27, 'flue', 0, .43, 1.23)


@cue('boss-arrives', 1, 5.66, -18)
def arrival(m):
    m.room = (.47, 2.78)
    m.kick(0, .93, 37, 2.42)
    gong(m, 0, 1.24, 110, 4.21)
    m.cut(567945, .73, .014, 1.77, 4.9, .51, (31, 1230), release=2.58)
    m.cut(614062, .51, .03, 0, 1.52, .48, release=.67)
    voices(m, 0, .42, [146.83, 174.61, 220, 293.66, 349.23], 4.68, delay=.11)
    for t, f in [(.09, 55), (.24, 82.4), (.69, 73.42), (1.37, 110)]:
        brass(m, t, .55, f, 4.25-t, -.046)
    m.kick(1.36, 1.02, 43, 2.14)
    m.cut(406197, 1.03, 1.35, .29, 1.55, .42)
    m.cut(680841, .32, 1.48, .55, 1.78, .29, (200, 1900), .21, .71)
    gong(m, 2.17, 1.38, 293.66, 3.38)


@cue('ending-win', 1, 7.1, -19)
def win(m):
    # Hold the common D. Let C fall away and the ninth resolve down to the octave.
    valley(m, 196, 1.16)
    section(m, .041, 98, 4.43, .73)
    section(m, .086, 130.81, 1.61, .57)
    section(m, .21, 146.83, 4.89, .78)
    section(m, .83, 220, 1.72, .76)
    section(m, 2.17, 196, 2.91, .86)
    church_bell(m, 1.37, .89, 293.66, 5.42)
    church_bell(m, 3.23, .62, 587.33, 3.76, True)
    m.pipe(1.34, .57, 49, 4.07, 'flue', 0, .69, 2.31)
    m.pipe(1.74, .44, 293.66, 3.44, 'flue', 0, .91, 1.81)


@cue('ending-loss', 1, 6.72, -20)
def loss(m):
    valley(m, 220, 1.13)
    for at, f, d in [(0, 164.81, 1.46), (1.15, 146.83, 1.24), (2.03, 110, 2.56)]:
        section(m, at, f, d, .76)
    section(m, .17, 87.31, 2.39, .71)
    section(m, 1.82, 73.42, 2.78, .91)
    church_bell(m, 2.077, 1.2, 146.83, 4.42, True)
    m.cut(CREAK, .37, 1.32, .03, 2.7, .39, (59, 1400), .51, 1.46)
    m.cut(475780, .39, .02, 2.47, 5.45, .83, (36, 200), .54, 2.99, False)
    m.pipe(.12, .59, 55, 4.95, 'flue', 0, .78, 1.35)


# The server times both drops. A passing jet and a canopy opening are separate from touchdown.
@cue('jet-approach', 1, 3.37, -19)
def approach(m):
    m.outdoor(.26, 1.86, .112)
    m.tail = .045
    m.cut('vehicles/jet-flyby-2', 1, 0, .099, 3.37, .98, (49, 8100), .021, .04, False)
    m.cut('vehicles/jet-flyby-3', .81, 0, 4.96, 3.37, .83, (58, 5100), .38, .045, False)
    m.cut(ENGINE, .51, .045, 1.02, 3.32, .91, (44, 310), 2.4, .024, False)
    m.cut('vehicles/jet-afterburner-lightoff', .92, 1.92, .23, 1.46, 1.14,
          (53, 4200), .92, .04, False)
    m.cut(JET, .41, 0, .57, 3.37, .84, (680, 3600), 2.7, .07, False)
    m.x *= np.linspace(.21, 1.31, len(m.x))


@cue('chute', 1, 2.84, -23)
def chute(m):
    m.outdoor(.17, .99)
    m.cut('vehicles/parachute-open-1', 1, 0, .206, 1.65, .71, (62, 5600), release=.51)
    m.cut('atmosphere/birds-scatter', .62, .096, .083, 2.41, .5, (126, 3300), .044, .88, False)
    m.cut('vehicles/parachute-descent', .83, 0, 1.28, 2.83, .67, (66, 4200), .12, .39, False)
    m.cut('vehicles/parachute-open-2', .71, .236, .48, .98, .62, (74, 3300), release=.42)
    m.cut(LATCH, .33, .124, .229, .48, .82, (136, 1770), release=.16)
    m.cut(TRACK, .16, .64, .19, 1.67, .78, (353, 4500), .042, .36)
    for i, t in enumerate([.098, .924, 1.472, 2.147]):
        m.cut('vehicles/parachute-open-2', .69-.087*i, t, .31+.076*i, .53, .42+i*.067,
              (72, 1770), .028, .128, False)


# The extra 650 ms of recorded motion carries through the circular overlap.
@cue('loop-servo', 1, 4.25, -23, True)
def servo_loop(m):
    dur = len(m.x)/SR
    m.outdoor(.16, .67, .043)
    m.cut(DRONE, .61, 0, 3.49, dur, .67, (63, 1380), align=False)
    m.cut(ENGINE, .46, 0, .43, dur, .73, (58, 390), align=False)
    m.cut(TRACK, .48, 0, .11, dur, .75, (129, 4770), align=False)
    # Pairs of valves work against each other, with a longer return stroke.
    for i, at in enumerate([.02, .494, 1.13, 1.46, 2.154, 2.69, 3.4, 3.9, 4.33]):
        wheels(m, at, .69, [.362, .477, .296][i%3], [.63, .51, .57][i%3], .16*i)
        m.cut(VENT, .3, at, .152, .32, .48, (204, 2800), .071, .109, False)
        pawl(m, at+.27, .33, [2, 0, 7, 3][i%4], .62)
        if i%2 == 0:
            seat(m, at+.32, .45, 5, .82)
    shell_ring(m, 0, .23, 133, dur)


@cue('loop-buzz', 1, 3.64, -23, True)
def wings(m):
    dur = len(m.x)/SR
    m.outdoor(.21, .74)
    # Ragged wing beats share a lower pulse, then drift apart.
    pulse(m, 'vehicles/parachute-descent', 0, 1.1, .08, dur, 1.1, 31, .93, (106, 3490))
    pulse(m, STEAM, 0, .76, .46, dur, .97, 32.7, .91, (484, 6180))
    pulse(m, GEAR, 0, .56, .016, dur, .694, 15.3, .83, (91, 1470))
    m.cut(667277, .41, 0, 4.33, dur, 1.23, (96, 2350), align=False)
    m.cut(125401, .17, 0, 4.1, dur, .36, (148, 900), align=False)
    for t in (0, 1.64, 3.06):
        m.cut('atmosphere/birds-scatter', .47, t, .041, 1.24, 1.08, (118, 4890), .16, .37, False)
    bore(m, 0, .32, 211, dur)


@cue('loop-turbine', 1, 4.97, -21, True)
def turbine(m):
    dur = len(m.x)/SR
    m.outdoor(.25, 1.23)
    pulse(m, ENGINE, 0, .97, .076, dur, .88, 16, .59, (38, 720))
    pulse(m, FIRE, 0, .68, 0, dur, .54, 7.81, .47, (76, 1580))
    m.cut(JET, .25, 0, .23, dur, .74, (370, 3160), align=False)
    m.cut(125401, .39, 0, 14.1, dur, .32, (84, 1460), align=False)
    bore(m, 0, .83, 82, dur)
    m.pipe(.83, .59, 123, 3.88, 'flue', 0, 1.48, 1.64)


@cue('loop-rotor', 1, 4.55, -21, True)
def rotor(m):
    dur = len(m.x)/SR
    m.outdoor(.21, .96)
    m.cut('vehicles/heli-rotor-ext', .97, 0, .24, dur, 1.02, (44, 3100), align=False)
    pulse(m, 'vehicles/heli-cockpit', 0, .87, .1, dur, .96, 12.7, .73, (52, 1270))
    pulse(m, 'atmosphere/wind-valley-bed', 0, .73, 7.2, dur, 1.61, 12.7, .94, (79, 4180))
    m.cut(TRACK, .26, 0, .1, dur, .72, (236, 2950), align=False)
    bore(m, 0, .49, 99, dur)


@cue('loop-treads', 1, 4.43, -21, True)
def tracks(m):
    dur = len(m.x)/SR
    m.outdoor(.23, .74, .051)
    pulse(m, ENGINE, 0, .99, .61, dur, .89, 11.6, .45, (39, 890))
    m.cut(TRACK, .67, 0, .08, dur, .75, (124, 4070), align=False)
    m.cut(GRIT, .73, 0, .015, dur, .76, (128, 6010), align=False)
    m.cut(GEAR, .47, 0, .04, dur, .57, (79, 1480), align=False)
    for i, t in enumerate(np.arange(.03, dur-.08, .137)):
        at = t+m.rand(0, .03)
        seat(m, at, m.rand(.27, .5), 5, m.rand(.73, 1.17))
        pawl(m, at+.018, m.rand(.13, .32), [7, 3, 0, 1, 2][i%5], m.rand(.52, 1.03))
        if i%7 == 0:
            m.cut(680841, .17, at, .49, .43, .46, (139, 2800))
            m.cut(DIRT+str(1+i%3), .42, at+.064, 0, .31, .77)


@cue('loop-flight', 1, 3.64, -21, True)
def flight(m):
    dur = len(m.x)/SR
    m.outdoor(.17, .69)
    m.cut(THRUST, .89, 0, .03, dur, .62, (42, 640), align=False)
    pulse(m, FIRE, 0, 1.02, 0, dur, .71, 29, .56, (84, 4380))
    pulse(m, ENGINE, 0, .62, .09, dur, .98, 42, .62, (57, 1100))
    m.cut(BURN+'2', .27, 0, .34, dur, .94, (145, 6530), align=False)
    m.cut('vehicles/aa-missile-launch-1', .47, 0, .53, dur, .77, (136, 3700), align=False)
    bore(m, 0, .54, 161, dur)


@cue('loop-choir', 1, 9.42, -19, True)
def choir(m):
    dur = len(m.x)/SR
    m.outdoor(.49, 2.43, .169)
    # Voices come through a common wind chest. Individual units own their footfalls.
    for i, f in enumerate([73.42, 110, 146.83, 174.61, 220, 293.66]):
        m.pipe(0, .24, f, dur, 'flue', 0, .16, .17)
        for j in range(2):
            offset = m.rand(0, 1.12) if j else 0
            before = m.x.copy()
            m.pipe(offset, .59/(1+i*.11), f*m.rand(.988, 1.012), dur-offset,
                   'choir', m.rand(-.013, .013), .21 if not j else 1.67, .21 if not j else 1.61)
            breath_cycle = np.sin(TAU*m.rand(.13, .33)*time(dur) + m.rand(0, TAU))
            m.x = before + (m.x-before)*(.74+.46*breath_cycle)
    m.cut(DRONE, .44, 0, 9.16, dur, .93, (87, 1900), align=False)
    m.cut('atmosphere/wind-ridge-whistle', .39, 0, 8, dur, .61, (100, 3100), align=False)
    for i, at in enumerate([.12, 2.88, 4.84, 7.59]):
        m.cut(STEAM, .43, at, 1.13, 2.14, .61, (86, 2720), .61, .97, False)
        m.cut(CREAK, .29, at+.22, .02, 1.6, .51, (86, 1390), .38, .91, False)
        m.pipe(at, .69, [146.83, 220, 110, 174.61][i], 2.36, 'flue', 0, .61, 1.04)
        m.cut(TRACK, .21, at+.18, .77*i, 1.32, .56, (184, 2740), .39, .74, False)


@cue('loop-pedal', 1, 6.14, -20, True)
def pedal(m):
    dur = len(m.x)/SR
    m.outdoor(.58, 2.71, .21)
    m.pipe(0, .91, 36.71, dur, 'flue', 0, .13, .16)
    m.pipe(0, .61, 73.47, dur, 'flue', 0, .14, .17)
    m.pipe(.45, .36, 110, 5.01, 'flue', 0, 1.26, 1.84)
    m.cut(DRONE, .44, 0, 11.11, dur, .59, (37, 886), align=False)
    m.cut(BELL, .41, 0, .91, dur, .269,
          (86, 1760), .14, .14, False)
    brass_note(m, .46, .39, 73.42, 5.78)
    m.cut(STEAM, .25, 1.03, 1.4, 3.82, .47, (162, 2400), .91, 1.93, False)


@cue('loop-fire', 1, 8.53, -22, True)
def fire(m):
    dur = len(m.x)/SR
    m.outdoor(.18, .86)
    m.cut('atmosphere/wreck-fire-crackle', .63, 0, 12.52, dur, .82, (84, 7540), align=False)
    m.cut(BURN+'2', .76, 0, .13, dur, .65, (48, 5160), align=False)
    m.cut(363093, .41, 0, 14.4, dur, .97, (110, 11200), align=False)
    for i, at in enumerate([.11, 1.69, 3.94, 6.97]):
        m.cut([244926, 260555][i%2], [.83, .96, 1.14, .87][i], at, .31, 2.1, .66,
              (43, 870), .66, 1.08, False)
        m.cut(WOOD+str(1+i%2), .12, at+.61, .015, .77, .51, (107, 4300), .023, .34)
    m.cut(CREAK, .16, 3.17, .04, 2.74, .38, (70, 650), .76, 1.18, False)
