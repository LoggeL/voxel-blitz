"""AT-12 ARCHER geometry in game gun space (docs/titanfall.md §6).

Design reference: docs/design/archer/concept-a.png (the approved concept).
A hollow octagonal tube whose middle top half is a hinged lid over the loading
trough (`lid`), two tan armour saddles, a cheek seeker, two ring sights, two
grips, a flared exhaust and one complete missile (`rocket`, authored at the
origin and instanced twice at runtime). The muzzle collar face is u = 0.90.
"""
import math

import hardsurface as hs
import kit

NAME = 'archer'
AXIS_Y = 0.075
MUZZLE_U = 0.900
SIGHT_Y = 0.190
HINGE = (0.061, AXIS_Y, -0.190)
R_OUT, R_IN = 0.064, 0.054
PARTS = ['body', 'bolt', 'trigger', 'factory-optic', 'lid', 'rocket', 'lamp']
# The lid and the missile bake clear of the tube so neither one shadows the other.
BAKE_OFFSETS = {'lid': (0.0, 0.42, 0.0), 'rocket': (0.52, 0.0, 0.0)}
MARKERS = {
    'muzzle': (0.0, AXIS_Y, -MUZZLE_U),
    'sight': (0.0, SIGHT_Y, 0.079),
    'grip': (0.045, -0.030, -0.070),
    'support': (-0.060, -0.010, -0.380),
    'hinge': HINGE,
    'seat': (0.0, AXIS_Y, -0.260),
}
WORLD_DROP = ('screws', 'pins', 'bolts', 'ribs', 'knurl', 'serrations', 'checkering', 'inlay', 'cable', 'sling',
              'runners', 'liner')
WORLD_RATIO = 0.42
SEG_ANGLES = [math.pi / 8 + k * math.pi / 4 for k in range(8)]


def decals(d):
    face = math.cos(math.pi / 8)
    tube, shell_lid, saddle = R_OUT * face, 0.0670 * face, 0.0790 * face
    lower_saddle = 0.0800 * face
    lift = BAKE_OFFSETS['lid'][1]
    rocket = BAKE_OFFSETS['rocket'][0]
    ink, dark = (0.78, 0.72, 0.52), (0.05, 0.04, 0.03)
    return [
        d('at-name', -1, shell_lid, 0.372, 0.206, 0.0780 + lift, 0.0990 + lift, ['olive-at'], paint=ink),
        d('at-name', 1, shell_lid, 0.206, 0.372, 0.0780 + lift, 0.0990 + lift, ['olive-at'], paint=ink),
        d('at-data', -1, tube, 0.787, 0.711, 0.0600, 0.0740, ['olive-at'], paint=ink),
        d('at-data', 1, tube, 0.711, 0.787, 0.0600, 0.0740, ['olive-at'], paint=ink),
        d('at-backblast', -1, saddle, -0.090, -0.148, 0.0610, 0.0750, ['tan-at'], paint=dark),
        d('at-backblast', 1, saddle, -0.148, -0.090, 0.0610, 0.0750, ['tan-at'], paint=dark),
        d('at-arrow', -1, lower_saddle, 0.474, 0.430, 0.0540, 0.0646, ['tan-at'], paint=dark),
        d('at-round', -1, 0.0306, 0.066, -0.060, -0.0085, 0.0085, ['rocket-paint'], paint=dark, reach=0.004,
          centre=rocket),
        d('at-round', 1, 0.0306, -0.060, 0.066, -0.0085, 0.0085, ['rocket-paint'], paint=dark, reach=0.004,
          centre=rocket),
    ]


def octagon_ring(r, y=AXIS_Y, x=0.0):
    return [(x + r * math.cos(a), y + r * math.sin(a)) for a in SEG_ANGLES]


def half_section(r_out, r_in, upper):
    """Half an octagonal shell split mid-face at the horizontal seam."""
    face = math.cos(math.pi / 8)
    angles = [0.0, math.pi / 8, 3 * math.pi / 8, 5 * math.pi / 8, 7 * math.pi / 8, math.pi]
    if not upper:
        angles = [a + math.pi for a in angles]

    def point(r, a):
        rr = r * face if abs(math.sin(a)) < 1e-6 else r
        return (rr * math.cos(a), AXIS_Y + rr * math.sin(a))
    return [point(r_out, a) for a in angles] + [point(r_in, a) for a in reversed(angles)]


