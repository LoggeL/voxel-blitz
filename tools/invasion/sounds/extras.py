"""One-shots and playable stops for the ten Invasion extras. All times in seconds."""
import numpy as np
from studio import TAU, phase, time, envelope
from scores import cue, CREAK, GLASS, SCRAP, WOOD, fragments, slab
from foundry import (BREECH, BURN, DIRT, GEAR, STEAM, TRACK, THRUST, ROCK, STEEL, VENT,
                     bore, brass_note, church_bell, pawl, pulse, ratchet, resonate, seat,
                     shell_ring, skid, wheels)


def bronze(m, at, level, f, dur):
    """Hum and prime of one casting, tierce and quint of another."""
    church_bell(m, at, level, 2*f, dur)
    church_bell(m, at+.011, .46*level, 3.004*f, dur*.76)
    m.modes(at+.003, .67*level, f, dur, 'bell')
    m.cut(799184, .56*level, at, 0, min(dur, 1.65), .45, (89, 5200), release=.39)


def pressure(m, at, level, f, dur):
    # The low register of a blast carries further than the initial crack.
    m.kick(at, .57*level, f, dur, 1.17)
    m.cut(567945, level, at, 1.82, dur, .72, (31, 310), .019, dur*.45)
    bore(m, at, .41*level, f, dur*.76)


def rail(m, at, level, speed):
    m.cut(386798, level, at, 0, .28/speed, speed, (55, 1800), release=.118)
    m.cut(492177, .55*level, at+.008, 6.43, .22/speed, speed*.93, (170, 5900))
    shell_ring(m, at, .48*level, 192*speed, .36/speed)


# Railway gun. Leave air between the muzzle, the carriage running back and the hills.
@cue('bertha-shot', 1, 4.93, -14.4)
def railway(m):
    m.outdoor(.48, 3.46, .218)
    m.cut(855608, 1.14, 0, .009, 1.96, .67, (120, 11000), release=.91)
    m.cut(127845, 1.29, .013, 0, 3.31, .76, (38, 4800), release=1.36)
    m.cut(177556, 1.37, .044, 7.52, 4.65, .87, (29, 1520), release=2)
    pressure(m, .028, 1.13, 61, 2.71)
    m.cut(BREECH+'1', .58, .273, .121, 1.42, .48, (61, 2600), release=.48)
    rail(m, .48, .55, .51)
    for at, level, r in [(.62, .68, .68), (1.3, .46, .59), (2.25, .31, .48), (3.3, .19, .41)]:
        m.cut(854478, level, at, 0, 1.57, r, (43, 760*r), .07, .96)


@cue('bertha-pass', 1, 4.4, -17)
def goods_train(m):
    # At 2.15 s the shock front crosses the listener. The two sides are timed separately.
    m.cut('vehicles/jet-flyby-2', .67, 0, 1.42, 4.4, .78, (47, 1050), .02, 1.25, False)
    m.cut(THRUST, .84, 0, .04, 4.4, .608, (80, 2950), 2.12, 2.16, False)
    m.cut(260555, 1, 2.021, .097, 1.95, (.87, .43), (56, 11400), .14, 1.49)
    m.cut(162260, .45, 2.14, .012, 1.53, .58, (53, 2000), release=1.11)
    t = time(m.dur)
    v = np.tanh((t-2.15)*6.7)
    p = phase((184-61*v)*(1+.018*np.sin(47*t)))
    shape = 1/(1+((t-2.15)*2.1)**2)
    m.put((.36*np.sin(p)+.1*np.sin(3.018*p)+.14*np.sin(5.1*p))*shape, 1, release=.36)
    m.cut('atmosphere/wind-ridge-whistle', .48, 0, 12.26, 4.4, .49, (110, 1250), .001, 1, False)
    m.x *= envelope(t, (0, .34), (1.99, .56), (2.15, 1.54), (2.32, .62), (4.4, .09))


@cue('bertha-impact', 1, 5.72, -14.1)
def he(m):
    m.outdoor(.46, 3.94, .163)
    m.cut(450837, 1.34, 0, .046, .82, .68)
    m.cut(516914, 1.23, .003, .31, 4.5, .82, (40, 8500), release=2)
    m.cut(475780, 1.25, .023, 2.21, 5.63, .81, (34, 3450), release=2.42)
    pressure(m, .008, 1.44, 49, 3.21)
    m.cut(244926, .81, .39, .13, 3.08, .74, (89, 2860), .63, 1.57)
    m.cut(840628, .58, 1.03, .64, 4.54, .62, (35, 475), .078, 2.1)
    slab(m, .19, .62, .61, 2)
    fragments(m, .56, .26, 3.88, 22, speed=.68)
    fragments(m, 1.21, .29, 3.52, 12, 'dirt', .75)


@cue('bertha-buried', 1, 4.43, -15.5)
def shovel(m):
    m.outdoor(.27, 2.48, .136)
    m.cut(DIRT+'2', .54, 0, 0, .23, .54)
    m.kick(0, .34, 103, .23)
    m.cut(177556, 1, .24, 7.52, 4.12, .68, (32, 438), .028, 1.66)
    pressure(m, .24, 1.16, 51, 2.84)
    m.cut('vehicles/jeep-skid-gravel', .66, .72, .07, 3.41, .47, (73, 2910), .6, 1.4)
    for at, r in [(.51, .42), (1.14, .51), (1.62, .74), (2.59, .87)]:
        slab(m, at, .55/(at+.55), r, 1 if r < .6 else 2)
    fragments(m, 1.19, .16, 2.87, 28, 'dirt', .67)


@cue('bertha-bell', 1, 6.5, -16.8)
def choirmaster(m):
    m.outdoor(.39, 3, .156)
    m.cut(547979, .84, 0, 1.76, 2.98, .37, (45, 4250), release=1.35)
    pressure(m, 0, .92, 56, 2.46)
    bronze(m, .018, 1.15, 65.4, 6.44)
    church_bell(m, .04, .52, 263.18, 5.7)
    for i, f in enumerate([98, 130.81, 155.56]):
        m.pipe(.68+i*.09, .29-i*.036, f, 4.89, 'choir', -.038, 1.15, 2.7)


