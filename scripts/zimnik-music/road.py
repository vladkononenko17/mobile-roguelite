#!/usr/bin/env python3
"""«Дорога до порома»: the piece the car stereo plays by default. Original composition and
synthesis for this game (D minor, 76 bpm, 48 bars, loops). Needs numpy, scipy, gcc, ffmpeg.
Run: python3 scripts/zimnik-music/road.py"""
import ctypes, os, subprocess, tempfile
import numpy as np
from scipy.signal import butter, fftconvolve, iirpeak, lfilter, sosfilt
from scipy.io import wavfile

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '../../public/zimnik/road.m4a')
SR, BPM, BARS = 44100, 76, 48; BEAT = 60 / BPM; LOOP = int(BARS * 4 * BEAT * SR); N = LOOP + SR * 7; rnd = np.random.default_rng(76)
tmp = tempfile.mkdtemp(); subprocess.check_call(['gcc', '-O3', '-shared', '-fPIC', '-o', f'{tmp}/s.so', f'{HERE}/string.c', '-lm'])
pluck = ctypes.CDLL(f'{tmp}/s.so').pluck; P, L, D = ctypes.POINTER(ctypes.c_float), ctypes.c_long, ctypes.c_double
pluck.argtypes = [P, P, L, L] + [D] * 10 + [ctypes.c_uint]
bus = lambda: np.zeros((2, N), np.float32)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
def string(b, beat, midi, dur, amp, pan, t60, damp, pick, soft, vib=0.0, loose=0.008):
    at = int((beat * BEAT + rnd.normal(0, loose)) * SR)
    pluck(b[0].ctypes.data_as(P), b[1].ctypes.data_as(P), N, at, SR, hz(midi), t60, damp, pick, soft, amp, pan, dur * BEAT, vib, int(rnd.integers(1, 1 << 30)))

# --- the tune: bass note and chord tones for each bar, then two eight-bar melodies ---
A = [(38, [57, 62, 65]), (36, [57, 60, 64]), (34, [58, 62, 65]), (41, [57, 60, 65]), (43, [58, 62, 67]), (41, [57, 62, 65]), (40, [58, 62, 67]), (33, [57, 61, 67])]
B = [(34, [58, 62, 65]), (36, [55, 60, 64]), (38, [57, 62, 65]), (38, [57, 62, 65]), (43, [58, 62, 67]), (34, [58, 62, 65]), (33, [57, 60, 65]), (33, [57, 61, 64])]
MA = [[(0, 69, 1.5), (1.5, 65, .5), (2, 62, 2)], [(0, 64, 1), (1, 67, .5), (1.5, 64, .5), (2, 60, 2)], [(0, 62, 1.5), (1.5, 65, .5), (2, 70, 1.5), (3.5, 69, .5)], [(0, 69, 2.5), (3, 67, .5), (3.5, 65, .5)],
      [(0, 67, 1), (1, 70, 1), (2, 74, 1.5), (3.5, 72, .5)], [(0, 69, 3)], [(0, 67, 1), (1, 65, 1), (2, 64, 1), (3, 62, 1)], [(0, 61, 1), (1, 64, 1), (2, 69, 2)]]
MB = [[(0, 74, 2), (2, 72, 1), (3, 70, 1)], [(0, 72, 1.5), (1.5, 67, 2.5)], [(0, 69, 1), (1, 74, 1), (2, 77, 2)], [(0, 76, .5), (.5, 74, 3.3)],
      [(0, 70, 1), (1, 74, 1), (2, 79, 1.5), (3.5, 77, .5)], [(0, 74, 2.5), (3, 70, 1)], [(0, 69, 1), (1, 72, 1), (2, 69, 1), (3, 65, 1)], [(0, 67, 1.5), (1.5, 64, 2.4)]]
FORM = [(A, None, 0), (A, MA, 1), (B, MB, 2), (A, MA, 3), (B, MB, 2), (A, None, 1)]
bar = lambda f: [(s * 8 + i, FORM[s], i) for s in range(6) for i in range(8) if f(FORM[s], s, i)]

gtr, bass, lead, pad, drum = bus(), bus(), bus(), bus(), bus()
for b, (ch, mel, lev), i in bar(lambda *a: True):
    root, t = ch[i]; low = root + 12; last = b == BARS - 1
    pat = [(0, low, 1), (.5, t[0], .6), (1, t[1], .72), (1.5, t[2], .66), (2, low if i % 2 else t[0], .84), (2.5, t[1], .6), (3, t[2], .74), (3.5, t[1], .54)]
    for q, m, v in pat: string(gtr, b * 4 + q, m, 2.6, .052 * v * (1.12 if lev == 0 else .9) * rnd.uniform(.88, 1.1), .30 + .1 * (m - 55) / 12, 4.4, .22, .16, .28 + .12 * (1 - v))
    if lev >= 2 and i % 2 == 0:                                  # a second guitar brushes the chord
        for k, m in enumerate([low + 12] + [x + 12 for x in t]): string(gtr, b * 4 + 2 + k * .035, m, 3.5, .020, .78, 3.4, .30, .22, .4)
    if lev:
        for q, m, d, v in [(0, root, 1.6, 1), (1.5, root, .5, .6), (2, root + 7 if root < 40 else root - 5, 1.5, .8)] + ([(3.5, ch[(i + 1) % 8][0] + 2, .45, .5)] if lev > 1 else []): string(bass, b * 4 + q, m if m >= 28 else m + 12, d, .20 * v, .5, 3, .47, .3, .86)
    if mel and not (b in (32, 33)):
        for q, m, d in mel[i]:
            string(lead, b * 4 + q, m, d * 1.08, .058, .60, 7, .17, .11, .42, .012, .012)
            if lev == 3: string(lead, b * 4 + q + .02, m - 12, d * 1.05, .032, .42, 6, .28, .14, .6, .008, .012)
    tt = np.arange(int(4.6 * BEAT * SR)) / SR; at = int(b * 4 * BEAT * SR); env = np.clip(tt / 1.1, 0, 1) * np.clip((tt[-1] - tt) / .9, 0, 1) * (0 if b < 4 else .0052 * (1 + .35 * (lev > 1)))
    for m in [low] + t:                                          # reed-organ breath under everything
        for det, side in ((-.0021, 0), (.0019, 1)):
            f = hz(m) * (1 + det); w = sum(np.sin(2 * np.pi * f * h * tt + h * m) / h ** 1.5 * (1 if h % 2 else .5) for h in range(1, 8)); e = min(N, at + len(tt)); pad[side, at:e] += (w * env)[:e - at]
