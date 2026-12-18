import json, numpy as np, subprocess
def load(p):
    r=subprocess.run(['/usr/bin/ffmpeg','-v','error','-i',p,'-f','f32le','-ac','1','-'],capture_output=True)
    return np.frombuffer(r.stdout,dtype=np.float32)
x=load('../out/stems/sfx.wav'); SR=48000
cues=json.load(open('../cues.json'))['cues']
for c in cues:
    t=c['t']; i=int(t*SR)
    if c['type'] in ('transition','fade_out','final_chord'): continue
    w=x[max(i-int(0.4*SR),0):i+int(0.15*SR)]
    env=np.abs(w)
    # peak within window after cue
    post=np.abs(x[i:i+int(0.15*SR)]); pre=np.abs(x[max(i-int(0.4*SR),0):i])
    pk=post.max()
    on=np.argmax(post>0.25*pk)/SR*1000
    print(f"{t:6.2f} {c['type']:12s} post-peak {20*np.log10(pk+1e-9):6.1f} dB  onset(+{on:5.1f} ms) pre-max {20*np.log10((pre.max() if len(pre) else 0)+1e-9):6.1f}")
