"""Small offline mixing desk for the Iron Choir. Time in seconds, frequencies in Hz."""
import json
import sys
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy import signal

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'titan-sfx'))
from common import REPO, SR, decode, meta, sha, src
from dsp import bp, fade, hp, lp, make_loop, rate, trim_onset, varispeed

AUDIO = REPO / 'public/assets/audio'
TAU = np.pi * 2
SOURCES = {}


@lru_cache(None)
def recording(key):
    """Integer = Freesound HQ preview from the local Titan job. String = Conquest stem."""
    if isinstance(key, int):
        name = f'fs-{key}'
        path = src(name)
        credit = meta(name)
        expected = credit['sha256']
        origin = [credit]
    else:
        path = AUDIO / 'conquest' / (key + '.ogg')
        rows = json.loads((path.parent / 'sources.json').read_text())['files']
        row = next(item for item in rows if item['file'] == path.name)
        expected = row['output_sha256']
        origin = row['sources']
    if not origin or sha(path) != expected:
        raise ValueError(f'Unverified input: {key}')
    credits = []
    for item in origin:
        if item['license'] != 'CC0 1.0' or not item['url'].startswith('https://freesound.org/'):
            raise ValueError(f'Unexpected license or source for {key}: {item}')
        credits.append({k: item[k] for k in ('title', 'author', 'url', 'license', 'license_url')})
    SOURCES[str(key)] = dict(sha256=expected, credits=credits)
    return decode(path)


def time(dur):
    return np.arange(round(dur * SR)) / SR


def phase(hz):
    return np.cumsum(hz) * (TAU / SR)


def envelope(t, *knots):
    return np.interp(t, *zip(*knots))


