import random, sys, os, shutil, json
from PIL import Image
# usage: make_ab.py ROUND OURS BAR_FRAME [outroot]
round_id = sys.argv[1]
ours_path = sys.argv[2]
bar_path = sys.argv[3]
out = os.path.join('rounds','ab',round_id)
os.makedirs(out, exist_ok=True)
ours = Image.open(ours_path).convert('RGB')
# normalize ours to 390x844
ours = ours.resize((390,844), Image.LANCZOS)
bar = Image.open(bar_path).convert('RGB')
# crop the game area of the gameplay video (540x720 centered) if full-frame video frame
if bar.size == (1280,720):
    bar = bar.crop((480,53,800,480))
# normalize bar to 844 height, keep aspect, then pad to 390 width on surface
h=844; w=max(1,round(bar.width*h/bar.height))
bar=bar.resize((w,h), Image.LANCZOS)
canvas=Image.new('RGB',(390,844),(8,10,14))
canvas.paste(bar, ((390-w)//2,0))
pair=[('A',ours),('B',canvas)]
random.seed(sum(ord(c) for c in round_id)+7)
random.shuffle(pair)
mapping={}
for label,img in pair:
    img.save(os.path.join(out,label+'.png'))
    mapping[label]='ours' if img is ours else 'bar'
open(os.path.join(out,'.map'),'w').write(json.dumps(mapping))
print(out, mapping)