def band(x, lo, hi): return sosfilt(butter(2, [lo, hi], 'band', fs=SR, output='sos'), x)
hiss = rnd.normal(0, 1, SR * 2)
def hit(beat, x, g, pan):
    at = int((beat * BEAT + rnd.normal(0, .005)) * SR); drum[0, at:at + len(x)] += x * g * np.cos(pan * np.pi / 2); drum[1, at:at + len(x)] += x * g * np.sin(pan * np.pi / 2)
k = np.arange(int(.34 * SR)) / SR; KICK = np.sin(2 * np.pi * (47 * k + 2.1 * (1 - np.exp(-k * 38)))) * np.exp(-k * 11) * np.clip(k * 900, 0, 1)
s = np.arange(int(.30 * SR)) / SR; BRUSH = band(hiss[:len(s)], 900, 6500) * np.clip(s / .022, 0, 1) * np.exp(-s * 15) + .5 * np.sin(2 * np.pi * 182 * s) * np.exp(-s * 26)
h = np.arange(int(.11 * SR)) / SR; SHAKE = band(hiss[-len(h):], 5200, 11500) * np.clip(h / .02, 0, 1) * np.exp(-h * 42)
for b, (ch, mel, lev), i in bar(lambda f, s, i: f[2] >= 1 and s < 5):
    for q in range(8): hit(b * 4 + q / 2, SHAKE, (.030 if q % 2 else .017) * rnd.uniform(.8, 1.15), .66)
    if lev > 1:
        hit(b * 4, KICK, .24, .5); hit(b * 4 + 2.5, KICK, .16, .5); hit(b * 4 + 1, BRUSH, .055, .45); hit(b * 4 + 3, BRUSH, .062, .45)

# --- colour, room, loop ---
def body(x):                                                     # wooden box resonances
    y = x * .8
    for f, q, g in ((104, 5, .8), (205, 6, .55), (410, 5, .25)): bb, aa = iirpeak(f, q, fs=SR); y = y + lfilter(bb, aa, x) * g
    return y
gtr = body(gtr); lead = np.tanh(sosfilt(butter(2, 4600, 'low', fs=SR, output='sos'), lead) * 5) / 4.2
lead *= 1 - .30 * (.5 + .5 * np.sin(2 * np.pi * 5.6 * np.arange(N) / SR)); pad = sosfilt(butter(2, 1500, 'low', fs=SR, output='sos'), pad)
bass = sosfilt(butter(2, 900, 'low', fs=SR, output='sos'), bass) * .40; gtr *= 1.75; lead *= 2.1; drum *= .8
t = np.arange(int(3.2 * SR)) / SR; ir = np.stack([sosfilt(butter(1, [180, 4200], 'band', fs=SR, output='sos'), rnd.normal(0, 1, len(t))) * np.exp(-t * 2.5) * np.clip((t - .018) * 60, 0, 1) for _ in range(2)]); ir /= np.sqrt((ir ** 2).sum(1, keepdims=True))
send = gtr * .20 + lead * .42 + pad * .25 + drum * .10; wet = np.stack([fftconvolve(send[c], ir[c])[:N] for c in (0, 1)])
echo = np.zeros_like(lead); d = int(.75 * BEAT * SR); echo[:, d:] = lead[::-1, :-d] * .20; echo[:, 2 * d:] += lead[:, :-2 * d] * .08
mix = gtr + lead + pad + bass + drum + wet + echo
mix[:, :N - LOOP] += mix[:, LOOP:]; mix = mix[:, :LOOP]          # what rings past the end continues at the start
mix = sosfilt(butter(2, 32, 'high', fs=SR, output='sos'), np.concatenate([mix[:, -SR:], mix], 1))[:, SR:]; mix *= .15 / np.sqrt((mix ** 2).mean()); mix = np.tanh(mix * 1.05) * .93
if __name__ == '__main__':
    wavfile.write(f'{tmp}/road.wav', SR, (mix.T * 32767).astype(np.int16)); subprocess.check_call(['ffmpeg', '-v', 'error', '-y', '-i', f'{tmp}/road.wav', '-c:a', 'aac', '-b:a', '112k', '-movflags', '+faststart', '-metadata', 'title=Дорога до порома', OUT])
    for n, x in (('gtr', gtr), ('bass', bass), ('lead', lead), ('pad', pad), ('drum', drum), ('wet', wet), ('mix', mix)): print(f'{n:5s} rms {np.sqrt((x ** 2).mean()):.4f} peak {np.abs(x).max():.3f}')
    print(f'{LOOP / SR:.1f} s, {os.path.getsize(OUT) / 1e6:.2f} MB', tmp)
