import sys
from PIL import Image, ImageDraw
d='/home/claude/store/panel/capturas/'; out=sys.argv[1]; names=sys.argv[2:]; H=2000
ims=[]
for n in names:
    im=Image.open(d+n+'-390.png').convert('RGB'); ims.append((n,im.crop((0,0,390,min(im.height,H)))))
W=sum(i.width for _,i in ims)+10*(len(ims)-1); M=Image.new('RGB',(W,max(i.height for _,i in ims)+22),'white'); x=0
dr=ImageDraw.Draw(M)
for n,i in ims: M.paste(i,(x,22)); dr.text((x+4,4),n,fill='black'); x+=i.width+10
M.save(out)
