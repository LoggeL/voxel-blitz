"""CR-6 LONGBOW geometry in game gun space (docs/titanfall.md §6).

Concept: docs/design/design-fixes-2026-12/models-5a-greybox-weapons/chargerifle-reference.jpg
(variant A). Graphite receiver carrying a caged six-cell capacitor bank with
ceramic insulators and copper bus bars, braided leads to the power cell, a
louvred handguard, and the open two-prong emitter with three coil rings and a
crown whose face is the gameplay muzzle (u = 0.82). Every glowing element is
added at runtime (models/chargerifle.js) so the charge animation owns it.
"""
import math

import hardsurface as hs
import kit

NAME = 'chargerifle'
BORE_Y = 0.060
MUZZLE_U = 0.820
SIGHT_Y = 0.165
CELL_X, CELL_Y = 0.064, 0.052
CELL_U = (0.070, 0.145, 0.220)
RING_U = (0.600, 0.670, 0.740)
BUS_X = 0.0895
PARTS = ['body', 'bolt', 'trigger', 'mag', 'factory-optic', 'collar']
BAKE_OFFSETS = {'collar': (0.45, 0.0, 0.0)}
MARKERS = {
    'muzzle': (0.0, BORE_Y, -MUZZLE_U),
    'sight': (0.0, SIGHT_Y, 0.0),
    'grip': (0.045, 0.010, -0.100),
    'support': (-0.055, 0.000, -0.440),
}
CONTRACT = {'cellX': CELL_X, 'cellY': CELL_Y, 'cellZ': [-u for u in CELL_U], 'ringZ': [-u for u in RING_U],
            'busX': BUS_X, 'ventX': 0.0366}
WORLD_DROP = ('screws', 'pins', 'ribs', 'knurl', 'serrations', 'cable', 'checkering', 'inlay', 'studs', 'sling')
WORLD_RATIO = 0.42


def decals(d):
    return [
        d('cr-name', -1, 0.0430, 0.222, 0.086, -0.0290, 0.0070, ['graphite']),
        d('cr-name', 1, 0.0430, 0.086, 0.222, -0.0290, 0.0070, ['graphite']),
        d('cr-volt', -1, 0.0400, 0.492, 0.392, 0.0190, 0.0370, ['graphite'], paint=(0.85, 0.50, 0.03)),
        d('cr-volt', 1, 0.0400, 0.392, 0.492, 0.0190, 0.0370, ['graphite'], paint=(0.85, 0.50, 0.03)),
        d('cr-serial', 1, 0.0470, -0.034, 0.022, 0.0240, 0.0320, ['graphite']),
        d('cr-cell', -1, 0.0280, 0.214, 0.156, -0.0860, -0.0620, ['nitride']),
        d('cr-cell', 1, 0.0280, 0.156, 0.214, -0.0860, -0.0620, ['nitride']),
    ]


def build(st):
    receiver(st)
    bank(st)
    handguard(st)
    emitter(st)
    stock(st)
    grip_and_trigger(st)
    power_cell(st)
    sled(st)
    sights(st)
    collar(st)