def shell(bm, r_out, r_in, z0, z1, bevel=0.0014):
    kit.prism(bm, octagon_ring(r_out), z0, z1, bevel, [octagon_ring(r_in)])


def half(bm, r_out, r_in, z0, z1, upper, bevel=0.0012):
    kit.prism(bm, half_section(r_out, r_in, upper), z0, z1, bevel)


def face_bolts(bm, r, z, normal_z, size=0.0040):
    for a in SEG_ANGLES:
        kit.screw(bm, r * math.cos(a), AXIS_Y + r * math.sin(a), z, (0, 0, normal_z), size, 0.0014, 6)


def flat_bolts(bm, r, z, angles=(0, math.pi / 2, math.pi, -math.pi / 2), size=0.0036):
    face = r * math.cos(math.pi / 8)
    for a in angles:
        kit.screw(bm, face * math.cos(a), AXIS_Y + face * math.sin(a), z, (math.cos(a), math.sin(a), 0), size,
                  0.0012, 6)


def build(st):
    front(st)
    trough(st)
    rear(st)
    lid(st)
    seeker(st)
    grips(st)
    sights(st)
    latch(st)
    rocket(st)


# ------------------------------------------------------------------ muzzle section
def front(st):
    bm = kit.new()
    shell(bm, R_OUT, R_IN, -0.900 + 0.030, -0.565)
    st.add(bm, 'forward tube', 'body', 'olive-at', smooth=30, texel=1.4)
    # muzzle collar: its face is the gameplay muzzle
    bm = kit.new()
    shell(bm, 0.0780, 0.0535, -MUZZLE_U, -0.864, 0.0050)
    st.add(bm, 'muzzle collar', 'body', 'black', smooth=30, texel=1.5)
    bm = kit.new()
    face_bolts(bm, 0.0660, -MUZZLE_U + 0.0015, -1, 0.0042)
    flat_bolts(bm, 0.0780, -0.882)
    st.add(bm, 'collar bolts', 'body', 'steel')
    bm = kit.new()
    shell(bm, 0.0712, 0.0630, -0.847, -0.835, 0.0012)
    st.add(bm, 'muzzle band', 'body', 'tan-at', smooth=30, texel=1.0)
    bm = kit.new()
    kit.ring_z(bm, 0, AXIS_Y, 0.800, 0.866, 0.0545, 0.0520, 48, 0.0006)
    st.add(bm, 'bore liner', 'body', 'void', texel=0.4)
    # forward saddle and seam ring
    bm = kit.new()
    shell(bm, 0.0770, 0.0636, -0.628, -0.574, 0.0040)
    st.add(bm, 'forward saddle', 'body', 'tan-at', smooth=30, texel=1.5)
    bm = kit.new()
    shell(bm, 0.0662, 0.0520, -0.578, -0.540, 0.0026)
    st.add(bm, 'seam ring', 'body', 'black', smooth=30, texel=1.2)
    bm = kit.new()
    flat_bolts(bm, 0.0770, -0.590)
    flat_bolts(bm, 0.0770, -0.614)
    st.add(bm, 'saddle screws', 'body', 'steel')
    bm = kit.new()
    shell(bm, 0.0668, 0.0630, -0.706, -0.697, 0.0008)
    shell(bm, 0.0668, 0.0630, -0.800, -0.791, 0.0008)
    st.add(bm, 'tube hoops', 'body', 'black', smooth=30, texel=0.9)


