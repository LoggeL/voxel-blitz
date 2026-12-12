#!/usr/bin/env python3
"""Rebuild dry, mono game cues from the project's original and CC0 materials.

Requires numpy, scipy and ffmpeg with libopus. Every layer is computed at
48 kHz. Distances and rooms are handled by the runtime, not printed here.
"""
from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path
import subprocess

import numpy as np
from scipy.signal import butter, sosfilt, resample_poly

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'tools/audio-sources/infantry'
BANK = ROOT / 'public/assets/audio/weapons'
OUT = BANK / 'infantry'
RATE = 48000
SEED = 887641
CODEC = ['ffmpeg', '-loglevel', 'error', '-nostdin', '-threads', '1']


def decode(path):
    return np.frombuffer(subprocess.check_output(CODEC + ['-i', str(path), '-f', 'f32le',
                                                           '-ar', str(RATE), '-ac', '1', '-']), '<f4')


@lru_cache(maxsize=None)
def master(name):
    if name in ('rocket', 'lance'):
        return decode(BANK / name / 'fire.ogg')
    return decode(SRC / (name + '.ogg'))


def band(x, lo, hi):
    return sosfilt(butter(2, (lo, hi), btype='bandpass', fs=RATE, output='sos'), x)


def samples(seconds):
    return round(RATE * seconds)


class Take:
    def __init__(self, name, seconds):
        self.name = name
        self.rng = np.random.default_rng(SEED + int.from_bytes(sha256(name.encode()).digest()[:4]))
        self.mix = np.zeros(samples(seconds))

    def put(self, at, x, amplitude, decay, attack):
        dest = self.mix[samples(at):samples(at) + len(x)]
        t = np.arange(len(dest)) / RATE
        dest += amplitude * x[:len(dest)] * (-np.expm1(-t / attack)) * np.exp(-t / decay)

    def air(self, at, level, lo, hi, decay, attack=.0004):
        x = band(self.rng.normal(size=samples(decay * 7 + .02)), lo, hi)
        self.put(at, x / np.std(x), level, decay, attack)

    def mode(self, at, level, hz, decay, bend=0, attack=.0004):
        time = np.arange(samples(decay * 7)) / RATE
        phase = np.cumsum(hz + bend * np.exp(-time / min(.023, decay / 2))) / RATE
        self.put(at, np.sin(2 * np.pi * phase), level, decay, attack)

    def clip(self, at, level, name, start, end, rate, decay, lo=55, hi=13000):
        x = master(name)[samples(start):samples(end)]
        x = band(resample_poly(x, 100, round(rate * 100)), lo, hi)
        fade = min(len(x), samples(.009))
        x[-fade:] *= np.linspace(1., 0., fade)
        self.put(at, x / np.max(np.abs(x)), level, decay, .0003)

    def knock(self, at, level, pitch, ring=.5):
        self.air(at, level * .36, 710 * pitch, 9500, .003)
        self.air(at + .002, level * .19, 170 * pitch, 700 * pitch, .011)
        for hz, amplitude, decay in ((248, .29, .017), (863, .31, .013), (2758, .14, .02), (4179, .06, .016)):
            self.mode(at, amplitude * level, pitch * hz, decay * ring)

    def finish(self, peak, drive=1):
        # Soft knee on coincident impulses, then short fades outside the gesture.
        clean = band(np.tanh(self.mix * drive), 32, 15800)
        clean[-960:] *= np.linspace(1., 0., 960) ** 2
        return (clean * peak / np.max(np.abs(clean))).astype('<f4')


# Per-take duration, body band, air decay, edge intensity, source, trim,
# speed and damping. The compact reports have room to separate in a burst.
REPORTS = {
    'smg':      (.156, 162, .025, .41, 'lmg', .007, 1.21, .021),
    'rifle':    (.270, 122, .043, .35, 'lmg', .007, 1.03, .038),
    'lmg':      (.390,  86, .059, .31, 'lmg', .007,  .84, .044),
    'shotgun':  (.638,  72, .092, .19, 'shotgun', .001, .91, .095),
    'revolver': (.770, 111, .078, .22, 'revolver', .012, 1.02, .090),
    'sniper':   (.960,  80, .114, .34, 'sniper', .010, .96, .120),
    'kraber':  (1.020,  59, .119, .27, 'sniper', .010, .73, .101),
}


