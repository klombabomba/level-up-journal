"""Makes every sound effect of the game with LMMS, from real recorded instruments.

Writes art/sfx.mmp (an LMMS project with every sound one after another; open it in LMMS
to change a sound), has LMMS export it, cuts the sounds apart, evens out their loudness
and joins them into one small file, ui/sfx-sprite.mp3, with ui/sfx-sprite.json telling
the game where each sound starts. Instruments come from the GeneralUser GS SoundFont:
kalimba, marimba, harp, celesta, glockenspiel, music box, wood blocks, congas, a guiro
for creaks... Melodies use the notes of the background song (F major pentatonic).

Needs LMMS, ffmpeg and the SoundFont. Run: python scripts/make-sfx.py
"""
import os, json, random, subprocess, tempfile, wave, array
from xml.sax.saxutils import quoteattr

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SF2 = os.path.expanduser('~/Music/soundfonts/GeneralUser-GS.sf2').replace('\\', '/')
LMMS = os.environ.get('LMMS', r'C:\Program Files\LMMS\lmms.exe')
BPM = 600                       # fast tempo = fine timing: one tick is about 2 ms
TPS = 48 * BPM / 60             # ticks per second
SLOT = 3.0                      # each sound gets 3 s in the project
random.seed(7)

# name: (GM bank, patch, reverb level)
INST = {
    'marimba': (0, 12, 0.25), 'kalimba': (0, 108, 0.3), 'glock': (0, 9, 0.35), 'celesta': (0, 8, 0.4),
    'musicbox': (0, 10, 0.4), 'harp': (0, 46, 0.35), 'vibes': (0, 11, 0.4), 'bells': (0, 14, 0.4),
    'rhodes': (0, 4, 0.35), 'guitar': (0, 24, 0.25), 'breath': (0, 121, 0.2), 'revcym': (0, 119, 0.3),
    'pizz': (0, 45, 0.25), 'slapbass': (0, 36, 0.15), 'panflute': (0, 75, 0.45), 'kit': (128, 0, 0.2),
}
# Drum-kit notes
SLAP, KICK, SHORTGUIRO = 28, 36, 73
SIDESTICK, LOWTOM, TAMB, SPLASH, VIBRASLAP, HIBONGO = 37, 41, 54, 55, 58, 60
MUTECONGA, LOWCONGA, CABASA, MARACAS, CLAVES = 62, 64, 69, 70, 75
HIWOOD, LOWWOOD, MUTECUICA, OPENCUICA, MUTETRI, OPENTRI, LONGGUIRO = 76, 77, 78, 79, 80, 81, 74
PENTA = [53, 55, 57, 60, 62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86, 89, 91, 93, 96, 98, 101]

def n(inst, note, t, length, vel):
    return (inst, note, t, length, vel)

def run(inst, notes, t0, step, length, vel, spread=4):
    return [n(inst, m, t0 + i * step, length, max(20, min(127, vel + random.randint(-spread, spread))))
            for i, m in enumerate(notes)]

def gliss(inst, lo, hi, t0, dur, vel):
    notes = [m for m in PENTA if lo <= m <= hi]
    return run(inst, notes, t0, dur / max(1, len(notes) - 1), 0.5, vel, 6)

FMAJ9 = [53, 57, 60, 64, 67]

