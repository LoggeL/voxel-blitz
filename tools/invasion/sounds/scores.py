"""One score per cue. The decorator gives the group, take count, length and mix target (LUFS)."""
import numpy as np
from studio import SR, TAU, envelope, phase, time, unit, hp, lp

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


def discharge(m, at, level, dur):
    m.cut(415962, level, at, m.pick([2.94, 7.35, 9.41, 10.69, 11.55]), dur, m.rand(.51, .87),
          (220, 8100), release=dur*.4)
    for _ in range(round(39*dur)):
        start = at+m.rand(.002, dur*.91)
        m.puff(start, level*m.rand(.27, .73), m.rand(.006, .027), m.rand(430, 2100), 9600, .0002)


# Guns. The first pressure wave, bolt returning and resonating case have separate clocks.
def report(m, at, level, dur, speed, take, high=13000):
    key, start = [(159710, .066), (233044, .014), (710084, .826), (723532, .617)][take % 4]
    m.cut(key, level, at, start, dur, speed, (55, high), release=.38*dur)


@cue('shot-bolt', 4, .36, -18)
def bolt(m):
    report(m, 0, .88, .21, m.rand(.84, 1.08), m.i)
    m.kick(.001, .58, 103, .17)
    m.modes(.004, .38, m.rand(536, 659), .29, 'bell', -.18)
    mechanism(m, m.rand(.045, .081), .27, 1.25)
    m.puff(.012, .32, .195, 1150, 6700)


@cue('shot-shell', 3, 1.16, -16)
def shell(m):
    m.room = (.24, 1.12)
    report(m, 0, 1, .52, .66, m.i)
    m.cut(151076, .77, .014, 0, .76, .68, (40, 2600))
    m.kick(.002, .86, 55, .81)
    m.modes(.018, .34, m.rand(180, 214), .91, 'plate', -.12)
    m.pipe(.025, .48, 94, .72, 'reed', -.25, .038, .56)
    mechanism(m, .22, .24, .45)


@cue('shot-rocket', 2, .95, -19)
@cue('missile-launch', 3, 1.32, -17)
def rocket(m):
    launch = m.name == 'missile-launch'
    m.cut(450837, .84, 0, .042, .36, m.rand(.61, .97))
    m.kick(.003, .63, 67, .42)
    m.cut(244926, .93, .009, .09, .89, (m.rand(.53, .78), 1.48), release=.52)
    m.pipe(.012, .28, [154, 189, 141][m.i], .62, 'reed', .12, .036, .44)
    m.puff(0, .9, .71, 78, 880, .014, 3.3)
    m.puff(.038, .56, .8, 820, 5400, .063, 3.8)
    m.cut(348767, .27, .034, 2.71, .7, m.rand(.69, 1.22), release=.46)
    if launch:
        report(m, 0, .8, .26, .77, m.i)
        m.cut(FIRE, .98, .063, .2, 1.15, (.61, m.rand(.97, 1.65)), (70, 7100), .12, .74)
        m.cut(125401, .15, .066, 3, 1.1, (.22, .41), (125, 4300), .17, .7)


@cue('shot-arc', 3, .42, -20)
def arc(m):
    m.cut(122103, .54, 0, 0, .09, 1.24)
    discharge(m, 0, .81, .21)
    for t in (0, .052, .118):
        m.kick(t, .44, m.rand(140, 202), .12)
        m.modes(t, .43, m.rand(433, 525), .18, 'plate', -.58)
    m.puff(.07, .19, .32, 900, 5900)


@cue('shot-flame', 2, .85, -19)
def flame(m):
    m.cut(348767, .55, 0, .024, .62, .77, release=.26)
    m.cut(244926, .83, 0, .094, .82, m.rand(.66, 1.13), attack=.012, release=.33)
    m.cut(363093, .25, .024, m.pick([10.11, 15.92]), .7, .82, release=.15)
    t = time(.79)
    m.put(m.noise(.79, 45, 490)*(1+.37*np.sin(TAU*m.rand(11, 16)*t)), .61, 0, .035, .37)


@cue('shot-mortar', 2, .61, -18)
@cue('lob-launch', 3, 1.05, -18)
def mortar(m):
    m.kick(0, .94, m.rand(74, 84), .42, 2.4)
    m.cut(450837, .72, 0, .051, .19, m.rand(.39, .6), (83, 4100))
    m.cut(547979, .33, .009, 1.785, .37, .49, (86, 1820))
    m.puff(.009, .77, .32, 180, 860)
    m.pipe(.014, .25, m.rand(197, 250), .34, 'flue', -.08, .018, .29)
    report(m, 0, .57, .41, .56, m.i, 3800)
    m.cut(406197, .38, .021, .296, .52, .97, (40, 1000), release=.2)
    if m.name == 'lob-launch':
        m.cut(348767, .32, .02, .055, .71, .66, release=.5)
        m.puff(.085, .34, .81, 650, 3100, .13, 2.2)
        t = time(.81)
        w = phase(m.rand(355, 437) * (1 + t*.89 + .09*m.noise(.81, 2, 15)))
        m.put((.16+m.noise(.81, 1, 142))*np.sin(w), .31, .06, .126, .55)
        m.cut(244926, .36, .038, .12, .84, (.51, 1.58), release=.56)


