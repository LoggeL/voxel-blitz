"""Rebuild Invasion audio from local recordings and synthesis, without audio playback."""
import argparse
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly

sys.path.insert(0, str(Path(__file__).resolve().parent))
from studio import AUDIO, SOURCES, SR, Mix
from scores import BANK
import extras  # Register the scores for the ten extras.
from dsp import db, encode, limiter, lufs, sha


def master(path, mix, target):
    x = mix.finish()
    # Leave room for codec overshoot. Cue a slow onset just before the first audible attack.
    if not mix.loop:
        first = np.argmax(abs(x) > .035 * abs(x).max())
        if first > .003 * SR:
            skip = first - round(.0018 * SR)
            x = np.pad(x[skip:], (0, skip))
            x[:64] *= np.linspace(0, 1, 64)
    level = lufs(x, mix.loop)
    # Give the railway gun a denser front than the field artillery.
    drive = 3.6 if mix.name in ('bertha-shot', 'bertha-impact') else .8
    boost = min(target - level, drive - db(abs(x).max()))
    x = limiter(x * 10**(boost/20), .775, rel_ms=39)
    for _ in range(4):
        y = encode(x, path, 90 if mix.dur < 3 else 78)
        peak = db(abs(resample_poly(y, 4, 1)).max())
        if peak <= -1.25:
            break
        x *= 10**((-1.7-peak)/20)
    start = np.argmax(abs(y) > .01 * abs(y).max()) / 48
    end = db(abs(y[-48:]).max())
    delta = abs(y[0]-y[-1])
    if len(x) != len(y) or not np.isfinite(y).all() or not -50 < peak <= -1 or start >= 5 or (end > -40 and not mix.loop):
        raise ValueError(f'{path.name}: peak {peak:.1f}, onset {start:.2f} ms, end {end:.1f}')
    record = dict(seconds=round(len(y)/SR, 5), LUFS=round(lufs(y, mix.loop), 2),
                  peak4x=round(peak, 2), onsetMs=round(float(start), 3),
                  sources=sorted(mix.used), sha256=sha(path))
    if mix.loop:
        limit = np.percentile(abs(np.diff(y)), 99)
        record.update(seam=round(float(delta), 6), step99=round(float(limit), 6))
        if delta > limit:
            raise ValueError(f'{path.name} seam {delta} > {limit}')
    return record


def build(root, groups):
    rows = {}
    for name in groups or BANK:
        count, dur, level, loop, fn = BANK[name]
        for i in range(count):
            file = f'{name}-{i+1}.ogg'
            seed = int(hashlib.sha256(file.encode()).hexdigest()[:8], 16)
            m = Mix(name, dur, seed, i, loop)
            fn(m)
            row = rows[file] = master(root / file, m, level)
            print(file, row['seconds'], row['LUFS'], row['peak4x'], row['onsetMs'], flush=True)
    if groups:
        return
    info = dict(format='Ogg Opus, mono, 48000 Hz', sources=SOURCES, files=rows)
    (root / 'sources.json').write_text(json.dumps(info, indent=1, ensure_ascii=False) + '\n')
    licenses = {}
    for key, source in SOURCES.items():
        for credit in source['credits']:
            line = '"{title}" by {author} ({url}), {license}, {license_url}'.format(**credit)
            licenses.setdefault(line, []).append(key)
    credits = ['VOXEL BLITZ - Invasion', '',
               'Original synthesis and adaptations of these CC0 recordings. Sources are cut, layered,',
               'filtered, retimed, mixed and encoded as Opus. Numeric keys are Freesound IDs.',
               'Other keys refer to the Conquest banks. See sources.json for the inputs to each take.', '']
    credits += [f"{line} Used via {', '.join(licenses[line])}." for line in sorted(licenses)]
    (root / 'CREDITS.txt').write_text('\n'.join(credits)+'\n')
    size = sum(p.stat().st_size for p in root.iterdir())
    print(f'{len(rows)} takes, {len(SOURCES)} inputs, {size} bytes')
    samples = sum(round(r['seconds'] * SR) for r in rows.values())
    print(f'{samples*4/2**20:.2f} MiB at {SR} Hz')
    if size > 6_500_000 or samples * 4 > 100 * 2**20:
        raise ValueError('Bank over budget')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=AUDIO / 'invasion')
    parser.add_argument('groups', nargs='*', help='Only render these groups. A full build refreshes credits.')
    args = parser.parse_args()
    build(args.out, args.groups)

