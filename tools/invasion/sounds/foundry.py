"""Recorded moving parts and sympathetic resonances shared by the Invasion scores."""
import numpy as np
from scipy import signal

from studio import SR, TAU, unit, bp, recording, rate

BELL = 'atmosphere/church-bell-toll'
STEAM = 'atmosphere/industrial-steam-release'
DRONE = 'atmosphere/industrial-drone'
VENT = 'vehicles/hatch-canopy-close'
ENGINE = 'vehicles/tank-engine-rev'
GEAR = 'vehicles/tank-turret-traverse'
TRACK = 'vehicles/jeep-suspension-rattle'
GRIT = 'vehicles/jeep-tyres-gravel'
BREECH = 'vehicles/breech-heavy-'
LATCH = 'vehicles/hatch-tank-open'
DOOR = 'vehicles/hatch-tank-close'
DIRT = 'explosions/bullet-dirt-'
ROCK = 'explosions/bullet-stone-'
STEEL = 'explosions/bullet-metal-'
BURN = 'vehicles/vehicle-burning-'
THRUST = 'vehicles/aa-missile-flight'


def church_bell(m, at, level, freq, dur, distant=False):
    """Retune the dominant 547 Hz partial of the church bell. Keep its long uneven decay."""
    r = freq / 546.7
    m.cut(BELL, level, at, .091, dur, r, (78, 1050 if distant else 3400),
          .021 if distant else .001, dur*.43)


def seat(m, at, level, part, scale=1):
    """Steel contacting the frame, from a hinged leaf to a breech block."""
    key, p, length, r = [(406197, .30, .77, .97), (BREECH+'2', .023, .51, .82),
                         (DOOR, 0, .35, .84), (614062, 0, .49, .85),
                         (LATCH, .864, .65, .87), (386798, 0, .37, .82)][part]
    m.cut(key, level, at, p, length/scale, r*scale, (41, 2140*scale), release=.15/scale)


def pawl(m, at, level, part, r=1):
    key, p, length = [(108793, .2, .22), (122103, 0, .14), (513351, 6.96, .29),
                      (755495, 1.41, .18), ('vehicles/feed-tray-clack', .34, .27),
                      (812592, .15, .31), (513351, 7.94, .33), (370344, 5.04, .13)][part]
    m.cut(key, level, at, p, length/r, r, (128, 10400), release=.055/r)


def ratchet(m, at, level, intervals, speed=.75):
    """Run a pawl over a set of teeth. Each interval ends in contact."""
    for i, dt in enumerate(intervals):
        at += dt
        r = speed * m.rand(.9, 1.1)
        m.cut(370344, level*m.rand(.68, 1), at, [7.56, 6.16, 5.06][i % 3],
              .084/r, r, (97, 4700), release=.041/r)
        m.cut(386798, .65*level, at+.008, 0, .13, r, (50, 900))


def wheels(m, at, level, dur, speed, start=.15):
    """Loaded teeth and driveshaft, with the original motor's irregular cadence."""
    m.cut(GEAR, level, at, start, dur, speed, (64, 2250), .024, .061, False)
    m.cut(ENGINE, .82*level, at, .54, dur, speed*1.52, (44, 500), .05, .09, False)


def skid(m, at, level, dur, speed=.75):
    m.cut(GRIT, level, at, m.rand(.02, 2.6), dur, speed, (75, 6400),
          min(.036, .17*dur), dur*.48, False)


def resonate(m, at, dur, level, modes):
    """Drive a bank of damped resonators with the actual hits already on the track.

    Each entry gives the mode in Hz, its amplitude and its 60 dB decay in seconds.
    A noisy source makes the pipe breathe, a struck source makes the plate ring.
    """
    i = round(at*SR)
    src = m.x[i:i+round(dur*SR)]
    y = np.zeros_like(src)
    for hz, amp, decay in modes:
        r = np.exp(-6.91/(SR*decay))
        a = [1, -2*r*np.cos(TAU*hz/SR), r*r]
        y += amp*unit(signal.lfilter([1, 0, -1], a, src))
    m.put(unit(y), level, at, .002, min(.145, dur*.41))


def bore(m, at, level, f, dur):
    resonate(m, at, dur, level, [(f, 1, dur*.81), (2.01*f, .63, dur*.6),
                                 (2.98*f, .49, dur*.65), (5.06*f, .28, dur*.29)])


def shell_ring(m, at, level, f, dur):
    resonate(m, at, dur, level, [(f, 1, dur*.81), (1.42*f, .67, dur*.9),
                                 (2.57*f, .74, dur*.55), (4.72*f, .42, dur*.43),
                                 (6.34*f, .38, dur*.6), (9.13*f, .25, dur*.33)])


def pulse(m, key, at, level, start, dur, speed, hz, depth, band, attack=.018, release=.09):
    """Air moving past a rotor or broken by a valve. Preserve the recording between strokes."""
    m.used.add(str(key))
    i = round(start*SR)
    x = rate(recording(key)[i:i+round(dur*SR*speed)], speed)
    t = np.arange(len(x))/SR
    angle = TAU*hz*t + .19*np.sin(15*t) + .09*np.sin(22*t)
    strokes = (.5+.5*np.cos(angle))**2 * (.83+.17*np.cos(angle/2))
    m.put(unit(bp(x, *band)) * (1-depth+depth*strokes), level, at, attack, release)


def brass_note(m, at, level, freq, dur, force=.67):
    """Low brass. The upper partials open later and die before the player runs out of air."""
    t = np.arange(round(dur*SR))/SR
    air = m.noise(dur, .65, 8)
    breath = 1+.17*air+.041*np.sin(TAU*m.rand(3.4, 4.7)*t)
    rise = min(.4*dur, m.rand(.13, .29)) / (force+.54)
    pressure = (1-np.exp(-t/rise)) * (1-np.exp((t-dur)/(.26*dur))) * breath
    pitch = freq*(1+.013*air-.025*np.exp(-t/.057)-.016*(t/dur)**4)
    ph = np.cumsum(pitch) * (TAU/SR)
    y = np.zeros_like(t)
    for h in range(1, min(29, int(3500/freq))):
        f = h*freq
        # The flare reinforces the middle, even in the weak final breath.
        weight = (.49+1.21*np.exp(-((f-440)/300)**2)+.32*np.exp(-((f-1030)/360)**2))
        edge = np.exp(-f/(273+1020*pressure*force))
        y += (weight*edge/h**.54)*np.cos(ph*h + m.rand(-.3, .3))
    y += .047*m.noise(dur, 390, 2830)
    m.put(unit(y*pressure), level, at, .031, min(dur*.24, .37))