# name: (notes, loudness peak in dB). UI sounds are quieter than rewards.
UI, EVENT, BIG = -11, -6, -4
SFX = {
    # UI
    'click':     ([n('kalimba', 77, 0, .04, 38)], UI - 8, 0.12),        # a small, soft, warm tap
    'tab':       (run('kalimba', [72, 77], 0, .05, .04, 38), UI - 10, 0.18),   # two soft, warm taps
    'chip':      ([n('kalimba', 81, 0, .2, 72), n('kit', MUTETRI, .01, .05, 40)], UI),
    'link':      ([n('kalimba', 79, 0, .15, 60)], UI - 1),
    'open':      (run('kalimba', [72, 77, 81], 0, .045, .25, 70), UI),
    'close':     (run('kalimba', [81, 77, 72], 0, .045, .25, 66), UI),
    'toggleOn':  (run('marimba', [72, 79], 0, .06, .15, 72) + [n('kit', CLAVES, .06, .05, 30)], UI),
    'toggleOff': (run('marimba', [79, 72], 0, .06, .15, 66), UI),
    'primary':   ([n('kit', SIDESTICK, 0, .04, 72), n('kalimba', 77, 0, .05, 48)], UI - 4, 0.15),   # a warm, solid click
    'danger':    ([n('guitar', 41, 0, .5, 80), n('guitar', 40, .02, .5, 70), n('kit', LOWTOM, 0, .2, 60)], UI + 1),
    'error':     (run('marimba', [62, 58], 0, .11, .18, 78), UI),
    # Writing in the journal: calm pen scratches; the game picks one at random
    **{f'pen{i}': ([n('kit', CABASA, 0, .05, v)], UI - 14, 0.16) for i, v in enumerate((26, 32, 38))},
    # Game events
    'coin':      ([n('glock', 86, 0, .08, 82), n('glock', 93, .07, .5, 88), n('kit', OPENTRI, .07, .3, 28)], EVENT),
    'levelUp':   (gliss('harp', 65, 89, 0, .45, 80) + run('kalimba', [72, 74, 77, 81], .12, .1, .3, 80)
                  + [n('celesta', m, .55, 1.2, 74) for m in (77, 81, 84)]
                  + [n('rhodes', m, .55, 1.3, 58) for m in FMAJ9]
                  + [n('kit', OPENTRI, .55, .8, 50), n('kit', TAMB, .55, .2, 46)], BIG),
    'penalty':   (run('marimba', [74, 72, 69, 65, 62], 0, .12, .25, 72) + [n('vibes', 62, .48, .8, 60)], EVENT),
    'chestShake': ([x for i, d in enumerate((0, .14, .28, .42, .56)) for x in
                    (n('kit', LOWWOOD if i % 2 else HIWOOD, d, .05, 54 + i * 10), n('kit', MARACAS, d + .01, .05, 50 + i * 8),
                     n('kit', LOWCONGA, d, .05, 40 + i * 8))], EVENT),
    'chestOpen': ([n('kit', CLAVES, 0, .05, 80), n('kit', LONGGUIRO, .03, .3, 62), n('kit', LOWTOM, .24, .2, 74)]
                  + gliss('harp', 72, 96, .26, .3, 76) + run('kalimba', [77, 81, 84, 89], .3, .06, .3, 78)
                  + [n('celesta', 89, .6, .8, 72), n('celesta', 93, .6, .8, 66), n('kit', OPENTRI, .6, .6, 44)], EVENT + 1),
    'chestOpenBig': ([n('kit', CLAVES, 0, .05, 84), n('kit', LONGGUIRO, .03, .3, 66), n('kit', LOWTOM, .24, .2, 80)]
                     + gliss('harp', 72, 98, .26, .3, 82) + run('kalimba', [77, 81, 84, 89], .3, .06, .3, 82)
                     + [n('bells', 77, .62, 1.2, 70), n('bells', 84, .7, 1.2, 64)]
                     + run('glock', [96, 98, 101], .75, .08, .5, 74)
                     + [n('celesta', 89, .6, .9, 74), n('kit', SPLASH, .62, .5, 36), n('kit', OPENTRI, .6, .8, 50)], BIG),
    # Rarity reveal, 0 Common .. 4 Unsellable: bigger as it gets rarer
    'reveal0':   (run('kalimba', [81, 86], 0, .09, .35, 76), EVENT),
    'reveal1':   (run('kalimba', [79, 84, 86], 0, .07, .35, 78) + [n('glock', 91, .22, .5, 64)], EVENT),
    'reveal2':   (gliss('harp', 72, 93, 0, .28, 80) + run('glock', [89, 93, 96], .3, .06, .6, 74)
                  + [n('kit', OPENTRI, .3, .6, 44)], EVENT + 1),
    'reveal3':   (run('kalimba', [72, 77, 81, 84], 0, .08, .4, 84) + [n('bells', 65, 0, 1, 62), n('bells', 77, .35, 1.4, 70)]
                  + run('celesta', [84, 89, 93, 96, 101], .35, .09, .7, 74) + [n('rhodes', m, .35, 1.4, 56) for m in FMAJ9]
                  + [n('kit', TAMB, .35, .2, 52), n('kit', OPENTRI, .35, 1, 50), n('kit', SPLASH, .35, .6, 34)], BIG),
    'reveal4':   ([n('revcym', 60, 0, 1.0, 70), n('rhodes', 45, 0, 1.6, 66), n('rhodes', 52, 0, 1.6, 52)]
                  + run('vibes', [69, 72, 75, 81, 84, 87], .6, .09, .8, 76)
                  + [n('musicbox', 93, 1.2, 1, 70), n('musicbox', 99, 1.25, 1, 62), n('kit', OPENTRI, 1.2, 1, 40)], BIG),
    # Tapping a piece in the shop or wardrobe: rises with its rarity
    **{f'tierTap{r}': ([n('kalimba', [72, 74, 77, 79, 81][r], 0, .2, 70)]
                       + ([n('glock', [0, 0, 89, 91, 93][r], .05, .3, 56)] if r >= 2 else [])
                       + ([n('celesta', [0, 0, 0, 96, 98][r], .1, .4, 54)] if r >= 3 else []), UI + 1) for r in range(5)},
    # Ragdoll
    'grab':      ([n('kit', MUTECONGA, 0, .05, 80), n('kit', MUTECUICA, .02, .1, 50), n('kalimba', 79, .08, .2, 60)], EVENT),
    # Throw: only a whoosh as Buddy flies (the shaped air layer below)
    'throw':     ([], EVENT - 1, 0.5),
    'throwHard': ([], EVENT, 0.85),
    # Falling from high in the sky: a pan flute running down, with the wind growing louder
    # Wind that loops while he keeps falling, until he hits the ground (the game stops it)
    'fallWind':  ([], EVENT - 3, 2.0),
    'fall':      (run('panflute', [93, 91, 89, 86, 84, 81, 79, 77, 74, 72], 0, .13, .2, 68, 6), EVENT - 1, 1.9),
    # Landing: a crunch like bones breaking - a dull thud, a scrape and little cracks
    'bonk':      ([n('kit', KICK, 0, .1, 82), n('kit', SHORTGUIRO, .01, .05, 72)], EVENT - 1, 0.4),
    'bonkHard':  ([n('kit', KICK, 0, .12, 116), n('kit', LOWTOM, 0, .15, 88), n('kit', SIDESTICK, 0, .04, 104),
                   n('kit', SHORTGUIRO, .005, .05, 100)], EVENT, 0.75),
    'tap':       ([n('kit', HIWOOD, 0, .05, 50)], UI - 1),
    'squeak':    ([n('kit', OPENCUICA, 0, .15, 70)], EVENT - 2),
    'dizzy':     (run('celesta', [89, 93, 89, 93, 89, 93], 0, .08, .25, 62) + [n('kit', MUTETRI, 0, .05, 30)], EVENT - 2),
    'getUp':     (run('kalimba', [67, 72, 77], 0, .06, .3, 76), EVENT),
}

