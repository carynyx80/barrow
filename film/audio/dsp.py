"""Small DSP toolkit for the Barrow film score. Everything is synthesized here."""
import numpy as np
import scipy.signal as sg
from scipy.ndimage import minimum_filter1d, uniform_filter1d

SR = 48000
DUR = 64.0
N = int(round(SR * DUR))  # 3,072,000 samples exactly
TWO_PI = 2 * np.pi


def mtof(m):
    return 440.0 * 2 ** ((np.asarray(m, dtype=float) - 69) / 12.0)


def tt(n):
    return np.arange(n) / SR


def stereo():
    return np.zeros((2, N))


def pan_gains(pan):
    th = (np.clip(pan, -1, 1) + 1) * np.pi / 4
    return np.cos(th) * np.sqrt(2), np.sin(th) * np.sqrt(2)


def place(bus, sig, t, pan=0.0, gain=1.0, pre=0.0):
    """Add mono or stereo sig to bus so that sample index round(pre*SR) of sig lands on time t.
    pan may be a scalar or an array (auto panning) for mono input."""
    i0 = int(round(t * SR)) - int(round(pre * SR))
    if sig.ndim == 1:
        gl, gr = pan_gains(pan)
        st = np.vstack([sig * gl, sig * gr])
    else:
        st = sig
    n = st.shape[1]
    a, b = i0, i0 + n
    sa = 0
    if a < 0:
        sa = -a
        a = 0
    if b > N:
        b = N
    if b <= a:
        return
    bus[:, a:b] += gain * st[:, sa:sa + (b - a)]


def declick(x, fin=0.002, fout=0.01):
    n = x.shape[-1]
    a = min(int(fin * SR), n // 2)
    r = min(int(fout * SR), n // 2)
    w = np.ones(n)
    if a > 0:
        w[:a] = 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
    if r > 0:
        w[n - r:] = 0.5 + 0.5 * np.cos(np.pi * np.arange(r) / r)
    return x * w


def env_ad(n, a, tau):
    t = tt(n)
    rise = np.where(t < a, 0.5 - 0.5 * np.cos(np.pi * np.clip(t / max(a, 1e-6), 0, 1)), 1.0)
    dec = np.exp(-np.maximum(t - a, 0) / tau)
    return rise * dec


def env_asr(n, a, hold, r):
    """Attack (raised cosine), hold until `hold` s, then raised cosine release over r."""
    t = tt(n)
    e = np.ones(n)
    if a > 0:
        e = np.where(t < a, 0.5 - 0.5 * np.cos(np.pi * t / a), e)
    rel = np.clip((t - hold) / max(r, 1e-6), 0, 1)
    e = e * (0.5 + 0.5 * np.cos(np.pi * rel))
    return e


# ---------------------------------------------------------------- oscillators
def phase_from_freq(f, n, ph0=0.0):
    f = np.broadcast_to(np.asarray(f, dtype=float), (n,))
    return ph0 + np.cumsum(f) / SR - f[0] / SR


def sine(f, n, ph0=0.0):
    return np.sin(TWO_PI * phase_from_freq(f, n, ph0))


def polyblep_saw(f, n, ph0=0.0):
    f = np.broadcast_to(np.asarray(f, dtype=float), (n,))
    ph = np.mod(phase_from_freq(f, n, ph0), 1.0)
    dt = f / SR
    y = 2 * ph - 1
    m1 = ph < dt
    x = ph[m1] / dt[m1]
    y[m1] -= x + x - x * x - 1
    m2 = ph > 1 - dt
    x = (ph[m2] - 1) / dt[m2]
    y[m2] -= x * x + x + x + 1
    return y


def noise(n, rng):
    return rng.standard_normal(n)


# ---------------------------------------------------------------- filters
def butter(x, kind, fc, order=2):
    if np.ndim(fc) == 0:
        fc = min(fc, SR * 0.45)
    else:
        fc = [min(f, SR * 0.45) for f in fc]
    sos = sg.butter(order, fc, btype=kind, fs=SR, output='sos')
    return sg.sosfilt(sos, x, axis=-1)


def rbj(kind, fc, q, gain_db=0.0):
    w = TWO_PI * min(fc, SR * 0.45) / SR
    cw, sw = np.cos(w), np.sin(w)
    al = sw / (2 * q)
    if kind == 'lp':
        b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2]
        a = [1 + al, -2 * cw, 1 - al]
    elif kind == 'hp':
        b = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]
        a = [1 + al, -2 * cw, 1 - al]
    elif kind == 'bp':
        b = [al, 0, -al]
        a = [1 + al, -2 * cw, 1 - al]
    else:
        raise ValueError(kind)
    b = np.array(b) / a[0]
    a = np.array(a) / a[0]
    return b, a


