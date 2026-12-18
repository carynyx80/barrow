# Usage: python3 sheet.py out.jpg cols img1 img2 ...
import sys
from PIL import Image, ImageDraw
out, cols, *imgs = sys.argv[1:]; cols = int(cols)
tw, th = 640, 360
rows = (len(imgs) + cols - 1) // cols
sheet = Image.new('RGB', (cols * tw + (cols + 1) * 8, rows * (th + 28) + 8), (40, 40, 48))
d = ImageDraw.Draw(sheet)
for i, f in enumerate(imgs):
    im = Image.open(f).convert('RGB').resize((tw, th), Image.LANCZOS)
    x = 8 + (i % cols) * (tw + 8); y = 8 + (i // cols) * (th + 28)
    sheet.paste(im, (x, y)); d.text((x, y + th + 6), f.split('/')[-1], fill=(220, 220, 220))
sheet.save(out, quality=90)
