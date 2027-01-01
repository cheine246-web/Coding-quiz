# Geräusche aus CC0-Aufnahmen mischen: python3 sounds.py <Ordner mit Skate-Quellen> <Ordner mit Schnee-/Publikumsquellen>
# Alles ist bewusst tief gehalten, keine Piepser.
import numpy as np, subprocess, glob, sys, os, imageio_ffmpeg
from scipy.signal import butter, sosfiltfilt
FF = imageio_ffmpeg.get_ffmpeg_exe(); SR = 44100; A, B = sys.argv[1].rstrip('/') + '/', sys.argv[2].rstrip('/') + '/'; OUT = os.path.dirname(os.path.abspath(__file__)) + '/../audio/'; os.makedirs(OUT, exist_ok=True); rng = np.random.default_rng(7)
def load(p): return np.frombuffer(subprocess.run([FF, '-v', 'error', '-i', p, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True).stdout, np.float32).astype(float)
def filt(x, kind, f, o=2): return sosfiltfilt(butter(o, np.array(f) / (SR / 2), kind, output='sos'), x)
lp = lambda x, f, o=2: filt(x, 'low', f, o); hp = lambda x, f, o=2: filt(x, 'high', f, o); bp = lambda x, a, b: filt(x, 'band', (a, b))
norm = lambda x, p=.9: x / (np.abs(x).max() + 1e-9) * p; rms = lambda x, t: x / (np.sqrt((x ** 2).mean()) + 1e-9) * t
def pitch(x, k): n = int(len(x) / k); return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x)
def trim(x, th=.04): i = np.where(np.abs(x) > np.abs(x).max() * th)[0]; return x[max(0, i[0] - 60):i[-1] + 400]
def loopify(x, n, f=int(.5 * SR)): y = x[:n].copy(); t = np.linspace(0, 1, f); y[:f] = x[n:n + f] * np.cos(t * np.pi / 2) + x[:f] * np.sin(t * np.pi / 2); return y
def save(name, x, br='96k'):
    x = np.clip(x, -1, 1).astype(np.float32); subprocess.run([FF, '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', br, OUT + name + '.mp3'], input=x.tobytes(), check=True)
    S = np.abs(np.fft.rfft(x)) ** 2; fr = np.fft.rfftfreq(len(x), 1 / SR); print(f'{name:8s} {len(x) / SR:5.2f}s  Schwerpunkt {int((S * fr).sum() / S.sum())} Hz  über 4k {S[fr > 4000].sum() / S.sum():.3f}')
