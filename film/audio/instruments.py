"""Synth voices: pad, FM pluck, FM electric piano, FM bell, sub bass, drums."""
import numpy as np
from dsp import (SR, TWO_PI, tt, sine, polyblep_saw, butter, declick, env_ad, env_asr, mtof,
                 noise, tv_filter)


def pad_note(midi, dur, rel, rng, attack=0.3, width=1.0):
    """Stereo detuned saw stack (3 per side), unfiltered (bus filter applied later)."""
    f = float(mtof(midi))
    n = int((dur + rel) * SR)
    detL = np.array([-9.0, 2.5, 12.0]) * width
    detR = np.array([-12.0, -2.0, 8.0]) * width
    out = np.zeros((2, n))
    # slow per-voice drift (analog feel)
    t = tt(n)
    for c, dets in enumerate((detL, detR)):
        for d in dets:
            drift = 1 + 0.0008 * np.sin(TWO_PI * rng.uniform(0.05, 0.2) * t + rng.uniform(0, 6.28))
            out[c] += polyblep_saw(f * 2 ** (d / 1200) * drift, n, rng.random())
    out /= 3.0
    e = env_asr(n, attack, dur, rel)
    return out * e


def fm_pluck(midi, vel=1.0, decay=0.55, bright=1.0, rng=None, length=None):
    f = float(mtof(midi))
    length = length or max(decay * 5, 0.4)
    n = int(length * SR)
    t = tt(n)
    I = bright * (2.2 * vel + 0.6) * np.exp(-t / 0.07) + 0.25 * bright
    mod = np.sin(TWO_PI * f * t)
    y = np.sin(TWO_PI * f * t + I * mod)
    # octave partial for sparkle, decays faster
    y += 0.22 * np.sin(TWO_PI * 2 * f * t + 0.5 * I * mod) * np.exp(-t / (decay * 0.35))
    env = (1 - np.exp(-t / 0.0015)) * np.exp(-t / decay)
    y = y * env
    if rng is not None:
        pick = butter(rng.standard_normal(n), 'highpass', 3000, 2) * np.exp(-t / 0.0025) * 0.08 * bright
        y = y + pick
    return declick(y * vel, 0.0005, 0.02)


def fm_ep(midi, vel=1.0, dur=1.5, rel=0.4):
    f = float(mtof(midi))
    n = int((dur + rel) * SR)
    t = tt(n)
    I = (1.6 * vel + 0.3) * np.exp(-t / 0.3) + 0.15
    y = np.sin(TWO_PI * f * t + I * np.sin(TWO_PI * f * t))
    tine = 0.12 * vel * np.sin(TWO_PI * f * t + 0.8 * np.sin(TWO_PI * 14 * f * t)) * np.exp(-t / 0.025)
    env = (1 - np.exp(-t / 0.003)) * np.exp(-t / 1.3) * env_asr(n, 0.0, dur, rel)
    return declick((y * env + tine) * vel, 0.0005, 0.01)


def fm_bell(midi, vel=1.0, tau=1.2, ratio=3.5, index=1.2, length=None, f=None):
    f = float(mtof(midi)) if f is None else f
    length = length or tau * 5
    n = int(length * SR)
    t = tt(n)
    I = index * np.exp(-t / (tau * 0.35))
    y = np.sin(TWO_PI * f * t + I * np.sin(TWO_PI * f * ratio * t))
    y += 0.35 * np.sin(TWO_PI * 2.0 * f * t) * np.exp(-t / (tau * 0.4))
    y += 0.12 * np.sin(TWO_PI * 3.01 * f * t) * np.exp(-t / (tau * 0.2))
    env = (1 - np.exp(-t / 0.0012)) * np.exp(-t / tau)
    return declick(y * env * vel, 0.0005, 0.02)