# ------------------------------------------------------------------ loading trough
def trough(st):
    bm = kit.new()
    half(bm, 0.0662, R_IN - 0.0020, -0.556, 0.064, False)
    st.add(bm, 'trough', 'body', 'olive-at', smooth=30, texel=1.5)
    bm = kit.new()
    for s in (-1, 1):
        hs.box(bm, (0.0110, 0.0120, 0.5600), (s * 0.0475, AXIS_Y - 0.0230, -0.244), 0.0020, 2)
    st.add(bm, 'trough runners', 'body', 'steel', texel=0.9)
    bm = kit.new()
    for k in range(9):
        z = -0.500 + k * 0.064
        hs.box(bm, (0.0400, 0.0040, 0.0080), (0, AXIS_Y - 0.0500, z), 0.0012, 1)
    st.add(bm, 'trough ribs', 'body', 'nitride', texel=0.8)
    # seam rails along both lips (the lid closes onto them)
    bm = kit.new()
    for s in (-1, 1):
        hs.box(bm, (0.0130, 0.0150, 0.5400), (s * 0.0614, AXIS_Y - 0.0085, -0.244), 0.0026, 2)
    st.add(bm, 'seam rails', 'body', 'black', texel=1.1)
    # lower halves of the two armour saddles
    for z in (-0.450, -0.105):
        bm = kit.new()
        half(bm, 0.0776, 0.0640, z - 0.0345, z + 0.0345, False, 0.0030)
        st.add(bm, f'saddle ring low {z:.3f}', 'body', 'black', smooth=30, texel=1.2)
        bm = kit.new()
        half(bm, 0.0800, 0.0740, z - 0.0265, z + 0.0225, False, 0.0022)
        st.add(bm, f'saddle low {z:.3f}', 'body', 'tan-at', smooth=30, texel=1.5)
        bm = kit.new()
        flat_bolts(bm, 0.0800, z - 0.017, (-math.pi / 2, -math.pi / 4, -3 * math.pi / 4))
        flat_bolts(bm, 0.0800, z + 0.013, (-math.pi / 2, -math.pi / 4, -3 * math.pi / 4))
        st.add(bm, f'saddle low screws {z:.3f}', 'body', 'steel')
        bm = kit.new()
        hs.cyl(bm, (HINGE[0] + 0.004, AXIS_Y, z - 0.040), (HINGE[0] + 0.004, AXIS_Y, z + 0.040), 0.0096, 18, 0.0014)
        st.add(bm, f'hinge pins {z:.3f}', 'body', 'steel', texel=1.0)
        bm = kit.new()
        hs.box(bm, (0.0150, 0.0140, 0.0260), (-0.0720, AXIS_Y - 0.0140, z), 0.0030, 2)
        st.add(bm, f'latch keeper {z:.3f}', 'body', 'black', texel=1.1)
    # status lamps on the left lip
    for z in (-0.420, -0.080):
        bm = kit.new()
        hs.box(bm, (0.0044, 0.0110, 0.0340), (-0.0686, AXIS_Y - 0.0200, z), 0.0008, 1)
        st.add(bm, f'lamp bezel {z:.3f}', 'body', 'black', texel=1.2)
        bm = kit.new()
        hs.box(bm, (0.0016, 0.0060, 0.0270), (-0.0712, AXIS_Y - 0.0200, z), 0.0004, 1)
        st.add(bm, f'status lamp {z:.3f}', 'body', 'glow-cyan', weighted=False)
    bm = kit.new()
    m = hs.frame((0, AXIS_Y - 0.0625, -0.285), (1, 0, 0), (0, 0, 1))
    hs.box(bm, (0.0300, 0.0080, 0.0500), (0, AXIS_Y - 0.0640, -0.285), 0.0018, 2)
    st.add(bm, 'sling plate', 'body', 'black')