@cue('bertha-clods', 1, 2.6, -23.4)
def clods(m):
    m.cut(DIRT+'1', .63, dur=.37, speed=.84)
    skid(m, .016, .39, 2.39, .52)
    fragments(m, .08, .58, 2.37, 22, 'dirt', .93)
    fragments(m, .27, .39, 2.19, 13, speed=.85)
    for at, r in [(.21, .87), (.66, .62), (1.93, .73)]:
        m.cut(386798, .53, at, 0, .32, r, (55, 590))
    m.tail = .054


@cue('bertha-ready', 1, 3.04, -19)
def ready(m):
    m.outdoor(.32, 1.33, .106)
    seat(m, 0, 1, 1, .58)
    rail(m, .226, .64, .69)
    for at, f, dur in [(.3, 116.54, .94), (1.16, 87.31, 1.83)]:
        m.cut(STEAM, .26, at-.04, 1.35, dur, .78, (225, 2940), .08, dur*.46)
        brass_note(m, at, .88, f, dur, 1)
        m.pipe(at+.034, .48, f*2.013, dur*.89, 'flue', swell=.11)


@cue('bertha-lay', 1, 3.34, -22)
def lay(m):
    pawl(m, 0, .73, 2, .54)
    wheels(m, 0, .79, 3.05, .61)
    ratchet(m, .02, .38, [.17]*17, .57)
    rail(m, 3, .89, .78)
    m.tail = .065


@cue('bertha-move', 1, 3, -21)
@cue('calls-train', 1, 5.1, -18.3)
def locomotive(m):
    fast = m.name == 'calls-train'
    m.outdoor(.29, 1.21, .104)
    m.cut(TRACK, .79, 0, .08, m.dur, .75 if fast else .6, (47, 2680), .012, .4, False)
    pulse(m, STEAM, 0, .85, .45, m.dur, .91, 4.23 if fast else 3.23, .93, (96, 3190))
    m.cut('vehicles/jeep-engine-drive', .72, 0, .32, m.dur, .65, (35, 660), .018, .34, False)
    for i, at in enumerate(np.arange(0, m.dur-.23, .474 if fast else .62)):
        for j, lag in enumerate([0, .086, .235, .32]):
            rail(m, at+lag, [.8, .57, .64, .36][j], m.rand(.69, .86) if fast else m.rand(.48, .58))
        if i % 2:
            m.cut(TRACK, .36, at, .32+i*.22, .39, .85)
    if fast:
        m.x *= envelope(time(m.dur), (0, .18), (.86, .86), (2.3, 1), (3.64, .81), (5.1, .14))
    else:
        seat(m, 2.73, .85, 2, .66)


@cue('calls-bell-fall', 1, 4, -18.4)
@cue('airship-fall', 1, 2.5, -20.5)
def descending(m):
    s = m.dur
    big = s == 4
    m.cut('atmosphere/wind-ridge-whistle', .47, 0, 11.6, s, (.98, .51), (106, 2910), .008, .053, False)
    m.cut(THRUST, .86, 0, .04, s, 2.7/s, (87, 5100), s*.88, .024, False)
    m.cut(STEAM, .45, 0, .76, s, .88, (390, 7200), s*.76, .012, False)
    church_bell(m, 0, .54, 174 if big else 293.6, s)
    t = time(s)
    f = (1150 if big else 1480) * (.21 if big else .292)**(t/s)
    p = phase(f*(1+.018*np.sin(45*t)))
    m.put((np.sin(p)+.46*np.sin(.501*p))*(t/s)**.8, .37, release=.045)
    bore(m, 0, .41, 58 if big else 110, s)
    m.x *= envelope(t, (0, .21), (.63*s, .61), (.98*s, 1))
    m.tail = .026


@cue('calls-toll', 1, 5.2, -17.8)
def drop(m):
    m.outdoor(.33, 2.26, .12)
    slab(m, 0, .87, .43, 2)
    pressure(m, .005, 1, 67, 1.84)
    bronze(m, .038, 1, 87.31, m.dur-.05)
    fragments(m, .11, .33, .77, 7, speed=.68)


@cue('calls-ring', 1, 3.42, -20)
def ring(m):
    m.cut(812592, .56, dur=.37, speed=.73)
    bronze(m, 0, 1, 131, 3.38)


@cue('calls-crack', 1, 1.16, -21)
def crack(m):
    m.cut(547979, .84, 0, 13.41, 1.16, .73)
    m.cut(SCRAP, .71, .011, .008, .81, .59)
    for i in range(7):
        m.cut(164572, .45/(1+i*.36), i*.057, .023, .35, .63+i*.017)
    shell_ring(m, 0, .54, 393, 1.15)


@cue('calls-bell-burst', 1, 1.95, -16.9)
def splinters(m):
    m.cut(562198, 1, 0, .016, 1.83, .67)
    bronze(m, 0, .74, 98, 1.17)
    m.cut(547979, .84, .107, 1.77, 1.25, .79)
    m.cut(680841, .71, .16, .49, 1.53, .65)
    fragments(m, .07, .64, 1.48, 16, 'metal', .67)
    fragments(m, .19, .45, .97, 9, 'ceramic', 1.07)


@cue('calls-horn', 1, 2.32, -19)
def freight(m):
    m.outdoor(.35, 1.67, .108)
    m.cut(VENT, .42, 0, .05, .26, .81)
    for at, dur in [(0, .59), (.78, 1.4)]:
        m.cut(STEAM, .43, at, 1.42, dur, .83, (205, 4510), .018, .15)
        for i, f in enumerate([185, 220, 277.2, 329.6, 415.3]):
            brass_note(m, at+i*.008, .81-i*.115, f, dur-i*.021, 1.3)
            bore(m, at, .24, f, dur)


@cue('calls-rails', 1, 1.91, -21)
def rails(m):
    at = 0
    for i in range(15):
        rail(m, at, .76, .89+.031*i)
        at += .182-.0094*i


