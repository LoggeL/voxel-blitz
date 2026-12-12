#!/usr/bin/env python3
"""Mix, level and audit retained ElevenLabs pain vocals for game playback.

Requires ffmpeg, NumPy, SciPy and Matplotlib. Originals and API receipts remain
in .artifacts/elevenlabs-pain-2026-09-09; generated sources are never overwritten.
"""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
from scipy import signal

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / '.artifacts/elevenlabs-pain-2026-09-09'
spec = importlib.util.spec_from_file_location('effects', ROOT / 'tools/prepare-elevenlabs-effects.py')
fx = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fx)
np, plt, RATE = fx.np, fx.plt, fx.RATE


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


# Cut each primary vocal to one effort. The second cut is the airy release
# of a recorded grunt, mixed under the voice as it trails away.
# Primary: start, end, rate, fade, low-pass Hz, level.
# Release: source, start, end, rate, high-pass Hz, level.
CUTS = {
    'pain-light-1':  ((.26, .465, .96, .12, 1300, .64), ('pain-light-1', .437, .68, .94, 530, .41)),
    'pain-light-2':  ((.275, .532, .94, .13, 2600, .76), ('pain-medium-3', .582, .883, 1.12, 560, .45)),
    'pain-light-3':  ((.18, .405, 1.03, .12, 2300, .68), ('pain-light-3', .419, .709, 1.03, 565, .68)),
    'pain-medium-1': ((.868, 1.17, .94, .18, 1900, .69), ('pain-light-2', .477, .726, .85, 430, .52)),
    'pain-medium-2': ((.745, .985, .8, .165, 2150, .84), ('pain-light-3', .381, .817, 1.04, 450, .54)),
    'pain-medium-3': ((.267, .58, .92, .16, 2200, .82), ('pain-medium-3', .52, .887, .92, 420, .58)),
    'pain-heavy-1':  ((.102, .51, .86, .21, 2100, 1), ('pain-medium-3', .54, 1.03, .82, 361, .53)),
    'pain-heavy-2':  ((.025, .278, .96, .111, 2700, .96), ('pain-light-2', .4, .74, .72, 560, .63)),
    'pain-heavy-3':  ((.036, .487, .98, .18, 2200, 1), ('pain-light-3', .388, .945, .94, 380, .59)),
}


def band(pcm, lo, hi):
    return signal.sosfilt(signal.butter(2, [lo, hi], fs=RATE, btype='bandpass', output='sos'), pcm)


def level_rms(pcm, target):
    return pcm * target / max(1e-8, np.sqrt(np.mean(pcm * pcm)))


def component(sources, stem, start, end, rate, attack, fade, lo, hi, level, delay, decay=None):
    original = sources[stem]
    assert 0 <= start < end <= len(original) / RATE
    cut = original[round(start * RATE):round(end * RATE)]
    pcm = signal.resample_poly(cut, 100, round(rate * 100))
    pcm[:round(RATE * attack)] *= .5 - .5 * np.cos(np.linspace(0, np.pi, round(RATE * attack)))
    pcm[-round(RATE * fade):] *= .5 + .5 * np.cos(np.linspace(0, np.pi, round(RATE * fade)))
    pcm = band(pcm, lo, hi)
    if decay:
        elapsed = np.maximum(0, np.arange(len(pcm)) / RATE - .039)
        pcm *= np.exp(-elapsed / decay)
    params = dict(source=stem, trim_seconds=[start, end], rate=rate,
                  fade_in_seconds=attack, fade_out_seconds=fade,
                  highpass_hz=lo, lowpass_hz=hi, level=level, delay_seconds=delay,
                  decay_tau_seconds=decay)
    return np.pad(level_rms(pcm, level), (round(RATE * delay), 0)), params


def mix_reaction(sources, stem, tier):
    (start, end, rate, fade, hi, body), (air, a, b, speed, lo, level) = CUTS[stem]
    decay = {'light': .135, 'medium': .201, 'heavy': .239}[tier]
    line, primary = component(sources, stem, start, end, rate, .014, fade, 118, hi, body, .001, decay)
    tail, release = component(sources, air, a, b, speed, .028, .09, lo, 4850, level, .036)
    mixture = np.zeros(max(len(line), len(tail)) + round(.008 * RATE))
    mixture[:len(line)] += line
    mixture[:len(tail)] += tail
    target_rms = {'light': .0624, 'medium': .091, 'heavy': .1144}[tier]
    return .5 * np.tanh(level_rms(mixture, target_rms) / .5), [primary, release], target_rms