# ------------------------------------------------------------------ rear section
def rear(st):
    bm = kit.new()
    shell(bm, 0.0670, 0.0450, 0.060, 0.176, 0.0024)
    st.add(bm, 'rear tube', 'body', 'olive-at', smooth=30, texel=1.3)
    bm = kit.new()
    shell(bm, 0.0790, 0.0630, 0.081, 0.156, 0.0046)
    st.add(bm, 'rear saddle', 'body', 'tan-at', smooth=30, texel=1.7)
    bm = kit.new()
    flat_bolts(bm, 0.0790, 0.090, size=0.0040)
    flat_bolts(bm, 0.0790, 0.147, size=0.0040)
    st.add(bm, 'rear saddle screws', 'body', 'steel')
    bm = kit.new()
    shell(bm, 0.0730, 0.0450, 0.1725, 0.1940, 0.0026)
    st.add(bm, 'exhaust collar', 'body', 'black', smooth=30, texel=1.2)
    bm = kit.new()
    shell(bm, 0.0585, 0.0430, 0.1900, 0.2420, 0.0016)
    st.add(bm, 'exhaust tube', 'body', 'scorched', smooth=30, texel=1.3)
    bm = kit.new()
    shell(bm, 0.0662, 0.0430, 0.2410, 0.2600, 0.0030)
    st.add(bm, 'exhaust lip', 'body', 'black', smooth=30, texel=1.2)
    bm = kit.new()
    for k in range(3):
        shell(bm, 0.0615, 0.0580, 0.2000 + k * 0.0125, 0.2055 + k * 0.0125, 0.0010)
    st.add(bm, 'exhaust ribs', 'body', 'scorched', smooth=30, texel=0.8)
    bm = kit.new()
    kit.ring_z(bm, 0, AXIS_Y, -0.258, -0.170, 0.0440, 0.0420, 40, 0.0005)
    st.add(bm, 'nozzle liner', 'body', 'void', texel=0.4)
    # padded shoulder rest
    bm = kit.new()
    kit.side(bm, hs.fillet([(-0.210, 0.012), (-0.124, 0.014), (-0.130, -0.002), (-0.204, -0.012)],
                           [0.004, 0.004, 0.008, 0.012], 4), 0, 0.0960, 0.0070)
    st.add(bm, 'shoulder rest', 'body', 'rubber', smooth=48, texel=1.2)
    bm = kit.new()
    for k, z in enumerate((0.141, 0.158, 0.175, 0.192)):
        hs.box(bm, (0.0980, 0.0040, 0.0060), (0, -0.0070 - k * 0.0010, z), 0.0014, 1)
    st.add(bm, 'shoulder ribs', 'body', 'rubber')
    # cheek block under the ammo counter
    bm = kit.new()
    kit.side(bm, hs.fillet([(-0.140, 0.132), (-0.086, 0.132), (-0.092, 0.1485), (-0.140, 0.1485)], 0.004, 3), -0.025,
             0.0600, 0.0036)
    st.add(bm, 'cheek block', 'body', 'tan-at', texel=1.4)


# ------------------------------------------------------------------ lid
def lid(st):
    bm = kit.new()
    half(bm, 0.0670, R_IN - 0.0020, -0.545, 0.055, True, 0.0014)
    st.add(bm, 'lid shell', 'lid', 'olive-at', smooth=30, texel=1.6)
    for z in (-0.450, -0.105):
        bm = kit.new()
        half(bm, 0.0776, 0.0662, z - 0.0345, z + 0.0345, True, 0.0030)
        st.add(bm, f'lid ring {z:.3f}', 'lid', 'black', smooth=30, texel=1.2)
        bm = kit.new()
        half(bm, 0.0800, 0.0740, z - 0.0265, z + 0.0225, True, 0.0022)
        st.add(bm, f'lid saddle {z:.3f}', 'lid', 'tan-at', smooth=30, texel=1.6)
        bm = kit.new()
        flat_bolts(bm, 0.0800, z - 0.017, (math.pi / 2, math.pi / 4, 3 * math.pi / 4))
        flat_bolts(bm, 0.0800, z + 0.013, (math.pi / 2, math.pi / 4, 3 * math.pi / 4))
        st.add(bm, f'lid screws {z:.3f}', 'lid', 'steel')
        bm = kit.new()
        hs.box(bm, (0.0160, 0.0170, 0.0240), (-0.0700, AXIS_Y + 0.0090, z), 0.0030, 2)
        hs.box(bm, (0.0050, 0.0190, 0.0140), (-0.0775, AXIS_Y + 0.0000, z), 0.0018, 2)
        st.add(bm, f'lid latch {z:.3f}', 'lid', 'steel', texel=1.2)
        bm = kit.new()
        for dz in (-0.026, 0.026):
            hs.box(bm, (0.0150, 0.0120, 0.0140), (0.0625, AXIS_Y + 0.0080, z + dz), 0.0030, 2)
        st.add(bm, f'lid knuckles {z:.3f}', 'lid', 'black', texel=1.1)
    # vent ridges and a spine strip along the top face
    top = AXIS_Y + 0.0670 * math.cos(math.pi / 8)
    bm = kit.new()
    for z in (-0.372, -0.342, -0.312):
        hs.box(bm, (0.0420, 0.0052, 0.0100), (0, top + 0.0016, z), 0.0018, 2)
    st.add(bm, 'lid vent ribs', 'lid', 'black', texel=1.0)
    bm = kit.new()
    hs.box(bm, (0.0200, 0.0036, 0.1500), (0, top + 0.0010, -0.215), 0.0012, 1)
    st.add(bm, 'lid spine inlay', 'lid', 'black', texel=0.9)
    bm = kit.new()
    for z in (-0.285, -0.150):
        for s in (-1, 1):
            kit.screw(bm, s * 0.0150, top + 0.0002, z, (0, 1, 0), 0.0034, 0.0012, 6)
    st.add(bm, 'lid spine screws', 'lid', 'steel')
    bm = kit.new()
    hs.box(bm, (0.0460, 0.0028, 0.0260), (0, top + 0.0008, -0.515), 0.0008, 1)
    st.add(bm, 'lid hazard plate', 'lid', 'hazard', texel=1.2)
    bm = kit.new()
    for k in range(4):
        hs.box(bm, (0.0060, 0.0012, 0.0300), (-0.0165 + k * 0.0110, top + 0.0025, -0.515), 0.0003, 1,
               hs.rot('Y', 35, (-0.0165 + k * 0.0110, top + 0.0025, -0.515)))
    st.add(bm, 'hazard stripes', 'lid', 'black', texel=1.0)