def report(name, variant):
    duration, body, decay, edge, source, start, rate, damp = REPORTS[name]
    take = Take(name + (f'-{variant}' if variant > 1 else ''), duration)
    skew = take.rng.uniform(.967, 1.033)
    body *= skew
    # Short abrasive contact. Two uncorrelated plosives support the recorded
    # layer, which has very little low end and strong baked-in reflections.
    take.air(0, edge, 2050, 13000, .004)
    take.air(.001, .23, 560, 3650, .008)
    take.air(.002, .32, body, 4.7 * body, decay * .58, .001)
    take.mode(.001, .52, body * .8, decay * .62, body * 1.04)
    take.air(.005, .32, body * .67, body * 1.72, decay, .003)
    take.clip(.001, .94, source + '-fire', start, duration, rate * skew, damp, 195, 9850)
    # A few isolated parts still moving after the front has gone. The
    # manually timed actions come from the rig instead of these recordings.
    if name == 'smg':
        take.air(.006, .21, 3600, 11600, .013)
        take.knock(.032, .37, 1.74)
        take.knock(.042, .29, 1.31)
    elif name == 'rifle':
        take.air(.005, .19, 1150, 8050, .024)
        take.air(.015, .18, 175, 1120, .028)
        take.knock(.043, .25, 1.06)
        take.knock(.066, .39, 1.36)
    elif name == 'lmg':
        take.air(.01, .17, 950, 5350, .028)
        take.air(.012, .26, 160, 650, .043)
        for at, level, pitch in ((.034, .27, .7), (.049, .29, 1.62), (.067, .41, .83)):
            take.knock(at, level, pitch * skew, .77)
    elif name == 'revolver':
        take.air(.009, .20, 260, 890, .066)
        take.air(.017, .14, 1100, 3200, .037)
        take.mode(.016, .116, 1534, .11)
        take.mode(.021, .068, 2750, .072)
        take.air(.045, .12, 340, 1400, .11, .047)
        take.air(.083, .11, 150, 490, .135, .068)
    elif name == 'shotgun':
        take.air(.005, .22, 380, 1560, .062)
        take.air(.021, .23, 100, 520, .070)
        take.air(.041, .12, 60, 260, .112, .018)
        take.mode(.023, .16, 92, .076, 15)
    else:
        take.air(.005, .28, 430, 2700, .044)
        take.air(.02, .25, 160, 760, .069)
        take.air(.072, .14, 65, 295, .16, .048)
        take.air(.081, .107, 470, 2400, .13, .02)
        if name == 'kraber':
            take.clip(.033, .52, 'shotgun-fire', .002, .42, .69, .08, 100, 2630)
            take.air(.012, .21, 80, 320, .09)
            take.mode(.005, .4, 56, .075, 24)
    # The low residual vibration has a softer attack and lasts past the
    # pressure burst. Leave space between consecutive automatic shots.
    if name == 'smg':
        take.air(.017, .14, 1440, 7150, .029, .008)
        take.mode(.035, .064, 1640, .015)
    elif name == 'rifle':
        take.air(.014, .14, 810, 3450, .041, .013)
        take.air(.056, .093, 240, 1240, .057, .017)
        take.mode(.045, .05, 1410, .023)
    elif name == 'lmg':
        take.air(.026, .135, 1410, 5250, .042, .015)
        take.air(.036, .153, 170, 1140, .056, .018)
        take.mode(.054, .069, 784, .032)
        take.mode(.072, .048, 2047, .026)
        take.air(.004, .14, 3280, 6950, .021, .002)
    elif name == 'shotgun':
        take.clip(.037, .46, 'shotgun-fire', .03, .57, .77, .163, 99, 1740)
        take.air(.065, .157, 85, 390, .164, .052)
        take.air(.087, .108, 330, 1160, .113, .045)
    elif name == 'revolver':
        take.mode(.055, .061, 1703, .082, -20)
        take.clip(.028, .17, 'revolver-fire', .101, .656, .93, .12, 280, 3660)
    else:
        take.clip(.032, .37, 'sniper-fire', .083, .725, .84, .213, 230, 3150)
        take.air(.106, .12, 240, 860, .218, .075)
        take.air(.062, .105, 78, 340, .266, .047)
        take.air(.023, .10, 1610, 4650, .092, .021)
    return take