@cue('calls-slap', 2, .54, -20.6)
@cue('calls-bonk', 1, .97, -19.3)
def helmet(m):
    m.cut(WOOD+str(m.i+1), .69, dur=.41, speed=.68)
    seat(m, .005, .86, 5 if m.i else 2, .86)
    m.kick(0, .53, 89, .32)
    if m.name == 'calls-bonk':
        m.cut(164572, .85, .039, .026, .66, 1.22)
        m.modes(.041, .54, 691, .67, 'pot', -.023)
        m.cut(260555, .38, .099, .12, .68, (1.1, 1.86), (405, 4300), .09, .27)
        m.cut(210102, .55, .62, 2.31, .33, .85)
    else:
        m.cut(STEEL+str(1+m.i), .61, .016, 0, .49, .85)
        shell_ring(m, 0, .57, [315, 283][m.i], .52)


@cue('calls-derail', 1, 2.39, -16.7)
def wreck(m):
    m.outdoor(.26, .95, .06)
    m.cut(CREAK, .84, 0, .045, 1.61, (1.52, .94), (380, 7400), release=.53)
    m.cut(547979, .74, .005, 13.42, 2.13, .52, (96, 3300), release=.74)
    resonate(m, 0, .92, .37, [(1274, .69, .16), (1883, .46, .22), (831, .95, .3)])
    for i, t in enumerate([0, .26, .54, .77, 1.05, 1.31]):
        seat(m, t, .85, [3, 0, 5, 2, 1, 4][i], m.rand(.49, .73))
        m.cut(SCRAP if i % 2 else WOOD+'2', .71, t+.032, 0, .8, m.rand(.49, .87))
        m.kick(t, .37, m.rand(60, 98), .56)
    skid(m, .15, .81, 2.19, .69)
    fragments(m, .46, .43, 1.72, 14, 'metal', .86)


def bladder(m, dur, hz):
    """Two rubbing lips. Pressure changes in jumps as the opening folds over."""
    m.cut(STEAM, .8, 0, 1.51, dur, (.95, .66), (310, 7000), .003, dur*.38)
    m.cut('vehicles/parachute-open-1', .65, .006, .19, min(1.37, dur), .84)
    t = time(dur)
    u = t/dur
    valve = np.sin(TAU*(5.6*t+4.9*t*t/dur))+.58*m.noise(dur, 2, 19)
    p = phase(hz*(1-.79*u**.86)*(1+.093*valve+.042*m.noise(dur, 8, 55)))
    voice = np.tanh(1.67*np.sin(p)+.49*np.sin(p*2.013))
    m.put(voice*(.44+.18*valve)*np.minimum(1, (1-u)*3), .61, .015, .034, .13)
    for at in [.27, .61, .81]:
        m.cut(VENT, .24, at*dur, .03, .14, 1.36, (124, 2690))


@cue('calls-squeal', 2, 2.35, -22.7)
def decoys(m):
    bladder(m, 2.33, [760, 380][m.i])


@cue('calls-pump', 1, 1.18, -21)
def dress(m):
    m.cut('vehicles/parachute-open-2', .96, 0, .18, 1.13, .84)
    for i in range(11):
        m.cut(STEAM, .63, i*.076, m.rand(.65, 2.41), .22, m.rand(.69, 1.09),
              (230, 3800), .006, .155, False)
        m.kick(i*.076, .38, m.rand(127, 205), .21)


@cue('calls-hive', 1, 1.21, -19.6)
@cue('calls-buzz', 2, 1.16, -24)
def wasps(m):
    launch = m.name == 'calls-hive'
    start = .12 if launch else 0
    if launch:
        seat(m, 0, 1, 2, 1.28)
        pawl(m, .068, .91, 4)
    m.cut('atmosphere/birds-scatter', .53, start, .04, 1.07, 1.33, (450, 5650))
    if m.i:
        pulse(m, 'vehicles/door-minigun-loop', 0, .66, .05, 1.15, .81, 23, .79, (130, 2700))
    m.cut(125401, .56, start, 8.19, 1.12, (.43, 1.48) if launch else [(1.38, 1.24), (.94, 1.45)][m.i], (160, 3710))
    for i in range(6):
        dur = 1.05
        t = time(dur)
        f = m.rand(183, 286)*(1+.18*m.noise(dur, 1, 7))
        p = phase(f*(.39+.95*t) if launch else f)
        buzz = np.sin(p)+.46*np.sin(2*p)+.31*np.sin(5*p)
        m.put(buzz*(.85+.52*m.noise(dur, 1, 10)), .058, start+i*.009, .18, .34)


@cue('calls-hive-pops', 1, .79, -21.2)
def last_wasps(m):
    for i, t in enumerate([0, .049, .12, .16, .262, .37, .392, .52]):
        m.cut(404999, m.rand(.47, .83), t, [.22, 2.345, 11.84][i % 3], .25, m.rand(.87, 1.62))
        m.cut(144444, .38, t+.005, .705, .17, m.rand(.68, 1.37))
        m.kick(t, .34, m.rand(116, 267), .11)


# EVENSONG. Sample the stops, not whole bars. Each key gets its own release and wind loss.
@cue('airship-pedal', 1, 2.93, -20.5)
@cue('airship-manual', 1, 3.13, -19)
@cue('airship-solo', 1, 2.94, -19.5)
def windchest(m):
    f = {'airship-pedal': 49, 'airship-manual': 130.81, 'airship-solo': 329.63}[m.name]
    pawl(m, 0, .095, 7, .72)
    m.cut(STEAM, .26, 0, 1.49, .24, .81, (f*2, f*8+770), .007, .184, False)
    m.cut(STEAM, .094 if f < 100 else .18, 0, 1.26, m.dur, .84, (100, 1900 if f < 100 else 3800), .048, .11, False)
    resonate(m, 0, m.dur, .54, [(f, 1, .34), (2*f, .48, .27), (3*f, .32, .25)])
    m.pipe(.012, .93, f, m.dur, 'flue', swell=.042, release=.071)
    m.pipe(.029, .4 if f > 100 else .18, f*.5, m.dur, 'flue', swell=.073, release=.086)
    if f > 300:
        m.pipe(.021, .24, f*2.002, m.dur, 'reed', swell=.071, release=.11)
    m.tail = .049