# ------------------------------------------------------------------ receiver
def receiver(st):
    section = [(-0.036, 0.006), (0.036, 0.006), (0.047, 0.018), (0.047, 0.082), (0.038, 0.093), (-0.038, 0.093),
               (-0.047, 0.082), (-0.047, 0.018)]
    bm = kit.new()
    kit.prism(bm, section, 0.040, -0.310, 0.0016)
    st.add(bm, 'receiver', 'body', 'graphite', texel=1.5)
    # deck with a centre channel for the charging sled
    bm = kit.new()
    for s in (-1, 1):
        kit.prism(bm, [(s * 0.0275, 0.0905), (s * 0.0490, 0.0905), (s * 0.0490, 0.1080), (s * 0.0420, 0.1170),
                       (s * 0.0275, 0.1170)] if s > 0 else
                  [(-0.0275, 0.0905), (-0.0275, 0.1170), (-0.0420, 0.1170), (-0.0490, 0.1080), (-0.0490, 0.0905)],
                  0.025, -0.305, 0.0012)
    st.add(bm, 'deck walls', 'body', 'graphite', texel=1.5)
    bm = kit.new()
    hs.box(bm, (0.0560, 0.0170, 0.3300), (0, 0.0990, -0.140), 0.0008, 1)
    st.add(bm, 'deck floor', 'body', 'nitride', texel=0.9)
    bm = kit.new()
    for s in (-1, 1):
        hs.box(bm, (0.0070, 0.0100, 0.3100), (s * 0.0305, 0.1210, -0.138), 0.0010, 2)
    st.add(bm, 'sled rails', 'body', 'steel', texel=0.9)
    bm = kit.new()
    hs.box(bm, (0.0620, 0.0100, 0.0160), (0, 0.1190, -0.301), 0.0016, 2)
    hs.box(bm, (0.0620, 0.0100, 0.0100), (0, 0.1190, 0.021), 0.0016, 2)
    st.add(bm, 'sled stops', 'body', 'oxblood', texel=1.0)
    bm = kit.new()
    for s in (-1, 1):
        for i in range(9):
            hs.box(bm, (0.0020, 0.0140, 0.0060), (s * 0.0492, 0.1005, -(0.045 + i * 0.028)), 0.0006, 1,
                   hs.rot('X', 28, (0, 0.1005, -(0.045 + i * 0.028))))
    st.add(bm, 'deck serrations', 'body', 'nitride', texel=0.9)
    # rear cap plate with a red anodised frame (carries the counter seat)
    bm = kit.new()
    kit.prism(bm, kit.octagon(0.0485, 0.008, 0.095, 0.012), 0.040, 0.030, 0.0016)
    st.add(bm, 'rear cap', 'body', 'oxblood', texel=1.2)
    bm = kit.new()
    for u in (-0.020, 0.012, 0.284, 0.300):
        for s in (-1, 1):
            kit.screw(bm, s * 0.0470, 0.074 if u < 0.1 else 0.040, -u, (s, 0, 0), 0.0036, 0.0012)
    for u in (-0.016, 0.288):
        for s in (-1, 1):
            kit.screw(bm, s * 0.0390, 0.1170, -u, (0, 1, 0), 0.0034, 0.0010)
    st.add(bm, 'receiver screws', 'body', 'steel')
    # red side accents behind the bank
    bm = kit.new()
    for s in (-1, 1):
        for k in range(3):
            u = 0.272 + k * 0.011
            kit.side(bm, [(u, 0.050), (u + 0.005, 0.050), (u + 0.017, 0.076), (u + 0.012, 0.076)], s * 0.0474, 0.0014,
                     0.0004)
    st.add(bm, 'slash inlay', 'body', 'oxblood', texel=1.0)

    # lower: nameplate wall and grip housing
    bm = kit.new()
    outline = hs.fillet([(0.068, -0.032), (0.262, -0.032), (0.278, -0.014), (0.278, 0.010), (0.068, 0.010)],
                        [0.006, 0.004, 0.003, 0.0, 0.0], 3)
    kit.side(bm, outline, 0, 0.0860, 0.0030)
    st.add(bm, 'lower', 'body', 'graphite', texel=1.5)
    bm = kit.new()
    outline = hs.fillet([(-0.040, -0.030), (0.020, -0.042), (0.090, -0.040), (0.090, 0.010), (-0.040, 0.010)],
                        [0.006, 0.006, 0.004, 0.0, 0.0], 3)
    kit.side(bm, outline, 0, 0.0700, 0.0030)
    st.add(bm, 'grip housing', 'body', 'polymer', texel=1.2)
    bm = kit.new()
    kit.side_screws(bm, [(0.076, -0.022), (0.254, -0.022)], 0.0430, r=0.0034)
    kit.side_screws(bm, [(-0.026, -0.012), (0.074, -0.024)], 0.0350, r=0.0034)
    st.add(bm, 'lower pins', 'body', 'steel')


