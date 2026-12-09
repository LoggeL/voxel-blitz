#!/usr/bin/env python3
"""Key the blood photographs off their white backdrop into the HUD overlay sprites.

Run from this folder: python3 make-textures.py. Alpha comes from how far a pixel's
green/blue fall below the backdrop; the colour is un-premultiplied from white.
Small bright islands enclosed by blood are wet highlights and stay opaque.
"""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[3] / 'public' / 'assets' / 'fx'


def key(source, target, height):
    rgb = np.asarray(Image.open(HERE / source).convert('RGB'), dtype=np.float32)
    backdrop = np.percentile(rgb.reshape(-1, 3), 85, axis=0)
    alpha = np.clip(1.0 - np.minimum(rgb[..., 1] / backdrop[1], rgb[..., 2] / backdrop[2]), 0, 1)
    alpha = np.clip((alpha - 0.05) / 0.87, 0, 1)

    labels, count = ndimage.label(alpha < 0.55)
    edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    sizes = np.bincount(labels.ravel(), minlength=count + 1)
    glints = (sizes < 1500) & (np.arange(count + 1) > 0)
    glints[edge] = False
    glint = glints[labels]

    safe = np.maximum(alpha, 1e-3)[..., None]
    colour = np.clip((rgb - (1 - safe) * backdrop) / safe, 0, 255)
    # Photographed under studio light; deepen it to venous blood against the game's daylight.
    colour *= np.array([0.7, 0.62, 0.62], dtype=np.float32)
    # Wet highlights keep the photographed light, tinted a little towards the blood.
    colour[glint] = rgb[glint] * np.array([0.82, 0.68, 0.68], dtype=np.float32)
    alpha[glint] = 0.9
    colour[alpha <= 0] = (70, 0, 4)

    out = Image.fromarray(np.dstack([colour, alpha * 255]).round().astype(np.uint8), 'RGBA')
    box = out.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()
    out = out.crop(box)
    out = out.resize((round(out.width * height / out.height), height), Image.LANCZOS)
    out.save(OUT / target, 'WEBP', quality=84, alpha_quality=90, method=6)
    print(target, out.size, (OUT / target).stat().st_size, 'bytes')


key('tex-smear-source.jpg', 'pain-smear.webp', 1024)
key('tex-spatter-source.jpg', 'pain-spatter.webp', 560)