@cue('airship-dying', 1, 10, -20.6)
def falling_organ(m):
    m.outdoor(.23, 1.54, .091)
    m.cut(CREAK, .69, 0, .048, 5.7, (.61, .32), (55, 1690), .013, 2.12)
    m.cut('atmosphere/wind-valley-gusty', .84, 0, 1.83, 10, .72, (49, 1940), .28, 1.8, False)
    m.cut(840628, .58, 3.21, .63, 6.78, .68, (36, 380), 2.37, 1.22)
    for i, n in enumerate([-24, -12, 0, 3, 6, 7, 12, 15, 18]):
        dur = 5.5+.51*((i*4) % 9)
        m.pipe(i*.024, .67 if i < 2 else .37, 146.8*2**(n/12), dur,
               'reed' if i in (0, 3, 5) else 'flue', -.58-.02*(i % 4), .12, dur*.38)
    for i in range(6):
        at = 3+i
        m.cut(STEAM, .53, at, 1.45, 1.36, .86-.076*i, (123, 1940-220*i), .116, .89, False)
        m.cut(547979, .43, at+.14, m.pick([1.77, 13.41]), 1.62, .41, (65, 1100), release=.85)


@cue('airship-dong', 1, 3.48, -18.3)
def gondola(m):
    m.outdoor(.29, 1.8, .095)
    slab(m, 0, .87, .66, 1)
    m.kick(0, .73, 71, .86)
    bronze(m, .018, 1.07, 110, 3.45)
    church_bell(m, .032, .37, 446.6, 1.83)


@cue('airship-inside', 1, 5.24, -20)
def inside(m):
    seat(m, 0, .96, 3, .46)
    m.kick(0, .77, 55, 1.3, .28)
    for f in [98, 99.3]:
        church_bell(m, (f-98)*.015, .62, f, 5.21)
        bore(m, 0, .72, f, 4.3)
    t = time(m.dur)
    m.x *= 1+.17*np.sin(5.2*TAU*t)
    m.put(np.sin(5115*TAU*t), .014, .5, .61, 2.56)


@cue('airship-ignite', 1, 2.24, -17.5)
def hydrogen(m):
    m.cut('vehicles/parachute-open-1', .49, 0, .18, .38, .73)
    m.cut(260555, .52, .015, .089, .4, .94, (130, 2700), .254, .034)
    m.cut('vehicles/jet-afterburner-lightoff', .97, .32, 0, 1.91, .86, release=.65)
    m.cut(244926, .97, .332, .121, 1.9, .71, release=.88)
    m.cut(363093, .52, .48, 9.54, 1.75, .85, (162, 6800), .11, .65)
    pressure(m, .32, .94, 59, 1.7)


@cue('airship-groan', 1, 2.89, -19.5)
def girders(m):
    m.cut(547979, .81, 0, 1.78, 2.83, .31, (70, 2350), release=.85)
    for t, r, f in [(0, .75, 135), (.36, .84, 197), (.91, .58, 87)]:
        m.cut(CREAK, .88, t, .071, 1.91, (r, .57*r), (62, 2400), .18, .56)
        shell_ring(m, t, .57, f, 1.83)
        pawl(m, t+.25, .53, m.pick([0, 2, 5]), .61)


@cue('airship-crash', 1, 5.99, -16.9)
def keel(m):
    m.outdoor(.34, 1.58, .12)
    for i in range(6):
        t = i*.38
        slab(m, t, .84, .83-i*.084, 1+i % 2)
        m.cut([562198, 547979, SCRAP][i % 3], .71, t+.018,
              [.021, 13.42, 0][i % 3], 1.12, m.rand(.42, .74), release=.57)
        m.kick(t, .67, 83-i*7, 1.16)
    pressure(m, 1.9, 1.1, 58, 2.46)
    fragments(m, 2, .37, 1.56, 13, 'metal', .72)
    for i, f in enumerate([220, 174.6, 146.8, 110]):
        m.pipe(2.2+i*.32, .45, .919*f, .54, 'flue', -.026, .035, .29)
    t = time(2.24)
    p = phase((415-66*t/2.24)*(1+.024*np.sin(6*TAU*t)))
    m.put(np.sin(p)+.21*np.sin(3*p), .127, 3.7, .08, .83)
    m.cut(STEAM, .18, 3.69, 1.41, 2.24, .66, (280, 1410), .05, 1.12)


# Refectory. The cookware hangs loose below the legs.
def pans(m, at, level, count, span):
    for i in range(count):
        t = at + (i/count)**.83*span
        r = m.rand(.62, 1.48)
        key, start = m.pick([(680841, .49), (164572, .024), (210102, 9.91), (812592, .004)])
        g = level * m.rand(.56, 1) * (1-.58*i/count)
        m.cut(key, g, t, start, .49/r, r)
        m.modes(t+.004, g*.47, 742*r, .58/r, 'pot', -.009)


@cue('strider-step', 3, .92, -19.8)
def pot_foot(m):
    m.outdoor(.28, 1.23, .079)
    seat(m, 0, 1, [5, 0, 3][m.i], [.56, .48, .63][m.i])
    m.cut(406197, [.51, .29, .96][m.i], .006, .31, .75, .57, (34, 360), release=.39)
    m.kick(.004, [.72, .62, .94][m.i], [65, 72, 61][m.i], .76)
    m.cut(DIRT+str(1+m.i), .68, .01, 0, .45, .59)
    m.modes(.021, .52, [156, 173, 149][m.i], .86, 'pot')
    if m.i == 0:
        pans(m, .084, .39, 3, .38)
    elif m.i == 1:
        skid(m, .044, .54, .69, .69)
        pawl(m, .21, .46, 5, .82)
    else:
        rail(m, .094, .56, .59)
        fragments(m, .137, .33, .61, 6, 'ceramic', .68)


@cue('strider-bell', 1, 2.01, -20.6)
def dinner(m):
    for i, g in enumerate([.82, .71, .91]):
        church_bell(m, .34*i, g, 392, 1.32)
        m.cut(164572, g*.59, .34*i, .023, .54, .86+.04*i)
        m.modes(.34*i, .42, 392, 1.32, 'bell')