# ------------------------------------------------------------------ capacitor bank
def bank(st):
    for s in (-1, 1):
        x = s * CELL_X
        # cradle rails above and below the cells, and the end brackets
        bm = kit.new()
        hs.box(bm, (0.0300, 0.0072, 0.2460), (s * 0.0585, 0.0785, -0.145), 0.0018, 2)
        hs.box(bm, (0.0300, 0.0080, 0.2460), (s * 0.0585, 0.0245, -0.145), 0.0018, 2)
        st.add(bm, f'cradle rails {s}', 'body', 'graphite', texel=1.3)
        bm = kit.new()
        for u in (0.0275, 0.2625):
            outline = [(s * 0.046, 0.020), (s * 0.078, 0.020), (s * 0.088, 0.034), (s * 0.088, 0.070),
                       (s * 0.078, 0.084), (s * 0.046, 0.084)]
            if s < 0:
                outline = outline[::-1]
            kit.prism(bm, outline, -u - 0.0045, -u + 0.0045, 0.0012)
        st.add(bm, f'cell brackets {s}', 'body', 'oxblood', texel=1.2)
        bm = kit.new()
        kit.screw(bm, x, CELL_Y, -0.0275 + 0.0045, (0, 0, 1), 0.0086, 0.0030, 6)
        st.add(bm, f'cell terminal {s}', 'body', 'copper', texel=1.2)
        bm = kit.new()
        for u in (0.0275, 0.2625):
            for y in (0.028, 0.077):
                kit.screw(bm, s * 0.0760, y, -u - 0.0045, (0, 0, -1), 0.0030, 0.0010)
        st.add(bm, f'bracket screws {s}', 'body', 'steel')
        for i, u in enumerate(CELL_U):
            z = -u
            bm = kit.new()
            kit.lathe_z(bm, x, CELL_Y, [(u - 0.031, 0.0), (u - 0.031, 0.0182), (u - 0.028, 0.0194),
                                        (u + 0.028, 0.0194), (u + 0.031, 0.0182), (u + 0.031, 0.0)], 28)
            st.add(bm, f'cell core {s} {i}', 'body', 'braid', texel=1.2)
            bm = kit.new()
            for face in (-1, 1):
                base = u + face * 0.0305
                prof = [(base, 0.0), (base, 0.0170), (base + face * 0.002, 0.0172), (base + face * 0.003, 0.0138),
                        (base + face * 0.0048, 0.0158), (base + face * 0.0064, 0.0136), (base + face * 0.0074, 0.0)]
                kit.lathe_z(bm, x, CELL_Y, prof, 24)
            st.add(bm, f'cell insulators {s} {i}', 'body', 'ceramic', texel=1.1)
            bm = kit.new()
            # clip arms tying each cell to the bus bar and the receiver flank
            hs.box(bm, (0.0190, 0.0050, 0.0060), (s * 0.0830, CELL_Y - 0.0225, z - 0.021), 0.0010, 1)
            hs.box(bm, (0.0050, 0.0225, 0.0060), (s * 0.0895, CELL_Y - 0.0125, z - 0.021), 0.0010, 1)
            st.add(bm, f'cell clips {s} {i}', 'body', 'copper', texel=1.0)
        bm = kit.new()
        hs.box(bm, (0.0058, 0.0090, 0.2600), (s * BUS_X, CELL_Y, -0.145), 0.0012, 2)
        hs.box(bm, (0.0230, 0.0110, 0.0120), (s * 0.0790, CELL_Y, -0.279), 0.0016, 2)
        st.add(bm, f'bus bar {s}', 'body', 'copper', texel=1.3)
        bm = kit.new()
        for u in (0.030, 0.1075, 0.1825, 0.260):
            kit.screw(bm, s * (BUS_X + 0.0029), CELL_Y, -u, (s, 0, 0), 0.0032, 0.0012, 6)
        st.add(bm, f'bus screws {s}', 'body', 'brass')
        # braided leads from the rear bracket down into the power cell
        bm = kit.new()
        kit.cable(bm, [(s * 0.070, 0.026, -0.030), (s * 0.072, -0.016, -0.050), (s * 0.058, -0.050, -0.100),
                       (s * 0.038, -0.058, -0.146), (s * 0.024, -0.056, -0.164)], 0.0062, 10, 0.12)
        st.add(bm, f'lead cable {s}', 'body', 'braid', weighted=False, smooth=60, texel=1.1)
        bm = kit.new()
        kit.cable(bm, [(s * 0.052, 0.020, -0.268), (s * 0.058, -0.006, -0.262), (s * 0.046, -0.030, -0.236),
                       (s * 0.024, -0.046, -0.214)], 0.0048, 9, 0.12)
        st.add(bm, f'sense cable {s}', 'body', 'oxblood', weighted=False, smooth=60, texel=0.9)
        bm = kit.new()
        for p in ((s * 0.070, 0.022, -0.030), (s * 0.026, -0.055, -0.162)):
            hs.cyl(bm, (p[0], p[1] + 0.006, p[2]), (p[0], p[1] - 0.004, p[2]), 0.0086, 16, 0.0012)
        st.add(bm, f'lead ferrules {s}', 'body', 'brass')