names = list(SFX)

# Sounds heard on every tap: no bright top and no sharp start, so they are easy on the ears.
SOFT = {'click': 1600, 'tab': 1600, 'pen0': 4500, 'pen1': 4500, 'pen2': 4500,
        'throw': 7000, 'throwHard': 7000, 'bonk': 6000, 'bonkHard': 6000, 'primary': 3000, 'fall': 6000}

# Some sounds get a shaped layer mixed over the recorded instruments: air rushing past,
# bone cracks, paper under a pen. These are noise, shaped by hand.
import math
def noise_band(dur, f_of_t, amp_of_t, q=1.2, pan_of_t=lambda t: 0.0, sr=44100):
    out, lp, bp = [], 0.0, 0.0
    for i in range(int(dur * sr)):
        t = i / dur / sr
        f = 2 * math.sin(math.pi * min(f_of_t(t), sr / 6) / sr)
        x = random.random() * 2 - 1
        hp = x - lp - bp / q; bp += f * hp; lp += f * bp            # state-variable band-pass
        v, pan = bp * amp_of_t(t), pan_of_t(t)
        out += [v * (1 - pan), v * (1 + pan)]
    return out
def whoosh(dur, f0, f1, f2, amp):
    return noise_band(dur, lambda t: f0 + (f1 - f0) * min(1, t / .35) - (f1 - f2) * max(0, (t - .35) / .65),
                      lambda t: amp * math.sin(math.pi * t) ** 1.6, 1.4, lambda t: -0.6 + 1.2 * t)