# Align each contact to an actual visual event. The CC0 originals contain
# several actions separated by long pauses, so only short grains are used.
CUTS = {
    'pull': ('rifle', .248, .38), 'guide': ('rifle', 1.044, 1.161),
    'seat': ('rifle', 1.262, 1.47), 'clip': ('revolver', .126, .298),
    'snap': ('revolver', 1.273, 1.53), 'run': ('shotgun', .051, .214),
    'lock': ('shotgun', .231, .417), 'spring': ('rifle', 1.198, 1.264),
    'key': ('revolver', .932, 1.044),
}


def action(name, cuts, pitch, weight):
    take = Take(name, .294)
    if name == 'trigger':
        take.knock(0, .32, 1.72, .29)
        take.knock(.012, .18, 1.02, .38)
        take.clip(.003, .42, 'rifle-reload', .253, .282, 1.17, .013)
        return take
    slide = name in ('bolt-slide', 'pull', 'bolt-open')
    dist = .088 if slide else .021 if name.startswith('shell') else .043
    for i, cut in enumerate(cuts):
        source, start, end = CUTS[cut]
        # Two discrete contacts with friction in the gap between them.
        delay = .001 if i == 0 else dist / pitch
        take.clip(delay, .53 if i else .75, source + '-reload', start, end,
                  pitch * (.73 if i else .87), .118 if i else .086, 270, 12600)
    take.knock(0, .29 * weight, pitch, .91)
    take.knock(.015 + dist / pitch, .145 * weight, pitch * 1.42)
    take.air(.009, .055 * weight, 195, 690, .028, .006)
    take.mode(.001, .153 * weight, pitch * 148, .022, 60)
    # Several small contacts travel across a textured guide. The spacing
    # contracts as the slide comes free, followed by two resonant tails.
    n = 18 if slide else 7
    for i in range(n):
        pos = i / n
        t = .006 + (.119 if slide else .047) * pos ** .76 + take.rng.uniform(-.002, .002)
        take.air(t, (.041 if slide else .018) * (.8 + pos), 920 + 1510 * pos, 7900, .0021)
    if slide:
        take.air(.012, .083, 840, 6370, .097, .032)
        take.clip(.106, .32, 'revolver-reload', .931, 1.042, pitch, .064)
        take.mode(.087, .040, 1680 * pitch, .047, -89)
        take.mode(.112, .02, 3510 * pitch, .044)
    elif name.startswith('shell'):
        take.mode(.022, .051, 671 * pitch, .018)
        take.mode(.011, .06, 1880 * pitch, .011)
        take.air(.021, .09, 320, 1380, .03, .009)
    else:
        take.mode(.002, .050, 745 * pitch, .028, 38)
        take.mode(.011, .037, 1510 * pitch, .042)
        take.mode(.016, .024, 2388 * pitch, .044)
        take.air(.024, .058, 420, 2300, .057, .021)
    if name in ('bolt-close', 'latch', 'rifle-seat', 'smg-seat'):
        take.clip(.072, .282, 'rifle-reload', .249, .318, 1.22 * pitch, .091)
    if name == 'revolver-seat':
        for t in (.012, .023, .043, .056, .086, .11):
            ring = take.rng.uniform(1.19, 1.67)
            take.knock(t, .19, ring, 1.23)
            take.mode(t, .038, ring * 2240, .027)
    if name == 'lmg-seat':
        take.mode(.002, .256, 91, .046, 37)
        for t in (.025, .036, .052, .079, .092):
            take.knock(t, .31, take.rng.uniform(.8, 1.5))
    return take