# ------------------------------------------------------------------ handguard
def handguard(st):
    outline = hs.fillet([(0.306, 0.020), (0.322, 0.087), (0.532, 0.087), (0.532, 0.017), (0.318, 0.017)],
                        [0.003, 0.004, 0.003, 0.003, 0.003], 3)
    louvres = []
    for i in range(4):
        u = 0.340 + i * 0.050
        louvres.append(hs.fillet([(u - 0.018, 0.0390), (u + 0.004, 0.0390), (u + 0.018, 0.0690), (u - 0.004, 0.0690)],
                                 0.0036, 3))
    bm = kit.new()
    for s in (-1, 1):
        kit.side(bm, outline, s * 0.0380, 0.0040, 0.0012, louvres)
    st.add(bm, 'handguard walls', 'body', 'graphite', texel=1.5)
    bm = kit.new()
    hs.box(bm, (0.0640, 0.0620, 0.2180), (0, 0.0525, -0.420), 0.0, 1)
    st.add(bm, 'handguard liner', 'body', 'void', texel=0.2)
    bm = kit.new()
    top = hs.rect(-0.0420, 0.306, 0.0420, 0.532, 0.004)
    kit.deck(bm, top, 0.0920, 0.0120, 0.0030, [hs.slot(0.0, 0.360 + i * 0.052, 0.036, 0.0090, 4, math.pi / 2)
                                              for i in range(3)])
    kit.deck(bm, hs.rect(-0.0400, 0.310, 0.0400, 0.532, 0.004), 0.0180, 0.0060, 0.0016)
    st.add(bm, 'handguard plates', 'body', 'graphite', texel=1.1)
    bm = kit.new()
    kit.side_screws(bm, [(0.316, 0.078), (0.316, 0.027), (0.522, 0.078), (0.522, 0.027)], 0.0400, r=0.0034)
    st.add(bm, 'handguard screws', 'body', 'steel')
    # support grip
    bm = kit.new()
    kit.side(bm, hs.fillet([(0.396, 0.018), (0.486, 0.018), (0.474, -0.016), (0.422, -0.016)],
                           [0.003, 0.003, 0.010, 0.014], 4), 0, 0.0520, 0.0100)
    st.add(bm, 'support grip', 'body', 'rubber', smooth=50, texel=1.2)
    bm = kit.new()
    for i in range(5):
        hs.box(bm, (0.0550, 0.0020, 0.0044), (0, -0.0166, -(0.428 + i * 0.011)), 0.0007, 1)
    st.add(bm, 'support checkering', 'body', 'rubber')