def cracks(count, spread, amp, sr=44100):
    out = [0.0] * int((spread + 0.02) * sr) * 2
    for _ in range(count):
        at, a = int(random.random() * spread * sr), amp * (0.4 + random.random() * 0.6)
        prev = 0.0
        for j in range(int(0.004 * sr)):                             # a 4 ms snap: sharp, then gone
            x = random.random() * 2 - 1; v = (x - prev) * a * math.exp(-j / (0.0008 * sr)); prev = x
            k = (at + j) * 2
            if k + 1 < len(out): out[k] += v; out[k + 1] += v * 0.8
    return out
def at(layer, start, sr=44100):
    return [0.0] * int(start * sr) * 2 + layer
def wind_loop(length=2.0, overlap=0.5, sr=44100):
    # Steady rushing air, made to repeat without a seam: the end is blended into the start.
    a = noise_band(length + overlap, lambda t: 650 + 220 * math.sin(2 * math.pi * t * 3), lambda t: 0.5, 0.8,
                   lambda t: 0.25 * math.sin(2 * math.pi * t * 2))
    n, x = int(length * sr), int(overlap * sr)
    out = a[:n * 2]
    for i in range(x):
        w = i / x
        for c in range(2):
            out[i * 2 + c] = a[i * 2 + c] * w + a[(n + i) * 2 + c] * (1 - w)
    return out