saveloop = lambda n, x: save(n, np.concatenate([x, x[:int(.4 * SR)]])); fade = lambda x, s=.05: x * np.minimum(1, np.arange(len(x))[::-1] / (s * SR))
W = lambda n: trim(load(A + '100-CC0-wood-metal-SFX/' + n + '.ogg'))
def mixin(o, x, at, k): i = int(at * SR); m = min(len(x), len(o) - i); o[i:i + m] += x[:m] * k
env = lambda n, a, d: np.minimum(np.arange(n) / SR / a, 1) * np.exp(-np.arange(n) / SR / d)
def boom(f0, f1, d, n): t = np.arange(n) / SR; f = f1 + (f0 - f1) * np.exp(-t / .04); return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, .002, d)
noise = lambda s: rng.standard_normal(int(s * SR))
# ---- Rollen auf Beton: vier harte Rollen, feines Korn, tiefer Körper des Decks ----
N = 3 * SR; ball = load(A + 'qubodup-bowling-roll/qubodup-bowling-roll/qubodup-bowling_roll-nofadeout.ogg'); ball = np.tile(ball[int(.2 * SR):], 6)[:4 * SR]
n = noise(4); grain = hp(n, 900) * (np.abs(lp(noise(4), 160)) ** 1.5); x = .55 * rms(lp(ball, 900), 1) + .8 * rms(bp(noise(4), 130, 420), 1) + .6 * rms(bp(n, 420, 1500), 1) + .30 * rms(lp(grain, 3400), 1); x *= 1 + .10 * norm(lp(noise(4), 9), 1); saveloop('roll', rms(loopify(x, N), .17))
# ---- Grind auf Metall und Rutschen auf Holz ----
sc = np.concatenate([trim(load(A + f'scrapes/scrape-{k}.wav')) for k in (1, 2, 3, 4, 5, 6, 7, 8)]); sc = np.tile(sc, 4)
e = noise(4); m = sum(a * bp(e, f * .96, f * 1.04) * (1 + .3 * np.sin(2 * np.pi * np.arange(len(e)) / SR * r)) for f, a, r in ((310, 2.6, 17), (540, 2.2, 23), (910, 1.5, 31), (1460, .9, 27), (2150, .45, 19)))
g = .9 * rms(m, 1) + .55 * rms(lp(hp(pitch(sc, .7)[:4 * SR], 200), 3000), 1) + .5 * rms(bp(e, 150, 700), 1); saveloop('grind', rms(loopify(g, int(2.4 * SR)), .17))
g = rms(bp(noise(4), 180, 950), 1) + .6 * rms(lp(pitch(sc, .5)[:4 * SR], 1700), 1); g *= 1 + .2 * norm(lp(noise(4), 14), 1); saveloop('slide', rms(loopify(g, int(2.4 * SR)), .16))
wd = load(glob.glob(B + 'wind1--*')[0]); wd = lp(hp(wd, 60), 1300)[5 * SR:]; saveloop('wind', rms(loopify(wd, 6 * SR), .14))
# ---- Ollie, Landung, Fang, Plattenfugen ----
hit = [norm(W(f'wood_hit_0{k}')) for k in range(1, 10)]; slam = [norm(W(f'wood_slam_0{k}')) for k in range(1, 5)]; fall = [norm(W(f'wood_falling_0{k}')) for k in range(1, 7)]; misc = [norm(W(f'wood_misc_0{k}')) for k in range(1, 9)]
for k in range(3): o = np.zeros(int(.34 * SR)); mixin(o, lp(pitch(hit[k * 2], 1.05), 3600), 0, .9); mixin(o, boom(210, 120, .035, len(o)), 0, .55); mixin(o, rms(bp(noise(.3), 300, 1500), .3) * env(int(.3 * SR), .03, .06), .02, .30); save(f'pop{k + 1}', fade(norm(o, .85)))
for k in range(3):
    o = np.zeros(int(.55 * SR)); mixin(o, lp(pitch(slam[k], 1.1), 3000), 0, .8); mixin(o, boom(150, 62, .07, len(o)), 0, .7)
    for at in (0, .021, .052, .085): mixin(o, lp(pitch(hit[(k + int(at * 100)) % 9], rng.uniform(.8, 1.0)), 2600), at, .55 - at * 3)
    mixin(o, rms(lp(hp(noise(.4), 200), 1800), .3) * env(int(.4 * SR), .004, .09), .01, .35); save(f'land{k + 1}', fade(norm(o, .9)))
