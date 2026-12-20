"""Original geometric artwork. Python stdlib only; deterministic RGBA PNGs."""
import math, struct, zlib, pathlib, json
ROOT=pathlib.Path(__file__).resolve().parents[1]/'public'
class Art:
 def __init__(self,w,h,bg=(0,0,0,0)): self.w=w;self.h=h;self.p=bytearray(bg*(w*h))
 def poly(self,pts,c):
  for y in range(max(0,int(min(p[1] for p in pts))),min(self.h,int(max(p[1] for p in pts))+1)):
   xs=[]
   for (x1,y1),(x2,y2) in zip(pts,pts[1:]+pts[:1]):
    if (y1<=y<y2) or (y2<=y<y1): xs.append(x1+(y-y1)*(x2-x1)/(y2-y1))
   xs.sort()
   for a,b in zip(xs[::2],xs[1::2]):
    for x in range(max(0,int(a)),min(self.w,int(b)+1)): self.p[(y*self.w+x)*4:(y*self.w+x)*4+4]=bytes(c)
 def ellipse(self,x,y,rx,ry,c): self.poly([(x+rx*math.cos(t*math.pi/40),y+ry*math.sin(t*math.pi/40)) for t in range(80)],c)
 def rect(self,x,y,w,h,c): self.poly([(x,y),(x+w,y),(x+w,y+h),(x,y+h)],c)
 def star(self,x,y,r,c): self.poly([(x+math.sin(i*math.pi/5)*(r if i%2==0 else r*.43),y-math.cos(i*math.pi/5)*(r if i%2==0 else r*.43)) for i in range(10)],c)
 def heart(self,x,y,r,c):
  self.ellipse(x-r*.35,y-r*.2,r*.55,r*.55,c);self.ellipse(x+r*.35,y-r*.2,r*.55,r*.55,c);self.poly([(x-r*.85,y),(x+r*.85,y),(x,y+r)],c)
 def save(self,path):
  def chunk(t,d): return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d))
  raw=b''.join(b'\0'+self.p[y*self.w*4:(y+1)*self.w*4] for y in range(self.h))
  p=ROOT/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',self.w,self.h,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b''))
red=(221,51,70,255); cream=(255,244,215,255); gold=(255,202,73,255); green=(28,111,85,255); pink=(249,115,157,255)
for i in range(1,5):
 a=Art(800,600,[(32,80,62,255),(24,94,147,255),(196,91,114,255),(21,30,70,255)][i-1])
 if i==1:
  for x in range(0,850,100):a.poly([(x-65,530),(x,120),(x+65,530)],green);a.rect(x-8,520,16,80,(106,66,38,255))
 elif i==2:
  for y in range(200,650,80):
   for x in range(-50,900,120):a.ellipse(x,y,100,24,(40,152+y//10,190,255))
 elif i==3:
  a.ellipse(400,280,105,105,gold);a.poly([(0,600),(150,320),(320,530),(540,350),(800,580),(800,600)],(105,65,109,255))
 else:
  for n in range(65):a.star((n*137)%800,(n*83)%600,4+n%8,cream)
  a.ellipse(660,135,75,75,gold);a.ellipse(690,110,65,65,(21,30,70,255))
 a.save(f'assets/backgrounds/bg{i}.png')
for size,name in [(192,'icon-192.png'),(512,'icon-512.png'),(180,'apple-touch-icon.png')]:
 a=Art(size,size,green);a.rect(size*.15,size*.32,size*.7,size*.45,cream);a.ellipse(size*.5,size*.55,size*.18,size*.18,red);a.ellipse(size*.5,size*.55,size*.11,size*.11,gold);a.star(size*.5,size*.18,size*.13,gold);a.save(name)
p=ROOT/'assets.json';m=json.loads(p.read_text());m['backgrounds'].append({'id':'space','type':'image','src':'/assets/backgrounds/bg4.png'}) if not any(x['id']=='space' for x in m['backgrounds']) else None
p.write_text(json.dumps(m,indent=2)+'\n')

import subprocess
subprocess.run(["sh", str(ROOT.parent / "scripts/prepare-costumes.sh")], check=True)
