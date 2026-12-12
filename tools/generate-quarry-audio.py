#!/usr/bin/env python3
"""Build the QV-6 bank. Requires NumPy, SciPy and ffmpeg with libopus.

Each sound starts as noise, damped modes and contact impulses. Reflections
belong to the game's world acoustics, so all of these are dry mono voices.
"""
from hashlib import sha256
import json
from pathlib import Path
import subprocess

import numpy as np
from scipy.signal import butter, sosfilt

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/assets/audio/weapons/quarry'
RATE, SEED = 48000, 640216


def filter_band(signal, lo, hi):
    return sosfilt(butter(2, (lo, hi), btype='bandpass', fs=RATE, output='sos'), signal)


class Take:
    def __init__(self, name, length):
        self.rng = np.random.default_rng(SEED + int.from_bytes(sha256(name.encode()).digest()[:4]))
        self.mix = np.zeros(round(length * RATE))

    def layer(self, at, level, attack, decay, renderer):
        start = round(at * RATE)
        target = self.mix[start:start + int(RATE * (attack + decay * 7))]
        if not len(target):
            return
        t = np.arange(len(target)) / RATE
        target += level * renderer(t) * (1 - np.exp(-t / attack)) * np.exp(-t / decay)

    def air(self, at, amp, lo, hi, decay, attack=0.00055):
        def texture(t):
            hiss = filter_band(self.rng.standard_normal(len(t)), lo, hi)
            return hiss / max(0.001, np.std(hiss))
        self.layer(at, amp, attack, decay, texture)

    def mode(self, at, amp, freq, decay, fall=0, attack=0.00032):
        # The pitch of a membrane relaxes as the initial displacement subsides.
        self.layer(at, amp, attack, decay, lambda t:
                   np.sin(2 * np.pi * np.cumsum(freq + fall * np.exp(-t / 0.012)) / RATE))

    def contact(self, at, volume, pitch=1, sustain=1):
        # Hard edge against the sprung ceramic shell, then a smaller inner knock.
        self.air(at, volume * .33, 850 * pitch, 8300, .003)
        for hz, level, decay in ((413, .37, .013), (1025, .21, .023), (2453, .15, .009), (4381, .08, .006)):
            self.mode(at, level * volume, hz * pitch, decay * sustain)
        self.air(at + .002, volume * .19, 170, 660 * pitch, .011)
        self.air(at + .009, volume * .065, 1500, 3600, .004)

    def print_mix(self, peak):
        # A gentle knee lets the rattling parts survive beside the plosive.
        dry = filter_band(self.mix, 36, 15900)
        mix = np.tanh(dry * 1.16)
        mix[-1200:] *= np.linspace(1., 0., 1200) ** 2
        return (mix * (peak / np.max(np.abs(mix)))).astype('<f4')


def report(take, loaded):
    # A jaw strike just before the pressure front. The shorter empty stroke
    # rebounds sooner and vents through the gap between the ceramic shoes.
    take.contact(0, .54, .74 if loaded else 1.02)
    take.air(.002, .32, 1800, 11000, .006 if loaded else .004)
    take.mode(.004, .80 if loaded else .57, 55 if loaded else 78, .050 if loaded else .031, 89)
    take.air(.004, .38, 90, 520, .043 if loaded else .021, .002)
    take.air(.009, .18, 390, 1750, .060 if loaded else .039, .003)
    take.air(.021, .19, 1030, 4100, .045, .015)
    # Air rush through two turbulent openings. The lighter puff is a
    # closely-spaced pair, with a much more audible whorl as the core is absent.
    if not loaded:
        take.air(.017, .26, 520, 3250, .052, .018)
        take.air(.055, .15, 400, 1800, .068, .020)
        take.air(.069, .11, 280, 780, .067, .035)
    take.air(.034, .16, 160, 510, .058, .024)
    # Uneven pulses of air through the coasting rotor.
    at = .028
    for i in range(10):
        take.air(at, .106 * .83 ** i, 280, 1300, .008, .003)
        at += .011 + .0013 * i
    if loaded:
        take.mode(.012, .21, 129, .076, 15)
        take.mode(.017, .11, 268, .057)
        take.air(.033, .082, 1800, 6200, .059)
        take.air(.011, .28, 1000, 8500, .012)
        take.air(.033, .21, 100, 310, .083, .031)
        take.air(.086, .12, 340, 900, .060, .027)
        take.air(.113, .083, 560, 2600, .076, .025)
        take.mode(.042, .09, 65, .089, 5)
    catch = .177 if loaded else .102
    take.contact(catch, .17, .64, .75)
    take.contact(catch + .028, .055, 1.35, .59)