@cue('strider-doors', 1, 2.09, -20.2)
def ovens(m):
    pawl(m, 0, .83, 4, .64)
    m.cut(CREAK, .84, .012, .04, 1.18, 1.23)
    m.cut(BURN+'2', .71, .29, 1.6, 1.8, .91, (65, 2130), .35, .91)
    m.cut(244926, .67, .36, .116, 1.42, .69, release=.68)
    seat(m, .86, .73, 4, .69)


@cue('strider-slam', 1, 1.18, -18.4)
def leaves(m):
    seat(m, 0, 1, 0, .78)
    seat(m, .068, .91, 3, .54)
    shell_ring(m, 0, .61, 131, 1.15)
    pans(m, .142, .33, 3, .19)


@cue('strider-kneel', 1, 2.88, -17.3)
def knee(m):
    m.outdoor(.32, 1.39, .094)
    m.cut(WOOD+'1', .89, 0, 0, .71, .69)
    m.cut(CREAK, .81, .02, .05, 1.38, (.85, .49), release=.13)
    m.cut(547979, .61, .22, 1.77, 1.17, .53)
    slab(m, 1.35, 1.2, .54, 2)
    seat(m, 1.37, 1.13, 3, .43)
    pressure(m, 1.35, 1.36, 61, 1.4)
    pans(m, 1.415, .68, 9, 1.03)
    fragments(m, 1.62, .39, .99, 11, 'ceramic', .81)


@cue('strider-rise', 1, 2.76, -20.6)
def pistons(m):
    seat(m, 0, .71, 4, .72)
    wheels(m, 0, .78, 2.69, .64)
    for i in range(4):
        t = .19+i*.62
        m.cut(STEAM, .69, t, 1.2+.22*i, .55, m.rand(.64, .79), (140, 4700), .021, .38)
        seat(m, t+.24, .69, [1, 5, 2, 0][i], .86)


@cue('strider-pour', 1, 2.59, -19.2)
def ash(m):
    pawl(m, 0, .53, 6, .61)
    m.cut(STEAM, .84, 0, .84, 1.58, .86, (152, 2800), 1.34, .08, False)
    m.cut(244926, .96, 1.5, .11, 1.07, .64, release=.65)
    m.cut(BURN+'1', .69, 1.51, 2, 1.04, .75, release=.62)
    skid(m, 1.51, .67, 1.05, .72)
    m.kick(1.5, .58, 84, .79)


@cue('strider-clink', 1, 1.08, -22)
def down_hatch(m):
    for t, r in [(0, 1.62), (.16, 1.21), (.27, .99), (.42, .41)]:
        m.cut(680841, .88, t, .48, .24/r, r)
        m.modes(t, .44, r*767, .29/r, 'pot')


@cue('strider-valve', 1, .47, -22.3)
def valve(m):
    pawl(m, 0, .95, 4)
    m.cut(STEAM, .86, .103, 1.55, .35, 1.09, (440, 7800), .024, .17)
    m.pipe(.061, .31, 568, .21, 'flue', .18, .04, .07)


@cue('strider-boil', 1, 5, -19.7)
def chimneys(m):
    pawl(m, 0, .62, 2, .71)
    m.cut(STEAM, .88, 0, .41, 5, .92, (98, 7240), 3.54, .077, False)
    pulse(m, 'vehicles/jeep-engine-idle', 0, .76, .12, 5, .73, 7.5, .56, (42, 440))
    for i, f in enumerate([392, 493.9, 587.3]):
        at = .7*i
        m.pipe(at, .36, f, 5-at, 'flue', .5, .51, .11)
        m.cut(STEAM, .31, at, 1.28, 5-at, .81, (f*1.41, f*4.53), .32, .068, False)
    t = .8
    while t < 4.93:
        pawl(m, t, .43, m.pick([0, 3, 5, 7]), m.rand(1.14, 1.57))
        t += max(.09, .5-t*.09)
    m.x *= envelope(time(5), (0, .4), (1.36, .52), (4.96, 1))
    m.tail = .034


@cue('strider-crockery', 1, 4.22, -16.3)
def burst(m):
    m.outdoor(.32, 1.61, .097)
    m.cut(516914, 1, 0, .312, 2.94, .94, release=1.77)
    m.cut(562198, 1.21, .013, .023, 1.97, .68)
    pressure(m, .006, .87, 67, 2.15)
    m.cut(STEAM, .71, .14, 1.49, 2.88, .78, (160, 5600), .08, 1.51)
    pans(m, .9, .8, 18, 2.86)
    fragments(m, 1.19, .62, 2.65, 23, 'ceramic')


# Contraptions. Keep the tension and release of the spring, cable and arm distinct.
@cue('contraptions-spring', 1, .81, -19.3)
def spring(m):
    pawl(m, 0, .87, 4)
    seat(m, .014, .94, 5, 1.04)
    m.cut(492177, .78, .025, 3.64, .77, 1.35)
    m.modes(.028, .52, 221, .74, 'plate', -.12)
    m.cut(205126, .33, .13, .444, .43, .76)


@cue('contraptions-jam', 1, .7, -21.2)
@cue('contraptions-creak', 1, 1.01, -22.4)
def loading(m):
    jam = m.name.endswith('jam')
    seat(m, 0, .75, 2 if jam else 4, .77)
    m.cut(CREAK, .84, 0, .36 if jam else .03, m.dur, .88 if jam else .61)
    m.cut(WOOD+'2', .67, .06, 0, m.dur-.06, .48)
    if jam:
        seat(m, .39, .87, 5)
    else:
        ratchet(m, 0, .63, [.11, .13, .11, .17, .18])


@cue('contraptions-drum', 1, 1.39, -23.8)
@cue('contraptions-choke', 1, 1.62, -18.9)
@cue('contraptions-clear', 1, 1.23, -21.5)
def drum(m):
    choke = m.name.endswith('choke')
    start = m.name.endswith('clear')
    dur = .74 if choke else m.dur
    pulse(m, 'vehicles/jeep-engine-drive', 0, .88, .61, dur, .83, 9.1, .74, (45, 1930))
    m.cut(GEAR, .84, 0, .12, dur, (.93, .57) if choke else .96, (76, 1950))
    m.cut(TRACK, .67, 0, .24, dur, 1.07, (293, 6310))
    if choke:
        m.cut(562198, 1, .39, .024, .67, .79)
        seat(m, .68, 1.2, 1, .78)
        m.cut(STEAM, .58, .77, .98, .81, .74, release=.54)
        m.cut('vehicles/jeep-engine-idle', .49, 1.02, .38, .25, .48)
    else:
        ratchet(m, 0, .41, [.001]+([.18, .16, .15, .12, .112, .11, .11, .11] if start else [.11]*11))
        if start:
            m.cut(STEAM, .71, .02, 1.49, .68, .87, release=.43)