@cue('shot-beam', 3, .39, -19)
def beam(m):
    m.puff(0, .68, .082, 680, 8900, .0005)
    discharge(m, 0, .46, .22)
    for f in (127, 131.5, 194):
        m.pipe(0, .54, f*m.rand(.91, 1.06), .32, 'reed', -.12, .016, .19)
    m.modes(.01, .31, m.rand(344, 394), .36, 'bell')
    m.cut(125401, .28, .004, 7, .28, (.52, .24), (330, 4700), .004, .11)
    m.kick(.003, .52, 86, .32)


@cue('shot-bell', 2, 1.47, -20)
def bell(m):
    gong(m, 0, 1, 369 if m.i else 392, 1.47)
    m.kick(0, .57, 82, .46)
    report(m, .002, .61, .28, .64, m.i)


@cue('shot-core', 2, .66, -18)
def core(m):
    m.kick(0, .77, 66, .64, 3.2)
    m.cut(151076, .78, 0, 0, .4, m.rand(.84, 1.16))
    m.modes(.007, .38, 255, .6, 'bell', -.5)
    discharge(m, .021, .47, .3)
    m.puff(.012, .6, .48, 380, 1750)


@cue('impact-cold', 4, .22, -24)
@cue('impact-hot', 3, .34, -24)
def impact(m):
    m.cut(f'explosions/bullet-stone-{1+m.i%3}', .84, speed=m.rand(.89, 1.33), dur=.18)
    m.cut(144444, .53, .002, [.714, 1.19, 1.51, 2.433][m.i], .12, 1.21)
    m.modes(0, .4, m.rand(1290, 1890), .125, 'pot')
    if m.name == 'impact-hot':
        discharge(m, .009, .4, .13)
        m.cut(348767, .39, .018, 2.74, .29, .92, (2400, 10100), release=.22)


# Blasts supplement an explosion already voiced by the game. Keep space for its crack.
@cue('boom', 3, 1.91, -18)
@cue('boom-lance', 1, 3.34, -16)
@cue('boom-bell', 2, 2.42, -18)
@cue('boom-arc', 2, .79, -19)
def blast(m):
    m.kick(0, .83, m.rand(44, 58), min(1.48, m.dur))
    if m.name == 'boom-arc':
        discharge(m, 0, .86, .34)
        m.modes(.022, .69, 234, .64, 'plate', -.7)
        m.cut(396240, .54, .077, .38, .55, .61)
        return
    m.cut(475780, .82, .011, 1.97+m.rand(0, .44), m.dur-.05, m.rand(.75, 1.1),
          (35, 550), .025, m.dur*.65, False)
    m.cut(840628, .66, .004, .62, m.dur*.92, m.rand(.61, 1), (45, 1800), release=m.dur*.6)
    if m.name == 'boom-lance':
        m.room = (.29, 1.73)
        discharge(m, 0, .88, .55)
        m.cut(JET, .98, 0, 0, 1.62, (2.6, .24), (58, 9200), .008, 1.03)
        m.pipe(.01, .79, 218, 1.83, 'reed', -.82, .024, 1.21)
        m.kick(.71, .52, 39, 2)
    elif m.name == 'boom-bell':
        gong(m, 0, .91, m.rand(241, 266), 2.39)
        fragments(m, .1, .21, 1.12, 9, 'ceramic', .83)


@cue('snap-by', 4, .26, -19)
def snap(m):
    # N-wave, delayed ground reflection and a short turbulent wake.
    m.room = (.115, .23)
    n = round(SR*m.rand(.00071, .00127))
    n_wave = lp(hp(np.r_[np.linspace(1, -1, n), np.zeros(420)], 190), 14500)
    m.put(n_wave, .95, 0, .000045, .002)
    m.put(-n_wave, .42, m.rand(.005, .012), .000045, .002)
    report(m, 0, .84, .061, 1.43, m.i)
    m.puff(.001, .92, .043, 1620, 13500, .0004)
    m.puff(.006, .68, .099, 310, 1840)
    t = time(.186)
    p = phase(m.rand(1750, 2400)/(1+18*t))
    m.put(np.sin(p)*m.noise(.186, 45, 445)*np.exp(-13*t), 1.03, .008, .003)
    m.puff(.013, .45, .174, 1800, 6600, .006, 5.5)


