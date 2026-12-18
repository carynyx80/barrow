"""Barrow theme: music arrangement. 120 BPM, D major. Returns the music stem (2, N)."""
import numpy as np
from dsp import (SR, N, stereo, place, interp_curve, tv_filter, butter, chorus, pingpong,
                 convolve_reverb, duck_curve, declick, tt, env_asr)
import instruments as ins

BEAT = 0.5
BAR = 2.0

# upper structure voicings (MIDI); bass supplied separately
V = {
    'A9sus':    [55, 59, 62, 64],        # G3 B3 D4 E4
    'A13':      [55, 61, 64, 66],        # G3 C#4 E4 F#4
    'Dmaj9':    [57, 61, 64, 66],        # A3 C#4 E4 F#4
    'Bm9':      [57, 61, 62, 66],        # A3 C#4 D4 F#4
    'Gmaj9':    [57, 59, 62, 66],        # A3 B3 D4 F#4
    'Gmaj7#11': [57, 59, 61, 66],        # A3 B3 C#4 F#4
    'Em9':      [55, 59, 62, 66],        # G3 B3 D4 F#4
    'F#7sus':   [59, 61, 64, 66],        # B3 C#4 E4 F#4
    'F#7':      [58, 61, 64, 66],        # A#3 C#4 E4 F#4
    'Gm6':      [55, 58, 62, 64],        # G3 Bb3 D4 E4 (borrowed iv)
    'Dfinal':   [50, 57, 62, 64, 66, 69, 73],  # D3 A3 D4 E4 F#4 A4 C#5
}

# (time, chord, bass midi, pad attack)
CHORDS = [
    (0.0, 'A9sus', None, 1.7),
    (2.0, 'Dmaj9', 38, 0.02),
    (4.0, 'Bm9', 35, 0.25),
    (6.0, 'Gmaj7#11', 31, 0.25),
    (8.0, 'Em9', 28, 0.06),
    (9.0, 'A9sus', 33, 0.2),
    (10.0, 'Gmaj9', 31, 0.05),
    (12.0, 'Dmaj9', 38, 0.03),
    (14.0, 'Bm9', 35, 0.15),
    (16.0, 'Gmaj9', 31, 0.15),
    (17.0, 'A9sus', 33, 0.15),
    (18.0, 'Dmaj9', 38, 0.08),
    (20.0, 'Bm9', 35, 0.12),
    (22.0, 'Gmaj9', 31, 0.12),
    (24.0, 'A9sus', 33, 0.12),
    (25.0, 'A13', 33, 0.12),
    (26.0, 'Bm9', 35, 0.05),
    (28.0, 'Gmaj7#11', 31, 0.1),
    (30.0, 'Em9', 28, 0.1),
    (32.0, 'F#7sus', 30, 0.1),
    (33.0, 'F#7', 30, 0.1),
    (35.0, None, None, 0),
    (36.0, 'Gmaj9', 31, 0.55),
    (38.0, 'Dmaj9', 30, 0.3),     # D/F#
    (40.0, 'Em9', 28, 0.3),
    (42.0, 'A9sus', 33, 0.3),
    (43.0, 'A13', 33, 0.2),
    (44.0, 'Dmaj9', 38, 0.4),
    (46.0, 'Bm9', 35, 0.4),
    (48.0, 'Gmaj9', 31, 0.4),
    (50.0, 'A9sus', 33, 0.4),
    (51.0, 'A13', 33, 0.3),
    (52.0, 'Bm9', 35, 0.2),
    (54.0, 'Gmaj9', 31, 0.2),
    (56.0, 'A9sus', 33, 0.2),
    (57.0, 'A13', 33, 0.2),
    (58.0, 'Dmaj9', 38, 0.02),
    (60.0, 'Gmaj9', 31, 0.3),
    (61.0, 'Gm6', 31, 0.3),
    (62.0, 'Dfinal', 38, 0.05),
    (64.0, None, None, 0),
]

