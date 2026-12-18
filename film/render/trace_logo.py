# Traces the logo PNG into SVG path data (viewBox 0 0 1024 1024). Output: scene/logo-paths.js
from PIL import Image
im=Image.open('/home/user/squawk/apps/web/public/brand/logo-1024.png').convert('RGB')
W,H=im.size; px=im.load()
def tile(p): return abs(p[0]-109)<40 and abs(p[1]-40)<40 and abs(p[2]-217)<40
def dark(p): return p[0]<90 and p[2]<150 and p[2]>60
def edge_scan(test, y0, y1, step):
    L=[];R=[]
    for y in range(y0,y1,step):
        xs=[x for x in range(W) if test(px[x,y])]
        if xs: L.append((xs[0],y)); R.append((xs[-1]+1,y))
    return L,R
def rdp(pts,eps):
    if len(pts)<3: return pts
    (x1,y1),(x2,y2)=pts[0],pts[-1]
    dx,dy=x2-x1,y2-y1; n=(dx*dx+dy*dy)**.5 or 1
    dmax,idx=0,0
    for i,(x,y) in enumerate(pts[1:-1],1):
        d=abs(dy*x-dx*y+x2*y1-y2*x1)/n
        if d>dmax: dmax,idx=d,i
    if dmax>eps: return rdp(pts[:idx+1],eps)[:-1]+rdp(pts[idx:],eps)
    return [pts[0],pts[-1]]
L,R=edge_scan(lambda p: not tile(p), 297, 727, 1)
top=(512.5,297.5)
left=rdp([(x,y) for x,y in L],1.4)
right=rdp([(x,y) for x,y in R],1.4)
poly=[top]+left[1:]+[(L[-1][0],727)]+[(R[-1][0],727)]+right[::-1][:-1]
m='M'+' L'.join(f'{x:.1f} {y:.1f}' for x,y in poly)+' Z'
SL,SR=edge_scan(dark, 425, 710, 1)
sl=rdp(SL,0.9); sr=rdp(SR,0.9)
s='M'+' L'.join(f'{x:.1f} {y:.1f}' for x,y in sl+sr[::-1])+' Z'
open('/home/user/squawk/film/scene/logo-paths.js','w').write(f'window.LOGO={{mountain:"{m}",slash:"{s}",slashTop:[{(SL[0][0]+SR[0][0])/2},{SL[0][1]}],slashTip:[{(SL[-1][0]+SR[-1][0])/2},{SL[-1][1]}]}};\n')
print(len(poly),len(sl)+len(sr))