# ------------------------------------------------------------------ emitter
def emitter(st):
    y = BORE_Y
    bm = kit.new()
    kit.prism(bm, kit.octagon(0.0490, 0.0340, 0.0860, 0.012), -0.530, -0.560, 0.0020,
              [hs.circle(0, y, 0.0150, 24)])
    st.add(bm, 'emitter yoke', 'body', 'oxblood', texel=1.4)
    bm = kit.new()
    for s in (-1, 1):
        kit.screw(bm, s * 0.0390, 0.074, -0.560, (0, 0, -1), 0.0040, 0.0012)
        kit.screw(bm, s * 0.0390, 0.045, -0.560, (0, 0, -1), 0.0040, 0.0012)
    st.add(bm, 'yoke screws', 'body', 'steel')
    for s in (-1, 1):
        outline = hs.fillet([(0.552, 0.0410), (0.780, 0.0420), (0.806, 0.0500), (0.806, 0.0700), (0.780, 0.0780),
                             (0.552, 0.0790)], 0.003, 2)
        slots = [hs.slot(0.620 + k * 0.070, 0.060, 0.034, 0.0070, 4) for k in range(3)]
        bm = kit.new()
        kit.side(bm, outline, s * 0.0400, 0.0136, 0.0016, slots)
        st.add(bm, f'emitter prong {s}', 'body', 'titanium', texel=1.4)
        bm = kit.new()
        kit.side(bm, hs.slot(0.668, 0.060, 0.214, 0.0200, 5), s * 0.0338, 0.0016, 0.0005)
        st.add(bm, f'prong channel {s}', 'body', 'void', texel=0.4)
        bm = kit.new()
        hs.box(bm, (0.0120, 0.0300, 0.0300), (s * 0.0340, y, -0.795), 0.0030, 2,
               hs.rot('Y', s * 20, (s * 0.034, y, -0.795)))
        st.add(bm, f'prong tip {s}', 'body', 'nitride', texel=1.2)
        bm = kit.new()
        for u in (0.564, 0.645, 0.705, 0.775):
            kit.screw(bm, s * 0.0468, y, -u, (s, 0, 0), 0.0028, 0.0008)
        st.add(bm, f'prong screws {s}', 'body', 'steel')

    bm = kit.new()
    kit.lathe_z(bm, 0, y, [(0.318, 0.0), (0.318, 0.0140), (0.800, 0.0140), (0.800, 0.0)], 24)
    st.add(bm, 'bore rod', 'body', 'blued', texel=1.0)
    # coil rings: end flanges, thin winding ribs (the glow band shows between) and struts
    for i, u in enumerate(RING_U):
        bm = kit.new()
        for du in (-0.010, 0.010):
            kit.ring_z(bm, 0, y, u + du - 0.0024, u + du + 0.0024, 0.0296, 0.0158, 32, 0.0008)
        st.add(bm, f'coil flange {i}', 'body', 'nitride', texel=1.3)
        bm = kit.new()
        for du in (-0.0045, 0.0, 0.0045):
            kit.ring_z(bm, 0, y, u + du - 0.0009, u + du + 0.0009, 0.0274, 0.0240, 32, 0.0004)
        st.add(bm, f'coil winding {i}', 'body', 'copper', texel=1.1)
        bm = kit.new()
        for s in (-1, 1):
            for dy in (-0.008, 0.008):
                hs.cyl(bm, (s * 0.0270, y + dy, -u - 0.010), (s * 0.0345, y + dy, -u - 0.010), 0.0026, 10, 0.0004)
        st.add(bm, f'coil struts {i}', 'body', 'steel')
    # stepped crown: the face is the muzzle, the bore stays open for the glow
    bm = kit.new()
    kit.lathe_z(bm, 0, y, [(0.786, 0.0140), (0.786, 0.0196), (0.795, 0.0196), (0.797, 0.0236), (0.806, 0.0236),
                           (0.807, 0.0206), (0.813, 0.0206), (0.814, 0.0226), (0.818, 0.0226), (0.820, 0.0212),
                           (0.820, 0.0174), (0.800, 0.0172), (0.797, 0.0140)], 36, closed=True)
    st.add(bm, 'crown', 'body', 'titanium', texel=1.6)


