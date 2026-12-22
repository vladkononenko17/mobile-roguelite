"""Renders six.c into crank-synchronous loops for «Зимник»: python3 scripts/zimnik-engine/build.py
Every loop holds a whole number of engine cycles and starts at the same crank angle, so the
player can blend neighbours sample by sample without beating. Needs gcc, ffmpeg, numpy, scipy."""
import json, os, subprocess, sys, tempfile
import numpy as np
from scipy.ndimage import median_filter
from scipy.signal import butter, sosfiltfilt
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', '..')
RATE, LEN, SR = 22050, 24576, 88200
RPM = [700, 850, 1050, 1300, 1600, 1950, 2350, 2800, 3300, 3850, 4450, 5100, 5800, 6500]
tmp = tempfile.mkdtemp(); exe = os.path.join(tmp, 'six'); subprocess.check_call(['gcc', '-O3', '-ffast-math', os.path.join(here, 'six.c'), '-o', exe, '-lm'])
db = lambda x: 10 ** (x / 20)
def loop(rpm, load, seed):
    cycles = max(6, round(LEN / RATE * rpm / 120)); raw = os.path.join(tmp, 'r.f32')
    subprocess.check_call([exe, raw, str(rpm), str(load), str(cycles + 1), str(seed)])
    d = np.fromfile(raw, 'f4').reshape(-1, 4).astype(float); per = LEN / cycles                         # samples per cycle in the loop
    sos = butter(6, 10200, fs=SR, output='sos'); hp = butter(2, 28, 'high', fs=SR, output='sos')
    x = sosfiltfilt(sos, sosfiltfilt(hp, d[:, :3], axis=0), axis=0); t = (np.arange(LEN + int(per)) + .5) / per
    y = np.stack([np.interp(t, d[:, 3], x[:, k]) for k in range(3)], 1); n = int(per); w = np.linspace(0, 1, n)[:, None]
    y[:n] = y[:n] * np.sqrt(w) * .0 + y[:n] * w + y[LEN:LEN + n] * (1 - w)                              # close the loop over one cycle
    return y[:LEN], cycles
def dewhistle(v, cycles):
    """No whistles in a well-lined cabin: above 700 Hz nothing may stand out as a lone note. A loop is
    periodic, so shaping its spectrum keeps the seam intact."""
    X = np.fft.rfft(v); m = 20 * np.log10(np.abs(X) + 1e-9); j = np.arange(len(X)); f = j * RATE / LEN
    floor = median_filter(m, 181); order = np.minimum(j % cycles, -j % cycles) <= 1                        # bins on half orders belong to the engine
    allow = np.where(order, np.interp(f, [700, 1000, 1600], [18, 12, 6]), np.interp(f, [700, 900], [10, 5]))
    cap = np.minimum(floor + allow, m[f < 700].max() - 16 - 14 * np.log2(np.maximum(f, 700) / 700))
    return np.fft.irfft(X * 10 ** ((np.where(f > 700, np.minimum(m, cap), m) - m) / 20), LEN)
def settle(v, cycles, amount):
    """Idle heard from the driver's seat: a low even hum with a soft murmur above it. The intake runners ring
    near 720 Hz and the headers near 450 Hz whatever the revs; under load that is the engine's voice, but at
    idle there is nothing to cover it and it reads as a whistle. Replace those humps by a plain slope."""
    X = np.fft.rfft(v); j = np.arange(len(X)); f = j * RATE / LEN; m = 20 * np.log10(np.abs(X) + 1e-9); lf = np.log2(np.maximum(f, 20))
    # smoothed level in steps of a tenth of an octave, a third of an octave wide
    g = np.arange(np.log2(60), np.log2(RATE / 2), .1); lev = np.array([10 * np.log10(np.mean(10 ** (m[np.abs(lf - x) < .17] / 10)) + 1e-9) for x in g]); s = np.interp(lf, g, lev)
    ref = np.interp(np.log2(230), g, lev); want = ref - 11 * (lf - np.log2(230)); shape = np.clip(want - s, -34, 7) * np.clip((lf - np.log2(210)) / .35, 0, 1); m2 = m + shape
    floor = median_filter(m2, 121); firing = np.minimum(j % (3 * cycles), -j % (3 * cycles)) <= 1; edge = np.clip((f - 280) / 120, 0, 1)
    m2 = np.where(f > 280, np.minimum(m2, floor + np.where(firing, 14 - 9 * edge, 10 - 6.5 * edge)), m2)
    deep = m2[(f > 30) & (f < 95)].max(); m2 = np.where((f > 95) & (f <= 280), np.minimum(m2, deep - 4 - 8 * np.log2(np.maximum(f, 95) / 95)), m2)
    return np.fft.irfft(X * 10 ** (amount * (m2 - m) / 20), LEN)
# The block radiates broadly rising noise; soften it before mixing with the intake.
soft = butter(1, 1300, fs=RATE, output='sos'); body = butter(1, 5200, fs=RATE, output='sos')
def rms(v): return np.sqrt((v ** 2).mean())
pcm, meta = [], []
for i, rpm in enumerate(RPM):
    f = i / (len(RPM) - 1)
    for load in (1.0, 0.0):
        l = load if load else (.10 if rpm < 1300 else 0.0); y, cycles = loop(rpm, l, i * 2 + int(load) + 3)
        tail, air, block = (y[:, k] / rms(y[:, k]) for k in range(3))
        block = sosfiltfilt(soft, np.concatenate([block] * 3))[LEN:2 * LEN]; block /= rms(block); air = sosfiltfilt(body, np.concatenate([air] * 3))[LEN:2 * LEN]; air /= rms(air)
        inside = (.95 * air + .55 * block) if load else (.35 * air + .7 * block); inside = dewhistle(inside, cycles); inside /= rms(inside); tail = dewhistle(tail, cycles); tail /= rms(tail)
        calm = float(np.interp(rpm, [1050, 2350], [1, .45 if not load else 0])) * (1 if not load else .6)
        if calm: inside = settle(inside, cycles, calm); inside /= rms(inside); tail = settle(tail, cycles, calm); tail /= rms(tail)
        level = db(-21 + 8.5 * f) if load else db(-26 + 5 * f)
        for ch in (inside, tail): ch *= level / max(1, np.abs(ch).max() * level / .97)
        pcm.append(np.stack([inside, tail], 1)); meta.append([rpm, int(load), cycles])
a = (np.clip(np.concatenate(pcm), -1, 1) * 32767).astype('<i2'); raw = os.path.join(tmp, 'a.raw'); a.tofile(raw)
subprocess.check_call(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(RATE), '-ac', '2', '-i', raw, '-compression_level', '12', os.path.join(root, 'public/zimnik/engine.flac')])
json.dump({'length': LEN, 'loops': meta}, open(os.path.join(root, 'zimnik/src/engine-map.json'), 'w'))
if '--check' in sys.argv:
    for (rpm, load, cyc), q in zip(meta, pcm):
        out = []
        for k in range(2):
            X = np.abs(np.fft.rfft(q[:, k])); o = np.array([X[int(cyc * z * 2)] if int(cyc * z * 2) < len(X) else 0 for z in (.5, 1.5, 3, 4.5, 6, 7.5, 9, 12, 18)]); out.append((20 * np.log10(o / o.max() + 1e-4)).round().astype(int))
        print(rpm, load, cyc, 'inside', out[0], 'tail', out[1], 'crest %.1f %.1f' % tuple(np.abs(q).max(0) / np.sqrt((q ** 2).mean(0))), 'seam %.3f' % (np.abs(q[0] - q[-1]).max() / np.abs(np.diff(q, axis=0)).max()))
