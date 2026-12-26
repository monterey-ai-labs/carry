import sys
from PIL import Image, ImageDraw
out=sys.argv[1]; files=sys.argv[2:]
n=len(files); cols=min(n,3 if n>4 else 2) if n>1 else 1; rows=(n+cols-1)//cols
S=512
im=Image.new('RGB',(cols*S,rows*S),'black')
for i,f in enumerate(files):
    from PIL import PngImagePlugin
    t=(PngImagePlugin.PngImageFile(f) if f.endswith(".png") else Image.open(f)).convert('RGB').resize((S,S))
    ImageDraw.Draw(t).text((6,6),f.split('/')[-1],fill=(255,0,0))
    im.paste(t,((i%cols)*S,(i//cols)*S))
im.save(out)