def energy(name):
    take = Take(name, {'longarc': .36, 'chargerifle': .83, 'thunderbolt': .76, 'bubble': .37,
                      'stinger': .69, 'archer': .92}[name])
    if name == 'longarc':
        # The rail now repeats every 200 ms. Keep its short electric edge,
        # lose the old sustained wash that masked the next four releases.
        take.clip(0, 1.0, 'longarc-fire', 0, .33, 1.21, .075)
        take.air(.001, .24, 700, 5500, .011)
        take.air(.003, .17, 110, 620, .035)
        take.mode(.001, .42, 104, .03, 176)
        for at, hz in ((.003, 1500), (.011, 1120), (.024, 660)):
            take.mode(at, .134, hz, .026, hz * .31)
        take.air(.036, .09, 720, 1890, .045, .018)
        take.knock(.086, .12, .92)
        take.air(.018, .15, 1540, 7160, .036, .017)
        for i in range(7):
            take.air(.051 + .009 * i, .12 * .83 ** i, 3100, 11200, .002)
            take.mode(.056 + .009 * i, .047 * .91 ** i, 1710 - i * 117, .008)
    elif name == 'chargerifle':
        take.clip(.002, .84, 'lance', .001, .5, .76, .13)
        take.clip(.015, .92, 'longarc-fire', .009, .74, .83, .123, 80, 4800)
        take.air(0, .26, 2200, 11200, .012)
        take.mode(.001, .7, 74, .061, 172)
        take.air(.003, .24, 75, 550, .074)
        for i, hz in enumerate((880, 1550, 2320, 4060)):
            take.mode(.025 + i * .005, .052, hz, .072, hz * .125)
    elif name == 'thunderbolt':
        take.air(0, .3, 1700, 9700, .009)
        take.air(.003, .24, 120, 690, .089)
        take.mode(.004, .6, 79, .061, 121)
        for i in range(16):
            t = .019 + .235 * (i / 16) ** 1.5
            take.air(t, .17 * .94 ** i, 1300, 10500, .003)
            take.mode(t, .16 * .95 ** i, 2650 - i * 97, .006)
        for hz in (187, 374, 591):
            take.mode(.01, .128, hz, .1, -hz * .31)
        take.air(.034, .13, 410, 1140, .103, .023)
    elif name == 'bubble':
        take.air(0, .082, 630, 2600, .031)
        take.air(.024, .056, 1600, 6900, .04)
        for i, hz in enumerate((505, 916, 1240, 602, 1520, 2123, 3088)):
            at = (.012, .021, .025, .044, .058, .085, .108)[i]
            take.mode(at, .37 * .74 ** i, hz, .011, -hz * .43)
        take.mode(.001, .19, 112, .036, 71)
    else:
        light = name == 'stinger'
        take.clip(.005, .75, 'rocket', 0, .46, 1.17 if light else .74, .152)
        take.knock(0, .52, 1.38 if light else .89)
        take.air(.001, .19, 880, 5900, .021)
        take.mode(.005, .64, 81 if light else 54, .059, 84)
        take.air(.003, .28, 100, 770, .053)
        take.air(.03, .25, 580 if light else 210, 2240, .112, .022)
        take.air(.024, .135, 1250, 4900, .086, .021)
        for i in range(18):
            # Outgoing pressure train. It loses upper harmonics as it recedes.
            t = .027 + .0054 * i + .00049 * i ** 2
            take.air(t, .11 * .96 ** i, 660 if light else 220, 4450 - 157 * i, .021)
        take.air(.092, .245, 705 if light else 408, 2440 if light else 1790, .134, .079)
        take.mode(.069, .084, 845 if light else 415, .113, 113, .055)
        if not light:
            take.air(.063, .27, 105, 740, .148, .024)
            take.air(.074, .1, 960, 3700, .14, .068)
    return take


def rotary(variant):
    # The moving steel is audible beyond the 50 ms cadence. Keep its tail
    # diffuse and quiet so it never becomes a second pulse in the burst.
    name = 'fire' if variant == 1 else f'fire-{variant}'
    take = Take(name, .225)
    dry = master('minigun/' + name)
    take.mix[:len(dry)] += dry * .79
    colour = (1, .95, 1.072)[variant - 1]
    take.air(0, .138, 2200 * colour, 10500, .006, .00032)
    take.air(.001, .134, 615, 3450 * colour, .013)
    take.air(.004, .118, 195, 1150, .019, .003)
    take.mode(.003, .13, 88 * colour, .017, 87)
    take.knock(.014, .12, 1.27 * colour)
    take.air(.019, .066, 610, 1890, .037, .017)
    take.air(.024, .061, 117, 480, .055, .024)
    take.air(.041, .037, 280, 1190, .049, .019)
    return take