def unit(x):
    # Balance a sustained layer and an impulse by their strongest 20 ms, with a crest limit.
    n = min(len(x), 960)
    power = np.mean(x[:len(x) // n * n].reshape(-1, n)**2, axis=1)
    return x / max(np.sqrt(power.max()) * 3, np.max(abs(x)) * .72, 1e-8)


class Mix:
    def __init__(self, name, seconds, seed, take, loop):
        self.name = name
        self.dur = seconds
        self.i = take
        self.loop = loop
        self.rng = np.random.default_rng(seed)
        self.x = np.zeros(round(SR * (seconds + (.65 if loop else 0))))
        self.used = set()
        self.room = (.12, .48)
        self.field = None
        self.tail = min(.12, seconds * .21)

    def rand(self, lo, hi):
        return self.rng.uniform(lo, hi)

    def pick(self, items):
        return items[self.rng.integers(len(items))]

    def noise(self, dur, lo=40, hi=12500):
        return unit(bp(self.rng.normal(size=round(SR * dur)), lo, hi))

    def put(self, x, gain, at=0, attack=.00035, release=.008):
        start = round(at * SR)
        n = min(len(x), len(self.x) - start)
        if n > 2:
            self.x[start:start+n] += gain * fade(x[:n], min(attack, n/SR/2), min(release, n/SR/2))

    def cut(self, key, gain, at=0, start=0, dur=1, speed=1, band=(42, 14500),
            attack=.00045, release=.04, align=True):
        """For hits, cue the transient itself. For beds, keep the chosen in point."""
        self.used.add(str(key))
        a = round(start * SR)
        n = round(dur * SR)
        if isinstance(speed, tuple):
            n = round(n * (max(speed) + .01))
        else:
            n = round(n * speed)
        x = recording(key)[a:a+n]
        if len(x) < 40:
            raise ValueError((key, start, dur))
        if align:
            x = trim_onset(x, .12, .0007)
        if isinstance(speed, tuple):
            x = varispeed(x, *speed, dur)
        elif speed != 1:
            x = rate(x, speed)
        self.put(unit(bp(x, *band)), gain, at, attack, release)

    def puff(self, at, level, dur, lo, hi, attack=.002, fall=5):
        t = time(dur)
        x = self.noise(dur, lo, hi) * np.exp(-fall * t / dur)
        self.put(x, level, at, attack, dur * .1)

    def kick(self, at, level, f, dur, drop=1.65):
        """A membrane loses tension. Add shell harmonics so it travels on small speakers."""
        t = time(dur)
        p = phase(f * (1 + drop*np.exp(-t / (.028 + .028*dur)) - .27*t/dur))
        y = np.sin(p) + .34*np.sin(1.98*p + .32) + .13*np.sin(3.13*p)
        y = np.tanh(1.35*y + .7*self.noise(dur, f*.63, f*4))
        self.put(y * np.exp(-5*t/dur), level, at, .0025, .04)

    def modes(self, at, level, f, dur, material='plate', bend=0):
        """Struck objects. Paired modes of an imperfect casting beat against one another."""
        modes = {
            'bell': ((.501, .68), (1, 1), (1.194, .68), (1.505, .28), (2.01, .85),
                     (2.739, .36), (3.026, .18), (3.76, .25), (4.11, .13), (5.16, .08), (6.6, .07)),
            'plate': ((1, 1), (1.537, .65), (2.35, .58), (3.87, .4), (5.41, .32),
                      (7.07, .24), (8.53, .14), (10.7, .1)),
            'pot': ((1, .95), (1.23, .42), (2.64, .77), (4.46, .26), (6.8, .14)),
        }[material]
        t = time(dur)
        y = np.zeros(len(t))
        clock = t + bend*t**2 / (2*dur)
        for ratio, amp in modes:
            if f*ratio > 15500:
                continue
            p = TAU * f * ratio * self.rand(.997, 1.003) * clock
            ring = np.sin(p + self.rand(-2, 2)) + .44*np.sin(p*self.rand(1.002, 1.009))
            y += amp * ring * np.exp(-t/dur * (3.6 + 1.26*ratio))
        self.put(unit(y), level, at, .0011, dur * .17)
        self.puff(at, level * .41, .049, f*1.6, min(16000, f*15))

    def pipe(self, at, level, f, dur, voice='flue', bend=0, swell=.16, release=.35, keyed=False):
        """Wind pressure, chiff and inharmonic reeds. Vowel resonances move with the breath."""
        t = time(dur)
        air = self.noise(dur, .8, 18)
        vibrato = np.sin(TAU*self.rand(3.6, 5.2)*t + self.rand(-3, 3))
        breath = 1 + .17*air + .046*vibrato
        vocal = voice == 'choir'
        brass = voice == 'reed'
        if keyed:
            # Short keyboard attacks get to pitch before the main vowel. A long wind-up
            # would leave the fastest notes flat for much of their audible length.
            pitch = 1 - .009*np.exp(-t/.016) + .0013*vibrato + .002*air
        else:
            pitch = 1 + bend * (t/dur)**1.4 - (.065 if brass else .023)*np.exp(-t/.09)
            pitch += (.006 if vocal else .002)*vibrato + .009*air
        p = phase(f * pitch)
        x = np.zeros_like(p)
        # Reeds open into a brighter register under pressure.
        bright = 1 - np.exp(-t/(swell+.015))
        for h in range(1, min(35 if vocal or brass else 13, int(7200 / f))):
            hz = f*h
            if vocal:
                formant = .12 + 1.5*np.exp(-((hz-480)/148)**2) + .62*np.exp(-((hz-1090)/205)**2)
                formant += .4*np.exp(-((hz-2630)/300)**2)
                strength = formant / h**.85
            elif brass:
                strength = (.6 + .5*np.exp(-((hz-630)/415)**2)) / h**.92
                strength *= (1 if h < 3 else bright * breath)
            else:
                strength = [1, .44, .48, .15, .12, .065, .045, .032, .027, .019, .01, .009][h-1]
            x += strength * np.sin(h*p*(1 + h*.000023) + self.rand(-.38, .38))
        if brass:
            x = np.tanh(1.9*x*breath)
        if vocal:
            # Independent throats, different vowel openings.
            x += .23*unit(bp(x, 650, 840)) * bright
        y = unit(x)*breath + (.16 if brass else .07)*self.noise(dur, 340, 2800)
        self.put(y, level, at, swell, release)
        self.puff(at, level*.19, min(.22, dur), max(75, f*2), max(1100, f*8), .012, 3)

    def outdoor(self, wet=.24, length=1.1, delay=.073):
        # The runtime adds distance and air absorption. The returns live in the file.
        self.room = (0, 0)
        self.field = (wet, length, delay)

    def reflections(self, direct):
        """A trench lip, two banks and a diffuse return from the far slope."""
        wet, length, delay = self.field
        t = time(length)
        ir = np.zeros_like(t)
        for dt, gain, width in ((.23, .6, .003), (.98, 1, .014), (1.81, -.72, .028),
                                (2.46, .47, .041), (3.45, .34, .077)):
            a = round(delay * dt * self.rand(.9, 1.1) * SR)
            b = min(a + round(width*SR), len(t))
            if a >= b:
                continue
            taps = self.rng.normal(size=b-a) * np.exp(-np.linspace(0, 3, b-a))
            ir[a:b] += gain * taps / np.linalg.norm(taps)
        field = self.rng.normal(size=len(t)) * np.minimum(1, t/(delay*2)) * np.exp(-5*t/length)
        ir += 1.9 * field / np.linalg.norm(field)
        echo = signal.fftconvolve(bp(direct, 68, 4000), ir)[:len(direct)]
        # Keep the wet/dry energy ratio independent of the pitch of a resonant source.
        return wet * echo * (np.linalg.norm(direct) / max(np.linalg.norm(echo), 1e-8))

    def finish(self):
        x = hp(self.x, 28, 2)
        if self.field:
            x += self.reflections(x)
        wet, length = self.room
        if wet:
            # A few discrete returns from the trench lip, then a darker diffuse field.
            t = time(length)
            ir = self.noise(length, 105, 4800) * (1-np.exp(-t/.023)) * np.exp(-6*t/length)
            ir /= np.linalg.norm(ir)
            for delay, gain in ((.013, .42), (.032, -.28), (.051, .36), (.089, .23)):
                ir[round(SR*delay*self.rand(.83, 1.14))] += gain
            x += wet * signal.fftconvolve(x, ir)[:len(x)]
        x = hp(np.tanh(unit(x) * 1.08), 26)
        if self.loop:
            return make_loop(x, self.dur, X=.48, search=.028)[0]
        return fade(x, .00022, self.tail)