def sub_bass(midi, dur, vel=1.0, rel=0.04, attack=0.006):
    f = float(mtof(midi))
    n = int((dur + rel) * SR)
    t = tt(n)
    ph = TWO_PI * f * t
    y = np.sin(ph) + 0.28 * np.sin(2 * ph) + 0.08 * np.sin(3 * ph)
    y = np.tanh(1.3 * y) / np.tanh(1.3)
    e = env_asr(n, attack, dur, rel)
    return y * e * vel


# ---------------------------------------------------------------- drums
def kick(vel=1.0, rng=None, f_end=54.0, tone=1.0):
    n = int(0.55 * SR)
    t = tt(n)
    f = f_end + 115 * np.exp(-t / 0.028) + 30 * np.exp(-t / 0.12)
    y = sine(f, n) * np.exp(-t / 0.26) * (1 - np.exp(-t / 0.0006))
    if rng is not None:
        click = butter(rng.standard_normal(n), 'bandpass', [1500, 6000], 2) * np.exp(-t / 0.0018) * 0.18 * tone
        y = y + click
    return declick(np.tanh(1.4 * y) / np.tanh(1.4) * vel, 0.0002, 0.03)


def hat(vel, rng, tau=0.022, length=0.12, bright=1.0):
    n = int(length * SR)
    t = tt(n)
    x = rng.standard_normal(n)
    # metallic component: 6 square-ish partials (classic ratios), band limited by highpass
    fr = np.array([205.3, 304.4, 369.6, 522.7, 540, 800]) * 13.2
    # band limited square-ish partials (fundamental + 3rd + 5th below Nyquist margin): no aliasing
    met = np.zeros(n)
    for fx in fr:
        ph = rng.uniform(0, 6)
        for h in (1, 3, 5):
            if fx * h < 20000:
                met += np.sin(TWO_PI * fx * h * t + h * ph) / h
    met /= 6
    y = 0.75 * x + 0.35 * met
    y = butter(y, 'highpass', 7200 * bright, 4)
    y = y * np.exp(-t / tau) * (1 - np.exp(-t / 0.0004))
    return declick(y * vel * 0.5, 0.0002, 0.01)


def shaker(vel, rng, length=0.11):
    n = int(length * SR)
    t = tt(n)
    x = butter(rng.standard_normal(n), 'bandpass', [5500, 11000], 2)
    e = (t / 0.018) ** 2 * np.exp(-t / 0.03)
    e = e / e.max()
    return declick(x * e * vel * 0.35, 0.0005, 0.01)


def clap(vel, rng):
    n = int(0.45 * SR)
    t = tt(n)
    x = rng.standard_normal(n)
    e = np.zeros(n)
    for k, o in enumerate([0.0, 0.009, 0.019, 0.026]):
        tk = t - o
        e += np.where(tk >= 0, np.exp(-np.maximum(tk, 0) / 0.0045), 0) * (0.8 if k < 3 else 1.0)
    tail = np.where(t >= 0.026, np.exp(-np.maximum(t - 0.026, 0) / 0.11), 0) * 0.55
    y = butter(x * (e + tail), 'bandpass', [900, 4200], 2)
    body = butter(rng.standard_normal(n), 'bandpass', [180, 400], 1) * np.exp(-t / 0.02) * 0.2
    return declick((y + body) * vel * 0.9, 0.0002, 0.03)


def rim(vel, rng):
    n = int(0.12 * SR)
    t = tt(n)
    y = 0.6 * np.sin(TWO_PI * 1720 * t) * np.exp(-t / 0.012)
    y += 0.5 * np.sin(TWO_PI * 520 * t) * np.exp(-t / 0.018)
    y += butter(rng.standard_normal(n), 'highpass', 2500, 2) * np.exp(-t / 0.003) * 0.5
    return declick(y * vel * 0.5, 0.0002, 0.01)


def noise_riser(dur, rng, f0=400, f1=8000, curve=2.4, q=0.9):
    n = int(dur * SR)
    t = tt(n)
    x = rng.standard_normal((2, n))
    fc = f0 * (f1 / f0) ** (t / dur)
    y = tv_filter(x, fc, 'bp', q)
    e = (t / dur) ** curve
    return y * e