@cue('far-gun', 3, .78, -19)
def far(m):
    m.room = (.35, .91)
    report(m, 0, .83, .69, .75, [3, 0, 1][m.i], 1640)
    m.kick(.001, .57, m.rand(61, 79), .42)
    m.cut(567945, .32, .021, 1.85, .72, 1.15, (68, 680), release=.51)


@cue('flak-burst', 4, 1.03, -16)
def flak(m):
    m.room = (.22, .83)
    report(m, 0, .99, .28, .92, m.i)
    m.cut(f'explosions/rocket-airburst-{1+m.i%2}', .92, .007, 0, .87, m.rand(.77, 1.14),
          (55, 7500), release=.41)
    m.kick(.003, .73, m.rand(49, 64), .57)
    m.puff(.02, .74, .77, 83, 770)
    fragments(m, .05, .24, .66, 8, 'metal', 1.25)
    m.cut(30932, .17, m.rand(.07, .18), [.01, .535, .99, 1.62][m.i], .41, 1.17)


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
    m.tail = .025
    t = time(m.dur)
    u = t/m.dur
    p = phase((58+319*u**2)*(1+.03*m.noise(m.dur, 4, 18)))
    rasp = sum(np.sin(p*i)/i for i in [1, 1.031, 2.01, 3, 3.064, 5, 6, 9])
    m.put(np.tanh(rasp)*(.054+.75*u**2), .66, attack=.002)
    m.cut(125401, .56, 0, m.rand(2, 6), m.dur, (.135, .63), (160, 3900), 1.5)
    m.cut(415962, .69, .03, 9.41, m.dur, (.41, 1.16), (87, 7000), 1.36)
    m.modes(0, .28, 329, .66, 'bell')
    m.put(m.noise(m.dur, 160, 4500)*u**2.5, .82)
    if m.name == 'outpost-charge':
        for i, at in enumerate([.19, .46, .74, .96, 1.17, 1.36, 1.52]):
            m.kick(at, .68, 66, .35)
            report(m, at, .83, .24, .61, i, 4400)
        m.cut(475780, .8, 0, 2.16, m.dur, .85, (30, 190), 1.01)


@cue('rumble-up', 2, 1.48, -19)
def rumble(m):
    m.tail = .035
    m.cut(475780, 1.13, 0, m.rand(2.1, 3.4), 1.48, (.52, 1.28), (32, 490), 1.24, .014)
    m.cut(CREAK, .4, 0, .1, 1.48, .54, (68, 2100), .63, .026)
    m.puff(0, .21, .89, 49, 237)
    m.pipe(.012, .4, 57, 1.46, 'reed', .65, 1.03, .03)
    fragments(m, .26, .21, 1.15, 11, speed=.7)


@cue('bell-ticks', 1, 1.62, -22)
def ticks(m):
    m.room = (.23, .51)
    m.tail = .029
    for i, at in enumerate([0, .367, .668, .91, 1.102, 1.251, 1.366, 1.456, 1.53]):
        gong(m, at, .55+.065*i, 485 if i%2 else 439, .51)
        mechanism(m, at, .24, 1.2)


# Footfalls and body sounds
@cue('step-mite', 3, .15, -28)
def mite(m):
    m.cut(144444, .67, 0, [.71, 1.204, 2.435][m.i], .064, 1.6)
    m.modes(.002, .3, m.rand(1430, 1760), .061, 'pot')
    m.cut(205126, .53, m.rand(.035, .066), .447, .087, 1.21)


def boot(m, at, level, r):
    m.cut('explosions/bullet-dirt-'+str(1+m.i%3), .61*level, at, 0, .27, r)
    m.cut(386798, level*.63, at, 0, .23, .97*r, (63, 1800))
    m.kick(at, level*.45, 99*r, .24/r)
    mechanism(m, at+m.rand(.023, .06), level*.49, r*.76)
    m.modes(at+.013, level*.24, 480*r, .27/r, 'plate')


@cue('step-walk', 4, .31, -25)
@cue('step-gallop', 3, .37, -25)
def step(m):
    if m.name == 'step-gallop':
        boot(m, 0, .72, 1.36)
        boot(m, m.rand(.073, .119), .96, 1.13)
    else:
        boot(m, 0, 1, m.rand(.88, 1.09))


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


@cue('death', 3, .86, -21)
@cue('death-heavy', 2, 1.93, -18)
def death(m):
    if m.name == 'death':
        wreck(m, 0, 1, m.rand(.83, 1.2))
        m.kick(.014, .66, 94, .36)
        m.cut(386798, .53, .07, 0, .48, .82)
    else:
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