# ------------------------------------------------------------------ seeker
def seeker(st):
    x, y = -0.083, AXIS_Y + 0.007
    bm = kit.new()
    kit.lathe_z(bm, x, y, [(0.586, 0.0), (0.586, 0.0200), (0.596, 0.0262), (0.668, 0.0262), (0.672, 0.0240),
                           (0.676, 0.0262), (0.682, 0.0262), (0.682, 0.0)], 8, phase=math.pi / 8)
    st.add(bm, 'seeker housing', 'body', 'black', smooth=30, texel=1.7)
    bm = kit.new()
    kit.ring_z(bm, x, y, 0.679, 0.696, 0.0292, 0.0205, 32, 0.0016)
    st.add(bm, 'seeker bezel', 'body', 'black', texel=1.6)
    bm = kit.new()
    kit.knurl_ring(bm, x, y, 0.624, 0.644, 0.0278, 34, 0.0010, 0.0255)
    st.add(bm, 'seeker focus knurl', 'body', 'knurl', texel=1.2)
    bm = kit.new()
    kit.lathe_z(bm, x, y, [(0.6820, 0.0), (0.6826, 0.0205), (0.6830, 0.0)], 32)
    st.add(bm, 'seeker iris', 'body', 'void', texel=0.4)
    bm = kit.new()
    kit.ring_z(bm, x, y, 0.6832, 0.6844, 0.0118, 0.0092, 32, 0.0003)
    kit.lathe_z(bm, x, y, [(0.6832, 0.0), (0.6846, 0.0040), (0.6848, 0.0)], 18)
    st.add(bm, 'seeker eye', 'body', 'glow-cyan', weighted=False)
    bm = kit.new()
    kit.lathe_z(bm, x, y, [(0.6900, 0.0), (0.6912, 0.0206), (0.6920, 0.0)], 32)
    st.add(bm, 'seeker glass', 'body', 'lens', weighted=False)
    # bracket saddle onto the tube flank
    bm = kit.new()
    hs.box(bm, (0.0310, 0.0170, 0.0600), (-0.0640, AXIS_Y + 0.0120, -0.616), 0.0034, 2)
    hs.box(bm, (0.0170, 0.0440, 0.0150), (-0.0650, AXIS_Y + 0.0020, -0.601), 0.0030, 2)
    hs.box(bm, (0.0170, 0.0440, 0.0150), (-0.0650, AXIS_Y + 0.0020, -0.662), 0.0030, 2)
    st.add(bm, 'seeker bracket', 'body', 'parkerized', texel=1.3)
    bm = kit.new()
    for z in (-0.601, -0.662):
        kit.screw(bm, -0.0736, AXIS_Y - 0.014, z, (-1, 0, 0), 0.0040, 0.0012)
    st.add(bm, 'seeker screws', 'body', 'steel')
    bm = kit.new()
    kit.cable(bm, [(x + 0.004, y + 0.020, -0.592), (-0.074, AXIS_Y + 0.056, -0.566), (-0.052, AXIS_Y + 0.056, -0.548),
                   (-0.046, AXIS_Y + 0.046, -0.536)], 0.0042, 8, 0.14)
    st.add(bm, 'seeker cable', 'body', 'rubber', weighted=False, smooth=60)


