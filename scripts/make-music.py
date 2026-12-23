"""Makes the game's background song "Rayig" (رايق: calm, at ease) with LMMS.

Writes art/rayig.mmp, an LMMS project you can open and change in LMMS, then has
LMMS export it and ffmpeg trim it into ui/music-rayig.mp3: a 48 s loop with no seam.
Instruments are real recordings from the GeneralUser GS SoundFont: nylon guitar
(the oud-like lead), Rhodes, upright bass, congas and bongos in a 3+3+2 daluka feel.
Notes are played a little loose, like a person, not perfectly on the grid.

Needs LMMS, ffmpeg and the SoundFont. Run: python scripts/make-music.py
"""
import os, random, subprocess, tempfile
from xml.sax.saxutils import quoteattr

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SF2 = os.path.expanduser('~/Music/soundfonts/GeneralUser-GS.sf2').replace('\\', '/')
LMMS = os.environ.get('LMMS', r'C:\Program Files\LMMS\lmms.exe')
BPM, BARS = 80, 16
BAR, E = 192, 24                    # LMMS ticks: 192 a bar, 24 an eighth note
KEY = -12                           # LMMS key = MIDI note - 12
random.seed(249)

# Lead: 0 = rest, -1 = hold the note before. F major pentatonic (F G A C D).
MEL = [
    [72,-1,69,-1,67,69,-1,0], [65,-1,-1,-1,0,62,65,67], [69,-1,72,-1,74,-1,72,69], [67,-1,-1,-1,-1,0,0,0],
    [72,-1,69,-1,67,69,-1,72], [74,-1,-1,77,74,-1,72,-1], [69,-1,67,-1,65,-1,67,69], [65,-1,-1,-1,-1,-1,0,0],
    [0,0,77,-1,74,-1,72,-1], [74,-1,72,69,-1,-1,0,0], [0,0,69,-1,72,-1,74,77], [79,-1,77,-1,74,-1,-1,0],
    [72,-1,74,-1,72,69,-1,67], [69,-1,-1,-1,0,65,67,69], [72,-1,69,-1,67,-1,65,-1], [65,-1,-1,-1,-1,-1,-1,0]]
CHORDS = [[53,57,60,64,67], [50,53,57,60,64], [46,50,53,57,60], [48,53,55,58,62]]   # Fmaj9 Dm9 Bbmaj9 C9sus
BASS = [41, 38, 46, 43]
SW = 3                              # swing: off-beat eighths a little late (ticks)

def human(pos, spread=1):
    return pos + random.randint(-spread, spread)

def vel(v, spread=8):
    return max(20, min(127, v + random.randint(-spread, spread)))

tracks = {'lead': [], 'keys': [], 'bass': [], 'drums': []}
for loop in range(1):                                 # one loop; copied twice below
    for b in range(BARS):
        T, c, partB = b * BAR, b % 4, b >= 8
        for j, m in enumerate(CHORDS[c]):                 # a soft, slightly rolled chord
            tracks['keys'].append((m, human(T + j * 2), BAR - 8, vel(52 - j * 3, 5)))
        tracks['bass'].append((BASS[c], human(T), E * 4 + 12, vel(92, 6)))
        tracks['bass'].append((BASS[c] + (7 if c == 1 else 0), human(T + E * 5 + SW), E * 2 + 8, vel(74, 6)))
        # daluka-style 3+3+2: low conga on 1 and on the 4th eighth, slap on the 7th
        d = tracks['drums']
        d.append((64, human(T), 12, vel(96, 6)))
        d.append((64, human(T + E * 3 + SW), 12, vel(80, 6)))
        d.append((62, human(T + E * 6), 12, vel(78, 6)))
        if partB or b % 2:
            d.append((60, human(T + E * 2), 8, vel(52, 8)))
            d.append((61, human(T + E * 7 + SW), 8, vel(58, 8)))
        for s in range(8):                                 # shaker, soft, a little swung
            d.append((70, human(T + s * E + (SW if s % 2 else 0)), 6, vel(46 if s % 2 else 60, 6)))
        row = MEL[b]
        for s in range(8):
            if row[s] <= 0: continue
            n = 1
            while s + n < 8 and row[s + n] == -1: n += 1
            if s + n == 8 and b + 1 < BARS and MEL[b + 1][0] == -1: n += 1
            accent = 92 if s in (0, 3, 6) else 80
            tracks['lead'].append((row[s], human(T + s * E + (SW if s % 2 else 0)), n * E - 3, vel(accent, 7)))