# Barrow signature hook (beats from downbeat, midi, length in beats): A4 D5 E5 A5 F#5
HOOK = [(0.0, 69, 0.5), (0.5, 74, 0.5), (1.0, 76, 1.0), (2.0, 81, 1.0), (3.0, 78, 3.0)]


def chord_at(t):
    cur = CHORDS[0]
    for c in CHORDS:
        if c[0] <= t + 1e-9:
            cur = c
    return cur


def segments():
    segs = []
    for i in range(len(CHORDS) - 1):
        t0, name, bass, att = CHORDS[i]
        t1 = CHORDS[i + 1][0]
        if name is None:
            continue
        segs.append((t0, t1, name, bass, att))
    return segs


def kick_times():
    ks = [10.0, 11.0]
    ks += [12.0 + 0.5 * i for i in range(int((35.0 - 12.0) / 0.5))]
    ks += [38.0, 39.0, 40.0, 41.0, 42.0, 43.0]
    ks += [44.0, 46.0, 48.0, 50.0]
    ks += [52.0 + 0.5 * i for i in range(12)]
    ks += [60.0]
    return ks


def render(rng, seed_report=None):
    music = stereo()
    rev_send = stereo()
    dly_send = stereo()

    # ------------------------------------------------------------ PADS
    pad = stereo()
    for (t0, t1, name, bass, att) in segments():
        dur = t1 - t0
        rel = 0.5
        if t1 == 35.0:
            rel = 0.03
        if name == 'Dfinal':
            rel = 0.0
        vo = V[name]
        for k, m in enumerate(vo):
            g = 1.0 if k < 4 else 0.7
            sig = ins.pad_note(m, dur if name != 'Dfinal' else 2.0, rel, rng, attack=att)
            # layer an octave-up soft voice on the top note for air
            place(pad, sig * g * 0.22, t0)
        if bass is not None:
            low = ins.pad_note(bass + 12, dur if name != 'Dfinal' else 2.0, rel, rng, attack=att, width=0.6)
            place(pad, low * 0.16, t0)
        # airy top: top voice an octave up, quieter
        top = ins.pad_note(vo[-1] + 12, dur if name != 'Dfinal' else 2.0, rel, rng, attack=max(att, 0.2))
        place(pad, top * 0.07, t0)

    cutoff = interp_curve([
        (0.0, 220), (1.6, 700), (1.98, 1300), (2.0, 2600), (3.6, 1900),
        (4.0, 800), (7.9, 1300), (8.0, 650), (9.0, 900), (9.95, 2400),
        (10.0, 2200), (11.9, 2800), (12.0, 3400), (18.0, 3000), (25.9, 3800),
        (26.0, 3400), (34.95, 6500), (35.0, 6500), (36.0, 1200), (38.0, 2400),
        (44.0, 2300), (46.0, 1700), (51.9, 1900), (52.0, 1500), (57.95, 5200),
        (58.0, 3600), (60.0, 3000), (62.0, 3300), (64.0, 900)], log=True)
    pad = tv_filter(pad, cutoff, 'lp', 0.9)
    pad = butter(pad, 'highpass', 110, 2)
    pad = chorus(pad)
    padgain = interp_curve([
        (0, 1.0), (2.0, 1.0), (4.0, 0.8), (10.0, 0.95), (26.0, 1.0), (35.0, 1.0),
        (36.0, 1.0), (44.0, 0.8), (52.0, 0.85), (58.0, 1.0), (64.0, 1.0)])
    duck = duck_curve(kick_times(), depth=0.45, tau=0.14)
    pad = pad * padgain * duck
    # hard stop at 35.0 (clean break) and a warm return at 36.0
    gate = np.ones(N)
    a, b = int(34.985 * SR), int(35.0 * SR)
    gate[a:b] = np.linspace(1, 0, b - a)
    gate[b:int(36.0 * SR)] = 0
    pad *= gate
    music += pad * 0.55
    rev_send += pad * 0.18

    # ------------------------------------------------------------ SUB BASS
    bassbus = stereo()

    def bnote(t, dur, vel, att=0.006):
        c = chord_at(t + 1e-4)
        if c[2] is None:
            return
        s = ins.sub_bass(c[2], dur, vel, attack=att)
        place(bassbus, s, t)

    bnote(2.0, 1.9, 0.9)
    for i in range(12):  # scene 2: soft 8th heartbeat
        t = 4.0 + 0.5 * i
        bnote(t, 0.18, 0.5)
        bnote(t + 0.25, 0.12, 0.3)
    bnote(8.0, 0.9, 0.8)
    bnote(9.0, 0.9, 0.6)
    bnote(10.0, 1.9, 0.75, att=0.03)
    # groove pattern (eighth slots) 12 -> 35
    pat = [(0, 0.45, 1.0), (3, 0.2, 0.7), (4, 0.45, 0.9), (6, 0.2, 0.65), (7, 0.2, 0.75)]
    for bar in range(6, 17 + 1):
        t0 = bar * BAR
        if t0 >= 35.0:
            break
        for slot, dur, vel in pat:
            t = t0 + slot * 0.25
            if t >= 34.99:
                continue
            dd = min(dur, 35.0 - t - 0.02)
            bnote(t, dd, vel * (0.9 + 0.1 * rng.random()))
    # resolve 36 -> 44 : longer notes
    for t, d in [(36.0, 1.9), (38.0, 1.4), (39.5, 0.45), (40.0, 1.9), (42.0, 0.95), (43.0, 0.95)]:
        bnote(t, d, 0.85, att=0.02)
    # trust 44 -> 52: whole/half notes, softer
    for t, d in [(44.0, 1.9), (46.0, 1.9), (48.0, 1.9), (50.0, 0.95), (51.0, 0.95)]:
        bnote(t, d, 0.7, att=0.03)
    # build 52 -> 58: eighth pump
    for i in range(24):
        t = 52.0 + 0.25 * i
        if i % 2 == 0:
            bnote(t, 0.2, 0.9)
        else:
            bnote(t, 0.17, 0.6 + 0.3 * i / 24)
    for t, d in [(58.0, 1.9), (60.0, 0.95), (61.0, 0.95)]:
        bnote(t, d, 0.9, att=0.01)
    # final D: long decaying
    fs = ins.sub_bass(38, 1.9, 0.9, rel=0.1, attack=0.01) * np.exp(-tt(int(2.0 * SR)) / 0.9)
    place(bassbus, fs, 62.0)
    bduck = duck_curve(kick_times(), depth=0.35, tau=0.09)
    bassbus *= bduck
    bassbus = butter(bassbus, 'lowpass', 900, 2)
    bassbus = butter(bassbus, 'highpass', 28, 2)
    music += bassbus * 0.17

    # ------------------------------------------------------------ PLUCKS: hook + arps
    pl = stereo()

    def hook(t0, vel=1.0, pan=0.0, bright=1.0, oct_layer=True):
        for b, m, ln in HOOK:
            t = t0 + b * BEAT
            v = vel * (0.95 + 0.05 * rng.random())
            s = ins.fm_pluck(m, v, decay=0.35 + 0.18 * ln, bright=bright, rng=rng)
            place(pl, s * 0.6, t, pan)
            if oct_layer:
                s2 = ins.fm_bell(m + 12, v * 0.18, tau=0.5, ratio=2.0, index=0.6)
                place(pl, s2, t, pan)

    hook(2.0, 1.0)
    hook(12.0, 0.6, bright=0.8, oct_layer=False)
    hook(36.0, 0.7, bright=0.7)
    hook(58.0, 1.0)

    seq = [0, 2, 1, 3, 2, 0, 3, 1]

    def arp(t0, t1, step, vel, offset=0.0, oct=12, decay=0.22, bright=0.7, swing_pan=0.35):
        k = 0
        t = t0 + offset
        while t < t1 - 1e-6:
            c = chord_at(t + 1e-4)
            if c[1] is not None:
                vo = V[c[1]][:4]
                m = vo[seq[k % len(seq)]] + oct
                v = vel * (0.8 + 0.25 * rng.random()) * (1.0 if (k % 4 == 0) else 0.85)
                s = ins.fm_pluck(m, v, decay=decay, bright=bright, rng=rng, length=0.8)
                pan = swing_pan * np.sin(k * 0.9)
                place(pl, s * 0.35, t + rng.normal(0, 0.002), pan)
            k += 1
            t += step

    # scene 2 tense muted pulse (filtered later by low brightness)
    arp(4.0, 8.0, 0.5, 0.45, oct=0, decay=0.09, bright=0.35, swing_pan=0.2)
    arp(14.0, 26.0, 0.25, 0.55)
    arp(26.0, 33.0, 0.25, 0.5, offset=0.125, oct=12, decay=0.15, bright=0.8)
    arp(33.0, 35.0, 0.125, 0.45, oct=12, decay=0.12, bright=0.9)
    arp(38.0, 44.0, 0.5, 0.45, oct=12, decay=0.35, bright=0.5)
    arp(52.0, 56.0, 0.25, 0.45, oct=12, decay=0.2)
    arp(56.0, 58.0, 0.125, 0.45, oct=12, decay=0.14, bright=0.9)
    # final rolled pluck chord
    for i, m in enumerate([62, 66, 69, 74, 78]):
        s = ins.fm_pluck(m, 0.55, decay=0.9, bright=0.6, rng=rng, length=2.0)
        place(pl, s * 0.5, 62.0 + 0.035 * i, -0.4 + 0.2 * i)
    pl = pl * gate
    music += pl * 0.62
    rev_send += pl * 0.35
    dly_send += pl * 0.32

    # ------------------------------------------------------------ EP + BELLS (resolve and trust)
    ep = stereo()
    comp = []
    for t in [36.0, 38.0, 40.0, 42.0, 43.0]:
        comp.append((t, 0.55))
    for t in [44.0, 45.5, 46.0, 47.5, 48.0, 49.5, 50.0, 51.0, 51.5]:
        comp.append((t, 0.6 if t % 2 == 0 else 0.38))
    for t, v in comp:
        c = chord_at(t + 1e-4)
        for i, m in enumerate(V[c[1]][:4]):
            s = ins.fm_ep(m + 12, v * (0.85 + 0.2 * rng.random()), dur=1.2, rel=0.5)
            place(ep, s * 0.22, t + 0.012 * i, -0.3 + 0.2 * i)
    # bell statement of the hook in the trust section, slower
    bell_line = [(44.0, 81), (44.5, 86), (45.0, 88), (46.0, 93), (47.0, 90),
                 (48.0, 88), (48.5, 86), (50.0, 85), (50.5, 88), (51.0, 90)]
    for t, m in bell_line:
        s = ins.fm_bell(m - 12, 0.5 * (0.9 + 0.15 * rng.random()), tau=1.0, ratio=3.5, index=0.9)
        place(ep, s * 0.32, t, 0.15)
    music += ep * 0.75
    rev_send += ep * 0.4
    dly_send += ep * 0.15

    # ------------------------------------------------------------ DRUMS
    dr = stereo()
    for t in kick_times():
        v = 0.55 if 44.0 <= t < 52.0 else (0.75 if t < 12.0 or 38.0 <= t < 44.0 else 0.95)
        place(dr, ins.kick(v, rng) * 0.6, t)
    # claps on 2 and 4 from 12 to 35 and 52 to 58
    for bar0 in list(np.arange(12.0, 35.0, 2.0)) + list(np.arange(52.0, 58.0, 2.0)):
        for off in (0.5, 1.5):
            t = bar0 + off
            if t < 35.0:
                place(dr, ins.clap(0.7 * (0.9 + 0.15 * rng.random()), rng), t, 0.05)
    for bar0 in np.arange(38.0, 44.0, 2.0):
        for off in (0.5, 1.5):
            place(dr, ins.rim(0.6, rng), bar0 + off, 0.25)
    # hats
    def hats(t0, t1, step, vel, offbeat_accent=True, tau=0.022, pan=0.3, every=None):
        k = 0
        t = t0
        while t < t1 - 1e-6:
            pos = (t / 0.25)
            off = abs(pos - round(pos)) < 1e-6 and int(round(pos)) % 2 == 1
            v = vel * (1.0 if (off and offbeat_accent) else 0.6) * (0.85 + 0.25 * rng.random())
            place(dr, ins.hat(v, rng, tau=tau), t + rng.normal(0, 0.0018), pan + 0.05 * rng.normal())
            k += 1
            t += step
    hats(10.25, 12.0, 0.5, 0.5)
    hats(12.25, 18.0, 0.5, 0.6)
    hats(18.0, 26.0, 0.25, 0.6)
    hats(26.0, 35.0, 0.125, 0.55, tau=0.018)
    hats(38.25, 44.0, 0.5, 0.45)
    hats(52.0, 56.0, 0.25, 0.55)
    hats(56.0, 58.0, 0.125, 0.5, tau=0.016)
    # open hats on the and of 4 in the groove
    for bar0 in np.arange(18.0, 34.0, 2.0):
        place(dr, ins.hat(0.45, rng, tau=0.12, length=0.4), bar0 + 1.75, -0.25)
    # shakers
    for i in range(16):
        t = 4.0 + 0.25 * i
        place(dr, ins.shaker(0.35 + 0.15 * (i % 2), rng), t, -0.35)
    for i in range(8):
        t = 8.0 + 0.25 * i
        place(dr, ins.shaker(0.3 + 0.07 * i, rng), t, -0.35)
    for i in range(16):
        t = 22.0 + 0.25 * i
        place(dr, ins.shaker(0.35, rng), t + 0.125, -0.4)
    for i in range(32):
        t = 44.0 + 0.5 * i / 2 * 2
        if t >= 52.0:
            break
        place(dr, ins.shaker(0.25 if i % 2 else 0.35, rng), 44.25 + 0.5 * i, -0.3)
    # restrained snare/clap roll into the end card
    roll = [(56.0 + 0.5 * i, 0.25) for i in range(2)] + [(57.0 + 0.25 * i, 0.3) for i in range(2)] + \
           [(57.5 + 0.125 * i, 0.32 + 0.05 * i) for i in range(4)]
    for t, v in roll:
        place(dr, ins.clap(v, rng), t, 0.0)
    dr = dr * gate
    music += dr * 0.6
    rev_send += dr * 0.07

    # ------------------------------------------------------------ RISERS (music)
    rz = stereo()
    r1 = ins.noise_riser(1.0, rng, 500, 6000)
    place(rz, declick(r1, 0.01, 0.01) * 0.12, 9.0)
    r2 = ins.noise_riser(2.0, rng, 600, 9000)
    place(rz, declick(r2, 0.01, 0.004) * 0.14, 33.0)
    r3 = ins.noise_riser(2.0, rng, 400, 9000)
    place(rz, declick(r3, 0.01, 0.004) * 0.14, 56.0)
    music += rz
    rev_send += rz * 0.2

    # ------------------------------------------------------------ FX returns
    from dsp import freeverb_ir
    ir = freeverb_ir(3.0, room=0.78, damp=0.4, predelay=0.014)
    music += convolve_reverb(rev_send, ir) * 0.32
    dly = pingpong(dly_send, 0.375, 0.35, 6, 4500)
    music += dly * 0.25

    # section mix automation (energy arc)
    arc = interp_curve([(0, 0.85), (3.9, 0.85), (4.0, 0.95), (9.9, 0.95), (10.0, 0.88), (17.9, 0.9), (18.0, 0.95), (25.9, 0.97),
                        (26.0, 1.1), (35.0, 1.18), (36.0, 0.9), (43.9, 0.9), (44.0, 0.78), (51.9, 0.8),
                        (52.0, 0.92), (57.9, 1.08), (58.0, 1.0), (64.0, 1.0)])
    music *= arc
    # final tail shaping: last chord rings, fade to true digital silence at 64.0
    fade = interp_curve([(0, 1), (62.9, 1), (63.96, 0), (64, 0)])
    music *= fade ** 1.5
    return music
