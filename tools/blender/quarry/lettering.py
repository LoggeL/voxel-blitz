"""Small industrial printing masks, generated directly for the material bake."""

import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

out = Path(__file__).resolve().parents[3] / '.artifacts/quarry/ink'
out.mkdir(parents=True, exist_ok=True)
din = os.environ.get('QUARRY_FONT', '/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf')


def word(name, text, gap, stroke=0):
    font = ImageFont.truetype(din, 256)
    boxes = [font.getbbox(c) for c in text]
    y = min(box[1] for box in boxes)
    height = max(box[3] for box in boxes) - y
    width = sum(round(font.getlength(c)) for c in text) + gap * (len(text) - 1)
    im = Image.new('L', (width + 8, height + 12))
    draw = ImageDraw.Draw(im)
    x = 4
    for letter in text:
        draw.text((x, 6 - y), letter, font=font, fill=255, stroke_width=stroke, stroke_fill=255)
        x += round(font.getlength(letter)) + gap
    im.save(out / (name + '.png'))


word('mark', 'QV-6', 6, 5)
word('name', 'QUARRY', 68, 3)
word('serial', 'Q6  /  0457', 24)
word('coupler', '6  ×  FLUX', 25)
im = Image.new('L', (1000, 220))
draw = ImageDraw.Draw(im)
for i in range(3):
    x = 320 * i
    draw.polygon([(x + 155, 0), (x + 367, 0), (x + 213, 220), (x, 220)], fill=255)
im.save(out / 'bars.png')