@cue('windup', 2, .61, -24)
def windup(m):
    mechanism(m, 0, .48, .71)
    m.cut(125401, .46, 0, 2.3, .53, (.15, m.rand(.29, .41)), (90, 3900), .19, .1)
    m.cut(725401, .77, .12, 5.49, .45, .74)
    m.cut(370344, .62, .258, 5.04, .31, .54)
    m.cut(611356, .31, .011, 10.77, .54, .45, attack=.14, release=.21)
    m.puff(.01, .38, .52, 210, 1920, .18, 1.7)
    m.modes(.419, .33, 472, .18)


@cue('blade', 2, .63, -21)
def blade(m):
    mechanism(m, 0, .32, .83)
    m.puff(.014, 1.05, .24, 220, 3610, .079, 2.1)
    m.cut(164572, .86, .096, .022, .51, m.rand(1.48, 1.83), (880, 10500), release=.32)
    m.cut(562198, .48, .1, .014, .32, 1.46)
    m.modes(.096, .44, m.rand(808, 990), .53, 'plate', -.12)


@cue('bite', 3, .23, -23)
def bite(m):
    mechanism(m, 0, .86, .99)
    m.cut(144444, .76, .03, [.711, 1.187, 1.493][m.i], .13, .87)
    m.cut(WOOD+'1', .56, .025, 0, .15, 1.33)
    m.modes(.04, .43, m.rand(630, 790), .17, 'pot')


@cue('drill', 1, 1.32, -20)
def drill(m):
    mechanism(m, 0, .47, .69)
    m.cut(611356, .8, 0, 10.77, 1.26, (.43, .84), (100, 4350), .061, .31)
    m.cut(125401, .52, 0, 4.21, 1.24, (.24, .39), attack=.15, release=.29)
    t = time(1.14)
    tooth = np.sin(phase(27+5*t + 1.7*np.sin(t*21)))**6
    m.put(unit(m.noise(1.14, 147, 6300)*tooth), .58, .086, .11, .24)
    fragments(m, .19, .39, .95, 12, 'stone')
    m.modes(.21, .44, 211, .94, 'plate', .32)


@cue('ram', 1, 2.09, -19)
def ram(m):
    m.cut(667277, .61, 0, 5.2, 2.04, (.58, 1.29), (41, 980), .46, .44)
    m.cut(CREAK, .56, 0, 0, 1.75, .77, release=.35)
    m.pipe(.03, .68, 66, 1.96, 'reed', .72, .6, .61)
    m.pipe(.073, .56, 99, 1.86, 'reed', .61, .86, .53)
    for at in np.sqrt(np.linspace(.001, 1, 17))*1.78:
        mechanism(m, at, at*.24, m.rand(.36, .51))
        m.kick(at, .28, 56, .23)
    m.cut(406197, .4, 0, .3, .61, .96)


@cue('jet', 2, 1.15, -20)
def jet(m):
    m.cut(348767, .64, 0, .03, .45, .79)
    m.kick(0, .53, 79, .53)
    m.cut('vehicles/jet-afterburner-lightoff', .87, .01, .23, 1.11, m.rand(1, 1.41), release=.49)
    m.cut(JET, .75, .02, 0, 1.05, (.54, 1.74), (140, 4700), .31, .48)
    m.pipe(.018, .26, 220, .96, 'flue', .32, .19, .51)


@cue('scrape', 3, .58, -22)
def scrape(m):
    m.cut(680841, .33, 0, [.57, .86, 1.11][m.i], .38, m.rand(.74, .98),
          (260, 4400), .009, .22)
    m.cut(725401, .8, .017, 5.42, .41, .72)
    m.cut(SCRAP, .57, 0, .025, .48, .91, (320, 4600), .017, .24)
    m.cut(CREAK, .47, 0, .04, .48, 1.39, (110, 5600), .062, .19)
    t = time(.54)
    m.put(m.noise(.54, 241, 5310)*(1+.53*np.sin(TAU*(15-8*t)*t)), .81, 0, .046, .24)
    m.puff(0, .46, .51, 780, 6100, .038, 2.2)
    fragments(m, .02, .31, .22, 4, 'ceramic', .83)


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


@cue('hatch', 2, .86, -21)
def hatch(m):
    mechanism(m, 0, .71, .7)
    m.cut(406197, .92, .105, .281, .67, m.rand(.95, 1.21))
    m.cut(348767, .63, .13, 2.67, .61, .63, (410, 7100), .03, .38)
    m.cut(725401, .53, .306, 4.1, .38, .69)
    m.modes(.11, .38, 325, .57)


