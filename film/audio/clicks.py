import numpy as np, subprocess, sys
from scipy.ndimage import uniform_filter1d
import scipy.signal as sg
p=sys.argv[1]
r=subprocess.run(['/usr/bin/ffmpeg','-v','error','-i',p,'-f','f32le','-'],capture_output=True)
x=np.frombuffer(r.stdout,dtype=np.float32).reshape(-1,2).T.astype(float)
hp=sg.sosfilt(sg.butter(4,12000,'highpass',fs=48000,output='sos'),x,axis=1)
e=np.abs(hp).max(0)
loc=np.sqrt(uniform_filter1d(e**2,2400))+1e-5
ratio=e/loc
idx=np.where((ratio>9)&(e>1e-3))[0]
# group
prev=-10**9; out=[]
for i in idx:
    if i-prev>2400: out.append(i)
    prev=i
print(len(out),'suspicious HF spikes:',[round(i/48000,3) for i in out[:60]])
