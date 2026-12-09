"""Draw the KRABER, CR-6 and ARCHER marking masks (white ink on black) with PIL.

python3 tools/blender/titan-weapons/make-decals.py
The bake projects each mask onto a side wall; see decals() in the geo_*.py files.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent / 'decals'
OUT.mkdir(parents=True, exist_ok=True)
BOLD = '/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf'
COND = '/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf'


def font(path, size):
    return ImageFont.truetype(path, size)


def canvas(w, h):
    im = Image.new('L', (w, h), 0)
    return im, ImageDraw.Draw(im)


def spaced(d, xy, text, f, gap=0, fill=255):
    x, y = xy
    for ch in text:
        d.text((x, y), ch, font=f, fill=fill)
        x += d.textlength(ch, font=f) + gap
    return x


def slashes(d, x, y, h, n=3, w=12, gap=10, lean=0.45):
    for i in range(n):
        x0 = x + i * (w + gap)
        d.polygon([(x0 + h * lean, y), (x0 + h * lean + w, y), (x0 + w, y + h), (x0, y + h)], fill=255)


def warning(d, x, y, h):
    d.polygon([(x, y + h), (x + h * 0.58, y), (x + h * 1.16, y + h)], outline=255, width=max(4, h // 12))
    d.rectangle((x + h * 0.54, y + h * 0.30, x + h * 0.62, y + h * 0.68), fill=255)
    d.ellipse((x + h * 0.53, y + h * 0.74, x + h * 0.63, y + h * 0.84), fill=255)
    return x + h * 1.16


def save(name, w, h, draw):
    im, d = canvas(w, h)
    draw(d)
    im.save(OUT / f'{name}.png')


# ---------------------------------------------------------------- KRABER
def kr_name(d):
    spaced(d, (24, 6), 'KR-50', font(BOLD, 190), gap=4)
    slashes(d, 620, 30, 150, n=3, w=30, gap=20)
    spaced(d, (28, 206), 'KRABER', font(BOLD, 110), gap=26)
    d.rectangle((26, 334, 700, 340), fill=255)
    spaced(d, (28, 348), 'ANTI-MATERIEL  ·  BOLT', font(COND, 52), gap=4)


save('kr-name', 760, 400, kr_name)
save('kr-serial', 1800, 120, lambda d: spaced(d, (8, 12), '12.7×99  |  VB-KR-00417  |  VOXEL BLITZ ARSENAL', font(COND, 100), gap=7))


def kr_warning(d):
    x = warning(d, 12, 10, 100)
    spaced(d, (x + 30, 16), 'MUZZLE BLAST · KEEP CLEAR', font(COND, 100), gap=9)


save('kr-warning', 1250, 125, kr_warning)


def kr_range(d):
    d.rounded_rectangle((4, 4, 956, 136), radius=14, outline=255, width=6)
    for i, (rng, mil) in enumerate((('300', '1.4'), ('500', '3.1'), ('800', '6.4'), ('1200', '12'))):
        x = 24 + i * 234
        spaced(d, (x, 14), rng, font(BOLD, 60), gap=3)
        spaced(d, (x, 76), mil, font(COND, 60), gap=3)
        if i:
            d.rectangle((x - 22, 14, x - 18, 126), fill=255)


save('kr-range', 960, 140, kr_range)


# ---------------------------------------------------------------- CR-6 LONGBOW
def cr_name(d):
    spaced(d, (16, 4), 'CR-6', font(BOLD, 150), gap=4)
    spaced(d, (20, 160), 'LONGBOW', font(BOLD, 106), gap=14)
    slashes(d, 480, 28, 118, n=3, w=26, gap=16)
    d.rectangle((18, 282, 640, 288), fill=255)
    spaced(d, (20, 296), 'CAPACITOR ENERGY RIFLE', font(COND, 62), gap=4)


save('cr-name', 660, 370, cr_name)


def cr_volt(d):
    x = warning(d, 12, 12, 120)
    d.polygon([(x - 78, 56), (x - 60, 56), (x - 70, 84), (x - 52, 84), (x - 86, 122), (x - 74, 92), (x - 90, 92)], fill=255)
    spaced(d, (x + 30, 6), 'HIGH VOLTAGE', font(BOLD, 74), gap=6)
    spaced(d, (x + 32, 86), 'CAPACITOR BANK · 40 kJ', font(COND, 54), gap=5)


save('cr-volt', 760, 148, cr_volt)
save('cr-serial', 1500, 120, lambda d: spaced(d, (8, 12), 'SN CR6-784391  ·  REV.B  ·  FULL CHARGE ONLY', font(COND, 100), gap=6))


def cr_cell(d):
    spaced(d, (14, 8), 'POWER CELL', font(BOLD, 96), gap=8)
    spaced(d, (16, 124), 'EC-6 / 1.2 MJ', font(COND, 78), gap=6)


save('cr-cell', 640, 220, cr_cell)


# ---------------------------------------------------------------- ARCHER
def at_name(d):
    x = spaced(d, (16, 6), 'AT-12  ARCHER', font(BOLD, 150), gap=10)
    slashes(d, x + 36, 22, 134, n=3, w=28, gap=18)


save('at-name', 1360, 180, at_name)


def at_backblast(d):
    x = warning(d, 10, 14, 130)
    spaced(d, (x + 32, 4), 'DANGER', font(BOLD, 88), gap=10)
    spaced(d, (x + 34, 98), 'BACKBLAST AREA', font(COND, 70), gap=6)


save('at-backblast', 700, 170, at_backblast)


def at_data(d):
    d.rectangle((2, 2, 1197, 217), outline=255, width=5)
    spaced(d, (22, 14), 'GUIDED ANTI-ARMOUR  ·  127 MM', font(BOLD, 62), gap=5)
    spaced(d, (22, 90), 'LOCK 1.2 S  ·  RANGE 180 M', font(COND, 62), gap=6)
    spaced(d, (22, 152), 'LOT VB-AT-0129  ·  DO NOT PAINT OPTIC', font(COND, 52), gap=5)


save('at-data', 1200, 220, at_data)


def at_arrow(d):
    spaced(d, (10, 18), 'LOAD', font(BOLD, 96), gap=8)
    x = 300
    d.rectangle((x, 56, x + 170, 84), fill=255)
    d.polygon([(x + 170, 28), (x + 250, 70), (x + 170, 112)], fill=255)


save('at-arrow', 580, 140, at_arrow)
save('at-round', 900, 120, lambda d: spaced(d, (10, 12), 'HEAT-AT  ·  VB-9  ·  LOT 12', font(COND, 100), gap=8))
print('decals ->', OUT)
