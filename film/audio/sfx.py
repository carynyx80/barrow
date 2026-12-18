"""Barrow film sound design. Each cue from cues.json is realized here, sample accurate."""
import numpy as np
from dsp import (SR, N, stereo, place, tt, sine, butter, tv_filter, declick, env_ad, mtof,
                 freeverb_ir, convolve_reverb, interp_curve)
import instruments as ins
from score import chord_at, V


def mode_bank(freqs, taus, amps, length, phase_rng=None):
    n = int(length * SR)
    t = tt(n)
    y = np.zeros(n)
    for f, ta, a in zip(freqs, taus, amps):
        ph = phase_rng.uniform(0, 6.28) if phase_rng is not None else 0
        y += a * np.sin(2 * np.pi * f * t + ph) * np.exp(-t / ta)
    return y


def swish(dur, rng, f0, f1, q=1.2, peak=0.5, shape=2.0, stereo_out=True, f2=None):
    """Band passed noise sweep. peak = fraction of dur where the envelope peaks."""
    n = int(dur * SR)
    t = tt(n)
    x = rng.standard_normal((2, n)) if stereo_out else rng.standard_normal(n)
    if f2 is None:
        fc = f0 * (f1 / f0) ** (t / dur)
    else:
        tp = peak * dur
        fc = np.where(t < tp, f0 * (f1 / f0) ** (t / tp), f1 * (f2 / f1) ** ((t - tp) / (dur - tp)))
    y = tv_filter(x, fc, 'bp', q)
    tp = peak * dur
    e = np.where(t < tp, (t / tp) ** shape, np.exp(-((t - tp) / (dur - tp)) ** 1.0 * 4.0))
    return declick(y * e, 0.003, 0.02)


def impact(rng, big=1.0):
    n = int(3.5 * SR)
    t = tt(n)
    f = 73.42 * (1 + 0.9 * np.exp(-t / 0.035))           # tuned to D2
    sub = sine(f, n) * np.exp(-t / (0.7 * big)) * (1 - np.exp(-t / 0.0008))
    body = (0.35 * np.sin(2 * np.pi * 146.83 * t) + 0.22 * np.sin(2 * np.pi * 220.0 * t)) * np.exp(-t / 0.45)
    trans = butter(rng.standard_normal(n), 'lowpass', 3500, 2) * np.exp(-t / 0.012) * 0.6
    shimmer = ins.fm_bell(74, 0.25, tau=1.1, ratio=2.0, index=0.8, length=3.5)[:n] + \
        ins.fm_bell(81, 0.18, tau=1.0, ratio=2.0, index=0.6, length=3.5)[:n]
    y = np.tanh(1.2 * (sub * 0.9 + body)) / np.tanh(1.2) + trans + shimmer
    air = butter(rng.standard_normal(n), 'bandpass', [2000, 9000], 2) * np.exp(-t / 0.18) * 0.08
    return declick(y + air, 0.0003, 0.2)


def tick(rng, f=4200.0, length=0.04, tau=0.004, tone=2400.0, toneamp=0.4):
    n = int(length * SR)
    t = tt(n)
    x = butter(rng.standard_normal(n), 'bandpass', [f * 0.7, f * 1.4], 2) * np.exp(-t / tau)
    x += toneamp * np.sin(2 * np.pi * tone * t) * np.exp(-t / (tau * 1.5))
    return declick(x, 0.0002, 0.005)