for k in range(2): o = np.zeros(int(.2 * SR)); mixin(o, lp(pitch(hit[3 + k], .85), 2000), 0, .8); mixin(o, lp(pitch(hit[6 + k], .9), 1800), .028, .5); save(f'catch{k + 1}', fade(norm(o, .7)))
o = np.zeros(int(.16 * SR)); mixin(o, lp(pitch(hit[1], .62), 1100), 0, .8); mixin(o, boom(120, 80, .02, len(o)), 0, .5); save('joint', fade(norm(o, .7)))
ms = [norm(W('metal_hit_0%d' % k)) for k in (1, 2, 3)]
o = np.zeros(int(.5 * SR)); mixin(o, lp(pitch(ms[0], .75), 2600), 0, .8); mixin(o, lp(pitch(slam[1], 1.2), 2200), 0, .6); mixin(o, boom(180, 90, .04, len(o)), 0, .4); save('lock', fade(norm(o, .8)))
# ---- Anschieben, Bremsen, Dreh ----
st = [norm(trim(load(f))) for f in sorted(glob.glob(B + 'x/4-*/*/*.flac'))]
for k in range(2): o = np.zeros(int(.42 * SR)); mixin(o, boom(110, 70, .03, len(o)), 0, .35); mixin(o, rms(bp(noise(.4), 260, 1700), .3) * np.sin(np.linspace(0, np.pi, int(.4 * SR))) ** 1.4, 0, .8); mixin(o, lp(pitch(st[k], .9), 1800), 0, .35); save(f'push{k + 1}', fade(norm(o, .6)))
sw = [norm(trim(load(f))) for f in sorted(glob.glob(B + 'x/swishes/swishes/*.wav'))]
for k, (i, p) in enumerate(((0, .55), (3, .6), (8, .5))): save(f'swish{k + 1}', norm(lp(hp(pitch(sw[i], p), 90), 1400), .6))
# ---- Sturz: Körper schlägt auf, Board klappert weg ----
for k in range(2):
    o = np.zeros(int(.7 * SR)); mixin(o, boom(98, 44, .10, len(o)), 0, .95); mixin(o, lp(pitch(st[2 + k], .5), 1400), 0, .8); mixin(o, rms(bp(noise(.6), 120, 900), .3) * env(int(.6 * SR), .008, .16), .02, .7); save(f'body{k + 1}', fade(norm(o, .9)))
for k in range(3): x = lp(pitch(fall[k * 2], 1.0), 2800)[:int(.9 * SR)]; save(f'clack{k + 1}', fade(norm(x, .75), .2))
t = np.arange(int(.09 * SR)) / SR; save('tick', norm((np.sin(2 * np.pi * 230 * t) + .4 * np.sin(2 * np.pi * 460 * t)) * np.exp(-t / .014) * np.minimum(1, t / .001), .5))
a = load(glob.glob(B + 'applause*')[0]); cs = load(glob.glob(B + 'crowd*')[0]); oo = load(glob.glob(B + 'ooo*')[0]); L = int(4.2 * SR); q = np.arange(L) / SR
o = np.zeros(L); mixin(o, rms(lp(a[3 * SR:3 * SR + L], 4000), .13), 0, 1); mixin(o, rms(lp(cs[:L], 2800), .12), 0, .9); save('cheer', norm(o * np.minimum(1, q / .25) * np.minimum(1, (L / SR - q) / 2.2), .8))
o = lp(pitch(oo, .92), 2200)[:int(1.8 * SR)]; save('ooh', fade(norm(o, .6), .6))
o = np.zeros(int(1.5 * SR)); t = np.arange(len(o)) / SR                                                        # Hupe zum Ende des Laufs, tief wie im Stadion
for f, k in ((116.5, 1), (146.8, .8), (174.6, .7)): o += k * sum(np.sin(2 * np.pi * f * h * t) / h ** 1.3 for h in range(1, 9))
save('horn', fade(norm(lp(o, 1500) * np.minimum(1, t / .03), .7), .35))
for k, iv in enumerate((0, 3, 7, 10, 12)): f = 220 * 2 ** ((iv + 0) / 12); t = np.arange(int(.9 * SR)) / SR; x = np.sin(2 * np.pi * f * t) * np.exp(-t / .22) + .35 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t / .10) + .5 * np.sin(2 * np.pi * f / 2 * t) * np.exp(-t / .2); save(f'note{k + 1}', fade(norm(x * np.minimum(1, t / .004), .6)))
def song(src, name, s0, s1, br, vol):
    subprocess.run([FF, '-v', 'error', '-y', '-ss', str(s0), '-to', str(s1), '-i', src, '-af', f'highpass=f=35,loudnorm=I={vol}:TP=-1.5:LRA=11', '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', br, OUT + name + '.mp3'], check=True)
song(A + '../fastsong_0.ogg', 'punk', 0, 999, '128k', -15); song(A + '../CVP701Jam_0.ogg', 'jam', 0, 999, '112k', -16)