@cue('part-break', 3, 1.24, -19)
def break_part(m):
    m.cut(122103, .79, 0, 0, .28, .62)
    m.cut(562198, .84, .017, .008, .62, m.rand(.76, 1.12))
    m.kick(.003, .63, 71, .53)
    m.cut(SCRAP, .56, m.rand(.21, .32), 0, .81, .78)
    m.modes(.029, .4, 401, .83, 'plate', -.29)
    fragments(m, .112, .31, .92, 9, 'ceramic')


# Construction. Keep the tool rhythm distinct from guns and incoming rounds.
@cue('foundation', 2, .62, -20)
def foundation(m):
    m.cut(386798, .94, 0, 0, .54, .71)
    m.cut(406197, .78, .008, .294, .59, m.rand(.69, .94), (34, 1780), release=.23)
    m.kick(0, .86, 71, .59)
    fragments(m, .048, .32, .31, 7, speed=.83)
    m.cut(164572, .43, .062, .013, .36, .44)


@cue('weld', 3, .56, -24)
def weld(m):
    m.room = (.13, .22)
    dur = [.48, .38, .52][m.i]
    m.cut(396240, .91, 0, [.39, 1.65, 2.003][m.i], dur, .83)
    m.cut(415962, .44, .012, [7.31, 2.91, 9.4][m.i], dur, .67, (218, 6500))
    t = time(dur)
    m.put(np.tanh(2.4*np.sin(TAU*100*t)) * m.noise(dur, 40, 660), .47, 0, .009, .034)
    for at in m.rng.uniform(.016, dur, 22):
        m.puff(at, m.rand(.22, .71), m.rand(.006, .041), 1280, 10700, .0003)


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


@cue('servo-run', 1, .57, -22)
def servo(m):
    mechanism(m, 0, .39, .87)
    m.cut(125401, .6, .009, 3.15, .41, (.18, .35), (77, 3300), .078, .07)
    m.cut(611356, .36, .011, 11.18, .41, (.87, .36), (93, 3100), .064, .091)
    m.cut(725401, .61, .075, 5.42, .39, 1.25)
    m.cut(122103, .91, .418, 0, .149, .63)
    m.kick(.421, .46, 97, .15)


@cue('gun-boot', 1, 1.32, -21)
def boot_gun(m):
    for i, t in enumerate((0, .137)):
        mechanism(m, t, .63, .82+i*.28)
        m.modes(t, .41, 370+i*185, .3)
    m.cut(125401, .5, .156, 3.2, .46, (.12, .39), attack=.133, release=.14)
    m.cut(125401, .54, .581, 4.1, .51, (.39, .11), attack=.141, release=.11)
    m.cut(611356, .39, .24, 10.83, .77, .39, (86, 3900), .21, .22)
    m.cut(755495, .79, .84, 4.73, .42, .83)
    m.kick(1.035, .5, 106, .27)
    m.modes(1.049, .32, 494, .26)


@cue('arc-zap', 2, .39, -22)
def zap(m):
    m.cut(136542, .69, 0, 0, .37, m.rand(1.12, 1.51), (120, 6900))
    discharge(m, 0, .83, .27)
    m.cut(396240, .57, .029, .4, .31, 1.23)
    m.kick(.002, .41, 128, .18)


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
@cue('wall-crack-steel', 2, .93, -20)
@cue('wall-break-steel', 2, 1.46, -19)
@cue('wall-crack-stone', 2, .78, -21)
@cue('wall-break-stone', 2, 1.35, -19)
def crack(m):
    steel = m.name.endswith('steel')
    broken = m.name.startswith('wall-break')
    if steel:
        m.cut(492177, .99, 0, [3.64, 6.43][m.i], .62, .68)
        m.cut(680841, .19, .04, .52, .51, .49, (145, 2600), release=.34)
        m.cut(562198, .69, .009, .021, .54, .58, (250, 6600), release=.31)
        m.modes(.006, .47, m.rand(243, 370), .91, 'plate', -.24)
        m.cut(CREAK, .38, .044, .24, .69, .87, release=.22)
    else:
        m.cut(STONE+str(m.i+1), 1.12, 0, 0, .64, .85)
        m.cut(WOOD+'1', .49, .007, 0, .36, .77, (280, 5800))
        m.puff(.038, .56, .59, 120, 1820)
    m.kick(.002, .62, 67 if broken else 88, .59)
    fragments(m, .023, .43, .63, 5, 'metal' if steel else 'stone')
    if broken:
        m.cut(SCRAP if steel else STONE+str(2-m.i), .84, .26, 0, .99, .56)
        m.kick(.32, .42, 63, .78)
        fragments(m, .32, .33, .87, 9, 'metal' if steel else 'dirt', .84)