# ------------------------------------------------------------------ grips and trigger
def grips(st):
    # rear pistol grip under the gripstock, raked back
    bm = kit.new()
    stations = [  # v, centre u, half depth, half width, front groove
        (0.022, 0.0750, 0.0250, 0.0188, 0.0), (0.000, 0.0700, 0.0232, 0.0188, 0.0010),
        (-0.020, 0.0662, 0.0232, 0.0196, 0.0), (-0.040, 0.0624, 0.0236, 0.0200, 0.0012),
        (-0.060, 0.0586, 0.0238, 0.0200, 0.0), (-0.078, 0.0552, 0.0248, 0.0202, 0.0),
    ]
    kit.loft_grip(bm, stations)
    st.add(bm, 'pistol grip', 'body', 'stipple', smooth=60, texel=1.3)
    bm = kit.new()
    cap = [(px, -0.078, -(0.0552 + pu)) for px, pu in hs.superellipse(0.0210, 0.0262, 24, 3.0)]
    cap2 = [(px * 0.92, -0.090, -(0.0536 + pu * 0.92)) for px, pu in hs.superellipse(0.0210, 0.0262, 24, 3.0)]
    hs.loft(bm, [cap, cap2])
    st.add(bm, 'grip cap', 'body', 'tan-at', smooth=45, texel=1.2)
    bm = kit.new()
    housing = hs.fillet([(0.028, 0.008), (0.034, 0.030), (0.176, 0.030), (0.186, 0.008), (0.160, -0.004),
                         (0.040, -0.004)], 0.005, 3)
    kit.side(bm, housing, 0.002, 0.0420, 0.0034)
    st.add(bm, 'grip stock', 'body', 'black', texel=1.3)
    bm = kit.new()
    guard = hs.fillet([(0.092, -0.002), (0.154, -0.002), (0.154, -0.012), (0.146, -0.030), (0.090, -0.034),
                       (0.080, -0.026)], [0, 0, 0.004, 0.008, 0.006, 0], 4)
    hole = hs.fillet([(0.090, -0.002), (0.147, -0.002), (0.147, -0.012), (0.141, -0.024), (0.092, -0.027),
                      (0.087, -0.022)], 0.006, 3)
    kit.side(bm, guard, 0.004, 0.0120, 0.0012, [hole])
    st.add(bm, 'trigger guard', 'body', 'parkerized', texel=1.2)
    bm = kit.new()
    blade = hs.fillet([(0.116, 0.004), (0.108, 0.002), (0.105, -0.008), (0.1065, -0.018), (0.112, -0.022),
                       (0.114, -0.020), (0.1115, -0.013), (0.1115, -0.006), (0.116, 0.000)], 0.0014, 2)
    kit.side(bm, blade, 0.004, 0.0074, 0.0009)
    st.add(bm, 'trigger blade', 'trigger', 'steel', texel=1.6)
    bm = kit.new()
    kit.side_screws(bm, [(0.044, 0.016), (0.168, 0.016)], 0.0230, sides=(1,), r=0.0040)
    kit.side_screws(bm, [(0.044, 0.016), (0.168, 0.016)], 0.0190, sides=(-1,), r=0.0040)
    st.add(bm, 'grip pins', 'body', 'steel')
    # forward grip
    bm = kit.new()
    kit.side(bm, hs.fillet([(0.346, 0.012), (0.414, 0.012), (0.414, 0.022), (0.346, 0.022)], 0.003, 2), -0.004,
             0.0460, 0.0030)
    hs.box(bm, (0.0420, 0.0120, 0.0560), (-0.004, 0.0090, -0.380), 0.0030, 2)
    st.add(bm, 'foregrip mount', 'body', 'tan-at', texel=1.2)
    bm = kit.new()
    stations = [  # v, centre u, half depth, half width, front groove
        (0.006, 0.3815, 0.0210, 0.0176, 0.0), (-0.012, 0.3793, 0.0188, 0.0178, 0.0008),
        (-0.030, 0.3772, 0.0188, 0.0186, 0.0), (-0.048, 0.3751, 0.0192, 0.0188, 0.0010),
        (-0.060, 0.3736, 0.0204, 0.0190, 0.0),
    ]
    sections = []
    for v, cu, hd, hw_, groove in stations:
        ring = []
        for px, pu in hs.superellipse(hw_, hd, 24, 2.6):
            du = pu - (groove if pu > hd * 0.55 else 0.0)
            ring.append((-0.004 + px, v, -(cu + du)))
        sections.append(ring)
    hs.loft(bm, sections)
    st.add(bm, 'foregrip', 'body', 'stipple', smooth=60, texel=1.3)
    bm = kit.new()
    hs.cyl(bm, (-0.004, -0.060, -0.3736), (-0.004, -0.070, -0.3730), 0.0218, 24, 0.0030)
    st.add(bm, 'foregrip cap', 'body', 'black')