@cue('contraptions-grind', 2, .77, -20.6)
def teeth(m):
    wheels(m, 0, .72, .71, .96)
    m.cut(SCRAP if m.i else WOOD+'2', .91, 0, .014, .71, .91)
    for i, t in enumerate([0, .111, .239, .357, .486, .59]):
        pawl(m, t, .69, (2*i+m.i) % 8, m.rand(.67, .94))
        m.cut(ROCK+str(m.pick([1, 2, 3])), .52, t+.016, 0, .14, m.rand(.72, 1.2))
    shell_ring(m, 0, .47, 217 if m.i else 173, .69)


@cue('contraptions-winch', 1, 1.5, -21.9)
def winch(m):
    pawl(m, 0, .72, 6, .89)
    wheels(m, .004, .81, 1.46, .87)
    m.cut(CREAK, .68, .11, .35, 1.28, .74, (153, 2730), .28, .07)
    ratchet(m, 0, .64, [.11]*12, .96)
    seat(m, 1.38, .79, 2, 1.47)
    m.tail = .029


@cue('contraptions-swoosh', 1, .81, -20.2)
def chain(m):
    m.cut(TRACK, .51, 0, .42, .75, .94)
    m.cut(260555, 1, .059, .105, .74, (1.05, .63), (71, 3900), .19, .38)
    m.cut(THRUST, .64, .021, .32, .78, .63, (61, 460), .25, .42)
    for i in range(4):
        m.cut(205126, .26, .12+i*.12, .44, .21, m.rand(.66, 1.07))


@cue('contraptions-ball-hit', 2, 1.22, -18)
def wrecking_ball(m):
    m.cut(386798, 1, 0, .002, .93, .73 if m.i else .94)
    seat(m, .007, .96, 3 if m.i else 0, .68)
    m.cut(547979, .77, .023, 13.42 if m.i else 1.76, 1.09, .64)
    m.kick(0, .76, 79, .79)
    shell_ring(m, 0, .68, 172, 1.21)
    fragments(m, .078, .47, .83, 7, 'metal', .67)


@cue('contraptions-treb', 1, 1.71, -18.8)
def arm(m):
    pawl(m, 0, .97, 2, .87)
    m.cut(WOOD+'1', .58, .014, 0, .58, .71)
    m.cut(260555, .81, .036, .107, .64, .66, (92, 5200), .21, .3)
    m.cut(WOOD+'2', 1.15, .44, 0, 1.06, .58)
    seat(m, .44, .92, 0, .72)
    m.kick(.44, .68, 86, .61)
    for i in range(4):
        pawl(m, .72+i*.27, .61*.69**i, 4, .61)


@cue('contraptions-land', 1, 1.1, -18.9)
def masonry(m):
    slab(m, 0, 1, .74, 1)
    fragments(m, .04, .63, .73, 11)
    skid(m, .07, .58, .94)
    m.kick(0, .83, 88, .74)


@cue('contraptions-splash', 1, .91, -20.1)
def river(m):
    m.cut('explosions/bullet-water-1', 1, dur=.85, speed=.49)
    m.cut('explosions/bullet-water-3', .73, .087, 0, .79, .68)
    m.cut('atmosphere/river-ford-rapids', .71, 0, 1.42, .89, .73, (88, 6500), .13, .45, False)
    m.kick(0, .78, 93, .41)
    for t in [.14, .21, .33]:
        m.cut(415962, .44, t, 7.34, .104, m.rand(.96, 1.53))


@cue('contraptions-topple', 1, 1.78, -19)
def crane(m):
    m.cut(562198, .81, 0, .027, .61, .93)
    m.cut(CREAK, .97, .024, .014, 1.72, (.86, .37), (61, 2900), .21, .28)
    m.cut(547979, .75, .13, 1.77, 1.51, .42)
    shell_ring(m, .036, .72, 113, 1.69)
    fragments(m, .085, .54, 1.41, 12, 'metal')


# Relics. The hand bell uses the same A as the first bell under the airship.
@cue('relics-strike', 2, .79, -19.2)
@cue('relics-strike-big', 1, 1.77, -17.9)
def clapper(m):
    big = m.name.endswith('big')
    f = 175 if big else 311
    m.cut([812592, 614062][m.i], .96, dur=.49, speed=.62 if big else 1.19)
    m.kick(0, .63, 91 if big else 127, .46)
    church_bell(m, .005, 1, f, m.dur-.01)
    m.modes(.004, .56, f, m.dur, 'bell')
    fragments(m, .047, .42, .25, 6, 'metal' if m.i else 'ceramic')
    if big:
        m.cut(547979, .63, .027, 1.77, 1.51, .65)


def key(m, at, level, f, dur):
    # Short staccato keys need a steady fundamental under the wind and valve attack.
    m.cut(STEAM, .32*level, at, 1.41, dur, .86, (254, 4170), .009, dur*.52, False)
    keyed = dur < .7
    m.pipe(at+.003, .77*level, f, dur, 'flue', swell=.019, release=dur*.59, keyed=keyed)
    if keyed:
        if not m.field:
            m.room = (.042, .31)
        m.put(np.sin(TAU*f*time(dur)), .48*level, at+.003, .014, dur*.45)
    else:
        bore(m, at, .47*level, f, dur)
    m.pipe(at+.009, .23*level, f*2.002, dur*.89, 'reed', swell=.041, release=.52*dur, keyed=keyed)


@cue('relics-note', 1, .68, -21.6)
@cue('relics-chord', 1, 2.26, -19.2)
def carillon(m):
    chord = m.name.endswith('chord')
    pawl(m, 0, .52, 4, .94)
    if chord:
        m.outdoor(.28, 1.17, .086)
        for i, ratio in enumerate([.5, 1, 1.25, 1.5, 2, 2.5]):
            key(m, .013+i*.005, .73-i*.054, 196*ratio, 1.82)
            church_bell(m, .03, .37, 392*ratio, 2.12)
    else:
        key(m, 0, .92, 196, .62)