# Resonances, damping, scatter count, dust bandwidth. Earth is nearly all
# displaced grains, glass shatters into many bright ringing fragments.
MATERIALS = {
    'wood': ((162, 379, 871, 1380), .017, 31, 1850),
    'earth': ((98, 131, 295), .014, 85, 900),
    'stone': ((209, 409, 772, 1742), .010, 46, 2900),
    'glass': ((823, 2201, 3263, 5340), .041, 86, 8600),
    'metal': ((194, 351, 564, 907, 1630, 3436), .079, 19, 4250),
}


def fracture(take, material):
    pitches, damping, count, dust = MATERIALS[material]
    glass = material == 'glass'
    take.mode(0, .24 if glass else .51, 108 if glass else 74, .034, 94)
    take.air(0, .19, 150, dust, .048, .002)
    take.air(0, .23, 1400, 9500, .007)
    for i, hz in enumerate(pitches):
        for _ in range(4):
            take.mode(take.rng.uniform(0, .006), .152 / (1 + i * .38), hz * take.rng.uniform(.974, 1.026),
                      damping * take.rng.uniform(.8, 1.12))
    take.air(.039, .124, 230, dust, .086, .012)
    take.air(.102, .090, 280, 1450, .083, .014)
    if material == 'wood':
        for at in (.009, .034, .041, .064):
            take.air(at, .24, 1100, 4900, .003)
            take.mode(at, .22, take.rng.uniform(230, 420), .008)
    # Independent grains, splinters and chips land at different times,
    # with a few partially elastic rebounds from the largest pieces.
    for i in range(count):
        at = .005 + take.rng.power(.53) * .34
        power = take.rng.uniform(.04, .20) * np.exp(-at * 5)
        pitch = take.rng.uniform(.75, 1.65)
        if material == 'earth':
            take.air(at, power * .39, 200, pitch * 2300, .0045)
            continue
        take.air(at, power * .87, dust * .47, 10500, .003)
        take.air(at, power * .84, 450, dust, .006)
        if material == 'wood' or (material == 'metal' and i % 3):
            continue
        for k in range(2 if i % 4 == 0 else 1):
            t = at + k * .055 * pitch
            for hz in pitches[-2:]:
                take.mode(t, power * (.21 if k else .49), hz * pitch, damping * .49)
    if glass:
        take.air(.017, .18, 4200, 11000, .046)
    if material == 'metal':
        take.mode(.013, .08, 565, .095)
        take.air(.015, .18, 240, 1560, .083)
        take.air(.032, .075, 1150, 4700, .073)
        take.air(.014, .14, 550, 1850, .034)


def grab(take):
    # Reverse the suction envelope only. The actual fractured material comes
    # from a second voice on the same spatial output, mixed in at runtime.
    take.air(0, .46, 90, 530, .055)
    take.air(0, .23, 550, 1800, .043)
    take.air(.04, .09, 1900, 4800, .051)
    take.mix[:7800] = take.mix[:7800][::-1]
    take.contact(0, .32, .91)
    take.mode(.161, .53, 89, .032, 130)
    take.contact(.164, .49, .69)
    take.contact(.181, .28, 1.08)