# ------------------------------------------------------------------ ring sights
def sights(st):
    part = 'factory-optic'
    for z, radius, stem in ((0.079, 0.0105, 0.1410), (-0.660, 0.0260, 0.1340)):
        bm = kit.new()
        top = SIGHT_Y - radius
        hs.box(bm, (0.0110, top - stem + 0.002, 0.0150), (0, (top + stem) / 2, z), 0.0022, 2)
        hs.box(bm, (0.0260, 0.0080, 0.0240), (0, stem + 0.0020, z), 0.0022, 2)
        st.add(bm, f'sight stem {z:.3f}', part, 'parkerized', texel=1.4)
        bm = kit.new()
        outer = [((radius + 0.0036) * math.cos(a), SIGHT_Y + (radius + 0.0036) * math.sin(a)) for a in SEG_ANGLES]
        inner = [((radius - 0.0022) * math.cos(a), SIGHT_Y + (radius - 0.0022) * math.sin(a)) for a in SEG_ANGLES]
        kit.prism(bm, outer, z - 0.0042, z + 0.0042, 0.0012, [inner])
        st.add(bm, f'sight ring {z:.3f}', part, 'black', smooth=30, texel=1.7)
        bm = kit.new()
        for s in (-1, 1):
            kit.screw(bm, s * 0.0090, stem + 0.0058, z, (0, 1, 0), 0.0030, 0.0010, 6)
        st.add(bm, f'sight screws {z:.3f}', part, 'steel')
    bm = kit.new()
    hs.box(bm, (0.0060, 0.0050, 0.0060), (0, SIGHT_Y + 0.0310, -0.660), 0.0012, 1)
    st.add(bm, 'lock lamp', 'lamp', 'glow-cyan', weighted=False)


# ------------------------------------------------------------------ uncage latch
def latch(st):
    z = -0.040
    bm = kit.new()
    hs.box(bm, (0.0110, 0.0270, 0.0360), (-0.0715, AXIS_Y - 0.0120, z), 0.0028, 2, hs.rot('Z', -12, (-0.071, 0.063, z)))
    st.add(bm, 'uncage lever', 'bolt', 'steel', texel=1.4)
    bm = kit.new()
    hs.box(bm, (0.0140, 0.0090, 0.0220), (-0.0745, AXIS_Y + 0.0040, z), 0.0024, 2)
    st.add(bm, 'uncage tab', 'bolt', 'hazard', texel=1.4)