@cue('relics-pop', 1, 1.03, -20.6)
def pellets(m):
    m.cut(450837, .79, 0, .042, .34, 1.26)
    m.kick(0, .59, 119, .34)
    church_bell(m, .008, .93, 392, 1)


@cue('relics-ping', 1, .53, -22)
def deflect(m):
    m.cut(182263, .73, 0, 4.446, .37, .82)
    m.modes(.003, .84, 940, .51)
    church_bell(m, .011, .52, 940, .51)
    m.cut(144444, .47, .046, 1.19, .23, .79)


@cue('relics-well', 1, 2.7, -19.6)
def well(m):
    m.kick(0, .82, 61, .44)
    church_bell(m, 0, .79, 147, 1.82)
    m.cut(THRUST, .93, .009, .027, 2.68, (.41, 1.54), (64, 3100), .54, .046, False)
    m.pipe(0, .69, 55, 2.7, 'reed', 2, .32, .063)
    t = .25
    while t < 2.67:
        m.cut(492177, .38, t, 3.64, .19, m.rand(.67, 1.13), (89, 3100))
        t += .29-.09*t
    m.tail = .028


@cue('relics-crush', 1, 2.07, -17.2)
def implosion(m):
    m.outdoor(.26, .95, .094)
    m.cut(562198, 1, 0, .018, 1.26, .88)
    m.cut(475780, .91, .05, 2.23, 1.86, 1.23, release=.92)
    slab(m, .051, .84, .64, 2)
    m.kick(.05, .86, 73, .94)
    bronze(m, .055, .65, 165, 1.96)
    fragments(m, .18, .43, .69, 9, 'ceramic', .86)


# Litany. The weight alternates, even in a crowd.
@cue('litany-step', 2, .36, -24.1)
def march(m):
    for i in range(4):
        t = [0, .014, .022, .067][i]
        m.cut(DIRT+str(1+(i+m.i) % 4), .76, t, 0, .24, m.rand(.71, 1.19), (62, 2950))
    skid(m, .005, .72, .29, .98)
    pawl(m, .018, .43, 4 if m.i else 6, 1.23)
    if not m.i:
        m.kick(0, .93, 108, .35)
        m.cut(386798, .92, .012, 0, .28, .71, (51, 620))


@cue('litany-deflate', 1, 1.18, -22.4)
def escaping(m):
    m.cut('vehicles/parachute-descent', .65, 0, .42, 1.17, .95, (130, 3200))
    pulse(m, STEAM, 0, .84, 1.42, 1.17, .82, 31, .76, (295, 6130))
    t = time(1.17)
    f = (245+291*t)*(1+.15*np.sin(29*t)+.07*np.sin(190*t))
    m.put(np.tanh(1.8*np.sin(phase(f)))*(.52+.3*np.sin(188*t)), .44, attack=.02, release=.14)


@cue('litany-pop', 2, .26, -21)
def rubber(m):
    m.cut(404999, .79, 0, [.224, 2.34][m.i], .22, 1.42)
    m.cut('vehicles/parachute-open-'+str(m.i+1), .64, .011, .19, .19, 1.61)
    m.kick(0, .76, 158, .185)


@cue('litany-break', 1, 1.39, -19.8)
def scatter(m):
    m.cut(STEAM, .52, 0, 1.34, .67, .93)
    brass_note(m, 0, .81, 110, .74)
    brass_note(m, .117, .67, 165, .73)
    for i in range(11):
        t = .224+i*.087
        m.cut(DIRT+str(m.pick([1, 2, 3, 4])), .51, t, 0, .24, m.rand(.67, 1.34))
        pawl(m, t+.014, .36, i % 8, .83)
    skid(m, .36, .69, .97, .68)


# Bestiary. The thief has a little whistle and a very full till.
@cue('bestiary-squeal', 1, .57, -22.1)
def panic(m):
    pawl(m, 0, .62, 0, 1.41)
    m.cut(STEAM, .83, .011, 1.52, .48, 1.35, (600, 6500), .024, .17)
    m.cut(125401, .56, .014, 7.64, .51, (1.36, .86), (157, 2410))
    for at, f, end, dur in [(0, 704, 1672, .185), (.173, 1804, 924, .367)]:
        t = time(dur)
        p = phase(np.interp(t/dur, [0, .51, 1], [f, end, end])+54*np.sin(TAU*24*t))
        m.put(np.sin(p)+.21*np.sin(p*2.01), .21, at, .025, dur*.43)
    m.cut(318964, .45, .26, 16.86, .29, 1.36)


def till(m, at, level, n):
    for i in range(n):
        pos = at+i*m.rand(.036, .045)
        key, start = m.pick([(318964, 16.873), (210102, 2.317), (210102, 9.935), (205126, .448)])
        m.cut(key, level*m.rand(.71, 1), pos, start, .24, m.rand(1.13, 1.73))


@cue('bestiary-take', 1, .29, -23.2)
def coin(m):
    till(m, 0, .81, 3)
    for i, f in enumerate([2349, 3136]):
        m.modes(.06*i, .52, f, .211, 'pot')


@cue('bestiary-burst', 1, 1.04, -19.1)
def fortune(m):
    m.cut(562198, 1, 0, .018, .65, 1.32)
    m.kick(0, .87, 107, .49)
    m.cut(125401, .27, .018, 6.46, .51, (1.52, .33))
    till(m, .09, .69, 17)
    m.cut(318964, .52, .38, 18.99, .61, .8)


@cue('bestiary-knock', 2, .48, -21.2)
def bead(m):
    m.cut(WOOD+str(1+m.i), .81, 0, 0, .41, .83 if m.i else 1.12)
    seat(m, .002, .79, 5 if m.i else 2, 1.34)
    m.kick(0, .73, 99, .37)
    shell_ring(m, 0, .65, 214, .42)


