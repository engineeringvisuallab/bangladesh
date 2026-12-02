#!/usr/bin/env python3
"""SH-3a check tool: draws the OSM road tiles (game/public/data/roads) over the Shimabari satellite tiles.
  python3 tools/preprocess/road_sat_overlay.py <x0> <z0> <size_m> <m_per_px> <out.png> [dx dz]
Game metres (x east, z south). Colours: red Primary, yellow Secondary, cyan Other road (trails not drawn). dx / dz = trial shift of the roads (m).
Run from the repo root. Needs numpy + pillow."""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw
D='game/public/data/'
idx=json.load(open(D+'shimabari/sat_index.json'))
tiles={(a,b) for a,b,c in idx['tiles']}
def load_roads():
    out=[]
    for tx in (-1,0):
        for tz in (-39,-38):
            f=f'{D}roads/r_{tx}_{tz}.json'
            if not os.path.exists(f): continue
            for ln in json.load(open(f))['lines']:
                p=ln['p']; x,z=p[0],p[1]; pts=[(x,z)]
                for i in range(2,len(p),2):
                    x+=p[i]; z+=p[i+1]; pts.append((x,z))
                out.append((ln['c'],pts))
    return out
roads=load_roads()
def crop(x0,z0,size_m,res,name,dx=0,dz=0,draw=True):
    n=int(size_m/res)
    img=Image.new('RGB',(n,n),(0,0,0))
    for cx in range(int(np.floor(x0/500)),int(np.floor((x0+size_m)/500))+1):
        for cz in range(int(np.floor(z0/500)),int(np.floor((z0+size_m)/500))+1):
            if (cx,cz) not in tiles: continue
            t=Image.open(f'{D}shimabari/sat/s_{cx}_{cz}.jpg').convert('RGB')
            t=t.resize((int(500/res),int(500/res)),Image.LANCZOS)
            img.paste(t,(int((cx*500-x0)/res),int((cz*500-z0)/res)))
    if draw:
        d=ImageDraw.Draw(img)
        col={0:(255,40,40),1:(255,230,0),2:(0,255,255),3:(255,255,255)}
        for c,pts in roads:
            if c==3: continue
            q=[((x+dx-x0)/res,(z+dz-z0)/res) for x,z in pts]
            if max(a for a,b in q)<0 or min(a for a,b in q)>n or max(b for a,b in q)<0 or min(b for a,b in q)>n: continue
            d.line(q,fill=col[c],width=1)
    img.save(name)
if __name__=='__main__':
    x0,z0,s,res=map(float,sys.argv[1:5]); crop(x0,z0,s,res,sys.argv[5],*(map(float,sys.argv[6:8]) if len(sys.argv)>7 else (0,0)))
