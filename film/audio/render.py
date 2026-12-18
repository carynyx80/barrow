"""Render Barrow score + sound design, master to about -16 LUFS / < -1 dBTP, write master and stems."""
import os, re, subprocess, sys, time
import numpy as np
from dsp import SR, N, butter, comp_gain, limiter_gain, true_peak, write_wav24
import score, sfx

OUT = '/home/user/squawk/film/out'
TMP = '/home/user/squawk/film/audio/tmp'
TARGET = -16.0
CEIL_DB = -1.3


def measure(path):
    r = subprocess.run(['/usr/bin/ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af',
                        'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True)
    txt = r.stderr
    summ = txt[txt.rfind('Summary:'):]
    I = float(re.search(r'I:\s+(-?[\d.]+) LUFS', summ).group(1))
    lra = float(re.search(r'LRA:\s+(-?[\d.]+) LU', summ).group(1))
    tp = float(re.search(r'Peak:\s+(-?[\d.inf]+) dBFS', summ).group(1))
    return I, lra, tp


def main():
    os.makedirs(TMP, exist_ok=True)
    os.makedirs(OUT + '/stems', exist_ok=True)
    t0 = time.time()
    music = score.render(np.random.default_rng(2026))
    print('music', time.time() - t0, flush=True)
    fx = sfx.render(np.random.default_rng(4242))
    print('sfx', time.time() - t0, flush=True)

    # balance (sfx sits under the music but stays readable)
    music *= 1.0
    fx *= float(os.environ.get('SFX_GAIN', '1.3'))
    # DC is removed by the high pass filters (no mean subtraction: keeps true digital silence)

    music = butter(music, 'highpass', 32, 2)
    mix = music + fx
    # gentle glue compression (linked gain, applied to stems too so they sum to the master)
    pre = mix / (np.max(np.abs(mix)) + 1e-9) * 0.5
    g_comp = comp_gain(pre, thr_db=-20, ratio=1.8)

    gain = 1.0
    for it in range(4):
        m = mix * g_comp * gain
        g_lim = limiter_gain(m, 10 ** (CEIL_DB / 20))
        m2 = m * g_lim
        write_wav24(TMP + '/probe.wav', m2)
        I, lra, tp = measure(TMP + '/probe.wav')
        print(f'iter {it}: gain {gain:.3f} I {I:.2f} LRA {lra:.1f} TP {tp:.2f} limGR {20*np.log10(g_lim.min()):.2f} dB', flush=True)
        if abs(I - TARGET) < 0.15 and tp < -1.0:
            break
        gain *= 10 ** ((TARGET - I) / 20)

    gtot = g_comp * gain * g_lim
    music_o = music * gtot
    fx_o = fx * gtot
    master = music_o + fx_o
    # exact digital silence at the very end and very start
    fin = np.linspace(0, 1, int(0.005 * SR))
    for x in (music_o, fx_o):
        x[:, :len(fin)] *= fin
    master = music_o + fx_o
    master[:, -int(0.03 * SR):] = 0
    music_o[:, -int(0.03 * SR):] = 0
    fx_o[:, -int(0.03 * SR):] = 0
    print('sample peak dBFS', 20 * np.log10(np.max(np.abs(master))), 'TP(4x) dB', 20 * np.log10(true_peak(master)))
    write_wav24(OUT + '/audio.wav', master)
    write_wav24(OUT + '/stems/music.wav', music_o)
    write_wav24(OUT + '/stems/sfx.wav', fx_o)
    np.save(TMP + '/master.npy', master.astype(np.float32))
    print('done', time.time() - t0)


if __name__ == '__main__':
    main()