def tv_filter(x, fc, kind='lp', q=0.707, block=128):
    """Time varying biquad (DF2T, state carried). fc: array same length as x (Hz) or scalar."""
    x = np.atleast_2d(x)
    n = x.shape[1]
    fc = np.broadcast_to(np.asarray(fc, dtype=float), (n,))
    out = np.zeros_like(x)
    zi = np.zeros((x.shape[0], 2))
    for s in range(0, n, block):
        e = min(n, s + block)
        b, a = rbj(kind, fc[(s + e) // 2], q)
        for c in range(x.shape[0]):
            out[c, s:e], zi[c] = sg.lfilter(b, a, x[c, s:e], zi=zi[c])
    return out if out.shape[0] > 1 else out[0]


def interp_curve(points, n=N, log=False):
    ts = np.array([p[0] for p in points], dtype=float)
    vs = np.array([p[1] for p in points], dtype=float)
    t = tt(n)
    if log:
        return np.exp(np.interp(t, ts, np.log(vs)))
    return np.interp(t, ts, vs)


# ---------------------------------------------------------------- reverb (Freeverb, block recursive)
def _fv_comb(x, d, fb, damp):
    out = np.zeros_like(x)
    wprev = np.zeros(d)
    zi = np.zeros(1)
    for k in range(0, len(x), d):
        blk = x[k:k + d]
        m = len(blk)
        yb = wprev[:m].copy()
        sb, zi = sg.lfilter([1 - damp], [1, -damp], yb, zi=zi)
        out[k:k + m] = yb
        w = np.zeros(d)
        w[:m] = blk + fb * sb
        wprev = w
    return out


def _fv_allpass(x, d, g=0.5):
    out = np.zeros_like(x)
    bprev = np.zeros(d)
    for k in range(0, len(x), d):
        blk = x[k:k + d]
        m = len(blk)
        out[k:k + m] = -blk + bprev[:m]
        b = np.zeros(d)
        b[:m] = blk + g * bprev[:m]
        bprev = b
    return out


def freeverb_ir(seconds=3.0, room=0.8, damp=0.35, spread=23, predelay=0.012,
                hp=180.0, lp=9000.0):
    sc = SR / 44100.0
    combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]
    aps = [556, 441, 341, 225]
    fb = room * 0.28 + 0.7
    dmp = damp * 0.4
    n = int(seconds * SR)
    imp = np.zeros(n)
    imp[0] = 1.0
    irs = []
    for ch in range(2):
        off = spread if ch else 0
        acc = np.zeros(n)
        for c in combs:
            acc += _fv_comb(imp * 0.015, int((c + off) * sc), fb, dmp)
        for a in aps:
            acc = _fv_allpass(acc, int((a + off) * sc))
        irs.append(acc)
    ir = np.vstack(irs)
    ir = butter(ir, 'highpass', hp, 2)
    ir = butter(ir, 'lowpass', lp, 2)
    pd = int(predelay * SR)
    ir = np.concatenate([np.zeros((2, pd)), ir], axis=1)[:, :n]
    # gentle fade at end
    ir *= np.linspace(1, 0, n) ** 0.5
    ir /= np.sqrt(np.sum(ir ** 2) / 2)
    return ir


def convolve_reverb(send, ir):
    mono = send.mean(axis=0) if send.ndim == 2 else send
    out = np.vstack([sg.fftconvolve(mono, ir[c])[:N] for c in range(2)])
    return out


def pingpong(st, dt=0.375, fb=0.38, taps=6, lp=5000.0, hp=300.0):
    mono = st.mean(axis=0) if st.ndim == 2 else st
    mono = butter(mono, 'highpass', hp, 2)
    out = stereo()
    d = int(round(dt * SR))
    sig = mono
    for i in range(1, taps + 1):
        sig = butter(sig, 'lowpass', lp, 1) * fb
        ch = (i + 1) % 2
        if d * i < N:
            out[ch, d * i:] += sig[:N - d * i]
    return out


def chorus(st, base=0.011, depth=0.0024, rate=0.23, mix=0.45):
    idx = np.arange(N, dtype=float)
    t = idx / SR
    out = np.zeros_like(st)
    for c in range(2):
        d = (base + depth * np.sin(TWO_PI * rate * t + c * np.pi * 0.6)) * SR
        out[c] = st[c] + mix * np.interp(idx - d, idx, st[1 - c] * 0.5 + st[c] * 0.5)
    return out / (1 + mix * 0.5)


# ---------------------------------------------------------------- dynamics
def duck_curve(times, depth=0.5, attack=0.004, tau=0.16, n=N):
    g = np.ones(n)
    L = int((tau * 6 + attack) * SR)
    t = tt(L)
    shape = depth * np.where(t < attack, t / attack, np.exp(-(t - attack) / tau))
    for tk in times:
        i = int(round(tk * SR)) - int(attack * SR)
        a, b = max(i, 0), min(i + L, n)
        if b <= a:
            continue
        g[a:b] = np.minimum(g[a:b], 1 - shape[a - i:b - i])
    return g


def true_peak(st, os=4):
    up = sg.resample_poly(st, os, 1, axis=-1)
    return np.max(np.abs(up))


def limiter_gain(st, ceiling, os=4, win=0.03, smooth=0.010):
    up = sg.resample_poly(st, os, 1, axis=-1)
    pk = np.max(np.abs(up), axis=0).reshape(-1, os).max(axis=1)
    pk = np.concatenate([pk, np.zeros(N - len(pk))])[:N]
    g = np.minimum(1.0, ceiling / np.maximum(pk, 1e-9))
    g = minimum_filter1d(g, size=int(win * SR))
    g = uniform_filter1d(g, size=int(smooth * SR))
    return g


def comp_gain(st, thr_db=-18, ratio=2.0, win=0.05, smooth=0.12):
    p = uniform_filter1d((st ** 2).mean(axis=0), size=int(win * SR))
    lv = 10 * np.log10(p + 1e-12)
    over = np.maximum(lv - thr_db, 0)
    gr = -over * (1 - 1 / ratio)
    gr = uniform_filter1d(gr, size=int(smooth * SR))
    return 10 ** (gr / 20)


def write_wav24(path, st):
    rng = np.random.default_rng(1234)
    x = np.clip(st, -1, 1 - 2 ** -23)
    lsb = 2.0 ** -23
    dith = (rng.random(x.shape) - rng.random(x.shape)) * lsb
    # keep digital silence silent
    silent = np.abs(x) < 1e-9
    dith[silent] = 0
    q = np.round((x + dith) * 2 ** 23).astype(np.int32)
    q = np.clip(q, -2 ** 23, 2 ** 23 - 1)
    inter = q.T.reshape(-1)
    b = inter.astype('<i4').view(np.uint8).reshape(-1, 4)[:, :3].reshape(-1).tobytes()
    nch = st.shape[0]
    byterate = SR * nch * 3
    import struct
    with open(path, 'wb') as f:
        f.write(b'RIFF')
        f.write(struct.pack('<I', 36 + len(b)))
        f.write(b'WAVEfmt ')
        f.write(struct.pack('<IHHIIHH', 16, 1, nch, SR, byterate, nch * 3, 24))
        f.write(b'data')
        f.write(struct.pack('<I', len(b)))
        f.write(b)