@cue('wall-mend-steel', 2, .81, -23)
@cue('wall-mend-stone', 2, .69, -23)
def mend(m):
    for i, at in enumerate([0, .181, .396]):
        if m.name.endswith('steel'):
            m.cut(492177, .86, at, [3.642, 6.44, 8.03][i], .33, m.rand(.97, 1.22))
            m.cut(164572, .55, at, .02, .29, .89, (320, 6700), release=.15)
            m.modes(at, .49, 502+64*i, .4)
        else:
            m.cut(f'explosions/bullet-stone-{1+i}', .91, at, 0, .21, m.rand(.76, 1.14))
            m.cut(386798, .59, at, 0, .17, 1.12+i*.11)
        m.kick(at, .49, 96+i*9, .18)


@cue('crush-hedge', 2, .58, -24)
@cue('crush-wood', 2, .71, -22)
@cue('crush-stone', 2, .95, -20)
def crush(m):
    if m.name == 'crush-hedge':
        m.cut(WOOD+'1', .86, 0, .02, .32, 1.47, (780, 11400))
        fragments(m, .011, .43, .37, 7, 'wood', 1.63)
        for _ in range(21):
            m.puff(m.rand(0, .38), .26, .15, m.rand(900, 2600), 12000, .023, 2.1)
    elif m.name == 'crush-wood':
        m.cut(WOOD+str(m.i+1), .94, 0, 0, .66, .92)
        m.cut(WOOD+'1', .65, .072, 0, .45, 1.07, (470, 8600))
        m.cut(WOOD+'2', .43, .211, .09, .43, .96, (450, 7100))
        fragments(m, .032, .29, .36, 5, 'wood', 1.18)
        m.kick(.031, .41, 86, .51)
    else:
        m.cut(STONE+str(m.i+1), .96, 0, 0, .91, .78)
        m.kick(.002, .79, 63, .73)
        fragments(m, .056, .45, .68, 8, speed=.75)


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
@cue('wall-collapse-steel', 2, 2.61, -18)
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
        fall(m, 0, 1, m.dur, m.name.endswith('steel'))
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


# Alerts. The Choir calls in D minor. The defenders answer in G major.
def voices(m, at, level, chord, dur, delay=.04, bend=0):
    for i, f in enumerate(chord):
        for cents in [-9, 8]:
            m.pipe(at+i*delay+m.rand(0, .046), level / (1+.19*i), f*2**(cents/1200),
                   dur, 'choir', bend, dur*.19, dur*.39)


def brass(m, at, level, f, dur, bend=.015):
    for ratio, gain, dt in [(1, 1, 0), (1.009, .65, .021), (2.002, .33, .036)]:
        m.pipe(at+dt, level*gain, f*ratio, dur, 'reed', bend, min(.11, dur*.16), dur*.36)


@cue('siren', 1, 3.86, -21)
def siren(m):
    m.room = (.37, 1.21)
    # A two-row rotor at varying speed with a slower row sounding a fourth below.
    t = time(3.77)
    hz = envelope(t, (0, 163), (.46, 439), (1.26, 311), (2.19, 458), (3.01, 295), (3.77, 114))
    hz = lp(np.r_[np.full(4800, hz[0]), hz], 11, 2)[4800:]
    for r, amp in [(1, 1), (.747, .69), (1.011, .56)]:
        p = phase(r*hz*(1+.004*m.noise(3.77, 1, 8)))
        x = np.tanh(1.44*(np.sin(p) + .43*np.sin(2*p) + .26*np.sin(3*p)))
        m.put(lp(x, 1890)*(.8+.1*m.noise(3.77, 2, 9)), amp, 0, .23, .79)
    m.cut(667277, .43, 0, 4, 3.51, 1.37, release=.68)
    m.cut(122103, .53, 0, 0, .26, .63)


@cue('klaxon', 1, 1.12, -21)
@cue('klaxon-low', 1, 1.21, -21)
def klaxon(m):
    m.room = (.26, 1.01)
    f = 134 if m.name.endswith('low') else 186
    for at in (0, .359):
        m.cut(122103, .34, at, 0, .14, .67)
        m.kick(at, .34, 91, .21)
        brass(m, at, .76, f, .259, -.043)
        m.pipe(at, .55, 1.49*f, .25, 'reed', -.071, .032, .057)
        m.puff(at, .49, .274, 430, 2400)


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


@cue('all-clear', 1, 1.71, -23)
def clear(m):
    m.room = (.32, 1.19)
    for i, f in enumerate([392, 493.88, 587.33, 783.99]):
        at = i*.134
        m.modes(at, .59, f, 1.16, 'bell')
        m.pipe(at, .42, f/2, .88, 'flue', 0, .04, .64)
        m.cut(164572, .28, at, .024, .37, f/840, release=.21)