# ------------------------------------------------------------------ stock
def stock(st):
    bm = kit.new()
    outline = [(-0.034, 0.087), (-0.250, 0.087), (-0.262, 0.070), (-0.262, -0.046), (-0.232, -0.056),
               (-0.050, -0.010), (-0.038, 0.004), (-0.052, 0.012), (-0.224, -0.026), (-0.230, 0.046),
               (-0.200, 0.058), (-0.034, 0.058)]
    radii = [0.002, 0.008, 0.008, 0.012, 0.008, 0.006, 0.004, 0.010, 0.014, 0.014, 0.010, 0.002]
    kit.side(bm, hs.fillet(outline, radii, 4), 0, 0.0340, 0.0036)
    st.add(bm, 'stock frame', 'body', 'graphite', texel=1.3)
    bm = kit.new()
    kit.bar(bm, (0, 0.056, 0.060), (0, -0.012, 0.176), 0.0200, 0.0120, 0.0024)
    st.add(bm, 'stock brace', 'body', 'nitride', texel=1.0)
    bm = kit.new()
    kit.side_screws(bm, [(-0.048, 0.073), (-0.244, 0.070), (-0.244, -0.038), (-0.052, -0.001)], 0.0170, r=0.0040)
    st.add(bm, 'stock screws', 'body', 'steel')
    bm = kit.new()
    kit.prism(bm, kit.octagon(0.0230, -0.052, 0.097, 0.010), 0.256, 0.262, 0.0010)
    st.add(bm, 'butt shim', 'body', 'oxblood', texel=0.8)
    bm = kit.new()
    pad = [(-0.262, 0.097), (-0.262, -0.053)]
    n = 8
    for k in range(n):
        v0 = -0.053 + 0.150 * k / n
        v1 = -0.053 + 0.150 * (k + 1) / n
        pad += [(-0.2780, v0 + 0.002), (-0.2780, v1 - 0.0046), (-0.2744, v1 - 0.0036), (-0.2744, v1 - 0.0010)]
    pad = pad[:-2] + [(-0.2780, 0.095)]
    kit.side(bm, pad, 0, 0.0480, 0.0040)
    st.add(bm, 'butt pad', 'body', 'rubber', texel=1.0)
    bm = kit.new()
    for k in range(3):
        u = -0.236 + k * 0.012
        for s in (-1, 1):
            kit.side(bm, [(u, -0.040), (u + 0.005, -0.040), (u + 0.016, -0.014), (u + 0.011, -0.014)], s * 0.0172,
                     0.0010, 0.0003)
    st.add(bm, 'stock slash inlay', 'body', 'ceramic', texel=0.8)
    # padded cheek rest on two posts
    bm = kit.new()
    for u in (-0.112, -0.184):
        hs.cyl(bm, (0, 0.084, -u), (0, 0.096, -u), 0.0058, 12, 0.0006)
    st.add(bm, 'cheek posts', 'body', 'steel')
    bm = kit.new()
    sections = []
    for u, s in ((-0.092, 0.55), (-0.098, 0.88), (-0.108, 1.0), (-0.190, 1.0), (-0.200, 0.88), (-0.206, 0.55)):
        ring = []
        for px, pv in hs.superellipse(0.0200 * (0.80 + 0.20 * s), 0.0100 * s, 24, 3.0):
            ring.append((px, 0.1032 + pv + (0.0100 - 0.0100 * s) * 0.3, -u))
        sections.append(ring)
    hs.loft(bm, sections)
    st.add(bm, 'cheek rest', 'body', 'oxblood', smooth=60, texel=1.2)