LOOPS = {'fallWind'}
EXTRA = {
    'fallWind':  wind_loop,
    'throw':     lambda: at(whoosh(0.42, 500, 2200, 700, 0.9), 0.01),
    'throwHard': lambda: at(whoosh(0.75, 400, 2800, 600, 1.2), 0.01),
    'fall':      lambda: noise_band(1.8, lambda t: 500 + 900 * t, lambda t: 0.5 * min(1, t * 1.4) * min(1, (1 - t) * 6), 0.9,
                                    lambda t: 0.3 * math.sin(t * 9)),
    'bonk':      lambda: cracks(5, 0.05, 0.5),
    'bonkHard':  lambda: [a + b for a, b in zip(cracks(10, 0.09, 0.8) + [0.0] * 44100, at(cracks(3, 0.06, 0.4), 0.16) + [0.0] * 44100)],
    **{f'pen{i}': (lambda d=d: noise_band(d, lambda t: 3500, lambda t: 0.06 * math.sin(math.pi * t), 0.8)) for i, d in enumerate((.05, .07, .09))},
}
def soften(seg, cutoff):
    import math
    k = 1 - math.exp(-2 * math.pi * cutoff / 44100)
    out, ramp = seg[:], int(0.004 * 44100)
    for c in range(2):
        y1 = y2 = 0.0
        for i in range(c, len(out), 2):
            y1 += k * (out[i] - y1); y2 += k * (y1 - y2)          # two gentle low-pass steps
            out[i] = y2 * min(1, (i // 2) / ramp)                 # 4 ms soft start
    return out
tracks = {k: [] for k in INST}
for i, name in enumerate(names):
    for inst, note, t, length, vel in SFX[name][0]:
        tracks[inst].append((note, round((i * SLOT + t) * TPS), max(1, round(length * TPS)), vel))

def track_xml(inst):
    bank, patch, rev = INST[inst]
    notes = ''.join(f'<note pan="0" key="{m - 12}" vol="{round(v / 127 * 100)}" pos="{p}" len="{l}"/>'
                    for m, p, l, v in sorted(tracks[inst], key=lambda x: x[1]))
    return f'''
   <track muted="0" type="0" name={quoteattr(inst)} solo="0">
    <instrumenttrack pan="0" fxch="0" usemasterpitch="1" pitchrange="1" pitch="0" basenote="57" vol="100">
     <instrument name="sf2player">
      <sf2player src={quoteattr(SF2)} bank="{bank}" patch="{patch}" gain="1"
       reverbOn="1" reverbRoomSize="0.35" reverbDamping="0.5" reverbWidth="0.7" reverbLevel="{rev}" chorusOn="0"/>
     </instrument>
     <fxchain numofeffects="0" enabled="0"/>
    </instrumenttrack>
    <pattern muted="0" type="1" name={quoteattr(inst)} pos="0" steps="16">{notes}</pattern>
   </track>'''

mmp = f'''<?xml version="1.0"?>
<!DOCTYPE lmms-project>
<lmms-project version="1.0" creator="LMMS" creatorversion="1.2.2" type="song">
 <head timesig_numerator="4" mastervol="100" timesig_denominator="4" bpm="{BPM}" masterpitch="0"/>
 <song>
  <trackcontainer type="song">{''.join(track_xml(k) for k in INST if tracks[k])}
  </trackcontainer>
 </song>
</lmms-project>
'''
os.makedirs(os.path.join(ROOT, 'art'), exist_ok=True)
proj = os.path.join(ROOT, 'art', 'sfx.mmp')
with open(proj, 'w', encoding='utf-8') as f:
    f.write(mmp)

tmp = tempfile.gettempdir()
# --out DIR writes the sound file there instead of ui/ (to listen before it goes in the game).
import sys
OUT = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else os.path.join(ROOT, 'ui')
os.makedirs(OUT, exist_ok=True)
raw = os.path.join(tmp, 'sfx-lmms.wav')
subprocess.run([LMMS, 'render', proj, '--output', raw, '--format', 'wav', '--interpolation', 'sincbest'],
               check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

# Cut each sound out, trim the quiet tail, set its loudness, and join them with short gaps.
w = wave.open(raw); SR = w.getframerate(); CH = w.getnchannels(); SW = w.getsampwidth()
frames = w.readframes(w.getnframes()); w.close()
pcm = array.array('h' if SW == 2 else 'i', frames)
scale = 32768.0 if SW == 2 else 2147483648.0
GAP = int(0.25 * SR)
out, index = array.array('h'), {}
out.extend([0] * (GAP * 2))
for i, name in enumerate(names):
    a, b = int(i * SLOT * SR), int((i + 1) * SLOT * SR - 0.05 * SR)
    seg = [x / scale for x in pcm[a * CH:b * CH]]
    if name in EXTRA:
        layer = EXTRA[name]()
        ref = max(abs(x) for x in seg)                          # sized to the recorded part
        if ref < 1e-4: ref = 1.0                                # (a sound with no recorded part)
        seg = [x + (layer[k] * ref if k < len(layer) else 0) for k, x in enumerate(seg)]
    if name in SOFT: seg = soften(seg, SOFT[name])
    peak = max(1e-9, max(abs(x) for x in seg))
    # End where the sound has died down to about -34 dB (in 10 ms steps), with a cap per kind of sound.
    level = SFX[name][1]
    if name in LOOPS:                                           # a loop keeps its exact length, no fade
        end = int(SFX[name][2] * SR); peak = max(1e-9, max(abs(x) for x in seg[:end * CH]))
        gain = 10 ** (level / 20) / peak; start = len(out) // 2
        for k in range(end):
            out.append(int(max(-1, min(1, seg[k * CH] * gain)) * 32767)); out.append(int(max(-1, min(1, seg[k * CH + 1] * gain)) * 32767))
        index[name] = [round(start / SR, 5), round(end / SR, 5)]
        out.extend([0] * (GAP * 2))
        continue
    cap = SFX[name][2] if len(SFX[name]) > 2 else 0.7 if level <= UI + 2 else 1.6 if level < BIG else 2.6
    win = int(0.01 * SR)
    end = min(len(seg) // CH, int(cap * SR))
    while end > win and max(abs(x) for x in seg[(end - win) * CH:end * CH]) < peak * 0.02:
        end -= win
    end = min(len(seg) // CH, int(cap * SR), end + int(0.04 * SR))
    gain = 10 ** (level / 20) / peak
    fade = min(end // 3, int(0.12 * SR))
    start = len(out) // 2
    for k in range(end):
        g = gain * (min(1, (end - k) / fade))
        out.append(int(max(-1, min(1, seg[k * CH] * g)) * 32767))
        out.append(int(max(-1, min(1, seg[k * CH + 1] * g)) * 32767))
    index[name] = [round(start / SR, 4), round(end / SR, 4)]
    out.extend([0] * (GAP * 2))

joined = os.path.join(tmp, 'sfx-sprite.wav')
w = wave.open(joined, 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(out.tobytes()); w.close()
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', joined, '-codec:a', 'libmp3lame', '-b:a', '96k',
                os.path.join(OUT, 'sfx-sprite.mp3')], check=True)
with open(os.path.join(OUT, 'sfx-sprite.json'), 'w', encoding='utf-8') as f:
    json.dump(index, f, indent=0)
os.remove(joined)
print(len(index), 'sounds ->', OUT, round(len(out) / 2 / SR, 1), 's')