@cue('line-lost', 1, 3.51, -20)
def lost(m):
    m.room = (.32, 1.83)
    m.cut(406197, .81, 0, .29, 1.39, .46)
    for at, f, dur in [(0, 196, .56), (.345, 174.61, .68), (.88, 130.81, 1.97)]:
        brass(m, at, .71, f, dur, -.045)
    gong(m, .946, .78, 98, 2.54)
    voices(m, .65, .28, [130.81, 164.81, 196], 2.12, bend=-.083)


@cue('line-retaken', 1, 2.46, -20)
def retaken(m):
    m.room = (.32, 1.55)
    for at, f in [(0, 196), (.213, 246.94), (.405, 293.66), (.77, 392)]:
        brass(m, at, .69, f, .41 if at < .7 else 1.19)
        m.kick(at, .53, 85, .32)
        m.cut(492177, .41, at, 6.43, .23, .75)
    m.pipe(.68, .68, 196, 1.42, 'flue', 0, .07, .69)
    m.modes(.79, .64, 587.33, 1.58, 'bell')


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


@cue('ending-win', 1, 5.16, -19)
def win(m):
    m.room = (.49, 2.36)
    for i, (at, f) in enumerate([(0, 196), (.204, 293.66), (.404, 392), (.86, 493.88), (1.51, 587.33)]):
        m.kick(at, .58, 76-i*6, .61)
        m.modes(at, .62, f*1.5, 1.92, 'bell')
        brass(m, at, .45, f/2, .59 if i < 3 else 2.38)
    voices(m, .26, .36, [98, 146.83, 196, 246.94, 293.66, 392], 3.8, .14)
    for f in (98, 146.83, 196, 392, 493.88):
        m.pipe(1.47, .48, f, 3.21, 'flue', 0, .12, 1.59)
    gong(m, 1.504, .52, 196, 3.42)


@cue('ending-loss', 1, 5.71, -20)
def loss(m):
    m.room = (.46, 2.78)
    gong(m, 0, .94, 87.31, 4.28)
    m.cut(CREAK, .42, .05, .01, 3.2, (.61, .35), (62, 1650), .33, 1.2)
    m.cut(475780, .53, .13, 2.42, 4.88, .68, (32, 395), .52, 2.6)
    voices(m, 0, .42, [110, 130.81, 164.81, 196, 220], 4.43, .21, -.19)
    for i, f in enumerate([110, 146.83, 174.61]):
        m.pipe(.14*i, .63, f, 4.49, 'reed', -.24, .26, 2.07)
    gong(m, 2.3, .46, 73.42, 3.34)


# Support
@cue('jet-approach', 1, 3.03, -19)
def approach(m):
    m.tail = .105
    m.cut('vehicles/jet-flyby-2', 1, 0, .91, 3.03, 1.12, (69, 8800), .86, .17, False)
    m.cut(JET, .46, 0, .25, 3, (1.33, .76), (150, 7700), .84, .34, False)
    m.cut(FIRE, .92, .42, .1, 2.61, .99, (39, 1700), 2.04, .16)
    m.puff(0, .16, 1, 140, 1800)


@cue('chute', 1, 2.53, -23)
def chute(m):
    m.cut('vehicles/parachute-open-1', 1, 0, 0, 1.18, 1.05)
    m.cut('vehicles/parachute-descent', .52, 0, 1.5, 2.51, .91, attack=.18, release=.55)
    m.puff(0, .28, .38, 340, 2620)
    for _ in range(14):
        m.cut('vehicles/parachute-open-2', m.rand(.13, .32), m.rand(.31, 2.26),
              .21, .22, m.rand(.39, .83), (130, 2100), .024, .081, False)


# All loops have extra material for the circular crossfade. Leave the start and end open.
@cue('loop-servo', 1, 2.83, -23, True)
def servo_loop(m):
    t = np.arange(len(m.x))/SR
    dur = len(t)/SR
    m.room = (0, 0)
    m.cut(125401, .71, 0, 2.23, dur, .247, (51, 1840), align=False)
    m.cut(611356, .36, 0, 10.77, dur, .36, (71, 2600), align=False)
    m.x *= .75+.15*np.sin(TAU*2.35*t)+.18*m.noise(dur, 1, 7)
    for at in (0, .36, .93, 1.28, 1.92, 2.29, 2.71, 3.31):
        m.cut(725401, .17, at, m.pick([.28, 3.81, 5.51]), .31, .62)
        m.puff(at, .23, .38, 180, 4700, .076, 2)


@cue('loop-buzz', 1, 2.71, -23, True)
def wings(m):
    t = np.arange(len(m.x))/SR
    dur = len(t)/SR
    p = phase(104+6*np.sin(17*t) + 10*m.noise(dur, 1, 12))
    flap = .5+.5*np.cos(p/4)
    m.x += (np.sin(2*p)+.48*np.sin(3.018*p)+.28*np.sin(p*4.97))*.33*(.35+flap)
    m.x += m.noise(dur, 500, 5300)*(.23+.47*flap**3)
    m.cut(667277, .42, 0, 4.91, dur, 1.54, (88, 3500), align=False)
    m.x *= 1+.17*np.sin(10.2*t)+.32*m.noise(dur, 1, 9)


