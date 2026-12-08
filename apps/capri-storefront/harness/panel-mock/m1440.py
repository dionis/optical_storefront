import sys
from PIL import Image, ImageDraw
d='/home/claude/store/panel/capturas/'; out=sys.argv[1]; names=sys.argv[2:]
ims=[]
for n in names:
    im=Image.open(d+n+'-1440.png').convert('RGB'); im=im.crop((0,0,1440,min(im.height,1500))); im=im.resize((720,im.height//2)); ims.append((n,im))
W=sum(i.width for _,i in ims)+10*(len(ims)-1); M=Image.new('RGB',(W,max(i.height for _,i in ims)+22),'white'); x=0
dr=ImageDraw.Draw(M)
for n,i in ims: M.paste(i,(x,22)); dr.text((x+4,4),n,fill='black'); x+=i.width+10
M.save(out)