def main():
    analysis = WORK / 'analysis'
    analysis.mkdir(parents=True, exist_ok=True)
    output_dir = ROOT / 'public/assets/audio/human'
    output_dir.mkdir(parents=True, exist_ok=True)
    records, originals, finals = [], [], []
    decoded = {stem: fx.decode(WORK / 'source' / f'{stem}.wav') for stem in CUTS}
    sources = {stem: band(pcm, 82, 8200) for stem, pcm in decoded.items()}
    for tier, target in [('light', .35), ('medium', .48), ('heavy', .64)]:
        for variant in range(1, 4):
            stem = f'pain-{tier}-{variant}'
            source = WORK / 'source' / f'{stem}.wav'
            raw = WORK / 'api-source' / f'{stem}.mp3'
            receipt = json.loads((WORK / 'api-source' / f'{stem}.json').read_text())
            assert receipt['status'] == 'complete'
            assert digest(source) == receipt['decoded_sha256']
            assert digest(raw) == receipt['raw_sha256']
            original = decoded[stem]
            original_metrics = fx.measure(original)
            originals.append((stem, original, original_metrics))
            pcm, layers, rms_target = mix_reaction(sources, stem, tier)
            gain = min(1., target / np.max(np.abs(pcm)))
            filename = f'pain-{tier}{"" if variant == 1 else "-" + str(variant)}.ogg'
            output = output_dir / filename
            for _ in range(4):
                subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE),
                    '-ac', '1', '-i', '-', '-c:a', 'libopus', '-threads', '1', '-fflags', '+bitexact', '-b:a', '64k', '-vbr', 'on',
                    '-metadata', 'comment=Original ElevenLabs Sound Effects generation', str(output)],
                    input=(pcm * gain).astype('<f4').tobytes(), check=True)
                final = fx.decode(output)
                peak = np.max(np.abs(final))
                if peak <= target:
                    break
                gain *= target * .99 / peak
            metrics = fx.measure(final)
            assert metrics['clipping_samples_at_0_999'] == 0
            assert .15 < metrics['duration_seconds'] < .7
            assert metrics['last_20ms_rms'] < .003
            assert metrics['peak'] <= target + .005
            assert metrics['onset_seconds_2pct_peak'] < .06
            record = dict(tier=tier, variant=variant,
                slot=f'human.pain.{tier}{"" if variant == 1 else "." + str(variant)}',
                output=str(output.relative_to(ROOT)), output_sha256=digest(output),
                source=str(source.relative_to(ROOT)), source_sha256=digest(source),
                raw_source=str(raw.relative_to(ROOT)), raw_sha256=digest(raw),
                trim_seconds=layers[0]['trim_seconds'], layers=layers, pre_saturation_rms=rms_target,
                highpass_hz=82, lowpass_hz=8200, normalization_gain=float(gain),
                target_peak=target, sample_rate_hz=RATE, channels=1, codec='Opus', bitrate='64k',
                original_metrics=original_metrics, final_metrics=metrics,
                generation={key: receipt[key] for key in ['created_at', 'request_body', 'character_cost', 'request_id']})
            records.append(record)
            finals.append((stem, final, metrics))
            print(stem, json.dumps({key: metrics[key] for key in
                ['duration_seconds', 'peak', 'rms', 'onset_seconds_2pct_peak']}))
    manifest = dict(service='ElevenLabs Sound Effects', model='eleven_text_to_sound_v2',
        generated='2026-09-09', candidates=len(records),
        credits=sum(int(item['generation']['character_cost']) for item in records),
        review_basis='Primary vocal and release cuts refer to originals by basename, with source hashes below. '
            'Checked decoded onset, RMS, peaks, duration and tail across all nine mixes. '
            'No listening approval is asserted.',
        source_note='Original generated vocal effects; no third-party recordings or reference voices supplied. '
            'Use governed by the generating ElevenLabs account terms.',
        rebuild='python3 tools/prepare-pain-audio.py', selections=records)
    (ROOT / 'public/assets/audio/elevenlabs-pain-sources.json').write_text(json.dumps(manifest, indent=2) + '\n')
    for name, plots in [('originals', originals), ('processed', finals)]:
        fig, axes = plt.subplots(len(plots), 2, figsize=(14, 23))
        for row, (title, pcm, metrics) in enumerate(plots):
            fx.plot_pair(*axes[row], pcm, title, metrics)
        fig.tight_layout()
        fig.savefig(analysis / f'{name}.png', dpi=100)
        plt.close(fig)
    (analysis / 'metrics.json').write_text(json.dumps(manifest, indent=2) + '\n')


if __name__ == '__main__':
    main()