# The loop is played twice, note for note, and the export keeps the second pass, so the end
# leads into the start exactly. A note pushed just before the start moves to the loop's end.
LOOP_T = BAR * BARS
for k in tracks:
    tracks[k] = [(m, p % LOOP_T + i * LOOP_T, l, v) for m, p, l, v in tracks[k] for i in range(2)]

# name, GM bank, patch, track volume, pan, sf2 reverb
INSTR = {
    'lead':  ('Oud (nylon guitar)', 0, 24, 88, -15),
    'keys':  ('Rhodes', 0, 4, 62, 12),
    'bass':  ('Upright bass', 0, 32, 92, 0),
    'drums': ('Hand drums', 128, 0, 70, 5),
}

def track_xml(key):
    name, bank, patch, vol, pan = INSTR[key]
    notes = ''.join(f'<note pan="0" key="{m + KEY}" vol="{round(v / 127 * 100)}" pos="{p}" len="{l}"/>'
                    for m, p, l, v in sorted(tracks[key], key=lambda n: n[1]))
    return f'''
   <track muted="0" type="0" name={quoteattr(name)} solo="0">
    <instrumenttrack pan="{pan}" fxch="0" usemasterpitch="1" pitchrange="1" pitch="0" basenote="57" vol="{vol}">
     <instrument name="sf2player">
      <sf2player src={quoteattr(SF2)} bank="{bank}" patch="{patch}" gain="1"
       reverbOn="1" reverbRoomSize="0.55" reverbDamping="0.4" reverbWidth="0.8" reverbLevel="0.55"
       chorusOn="0" chorusNum="3" chorusLevel="1" chorusSpeed="0.3" chorusDepth="8"/>
     </instrument>
     <fxchain numofeffects="0" enabled="0"/>
    </instrumenttrack>
    <pattern muted="0" type="1" name={quoteattr(name)} pos="0" steps="16">{notes}</pattern>
   </track>'''

mmp = f'''<?xml version="1.0"?>
<!DOCTYPE lmms-project>
<lmms-project version="1.0" creator="LMMS" creatorversion="1.2.2" type="song">
 <head timesig_numerator="4" mastervol="100" timesig_denominator="4" bpm="{BPM}" masterpitch="0"/>
 <song>
  <trackcontainer type="song">{''.join(track_xml(k) for k in INSTR)}
  </trackcontainer>
  <timeline lp0pos="0" lp1pos="{BAR * BARS * 2}" lpstate="0"/>
 </song>
</lmms-project>
'''
os.makedirs(os.path.join(ROOT, 'art'), exist_ok=True)
proj = os.path.join(ROOT, 'art', 'rayig.mmp')
with open(proj, 'w', encoding='utf-8') as f:
    f.write(mmp)

loop_s = BARS * 4 * 60 / BPM
wav = os.path.join(tempfile.gettempdir(), 'rayig-lmms.wav')
subprocess.run([LMMS, 'render', proj, '--output', wav, '--format', 'wav',
                '--samplerate', '44100', '--interpolation', 'sincbest', ], check=True)
# Keep the second pass (so ringing notes and reverb carry over the seam), warm it a little
# like tape (soft top end, a touch of low warmth), and save as MP3.
out = os.path.join(ROOT, 'ui', 'music-rayig.mp3')
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-af',
                f'atrim={loop_s}:{loop_s * 2},asetpts=N/SR/TB,lowpass=f=9000,bass=g=2:f=120,'
                'acompressor=threshold=-18dB:ratio=2:attack=20:release=200,loudnorm=I=-18:TP=-2:LRA=11',
                '-ar', '44100', '-codec:a', 'libmp3lame', '-b:a', '160k', out], check=True)
os.remove(wav)
print('art/rayig.mmp and ui/music-rayig.mp3, loop', loop_s, 's')