# ------------------------------------------------------------------ grip and trigger
def grip_and_trigger(st):
    bm = kit.new()
    stations = [  # v, centre u, half depth, half width, front groove
        (-0.028, 0.0560, 0.0300, 0.0230, 0.0), (-0.044, 0.0515, 0.0258, 0.0236, 0.0010),
        (-0.062, 0.0462, 0.0252, 0.0250, 0.0), (-0.082, 0.0404, 0.0258, 0.0262, 0.0014),
        (-0.102, 0.0348, 0.0264, 0.0268, 0.0), (-0.122, 0.0290, 0.0268, 0.0268, 0.0012),
        (-0.142, 0.0232, 0.0272, 0.0268, 0.0), (-0.166, 0.0152, 0.0290, 0.0276, 0.0),
    ]
    kit.loft_grip(bm, stations)
    st.add(bm, 'pistol grip', 'body', 'stipple', smooth=60, texel=1.2)
    bm = kit.new()
    cap = [(px, -0.166, -(0.0152 + pu)) for px, pu in hs.superellipse(0.0286, 0.0302, 24, 2.7)]
    cap2 = [(px * 0.92, -0.180, -(0.0110 + pu * 0.92)) for px, pu in hs.superellipse(0.0286, 0.0302, 24, 2.7)]
    hs.loft(bm, [cap, cap2])
    st.add(bm, 'grip heel', 'body', 'oxblood', smooth=50)
    bm = kit.new()
    guard = hs.fillet([(0.062, -0.038), (0.142, -0.032), (0.142, -0.060), (0.128, -0.084), (0.060, -0.086),
                       (0.046, -0.080)], [0, 0, 0.008, 0.012, 0.006, 0], 4)
    hole = hs.fillet([(0.070, -0.042), (0.134, -0.040), (0.134, -0.058), (0.124, -0.077), (0.064, -0.079)], 0.008, 4)
    kit.side(bm, guard, 0, 0.0200, 0.0016, [hole])
    st.add(bm, 'trigger guard', 'body', 'polymer', texel=1.1)
    bm = kit.new()
    blade = hs.fillet([(0.101, -0.038), (0.093, -0.040), (0.089, -0.054), (0.0905, -0.066), (0.096, -0.073),
                       (0.0985, -0.071), (0.096, -0.063), (0.0958, -0.052), (0.101, -0.042)], 0.0016, 2)
    kit.side(bm, blade, 0, 0.0074, 0.0009)
    st.add(bm, 'trigger blade', 'trigger', 'steel', texel=1.6)


# ------------------------------------------------------------------ power cell
def power_cell(st):
    tilt = hs.rot('X', 2.9, (0, -0.072, -0.185))
    bm = kit.new()
    hs.box(bm, (0.0560, 0.0860, 0.0700), (0, -0.070, -0.185), 0.0052, 2, tilt)
    st.add(bm, 'power cell', 'mag', 'nitride', texel=1.7)
    bm = kit.new()
    for dz in (-0.0365, 0.0365):
        for s in (-1, 1):
            hs.box(bm, (0.0100, 0.0900, 0.0060), (s * 0.0245, -0.070, -0.185 + dz), 0.0016, 2, tilt)
    st.add(bm, 'cell corner ribs', 'mag', 'graphite', texel=1.0)
    bm = kit.new()
    hs.box(bm, (0.0620, 0.0140, 0.0780), (0, -0.117, -0.1835), 0.0040, 2, tilt)
    st.add(bm, 'cell floor', 'mag', 'oxblood', texel=1.2)
    bm = kit.new()
    for i in range(3):
        hs.box(bm, (0.0440, 0.0100, 0.0030), (0, -0.050 - i * 0.020, -0.2208), 0.0008, 1, tilt)
    st.add(bm, 'cell indicator wells', 'mag', 'void', texel=0.6)
    bm = kit.new()
    for y in (-0.040, -0.100):
        for s in (-1, 1):
            kit.screw(bm, s * 0.0280, y, -0.205, (s, 0, 0), 0.0036, 0.0010)
    st.add(bm, 'cell screws', 'mag', 'steel')


# ------------------------------------------------------------------ charging sled
def sled(st):
    bm = kit.new()
    kit.side(bm, hs.fillet([(0.026, 0.113), (0.078, 0.113), (0.078, 0.126), (0.066, 0.133), (0.036, 0.133),
                            (0.026, 0.126)], 0.002, 2), 0, 0.0500, 0.0016)
    st.add(bm, 'sled body', 'bolt', 'parkerized', texel=1.4)
    bm = kit.new()
    for i in range(4):
        hs.box(bm, (0.0420, 0.0030, 0.0040), (0, 0.1335, -(0.040 + i * 0.008)), 0.0009, 1)
    st.add(bm, 'sled serrations', 'bolt', 'nitride', texel=1.1)
    bm = kit.new()
    hs.cyl(bm, (0.024, 0.121, -0.050), (0.038, 0.121, -0.050), 0.0074, 18, 0.0010)
    st.add(bm, 'sled knob knurl', 'bolt', 'knurl', texel=1.2)