@cue('bestiary-unfold', 1, 1, -20.6)
def lid(m):
    pawl(m, 0, .97, 3)
    pawl(m, .051, .84, 6)
    m.cut(CREAK, .74, .083, .34, .42, 1.32)
    m.cut(VENT, .63, .09, .05, .73, .67)
    m.pipe(.28, .53, 121, .69, 'choir', -.16, .08, .31)
    m.cut(STEAM, .66, .32, 1.33, .61, .56, (184, 1550), .04, .27)


@cue('bestiary-chomp', 2, .27, -20.1)
def jaws(m):
    seat(m, 0, .97, 2 if m.i else 5, 1.13)
    m.cut(WOOD+str(1+m.i), .84, .008, 0, .21, 1.45)
    ratchet(m, 0, .56, [.05, .05, .05], 1.36)


@cue('bestiary-snap', 1, .9, -20.2)
def cable(m):
    m.cut(450837, .94, 0, .044, .24, 1.32)
    m.cut(182263, .84, .007, .091, .63, .71)
    m.cut(492177, .57, .025, 6.41, .66, .65)
    resonate(m, 0, .88, .85, [(147, .87, .87), (221, .63, .79), (781, .41, .44)])


# Style meter. The five ranks are addressed explicitly. Never randomise these takes.
def stamp(m, at, level):
    m.cut(386798, level, at, 0, .17, 1.35, (58, 950))
    m.cut('vehicles/parachute-open-1', .58*level, at+.004, .18, .088, 1.57, (440, 6400))
    m.kick(at, level*.63, 117, .16)


@cue('overkill-rank', 5, .68, -20.3)
def ranks(m):
    f = 196 * 2**([3, 5, 7, 10, 12][m.i]/12)
    stamp(m, 0, .87)
    for i, n in enumerate([0, 7, 12, 16, 19][:m.i+1]):
        key(m, .02+i*.022, .83-i*.084, f*2**(n/12), .36+m.i*.049)


@cue('overkill-pipe', 1, .17, -23.7)
def muzzle(m):
    pawl(m, 0, .64, 7, 1.36)
    key(m, 0, .96, 130.81, .156)


@cue('overkill-trick', 1, .39, -22)
def trick(m):
    stamp(m, 0, .74)
    key(m, .028, .49, 523.25, .143)
    key(m, .098, .54, 698.46, .275)


@cue('overkill-stops', 1, 1.21, -19.6)
@cue('overkill-tutti', 1, 1.58, -18.3)
def stops(m):
    tutti = m.name.endswith('tutti')
    if tutti:
        stamp(m, 0, 1)
        stamp(m, .2, .78)
        m.kick(.203, .81, 79, .76)
        church_bell(m, .222, .81, 784, 1.32)
    else:
        for i in range(4):
            pawl(m, .055*i, .77, [0, 3, 4, 7][i], 1.13)
        m.pipe(.24, .61, 65.4, .89, swell=.038)
    for i, f in enumerate([130.81, 196, 261.63, 329.63 if tutti else 311.13]):
        key(m, (.2 if tutti else .24)+i*.014, .77-i*.068, f, 1.27 if tutti else .91)


# Encore. Three cards, a choice, then the organ or the bus.
@cue('encore-cards', 1, 1.69, -21.1)
def deal(m):
    for i in range(3):
        at = .17*i
        m.cut('vehicles/parachute-open-2', .71, at, .19+i*.04, .108, 1.71, (490, 8330))
        pawl(m, at+.046, .74, [0, 3, 7][i], 1.31)
        m.kick(at+.048, .43, 149, .097)
    m.cut(210102, .72, .62, 2.31, .68, 1.13)
    m.modes(.62, .53, 2093, 1.04, 'bell')


@cue('encore-go', 1, 5.42, -18.7)
def again(m):
    m.outdoor(.31, 1.72, .129)
    m.cut(CREAK, .51, 0, .04, 1.18, .67)
    m.cut(STEAM, .61, .013, 1.41, 1.21, .71, (141, 2160), .62, .21, False)
    for f in [65.4, 98]:
        key(m, 1.1, .53, f, .79)
    for f in [65.4, 98, 155.6]:
        key(m, 1.75, .41, f, .54)
    seat(m, 2.3, .82, 0, .59)
    for i, f in enumerate([65.4, 130.8, 155.6, 196, 311.1]):
        key(m, 2.3+i*.012, .64-i*.046, f, 3.04)
    m.kick(2.3, .63, 48, 1.56, .41)


@cue('encore-home', 1, 4.36, -20.4)
def bus(m):
    pawl(m, 0, .53, 6, .76)
    for t, dur in [(0, .176), (.3, .37)]:
        for f in [311, 392]:
            brass_note(m, t, .74, f, dur, 1.43)
    for i in range(4):
        t = .95+i*.2
        m.cut('vehicles/jeep-engine-drive', .76, t, .42+i*.18, .181, .62, (46, 1350))
        pawl(m, t+.02, .44, 2, .71)
    m.cut('vehicles/jeep-engine-idle', .93, 1.8, .14, 2.54, (.89, .67), (43, 1170), .046, 1.09)
    m.cut(TRACK, .49, 1.89, .32, 2.43, .73, release=1.16)


@cue('encore-glass', 1, 1.41, -19.9)
def pane(m):
    m.cut(GLASS+'1', .97, 0, 0, 1.28, .77)
    m.cut(GLASS+'2', .81, .072, 0, 1.21, .92)
    m.kick(0, .58, 106, .29)
    fragments(m, .094, .42, 1.19, 18, 'ceramic', 1.39)


@cue('encore-clap', 3, .178, -25.6)
def gloves(m):
    # Three pairs of gauntlets. The crowd and the three late claps are scored in the Kit.
    m.cut('vehicles/parachute-open-'+str(1+m.i % 2), .63, 0, .19+.037*m.i,
          .093, 1.38, (640, 5530), .002, .071)
    m.cut([812592, 144444, 492177][m.i], .41, .006, [.002, .707, 3.64][m.i],
          .152, 1.41, (540, 4800), release=.129)
    m.puff(0, .7, .069, 800, 3700, fall=3)
    shell_ring(m, 0, .68, [681, 796, 954][m.i], .158)
    m.room = (.25, .31)