def reload_pack(take, step):
    if step == 1:  # unlock, slide against neoprene guides
        take.contact(0, .83, 1.18)
        take.contact(.027, .59, .87)
        take.air(.036, .17, 430, 2250, .084, .017)
        take.air(.057, .12, 105, 480, .064, .032)
        take.contact(.145, .22, .58, .69)
    elif step == 2:  # cartridge base lands, cells shift in their carriers
        take.air(0, .18, 130, 560, .03)
        take.mode(.001, .53, 83, .027, 58)
        take.contact(.002, .9, .55)
        take.contact(.026, .69, .81)
        for at in (.026, .035, .043, .055, .061, .082):
            take.contact(at, take.rng.uniform(.13, .22), take.rng.uniform(.91, 1.37), .45)
    else:  # over-centre snap, shell resonance
        take.contact(0, .49, .92)
        take.air(.001, .15, 750, 2300, .018)
        take.contact(.039, .78, 1.11)
        take.mode(.040, .41, 168, .027, 44)
        take.mode(.044, .08, 460, .057)
        take.contact(.054, .28, 1.48)


def rotor():
    # Build an extra turn of bearing chatter on each end, then splice on the
    # matching part of the rotation. The natural variation survives the loop.
    take = Take('rotor', 1.4)
    t = np.arange(len(take.mix)) / RATE
    turn = t * 21 + .019 * np.sin(2 * np.pi * t * 3) + .012 * np.sin(2 * np.pi * t * 7)
    phase = 2 * np.pi * turn
    eccentric = np.sin(phase)
    hub = np.sin(phase * 6 + .3 * eccentric) + .26 * np.sin(phase * 12 - .15 * eccentric)
    load = filter_band(take.rng.standard_normal(len(t)), 95, 220)
    scrape = filter_band(take.rng.standard_normal(len(t)), 380, 1850)
    # A thin harmonic with fluctuating speed, most of the energy in the fan.
    take.mix += .09 * hub + load * (1.3 + .43 * eccentric)
    take.mix += scrape * (.28 + .2 * np.sin(phase + .3))
    for rev in range(28):
        at = rev / 21 + take.rng.uniform(.001, .003)
        take.air(at, .094, 580, 2800, .0035)
        take.mode(at, .089, 441, .009)
        take.mode(at + .012, .041, 784, .004)
    pcm = take.print_mix(.74)
    n = RATE // 6
    loop = pcm[n:RATE+n].copy()
    blend = np.sin(np.linspace(0, np.pi / 2, n)) ** 2
    loop[-n:] += (pcm[:n] - loop[-n:]) * blend
    return loop


def save(name, pcm):
    path = OUT / (name + '.ogg')
    ffmpeg = ['ffmpeg', '-v', 'error', '-nostdin']
    subprocess.run(ffmpeg + ['-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-',
                             '-c:a', 'libopus', '-b:a', '96k', '-map_metadata', '-1', '-fflags', '+bitexact', str(path)],
                   input=pcm.tobytes(), check=True)
    data = np.frombuffer(subprocess.check_output(ffmpeg + ['-i', str(path), '-f', 'f32le', '-']), '<f4')
    peak = float(np.max(np.abs(data)))
    rms = float(np.sqrt(np.mean(data ** 2)))
    if not (0.32 <= peak <= .9 and .011 < rms < .26):
        raise SystemExit(f'Check {name}: peak {peak}, RMS {rms}')
    return {'sha256': sha256(path.read_bytes()).hexdigest(), 'peak': round(peak, 4), 'rms': round(rms, 4),
            'seconds': round(len(data) / RATE, 3)}


def main():
    OUT.mkdir(exist_ok=True, parents=True)
    files = {}
    for name, length, peak, renderer, *args in [
        ('fire', .46, .71, report, False), ('fire-loaded', .56, .79, report, True),
        ('grab', .35, .61, grab),
        *((f'fracture-{m}', .62, .68, fracture, m) for m in MATERIALS),
        *((f'reload-{step}', .36, peak, reload_pack, step) for step, peak in enumerate((.39, .52, .43), 1)),
    ]:
        take = Take(name, length)
        renderer(take, *args)
        files[name + '.ogg'] = save(name, take.print_mix(peak))
    files['rotor.ogg'] = save('rotor', rotor())
    manifest = {'weapon': 'quarry', 'source': 'Original procedural synthesis. No recordings or third-party assets.',
                'generator': 'tools/generate-quarry-audio.py', 'seed': SEED,
                'encoding': 'Ogg Opus, mono 48 kHz, 96 kbit/s', 'files': files}
    (OUT / 'sources.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(json.dumps(files, indent=2))


if __name__ == '__main__':
    main()