# ------------------------------------------------------------------ iron sights
def sights(st):
    part = 'factory-optic'
    h = SIGHT_Y
    # rear: saddle on the sled rails, two ears either side of a 16 mm notch
    bm = kit.new()
    hs.box(bm, (0.0420, 0.0120, 0.0360), (0, h - 0.038, 0.0), 0.0016, 2)
    hs.box(bm, (0.0360, 0.0080, 0.0180), (0, h - 0.032, 0.0), 0.0010, 2)
    for s in (-1, 1):
        kit.prism(bm, [(s * 0.008, h - 0.032), (s * 0.018, h - 0.032), (s * 0.018, h - 0.006), (s * 0.015, h),
                       (s * 0.008, h)] if s > 0 else
                  [(-0.008, h - 0.032), (-0.008, h), (-0.015, h), (-0.018, h - 0.006), (-0.018, h - 0.032)],
                  0.009, -0.009, 0.0007)
    st.add(bm, 'rear sight', part, 'nitride', texel=1.4)
    bm = kit.new()
    for s in (-1, 1):
        hs.cyl(bm, (s * 0.018, h - 0.035, 0.002), (s * 0.0245, h - 0.035, 0.002), 0.0064, 16, 0.0009)
    st.add(bm, 'sight drum knurl', part, 'knurl', texel=1.1)
    # front: blade on a riser off the yoke
    bm = kit.new()
    kit.side(bm, [(0.534, 0.084), (0.556, 0.084), (0.552, h - 0.030), (0.538, h - 0.030)], 0, 0.0200, 0.0016,
             [hs.slot(0.545, 0.108, 0.026, 0.0066, 4, math.pi / 2)])
    hs.box(bm, (0.0300, 0.0080, 0.0140), (0, h - 0.030, -0.545), 0.0010, 2)
    st.add(bm, 'front sight base', part, 'nitride', texel=1.2)
    bm = kit.new()
    hs.box(bm, (0.0076, 0.0300, 0.0120), (0, h - 0.015, -0.545), 0.0008, 2)
    st.add(bm, 'front blade', part, 'oxblood', texel=1.6)


# ------------------------------------------------------------------ cell collar (cloned six times)
def collar(st):
    """Hardware of one travelling collar, centred on the origin along the bore."""
    bm = kit.new()
    for du in (-0.014, 0.014):
        kit.ring_z(bm, 0, 0.0, du - 0.0026, du + 0.0026, 0.0224, 0.0190, 30, 0.0008)
    st.add(bm, 'collar rings', 'collar', 'steel', texel=1.4)
    bm = kit.new()
    for k in range(3):
        a = math.tau * k / 3 + math.pi / 2
        c, s = math.cos(a), math.sin(a)
        hs.box(bm, (0.0036, 0.0036, 0.0300), (c * 0.0214, s * 0.0214, 0), 0.0008, 1,
               hs.rot('Z', math.degrees(a), (c * 0.0214, s * 0.0214, 0)))
    st.add(bm, 'collar tie bars', 'collar', 'nitride', texel=1.2)


def extra_surfaces(base, srgb):
    def temper(g):
        u = g.axis('Y')
        warp = g.noise(60.0, 3.0, 0.6)
        t = g.math('ADD', g.remap(u, 0.640, 0.830), g.remap(warp, 0.3, 0.7, -0.12, 0.12), clamp=True)
        ramp = g.node('ShaderNodeValToRGB')
        stops = [(0.00, srgb(104, 106, 112)), (0.34, srgb(150, 118, 76)), (0.55, srgb(112, 66, 130)),
                 (0.76, srgb(58, 98, 160)), (1.00, srgb(150, 150, 156))]
        elements = ramp.color_ramp.elements
        while len(elements) < len(stops):
            elements.new(0.5)
        for element, (pos, col) in zip(elements, stops):
            element.position = pos
            element.color = (*col, 1.0)
        g.links.new(t, ramp.inputs[0])
        return ramp.outputs[0]
    return {
        'titanium': dict(base=(0.2, 0.2, 0.2), tint=temper, metal=0.62, rough=0.30, detail='brushed', grime=0.55,
                         bump=1.0, wear=dict(color=(0.62, 0.60, 0.58), metal=0.8, rough=0.34, edge=0.5, scratch=0.14),
                         mottle=0.05, brush_axis=(1.0, 0.03, 1.0)),
    }