def render(rng):
    sfx = stereo()
    rev = stereo()

    def put(sig, t, pan=0.0, gain=1.0, pre=0.0, send=0.0):
        place(sfx, sig, t, pan, gain, pre)
        if send > 0:
            place(rev, sig, t, pan, gain * send, pre)

    # 0.0 riser_start: soft swell from silence into 2.0 (cut exactly at 2.0)
    d = 2.0
    n = int(d * SR)
    t = tt(n)
    nz = tv_filter(rng.standard_normal((2, n)), 300 * (7000 / 300) ** (t / d), 'bp', 0.8)
    trem = 1 + 0.25 * np.sin(2 * np.pi * np.cumsum(4 + 10 * (t / d) ** 2) / SR)
    tone = (np.sin(2 * np.pi * 440.0 * (1 + 0.012 * t / d) * t) +
            0.6 * np.sin(2 * np.pi * 659.26 * (1 + 0.012 * t / d) * t) +
            0.3 * np.sin(2 * np.pi * 880.0 * (1 + 0.012 * t / d) * t)) * trem
    e = (t / d) ** 2.6
    riser = nz * e * 0.5 + np.vstack([tone, tone]) * e * 0.10
    riser = declick(riser, 0.05, 0.012)
    put(riser, 0.0, gain=0.55, send=0.25)

    # 0.5 pop: purple tile scales in (tuned blip, A5 to D6 glide)
    n = int(0.25 * SR)
    t = tt(n)
    f = 880 + (1174.66 - 880) * (1 - np.exp(-t / 0.012))
    pop = sine(f, n) * env_ad(n, 0.002, 0.045)
    pop += 0.3 * sine(2 * f, n) * env_ad(n, 0.001, 0.015)
    pop += butter(rng.standard_normal(n), 'highpass', 4000, 2) * np.exp(-t / 0.002) * 0.15
    put(declick(pop, 0.0003, 0.02), 0.5, 0.0, 0.28, send=0.35)

    # 0.9 swish_up: mountain wipes up 0.9 to 1.6
    su = swish(0.75, rng, 700, 6500, q=1.6, peak=0.7, shape=1.6)
    put(su, 0.9, gain=0.38, send=0.2)

    # 2.0 impact (slash cuts in)
    put(impact(rng, 1.0), 2.0, gain=0.42, send=0.5)

    # 2.2 to 3.2 type: soft key ticks for the six letters of the wordmark
    for i in range(6):
        tk = tick(rng, f=4300 * rng.uniform(0.9, 1.1), tone=2200 * rng.uniform(0.95, 1.08), toneamp=0.25)
        put(tk, 2.2 + 0.2 * i, -0.25 + 0.1 * i, 0.22 * rng.uniform(0.85, 1.0), send=0.08)

    # 4.0 to 7.5 bubbles: pitched pops on every beat
    notes = [74, 78, 81, 76, 83, 86, 81, 90]
    pans = [-0.5, 0.45, -0.2, 0.6, -0.6, 0.25, -0.35, 0.5]
    for i in range(8):
        f = float(mtof(notes[i]))
        n = int(0.18 * SR)
        t = tt(n)
        ff = f * (0.72 + 0.28 * (1 - np.exp(-t / 0.018)))
        b = sine(ff, n) * env_ad(n, 0.003, 0.04 * rng.uniform(0.85, 1.2))
        b += butter(rng.standard_normal(n), 'bandpass', [2500, 6000], 2) * np.exp(-t / 0.0015) * 0.12
        put(declick(b, 0.0005, 0.02), 4.0 + 0.5 * i, pans[i], 0.3 * rng.uniform(0.85, 1.0), send=0.2)

    # 8.0 crack: glassy fracture + falling debris
    n = int(1.2 * SR)
    t = tt(n)
    cr = np.zeros(n)
    for o, a in [(0.0, 1.0), (0.006, 0.6), (0.013, 0.8), (0.024, 0.45), (0.041, 0.3)]:
        i0 = int(o * SR)
        m = int(0.03 * SR)
        burst = butter(rng.standard_normal(m), 'highpass', 1800, 2) * np.exp(-tt(m) / 0.0025) * a
        cr[i0:i0 + m] += burst
    cr += mode_bank([1830, 2710, 3925, 5120, 6890], [0.06, 0.05, 0.04, 0.03, 0.02],
                    [0.25, 0.2, 0.18, 0.12, 0.08], 1.2, rng)
    cr += np.sin(2 * np.pi * 95 * t) * np.exp(-t / 0.06) * 0.5 * (1 - np.exp(-t / 0.001))
    put(declick(cr, 0.0002, 0.05), 8.0, 0.0, 0.2, send=0.4)
    fall = swish(0.8, rng, 3500, 3600, q=1.0, peak=0.15, shape=1.0, f2=350)
    fall = np.vstack([fall[0] * np.linspace(1.0, 0.4, fall.shape[1]), fall[1] * np.linspace(0.4, 1.0, fall.shape[1])])
    put(fall, 8.04, gain=0.22, send=0.3)

    # 10.0 / 10.5 / 11.0 slides: airy swishes, left, center, right
    for tc, p in [(10.0, -0.65), (10.5, 0.0), (11.0, 0.65)]:
        s = swish(0.5, rng, 500, 2600, q=0.9, peak=0.22, shape=1.5, f2=1200)
        s = s.mean(axis=0)
        put(s, tc, p, 0.42, pre=0.06, send=0.15)

    # 12.0 lock: mechanical double click + tonal hit
    n = int(2.5 * SR)
    t = tt(n)
    lk = np.zeros(n)
    for o, fc, a in [(0.0, 3200, 1.0), (0.022, 2100, 0.8)]:
        i0 = int(o * SR)
        m = int(0.05 * SR)
        tm = tt(m)
        c = butter(rng.standard_normal(m), 'bandpass', [fc * 0.7, fc * 1.5], 2) * np.exp(-tm / 0.004)
        c += mode_bank([fc * 0.83, fc * 1.27], [0.012, 0.008], [0.3, 0.2], 0.05)
        lk[i0:i0 + m] += c * a
    hit = np.zeros(n)
    for m_, a in [(62, 0.5), (69, 0.4), (74, 0.3)]:
        hit += ins.fm_bell(m_, a, tau=0.6, ratio=1.0, index=1.0, length=2.5)[:n]
    hit += np.sin(2 * np.pi * 73.42 * t) * np.exp(-t / 0.12) * 0.6 * (1 - np.exp(-t / 0.001))
    put(declick(lk * 0.8 + hit * 0.6, 0.0002, 0.1), 12.0, 0.0, 0.45, send=0.3)

    # 20.0 stamp: weighty, papery
    n = int(0.6 * SR)
    t = tt(n)
    f = 58 + 110 * np.exp(-t / 0.02)
    st = sine(f, n) * np.exp(-t / 0.11) * (1 - np.exp(-t / 0.0006))
    st += butter(rng.standard_normal(n), 'lowpass', 2600, 2) * np.exp(-t / 0.025) * 0.55
    st += butter(rng.standard_normal(n), 'bandpass', [3000, 7000], 2) * np.exp(-t / 0.004) * 0.25
    put(declick(np.tanh(1.5 * st), 0.0002, 0.05), 20.0, 0.0, 0.42, send=0.2)

    # 21.0 toggle: click, short upward glide, softer click
    n = int(0.25 * SR)
    t = tt(n)
    tg = np.zeros(n)
    tg += np.pad(tick(rng, 5200, 0.03, 0.003, 3000, 0.2), (0, n - int(0.03 * SR)))
    f = 880 * (1174.66 / 880) ** np.clip(t / 0.05, 0, 1)
    tg += 0.5 * sine(f, n) * env_ad(n, 0.004, 0.035)
    i0 = int(0.06 * SR)
    tg[i0:i0 + int(0.03 * SR)] += tick(rng, 4200, 0.03, 0.003, 2400, 0.15) * 0.5
    put(declick(tg, 0.0002, 0.02), 21.0, 0.2, 0.3, send=0.15)

    # 22.0 drop: short descending pre swish lands in a soft thud + plink (timer starts)
    pre = swish(0.22, rng, 3500, 900, q=1.0, peak=0.6, shape=1.5).mean(axis=0)
    put(pre, 22.0, 0.0, 0.25, pre=0.2)
    n = int(1.5 * SR)
    t = tt(n)
    f = 70 + 60 * np.exp(-t / 0.02)
    dp = sine(f, n) * np.exp(-t / 0.1) * 0.8 * (1 - np.exp(-t / 0.0008))
    dp += ins.fm_pluck(81, 0.5, decay=0.3, bright=0.6, length=1.5)[:n] * 0.6
    dp += ins.fm_bell(86, 0.2, tau=0.4, ratio=3.5, index=0.6, length=1.5)[:n]
    put(declick(dp, 0.0002, 0.05), 22.0, 0.0, 0.4, send=0.25)

    # 26.5 to 32.75 copy/fade taps, every half beat, alternating copy (bright, left) and fade (dark, right)
    times = [26.5 + 0.25 * k for k in range(26)]
    for k, tc in enumerate(times):
        c = chord_at(tc + 1e-4)
        vo = V[c[1]][:4]
        prog = k / 25
        if k % 2 == 0:   # copy: glassy, upper chord tone, climbs
            m = vo[(k // 2) % 4] + 24
            s = ins.fm_bell(m, 1.0, tau=0.09, ratio=3.0, index=0.9, length=0.4)
            s += tick(rng, 6000, 0.4, 0.002, 3000, 0.0) * 0.2
            pan = -0.3 + 0.05 * rng.normal()
            g = 0.16 + 0.08 * prog
        else:            # fade: rounder, lower, slight downward bend
            m = vo[(k // 2 + 2) % 4] + 12
            f0 = float(mtof(m))
            n = int(0.4 * SR)
            t = tt(n)
            f = f0 * 2 ** ((-0.8 * (1 - np.exp(-t / 0.03))) / 12)
            s = sine(f, n) + 0.4 * sine(2 * f, n) * np.exp(-t / 0.02)
            s = s * env_ad(n, 0.002, 0.07)
            s = butter(s, 'lowpass', 2500, 2)
            s = declick(s, 0.0003, 0.02)
            pan = 0.3 + 0.05 * rng.normal()
            g = 0.2 + 0.08 * prog
        put(s, tc, pan, g, send=0.12)

    # 33.0 to 34.5 countdown ticks (last one brighter)
    for i, tc in enumerate([33.0, 33.5, 34.0, 34.5]):
        n = int(0.12 * SR)
        t = tt(n)
        f = 1760.0 if i < 3 else 2349.3
        tk = (np.sin(2 * np.pi * f * t) + 0.5 * np.sin(2 * np.pi * f * 1.5 * t)) * env_ad(n, 0.0005, 0.018)
        tk += butter(rng.standard_normal(n), 'highpass', 3000, 2) * np.exp(-t / 0.0015) * 0.5
        tk += np.sin(2 * np.pi * 440 * t) * env_ad(n, 0.0005, 0.03) * 0.4
        put(declick(tk, 0.0002, 0.02), tc, 0.0, 0.2 + 0.03 * i, send=0.15)

    # 35.0 shut: decisive close, then space
    n = int(2.0 * SR)
    t = tt(n)
    f = 45 + 80 * np.exp(-t / 0.03)
    sh = sine(f, n) * np.exp(-t / 0.15) * (1 - np.exp(-t / 0.0006))
    sh += (np.sin(2 * np.pi * 73.42 * t) + 0.5 * np.sin(2 * np.pi * 110 * t)) * np.exp(-t / 0.25) * 0.35
    clk = butter(rng.standard_normal(n), 'bandpass', [900, 2600], 2) * np.exp(-t / 0.006) * 0.7
    puff = butter(rng.standard_normal(n), 'lowpass', 900, 2) * np.exp(-t / 0.12) * 0.25
    sh = np.tanh(1.3 * (sh + clk + puff))
    put(declick(sh, 0.0002, 0.3), 35.0, 0.0, 0.42, send=0.45)

    # 38.0 split: one tone becomes two, gliding apart left and right, over a soft swish
    n = int(2.5 * SR)
    t = tt(n)
    base = 880.0
    for target, p in [(739.99, -0.6), (1174.66, 0.6)]:
        f = base * (target / base) ** np.clip((t - 0.04) / 0.22, 0, 1)
        ph = 2 * np.pi * np.cumsum(f) / SR
        s = np.sin(ph + 0.8 * np.exp(-t / 0.25) * np.sin(3.5 * ph)) * np.exp(-t / 0.7) * (1 - np.exp(-t / 0.001))
        put(declick(s, 0.0003, 0.1), 38.0, p, 0.17, send=0.4)
    put(swish(0.45, rng, 800, 3000, q=1.0, peak=0.3, shape=1.4, f2=1500), 38.0, gain=0.18, pre=0.05)

    # 41.0 release: unlock click (low then high) + rising chime D6 F#6 A6
    n = int(0.1 * SR)
    ul = np.zeros(n)
    for o, fc, a in [(0.0, 2000, 0.8), (0.016, 3400, 1.0)]:
        i0 = int(o * SR)
        m = int(0.05 * SR)
        tm = tt(m)
        c = butter(rng.standard_normal(m), 'bandpass', [fc * 0.7, fc * 1.5], 2) * np.exp(-tm / 0.0035)
        ul[i0:i0 + m] += c * a
    put(declick(ul, 0.0002, 0.01), 41.0, 0.0, 0.32, send=0.15)
    for i, m in enumerate([86, 90, 93]):
        put(ins.fm_bell(m, 0.6, tau=0.9, ratio=3.5, index=0.7), 41.03 + 0.06 * i, -0.3 + 0.3 * i, 0.2, send=0.45)

    # 44.0 to 47.0 draw: subtle rising tone under the line
    d = 3.0
    n = int(d * SR)
    t = tt(n)
    f = 587.33 * (880.0 / 587.33) ** ((t / d) ** 1.2)
    dr = sine(f, n) + 0.25 * sine(2 * f, n)
    dr *= np.clip(t / 0.4, 0, 1) * np.clip((d - t) / 0.35, 0, 1)
    air = butter(rng.standard_normal(n), 'highpass', 6000, 2) * 0.15 * (t / d)
    dr = dr + air
    put(declick(dr, 0.01, 0.05), 44.0, np.linspace(-0.4, 0.4, n), 0.07, send=0.3)

    # 49.0 check: gentle confirm chime A5 then D6
    put(ins.fm_bell(81, 0.7, tau=0.7, ratio=1.0, index=0.9), 49.0, -0.1, 0.16, send=0.4)
    put(ins.fm_bell(86, 0.8, tau=0.9, ratio=1.0, index=0.9), 49.09, 0.1, 0.18, send=0.4)

    # 52.5 and 55.5 whooshes (peak exactly on the cue)
    for tc, p0, p1 in [(52.5, -0.8, 0.1), (55.5, 0.0, 0.85)]:
        w = swish(0.8, rng, 350, 3200, q=1.0, peak=0.4, shape=2.2, f2=900).mean(axis=0)
        put(w, tc, np.linspace(p0, p1, w.shape[0]), 0.5, pre=0.32, send=0.2)

    # 54.0 credit: classy coin, two metallic pings plus a soft body
    for i, (m, a) in enumerate([(95, 0.7), (100, 0.9)]):
        f = float(mtof(m))
        put(ins.fm_bell(m, a, tau=0.35, ratio=2.76, index=0.7, length=1.5), 54.0 + 0.065 * i, -0.1 + 0.2 * i, 0.12, send=0.4)
    put(ins.fm_pluck(74, 0.6, decay=0.3, bright=0.5, length=1.0), 54.0, 0.0, 0.2, send=0.2)

    # 58.0 end impact
    put(impact(rng, 1.3), 58.0, gain=0.45, send=0.6)

    # big impacts get a longer hall, everything else a short plate
    ir = freeverb_ir(3.2, room=0.84, damp=0.35, predelay=0.01, hp=250)
    sfx += convolve_reverb(rev, ir) * 0.35
    sfx = butter(sfx, 'highpass', 25, 2)
    fade = interp_curve([(0, 1), (62.9, 1), (63.96, 0), (64, 0)])
    return sfx * fade
