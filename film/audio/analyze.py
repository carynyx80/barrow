import numpy as np, subprocess, re, sys
from scipy.io import wavfile
import scipy.signal as sg
def load(p):
    r=subprocess.run(['/usr/bin/ffmpeg','-v','error','-i',p,'-f','f32le','-ac','2','-'],capture_output=True)
    return np.frombuffer(r.stdout,dtype=np.float32).reshape(-1,2).T
def shortterm(p):
    r=subprocess.run(['/usr/bin/ffmpeg','-hide_banner','-nostats','-i',p,'-af','ebur128=framelog=verbose','-f','null','-'],capture_output=True,text=True)
    rows=re.findall(r't:\s*([\d.]+)\s+TARGET.*?M:\s*(-?[\d.inf]+)\s+S:\s*(-?[\d.inf]+)',r.stderr)
    return [(float(a),float(b),float(c)) for a,b,c in rows]
x=load('../out/audio.wav'); mono=x.mean(0)
b1=[1.53512485958697,-2.69169618940638,1.19839281085285];a1=[1,-1.69065929318241,0.73248077421585]
b2=[1,-2,1];a2=[1,-1.99004745483398,0.99007225036621]
k=sg.lfilter(b2,a2,sg.lfilter(b1,a1,x,axis=1),axis=1)
p=(k**2).sum(0)
from scipy.ndimage import uniform_filter1d
ms=uniform_filter1d(p,144000)  # 3 s short-term, centered
print('short-term LUFS (3s centered) at each second:')
print(' '.join(f'{i}:{-0.691+10*np.log10(ms[min(i*48000,len(ms)-1)]+1e-12):.0f}' for i in range(65)))
bands=[(20,60),(60,120),(120,250),(250,500),(500,1000),(1000,2000),(2000,4000),(4000,8000),(8000,16000)]
def bandprof(seg):
    f,P=sg.welch(seg,48000,nperseg=8192)
    return [10*np.log10(P[(f>=a)&(f<b)].sum()+1e-20) for a,b in bands]
for name,(a,b) in {'intro2-10':(2,10),'s3 10-18':(10,18),'s4 18-26':(18,26),'peak26-35':(26,35),'res36-44':(36,44),'trust44-52':(44,52),'build52-58':(52,58),'end58-62':(58,62)}.items():
    p=bandprof(mono[int(a*48000):int(b*48000)])
    print(f'{name:12s}',' '.join(f'{v:6.1f}' for v in p))
print('bands',bands)
for stem in ['music','sfx']:
    y=load(f'../out/stems/{stem}.wav').mean(0)
    print(stem,'rms dB per 2s:',' '.join(f'{20*np.log10(np.sqrt(np.mean(y[i*96000:(i+1)*96000]**2))+1e-9):.0f}' for i in range(32)))
print('DC', x.mean(1))