# ------------------------------------------------------------------ missile
def rocket(st):
    """Complete round centred at the origin, nose toward the muzzle."""
    part = 'rocket'
    bm = kit.new()
    kit.lathe_z(bm, 0, 0.0, [(-0.113, 0.0), (-0.113, 0.0294), (-0.108, 0.0306), (0.108, 0.0306), (0.112, 0.0290),
                             (0.112, 0.0)], 32)
    st.add(bm, 'round body', part, 'rocket-paint', texel=1.8)
    bm = kit.new()
    kit.lathe_z(bm, 0, 0.0, [(0.112, 0.0), (0.112, 0.0290), (0.140, 0.0268), (0.166, 0.0206), (0.188, 0.0120),
                             (0.196, 0.0076), (0.196, 0.0)], 32)
    st.add(bm, 'round nose', part, 'nitride', texel=1.6)
    bm = kit.new()
    kit.lathe_z(bm, 0, 0.0, [(0.195, 0.0), (0.195, 0.0074), (0.201, 0.0060), (0.205, 0.0030), (0.206, 0.0)], 24)
    st.add(bm, 'round tip', part, 'lens', weighted=False)
    bm = kit.new()
    kit.ring_z(bm, 0, 0.0, 0.092, 0.114, 0.0318, 0.0300, 32, 0.0008)
    st.add(bm, 'round band', part, 'hazard', texel=1.3)
    bm = kit.new()
    kit.ring_z(bm, 0, 0.0, 0.078, 0.082, 0.0312, 0.0300, 32, 0.0004)
    kit.ring_z(bm, 0, 0.0, -0.074, -0.070, 0.0312, 0.0300, 32, 0.0004)
    st.add(bm, 'round hoops', part, 'steel', texel=0.9)
    bm = kit.new()
    kit.lathe_z(bm, 0, 0.0, [(-0.180, 0.0), (-0.180, 0.0240), (-0.172, 0.0262), (-0.112, 0.0262), (-0.112, 0.0)], 32)
    st.add(bm, 'round motor', part, 'parkerized', texel=1.3)
    bm = kit.new()
    kit.ring_z(bm, 0, 0.0, -0.200, -0.178, 0.0222, 0.0160, 28, 0.0012)
    st.add(bm, 'round nozzle', part, 'scorched', texel=1.2)
    bm = kit.new()
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        c, s = math.cos(a), math.sin(a)
        outline = [(-0.178, 0.0258), (-0.122, 0.0258), (-0.140, 0.0455), (-0.176, 0.0455)]
        m = hs.frame((0, 0, 0), (0, 0, -1), (c, s, 0))     # u along the bore, v radially
        hs.plate(bm, outline, [], 0.0036, 0.0008, 1, m)
    st.add(bm, 'round fins', part, 'steel', texel=1.2)
    bm = kit.new()
    for i in range(8):
        a = i * math.pi / 4
        kit.screw(bm, 0.0306 * math.cos(a), 0.0306 * math.sin(a), 0.100, (math.cos(a), math.sin(a), 0), 0.0026,
                  0.0006, 6)
    st.add(bm, 'round screws', part, 'steel')


def extra_surfaces(base, srgb):
    from pathlib import Path
    import bpy
    textures = Path(__file__).resolve().parents[3] / 'docs/design/archer/textures'

    def painted(name, tile, lift=(1.0, 1.0, 1.0)):
        image = bpy.data.images.load(str(textures / name), check_existing=True)

        def tint(g):
            return g.mix(1.0, g.image(image, tile, 0.3), lift, 'MULTIPLY')
        return tint

    return {
        # the approved ImageGen paint scans as base colour, with wear and grime layered over them
        'olive-at': dict(base=srgb(98, 106, 70), tint=painted('olive-painted-metal.png', 0.26, (1.12, 1.12, 1.05)),
                         metal=0.10, rough=0.56, detail='speckle', grime=0.70, bump=1.0,
                         wear=dict(color=srgb(158, 152, 132), metal=0.50, rough=0.40, edge=1.0, scratch=0.34),
                         mottle=0.09),
        'tan-at': dict(base=srgb(176, 154, 114), tint=painted('tan-composite.png', 0.20, (1.04, 1.02, 0.98)),
                       metal=0.04, rough=0.64, detail='speckle', grime=0.80, bump=1.0,
                       wear=dict(color=srgb(104, 92, 72), metal=0.12, rough=0.55, edge=0.9, scratch=0.24),
                       mottle=0.09),
        'black': dict(base=srgb(52, 54, 58), metal=0.32, rough=0.44, detail='speckle', grime=0.60, bump=1.0,
                      wear=dict(color=(0.36, 0.36, 0.37), metal=0.75, rough=0.34, edge=0.85, scratch=0.20),
                      mottle=0.05),
        'scorched': dict(base=srgb(66, 56, 48), metal=0.40, rough=0.55, detail='speckle', grime=1.0, bump=1.0,
                         wear=dict(color=srgb(120, 104, 88), metal=0.6, rough=0.45, edge=0.6, scratch=0.2),
                         mottle=0.18),
        'rocket-paint': dict(base=srgb(196, 198, 188), metal=0.10, rough=0.46, detail='speckle', grime=0.55,
                             bump=0.8, wear=dict(color=srgb(120, 122, 124), metal=0.6, rough=0.36, edge=0.7,
                                                 scratch=0.2), mottle=0.06),
    }