@cue('loop-turbine', 1, 3.63, -21, True)
def turbine(m):
    dur = len(m.x)/SR
    m.cut(JET, .84, 0, 0, dur, .81, (56, 4400), align=False)
    m.cut(FIRE, .48, 0, 0, dur, .58, (41, 990), align=False)
    m.cut(667277, .63, 0, 4.9, dur, .75, (47, 1270), align=False)
    m.pipe(0, .37, 92, dur, 'flue', 0, .17, .15)


@cue('loop-rotor', 1, 3.63, -21, True)
def rotor(m):
    t = np.arange(len(m.x))/SR
    dur = len(t)/SR
    m.cut('vehicles/heli-rotor-ext', .92, 0, .32, dur, .96, align=False)
    m.cut(JET, .31, 0, 0, dur, .81, align=False)
    vane = (.5+.5*np.cos(TAU*12.12*t))**3
    m.x += m.noise(dur, 60, 810)*vane
    m.x += .15*np.sin(TAU*97*t + .42*np.sin(22*t))*vane


@cue('loop-treads', 1, 3.45, -21, True)
def tracks(m):
    dur = len(m.x)/SR
    m.cut(667277, .83, 0, 4.26, dur, .92, (39, 670), align=False)
    m.cut(475780, .69, 0, 2.03, dur, 1.34, (33, 490), align=False)
    for i, t in enumerate(np.arange(.002, dur, .117)):
        at = t+m.rand(0, .014)
        m.kick(at, .38, 62, .18)
        mechanism(m, at, .38 if i%2 else .22, m.rand(.36, .59))
        m.cut(492177, .26, at+.031, m.pick([3.64, 6.43, 8.03]), .25, m.rand(.54, .85))
        if i % 4 == 2:
            m.modes(at, .18, 296, .23)


@cue('loop-flight', 1, 2.56, -21, True)
def flight(m):
    dur = len(m.x)/SR
    m.cut(FIRE, .79, 0, 0, dur, .96, (120, 6900), align=False)
    m.cut(348767, .64, 0, 2.57, dur, .76, (870, 7900), align=False)
    m.cut(125401, .29, 0, 3.47, dur, .44, (250, 3200), align=False)
    m.x *= 1+.22*m.noise(dur, 4, 31)


@cue('loop-choir', 1, 7.6, -19, True)
def choir(m):
    dur = len(m.x)/SR
    m.room = (.42, 2.21)
    # Enter the drones at different times in their breath, avoid a tutti on each wrap.
    for i, f in enumerate([73.42, 110, 146.83, 174.61, 220, 293.66]):
        m.pipe(0, .36, f, dur, 'flue', 0, .21, .23)
        for j in range(3):
            offset = m.rand(0, 1.14) if j else 0
            before = m.x.copy()
            m.pipe(offset, .59/(1+i*.11), f*m.rand(.988, 1.012), dur-offset,
                   'choir', m.rand(-.013, .013), .23 if not j else 1.67, .23 if not j else 1.61)
            breath = np.sin(TAU*m.rand(.13, .33)*time(dur) + m.rand(0, TAU))
            m.x = before + (m.x-before)*(.81+.28*breath)
    m.cut('atmosphere/wind-ridge-whistle', .24, 0, 8, dur, .61, (100, 3100), align=False)


@cue('loop-pedal', 1, 3.07, -20, True)
def pedal(m):
    dur = len(m.x)/SR
    m.pipe(0, 1, 36.71, dur, 'flue', 0, .09, .16)
    m.pipe(0, .5, 37.09, dur, 'reed', 0, .13, .16)
    m.cut(475780, .52, 0, 2.01, dur, .76, (30, 180), align=False)


@cue('loop-fire', 1, 5.19, -22, True)
def fire(m):
    dur = len(m.x)/SR
    m.room = (.05, .24)
    m.cut(363093, 1.15, 0, 13.77, dur, .93, (80, 12000), align=False)
    m.cut(363093, .68, 0, 22.67, dur, .69, (100, 8500), align=False)
    m.cut(348767, .14, 0, 1.43, dur, .71, (550, 6900), align=False)
    m.x += (.62+.23*m.noise(dur, 1, 11))*m.noise(dur, 52, 420)
    for at in m.rng.uniform(0, dur, 118):
        m.puff(at, m.rand(.08, .53), m.rand(.009, .032), 490, 11200, .00024)