def print_take(take, peak, drive, folder=OUT):
    path = folder / (take.name + '.ogg')
    pcm = take.finish(peak, drive)
    subprocess.run(CODEC + ['-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-map_metadata', '-1',
                            '-c:a', 'libopus', '-b:a', '96k', '-threads', '1', '-fflags', '+bitexact', '-y', str(path)],
                   input=pcm.tobytes(), check=True)
    data = decode(path)
    peak = float(np.max(np.abs(data)))
    rms = float(np.sqrt(np.mean(data ** 2)))
    if not (.08 < peak < .91 and .007 < rms < .2):
        raise SystemExit(f'Bad level in {path.name}: peak {peak}, RMS {rms}')
    onset = np.flatnonzero(np.abs(data) > .10 * peak)[0] * 1000 / RATE
    energy = np.cumsum(data.astype(float) ** 2)
    t90 = np.searchsorted(energy, .9 * energy[-1]) * 1000 / RATE
    if onset > 10:
        raise SystemExit(f'Late cue in {path.name}: {onset} ms')
    brightness = np.linalg.norm(np.diff(data)) / np.linalg.norm(data)
    density = np.sqrt(np.dot(data, data) / RATE / 3.2)
    print(f'{take.name:21s} {peak:.3f} {rms:.3f}  {density:.4f}  {brightness:.3f}')
    return dict(sha256=sha256(path.read_bytes()).hexdigest(), seconds=round(len(data) / RATE, 4),
                peak=round(peak, 4), rms=round(rms, 4), onsetMs=round(float(onset), 2),
                energy90Ms=round(float(t90), 2))


def main():
    OUT.mkdir(exist_ok=True, parents=True)
    files = {}

    def add(take, peak=.74, drive=1.6):
        files[take.name + '.ogg'] = print_take(take, peak, drive)

    for name in REPORTS:
        count = 3 if name in ('smg', 'rifle', 'lmg') else 1 if name == 'kraber' else 2
        for variant in range(1, count + 1):
            add(report(name, variant), .75, {'revolver': 1.39, 'shotgun': 1.95, 'sniper': 2.08, 'kraber': 2.14}.get(name, 1.59))
    for name in ('longarc', 'chargerifle', 'thunderbolt', 'bubble', 'stinger', 'archer'):
        add(energy(name), .50 if name == 'bubble' else .75)
    for name, cuts, pitch, weight, peak in (
        ('rifle-seat', ['seat', 'pull'], 1.04, .94, .46),
        ('smg-seat', ['spring', 'guide'], 1.27, .76, .40),
        ('lmg-seat', ['snap', 'seat'], .81, 1.18, .56),
        ('revolver-seat', ['clip', 'key'], 1.29, .86, .42),
        ('sniper-close', ['guide', 'snap'], .93, .95, .48),
        ('shell-1', ['guide'], .96, .70, .36),
        ('shell-2', ['guide', 'pull'], 1.03, .62, .37),
        ('shell-3', ['run'], .98, .58, .37),
        ('bolt-open', ['clip', 'key'], 1.2, .75, .39),
        ('bolt-slide', ['run', 'guide'], .85, .96, .47),
        ('bolt-close', ['lock', 'spring'], 1.18, .93, .43),
        ('pull', ['pull', 'key'], .98, .69, .34),
        ('latch', ['spring', 'lock'], 1.09, .93, .4),
        ('trigger', [], 1.26, 1., .28),
    ):
        add(action(name, cuts, pitch, weight), peak * (.52 if name == 'trigger' else .72), .84)

    manifest = dict(generator='tools/generate-infantry-audio.py', seed=SEED, files=files)
    (OUT / 'sources.json').write_text(json.dumps(manifest, indent=2) + '\n')
    rotary_dir = BANK / 'minigun'
    rotary_dir.mkdir(exist_ok=True, parents=True)
    rotary_files = {}
    for variant in range(1, 4):
        take = rotary(variant)
        rotary_files[take.name + '.ogg'] = print_take(take, .73, 1.24, rotary_dir)
    record = dict(generator=manifest['generator'], seed=SEED,
                  source='public/assets/audio/elevenlabs-minigun-sources.json',
                  layers='Original air bands, damped modes and steel contacts over three project masters.',
                  files=rotary_files)
    (rotary_dir / 'sources.json').write_text(json.dumps(record, indent=2) + '\n')


if __name__ == '__main__':
    main()
