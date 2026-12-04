"""KR-50 KRABER geometry in game gun space (docs/titanfall.md §6).

Heavy bolt-action rifle: parkerized action under a tall scope rail, olive
thumbhole chassis with an adjustable comb, free-float handguard with real
slots over a fluted blued barrel, folded bipod and a two-chamber brake whose
face is exactly the gameplay muzzle (u = 0.95).
"""
import math

from mathutils import Matrix

import hardsurface as hs
import kit

NAME = 'kraber'
BORE_Y = 0.055
MUZZLE_U = 0.950
SIGHT_Y = 0.210
BOLT_Y = 0.073
PARTS = ['body', 'bolt', 'trigger', 'mag', 'factory-optic']
MARKERS = {
    'muzzle': (0.0, BORE_Y, -MUZZLE_U),
    'sight': (0.0, SIGHT_Y, -0.100),
    'grip': (0.045, 0.020, -0.130),
    'support': (-0.055, -0.010, -0.500),
}
# Detail nobody resolves on another player's gun.
WORLD_DROP = ('screws', 'pins', 'spring', 'lugs', 'knurl', 'serrations', 'witness', 'shells', 'inlay',
              'turret index', 'bipod notches', 'sling', 'checkering')
WORLD_RATIO = 0.42


def decals(d):
    return [
        d('kr-name', -1, 0.0440, 0.208, 0.052, 0.0530, 0.0830, ['parkerized']),
        d('kr-name', 1, 0.0440, -0.030, 0.052, 0.0430, 0.0600, ['parkerized']),
        d('kr-serial', -1, 0.0240, 0.320, 0.140, 0.0050, 0.0170, ['olive'], paint=(0.55, 0.55, 0.50)),
        d('kr-serial', 1, 0.0240, 0.140, 0.320, 0.0050, 0.0170, ['olive'], paint=(0.55, 0.55, 0.50)),
        d('kr-warning', -1, 0.0372, 0.590, 0.470, 0.0300, 0.0420, ['olive'], paint=(0.75, 0.42, 0.04)),
        d('kr-warning', 1, 0.0372, 0.470, 0.590, 0.0300, 0.0420, ['olive'], paint=(0.75, 0.42, 0.04)),
        d('kr-range', -1, 0.0240, -0.140, -0.236, 0.0300, 0.0440, ['olive'], paint=(0.62, 0.62, 0.56)),
    ]


def build(st):
    receiver(st)
    chassis(st)
    stock(st)
    grip_and_trigger(st)
    forend(st)
    barrel_and_brake(st)
    bipod(st)
    scope(st)
    bolt(st)
    magazine(st)


# ------------------------------------------------------------------ action
def receiver(st):
    section = [(-0.030, 0.027), (0.030, 0.027), (0.044, 0.041), (0.044, 0.091), (0.030, 0.108), (-0.030, 0.108),
               (-0.044, 0.091), (-0.044, 0.041)]
    bm = kit.new()
    kit.prism(bm, section, 0.060, -0.300, 0.0018)
    st.add(bm, 'action', 'body', 'parkerized', texel=1.9)

    # milled flats and a reinforcing rib along both flanks
    bm = kit.new()
    for s in (-1, 1):
        kit.side(bm, hs.slot(0.020, 0.049, 0.120, 0.0060, 5), s * 0.0446, 0.0020, 0.0006)
        kit.side(bm, hs.fillet([(-0.052, 0.084), (0.300, 0.084), (0.300, 0.090), (-0.052, 0.090)], 0.002, 2),
                 s * 0.0446, 0.0018, 0.0005)
    st.add(bm, 'action ribs inlay', 'body', 'parkerized', texel=1.0)

    # ejection port: raised frame on the right wall around a dark well
    bm = kit.new()
    outer = hs.fillet(hs.rect(0.052, 0.054, 0.172, 0.088), 0.010, 4)
    inner = hs.fillet(hs.rect(0.060, 0.060, 0.164, 0.083), 0.007, 4)
    kit.side(bm, outer, 0.0455, 0.0036, 0.0010, [inner])
    st.add(bm, 'port frame', 'body', 'nitride', texel=1.4)
    bm = kit.new()
    kit.side(bm, inner, 0.0443, 0.0008, 0.0)
    st.add(bm, 'port well', 'body', 'void', texel=0.2)

    # barrel nut and recoil ring where the barrel leaves the action
    bm = kit.new()
    kit.ring_z(bm, 0, BORE_Y, 0.298, 0.316, 0.0315, 0.0190, 32)
    st.add(bm, 'barrel collar', 'body', 'parkerized', texel=1.2)
    bm = kit.new()
    kit.knurl_ring(bm, 0, BORE_Y, 0.316, 0.332, 0.0292, 36, 0.0012, 0.0190)
    st.add(bm, 'barrel nut knurl', 'body', 'nitride', texel=1.0)

    # bolt release, safety lever and takedown pins
    bm = kit.new()
    hs.box(bm, (0.0040, 0.0120, 0.0260), (-0.0462, 0.052, 0.018), 0.0012, 2)
    hs.cyl(bm, (-0.0440, 0.052, 0.034), (-0.0495, 0.052, 0.034), 0.0058, 16, 0.0008)
    st.add(bm, 'bolt release', 'body', 'nitride', texel=1.2)
    bm = kit.new()
    for s in (-1, 1):
        hs.cyl(bm, (s * 0.0235, 0.012, 0.022), (s * 0.0290, 0.012, 0.022), 0.0070, 18, 0.0008)
        hs.box(bm, (0.0040, 0.0060, 0.0280), (s * 0.0295, 0.0135, 0.0085), 0.0012, 2, hs.rot('X', 14, (0, 0.012, 0.022)))
    st.add(bm, 'safety lever', 'body', 'nitride', texel=1.2)
    bm = kit.new()
    for u, v in ((-0.040, 0.050), (0.026, 0.074), (0.190, 0.040), (0.280, 0.072), (0.282, 0.040)):
        for s in (-1, 1):
            kit.screw(bm, s * 0.0440, v, -u, (s, 0, 0), 0.0038, 0.0012)
    st.add(bm, 'action pins', 'body', 'steel')

    # tall scope rail with riser walls (attachments clamp onto its top)
    bm = kit.new()
    riser = hs.fillet([(-0.040, 0.106), (0.292, 0.106), (0.292, 0.1360), (-0.040, 0.1360)], 0.004, 3)
    holes = [hs.slot(0.002 + i * 0.058, 0.121, 0.036, 0.0125, 5) for i in range(5)]
    kit.side(bm, riser, 0, 0.0170, 0.0012, holes)
    st.add(bm, 'rail riser', 'body', 'parkerized', texel=1.1)
    kit.rail(st, 'body', 'scope rail', -0.044, 0.296, 0.1465)


# ------------------------------------------------------------------ chassis
def chassis(st):
    # olive lower under the action, running into the mag well
    bm = kit.new()
    outline = hs.fillet([(-0.052, -0.004), (-0.052, 0.030), (0.318, 0.030), (0.318, 0.006), (0.296, -0.008),
                         (0.070, -0.008), (0.040, -0.004)], [0.004, 0.003, 0.003, 0.006, 0.006, 0.006, 0.006], 3)
    kit.side(bm, outline, 0, 0.0480, 0.0030)
    st.add(bm, 'chassis lower', 'body', 'olive', texel=1.5)
    bm = kit.new()
    for s in (-1, 1):
        kit.side(bm, hs.slot(0.020, 0.011, 0.070, 0.0110, 6), s * 0.0242, 0.0014, 0.0005)
    st.add(bm, 'chassis inlay', 'body', 'nitride', texel=0.9)
    bm = kit.new()
    kit.side_screws(bm, [(-0.032, 0.012), (0.108, 0.012), (0.196, 0.016), (0.304, 0.018)], 0.0240, r=0.0036)
    st.add(bm, 'chassis screws', 'body', 'nitride', texel=1.1)
    # amber recognition band across the lower
    bm = kit.new()
    for s in (-1, 1):
        kit.side(bm, [(0.100, -0.006), (0.108, -0.006), (0.126, 0.028), (0.118, 0.028)], s * 0.0244, 0.0012, 0.0003)
        kit.side(bm, [(0.116, -0.006), (0.120, -0.006), (0.138, 0.028), (0.134, 0.028)], s * 0.0244, 0.0012, 0.0003)
    st.add(bm, 'recognition stripes', 'body', 'amber', texel=1.0)

    # flared magazine well
    bm = kit.new()
    outer = hs.fillet(hs.rect(-0.0300, 0.200, 0.0300, 0.292), 0.008, 3)
    inner = hs.fillet(hs.rect(-0.0245, 0.206, 0.0245, 0.286), 0.005, 3)
    kit.deck(bm, outer, -0.0090, 0.0200, 0.0016, [inner])
    st.add(bm, 'magazine well', 'body', 'parkerized', texel=1.2)
    bm = kit.new()
    hs.box(bm, (0.0160, 0.0220, 0.0060), (0, -0.030, -0.196), 0.0016, 2, hs.rot('X', -14, (0, -0.020, -0.196)))
    st.add(bm, 'magazine paddle', 'body', 'nitride')


# ------------------------------------------------------------------ stock
def stock(st):
    # one-piece thumbhole stock (u negative behind the action)
    bm = kit.new()
    outer = [(-0.046, 0.090), (-0.334, 0.090), (-0.334, -0.096), (-0.284, -0.098), (-0.070, -0.078),
             (0.052, -0.074), (0.062, -0.048), (-0.060, -0.044), (-0.262, -0.052), (-0.262, 0.020),
             (-0.120, 0.026), (-0.046, 0.002)]
    radii = [0.002, 0.006, 0.012, 0.012, 0.030, 0.006, 0.006, 0.020, 0.014, 0.014, 0.020, 0.004]
    slots = [hs.slot(-0.298, -0.020, 0.080, 0.0180, 6, math.pi / 2),
             hs.slot(-0.180, 0.056, 0.086, 0.0140, 6)]
    kit.side(bm, hs.fillet(outer, radii, 4), 0, 0.0480, 0.0042, slots)
    st.add(bm, 'stock', 'body', 'olive', texel=1.35)
    bm = kit.new()
    kit.side_screws(bm, [(-0.080, 0.050), (-0.282, 0.056), (-0.282, -0.072), (-0.020, -0.062), (-0.250, 0.056)],
                    0.0240, r=0.0042)
    st.add(bm, 'stock screws', 'body', 'nitride', texel=1.1)
    # QD sling sockets
    bm = kit.new()
    for s in (-1, 1):
        m = hs.frame((s * 0.0240, -0.074, 0.306), (0, 1, 0), (0, 0, 1) if s > 0 else (0, 0, -1))
        hs.lathe(bm, [(0.0012, 0.0036), (0.0012, 0.0070), (0, 0.0082), (-0.001, 0.0082), (-0.001, 0.0036)], seg=18,
                 matrix=m, closed=True)
    st.add(bm, 'stock sling cups', 'body', 'steel')

    # amber spacer, butt plate and ribbed rubber pad
    bm = kit.new()
    kit.prism(bm, kit.octagon(0.0262, -0.096, 0.092, 0.010), 0.3345, 0.3405, 0.0008)
    st.add(bm, 'butt spacer', 'body', 'amber', texel=0.8)
    bm = kit.new()
    kit.prism(bm, kit.octagon(0.0285, -0.098, 0.094, 0.012), 0.3405, 0.3545, 0.0016)
    st.add(bm, 'butt plate', 'body', 'parkerized', texel=1.0)
    bm = kit.new()
    pad = [(-0.354, 0.096), (-0.354, -0.100)]
    n = 10
    for k in range(n):
        v0 = -0.100 + 0.196 * k / n
        v1 = -0.100 + 0.196 * (k + 1) / n
        pad += [(-0.3760, v0 + 0.003), (-0.3760, v1 - 0.0056), (-0.3715, v1 - 0.0044), (-0.3715, v1 - 0.0010)]
    pad = pad[:-2] + [(-0.3760, 0.093)]
    kit.side(bm, pad, 0, 0.0540, 0.0045)
    st.add(bm, 'recoil pad', 'body', 'rubber', texel=0.9)

    # adjustable comb on two posts with a detent wheel
    bm = kit.new()
    for u in (-0.120, -0.236):
        hs.cyl(bm, (0, 0.086, -u), (0, 0.118, -u), 0.0062, 14, 0.0006)
        hs.box(bm, (0.0200, 0.0060, 0.0200), (0, 0.0925, -u), 0.0012, 1)
    st.add(bm, 'comb posts', 'body', 'steel')
    bm = kit.new()
    hs.cyl(bm, (-0.0300, 0.072, 0.178), (0.0300, 0.072, 0.178), 0.0050, 14, 0.0008)
    for s in (-1, 1):
        hs.cyl(bm, (s * 0.0280, 0.072, 0.178), (s * 0.0340, 0.072, 0.178), 0.0125, 20, 0.0010)
    st.add(bm, 'comb wheel knurl', 'body', 'knurl', texel=1.1)
    bm = kit.new()
    sections = []
    for u, s in ((-0.086, 0.55), (-0.092, 0.86), (-0.104, 1.0), (-0.254, 1.0), (-0.266, 0.86), (-0.272, 0.55)):
        ring = []
        for px, pv in hs.superellipse(0.0260 * (0.80 + 0.20 * s), 0.0112 * s, 26, 3.0):
            ring.append((px, 0.1235 + pv + (0.0112 - 0.0112 * s) * 0.3, -u))
        sections.append(ring)
    hs.loft(bm, sections)
    st.add(bm, 'comb', 'body', 'polymer', smooth=60, texel=1.2)
    # rear monopod under the toe
    bm = kit.new()
    hs.cyl(bm, (0, -0.096, 0.296), (0, -0.128, 0.296), 0.0070, 16, 0.0008)
    hs.cyl(bm, (0, -0.128, 0.296), (0, -0.136, 0.296), 0.0120, 20, 0.0014)
    st.add(bm, 'monopod', 'body', 'steel')
    bm = kit.new()
    hs.cyl(bm, (0, -0.103, 0.296), (0, -0.114, 0.296), 0.0105, 24, 0.0006)
    st.add(bm, 'monopod collar knurl', 'body', 'knurl')


# ------------------------------------------------------------------ grip and trigger
def grip_and_trigger(st):
    bm = kit.new()
    stations = [  # v, centre u, half depth, half width, front groove
        (0.004, 0.1100, 0.0300, 0.0190, 0.0), (-0.012, 0.1050, 0.0262, 0.0192, 0.0008),
        (-0.028, 0.1000, 0.0255, 0.0200, 0.0), (-0.046, 0.0944, 0.0262, 0.0208, 0.0014),
        (-0.064, 0.0886, 0.0270, 0.0212, 0.0), (-0.082, 0.0828, 0.0272, 0.0212, 0.0012),
        (-0.100, 0.0770, 0.0278, 0.0210, 0.0), (-0.112, 0.0732, 0.0300, 0.0214, 0.0),
    ]
    kit.loft_grip(bm, stations)
    st.add(bm, 'pistol grip', 'body', 'stipple', smooth=60, texel=1.3)
    bm = kit.new()
    cap = [(px, -0.112, -(0.0730 + pu)) for px, pu in hs.superellipse(0.0222, 0.0312, 24, 2.7)]
    cap2 = [(px * 0.92, -0.121, -(0.0706 + pu * 0.92)) for px, pu in hs.superellipse(0.0222, 0.0312, 24, 2.7)]
    hs.loft(bm, [cap, cap2])
    st.add(bm, 'grip cap', 'body', 'amber', smooth=50)

    bm = kit.new()
    guard = hs.fillet([(0.126, -0.004), (0.196, -0.004), (0.196, -0.030), (0.182, -0.056), (0.128, -0.056),
                       (0.112, -0.040)], [0, 0, 0.006, 0.012, 0.012, 0.004], 4)
    hole = hs.fillet([(0.126, -0.010), (0.188, -0.010), (0.188, -0.030), (0.178, -0.049), (0.132, -0.049),
                      (0.122, -0.038)], 0.008, 4)
    kit.side(bm, guard, 0, 0.0180, 0.0016, [hole])
    st.add(bm, 'trigger guard', 'body', 'parkerized', texel=1.1)

    bm = kit.new()
    blade = hs.fillet([(0.1365, -0.006), (0.1285, -0.008), (0.1240, -0.022), (0.1256, -0.034), (0.1310, -0.041),
                       (0.1335, -0.039), (0.1310, -0.031), (0.1308, -0.020), (0.1360, -0.010)], 0.0016, 2)
    kit.side(bm, blade, 0, 0.0072, 0.0009)
    st.add(bm, 'trigger blade', 'trigger', 'steel', texel=1.6)


# ------------------------------------------------------------------ fore-end
def forend(st):
    # free-float handguard: slotted side walls so the fluted barrel shows through
    bm = kit.new()
    outline = hs.fillet([(0.318, 0.012), (0.318, 0.092), (0.626, 0.092), (0.646, 0.074), (0.646, 0.026),
                         (0.628, 0.012)], [0.002, 0.003, 0.004, 0.003, 0.004, 0.004], 3)
    holes = [hs.slot(0.365 + i * 0.064, 0.066, 0.044, 0.0150, 5) for i in range(4)]
    holes += [hs.slot(0.600, 0.066, 0.022, 0.0150, 5)]
    for s in (-1, 1):
        kit.side(bm, outline, s * 0.0348, 0.0046, 0.0012, holes)
    st.add(bm, 'handguard walls', 'body', 'olive', texel=1.5)
    bm = kit.new()
    top = hs.rect(-0.0280, 0.318, 0.0280, 0.630, 0.002)
    vents = [hs.slot(s * 0.0148, 0.366 + i * 0.056, 0.036, 0.0080, 4, math.pi / 2) for s in (-1, 1) for i in range(5)]
    kit.deck(bm, top, 0.0920, 0.0058, 0.0014, vents)
    st.add(bm, 'handguard top', 'body', 'olive', texel=1.1)
    kit.rail(st, 'body', 'forend rail', 0.470, 0.622, 0.1030, 0.018)
    bm = kit.new()
    kit.deck(bm, hs.rect(-0.0330, 0.318, 0.0330, 0.628, 0.003), 0.0140, 0.0060, 0.0014,
             [hs.slot(0.0, 0.372 + i * 0.062, 0.040, 0.0110, 5, math.pi / 2) for i in range(4)])
    st.add(bm, 'handguard floor', 'body', 'olive', texel=0.9)
    # chamfer strips closing the corners
    bm = kit.new()
    for s in (-1, 1):
        for y, a in ((0.0885, -45 * s), (0.0165, 45 * s)):
            hs.box(bm, (0.0052, 0.0110, 0.3040), (s * 0.0316, y, -0.470), 0.0012, 2, hs.rot('Z', a, (s * 0.0316, y, 0)))
    st.add(bm, 'handguard chamfers', 'body', 'olive', texel=0.8)
    bm = kit.new()
    kit.prism(bm, kit.octagon(0.0376, 0.0105, 0.0955, 0.014), -0.628, -0.646, 0.0014,
              [hs.circle(0, BORE_Y, 0.0262, 32)])
    st.add(bm, 'handguard nose', 'body', 'parkerized', texel=1.1)
    bm = kit.new()
    for s in (-1, 1):
        kit.side(bm, hs.fillet([(0.336, 0.0240), (0.600, 0.0240), (0.604, 0.0290), (0.340, 0.0290)], 0.001, 2),
                 s * 0.0372, 0.0016, 0.0004)
    st.add(bm, 'handguard stripe', 'body', 'amber', texel=0.9)
    bm = kit.new()
    kit.side_screws(bm, [(0.330, 0.040), (0.440, 0.044), (0.552, 0.044), (0.628, 0.040), (0.330, 0.080),
                         (0.628, 0.080)], 0.0372, r=0.0030)
    st.add(bm, 'handguard screws', 'body', 'nitride', texel=1.1)
    # support-hand pad under the fore-end
    bm = kit.new()
    kit.side(bm, hs.fillet([(0.458, 0.012), (0.566, 0.012), (0.556, -0.006), (0.470, -0.006)], 0.006, 3), 0, 0.0520,
             0.0045)
    st.add(bm, 'hand pad', 'body', 'rubber', texel=1.1)
    bm = kit.new()
    for i in range(6):
        hs.box(bm, (0.0540, 0.0018, 0.0050), (0, -0.0066, -(0.478 + i * 0.014)), 0.0007, 1)
    st.add(bm, 'hand pad checkering', 'body', 'rubber')


# ------------------------------------------------------------------ barrel and brake
def barrel_and_brake(st):
    bm = kit.new()
    kit.lathe_z(bm, 0, BORE_Y, [(0.300, 0.0), (0.300, 0.0224), (0.400, 0.0222), (0.412, 0.0206), (0.414, 0.0)], 32)
    st.add(bm, 'chamber', 'body', 'blued', texel=1.2)
    # six flutes cut into the heavy section
    pts = []
    n = 120
    for k in range(n):
        a = math.tau * k / n
        phase = (a / (math.tau / 6)) % 1.0
        depth = 0.0038 * math.sin(math.pi * (phase - 0.22) / 0.56) if 0.22 < phase < 0.78 else 0.0
        r = 0.0208 - max(0.0, depth)
        pts.append((r * math.cos(a), BORE_Y + r * math.sin(a)))
    bm = kit.new()
    kit.prism(bm, pts, -0.414, -0.792, 0.0)
    st.add(bm, 'fluted barrel', 'body', 'blued', smooth=50, texel=1.5)
    bm = kit.new()
    kit.lathe_z(bm, 0, BORE_Y, [(0.790, 0.0), (0.790, 0.0206), (0.798, 0.0214), (0.836, 0.0196), (0.840, 0.0)], 32)
    st.add(bm, 'barrel crown section', 'body', 'heat', texel=1.4)
    bm = kit.new()
    kit.knurl_ring(bm, 0, BORE_Y, 0.834, 0.852, 0.0236, 30, 0.0012)
    st.add(bm, 'jam nut knurl', 'body', 'nitride', texel=1.1)

    # two-chamber muzzle brake: real side ports, top vents, bored front face
    y0, y1 = BORE_Y - 0.0245, BORE_Y + 0.0245
    outline = hs.fillet([(0.850, y0), (0.950, y0 + 0.004), (0.950, y1 - 0.004), (0.850, y1)], 0.004, 3)
    ports = [hs.fillet([(0.868, y0 + 0.009), (0.894, y0 + 0.009), (0.900, y1 - 0.009), (0.874, y1 - 0.009)], 0.005, 3),
             hs.fillet([(0.908, y0 + 0.010), (0.932, y0 + 0.011), (0.938, y1 - 0.011), (0.914, y1 - 0.010)], 0.005, 3)]
    bm = kit.new()
    for s in (-1, 1):
        kit.side(bm, outline, s * 0.0275, 0.0095, 0.0014, ports)
    st.add(bm, 'brake walls', 'body', 'brake', texel=1.8)
    bm = kit.new()
    top_vents = [hs.slot(0.0, u, 0.026, 0.0075, 4) for u in (0.885, 0.918)]
    kit.deck(bm, hs.rect(-0.0262, 0.850, 0.0262, 0.946, 0.003), y1 - 0.0036, 0.0072, 0.0012, top_vents)
    kit.deck(bm, hs.rect(-0.0262, 0.850, 0.0262, 0.946, 0.003), y0 + 0.0036, 0.0072, 0.0012)
    st.add(bm, 'brake plates', 'body', 'brake', texel=1.5)
    bm = kit.new()
    face = kit.octagon(0.0318, y0 + 0.001, y1 - 0.001, 0.008)
    kit.prism(bm, face, -0.943, -MUZZLE_U, 0.0012, [hs.circle(0, BORE_Y, 0.0086, 20)])
    kit.prism(bm, face, -0.900, -0.907, 0.0008, [hs.circle(0, BORE_Y, 0.0098, 20)])
    kit.prism(bm, face, -0.850, -0.866, 0.0012)
    st.add(bm, 'brake baffles', 'body', 'brake', texel=1.4)
    bm = kit.new()
    kit.lathe_z(bm, 0, BORE_Y, [(0.940, 0.0), (0.9405, 0.0090), (0.941, 0.0)], 20)
    st.add(bm, 'bore shadow', 'body', 'void', texel=0.2)
    bm = kit.new()
    for u in (0.857, 0.944):
        for s in (-1, 1):
            kit.screw(bm, s * 0.0320, BORE_Y + 0.012, -u, (s, 0, 0), 0.0030, 0.0008)
            kit.screw(bm, s * 0.0320, BORE_Y - 0.012, -u, (s, 0, 0), 0.0030, 0.0008)
    st.add(bm, 'brake screws', 'body', 'steel')


# ------------------------------------------------------------------ bipod (folded)
def bipod(st):
    bm = kit.new()
    hs.box(bm, (0.0640, 0.0160, 0.0360), (0, 0.0030, -0.420), 0.0030, 2)
    hs.cyl(bm, (-0.0380, 0.0030, -0.424), (0.0380, 0.0030, -0.424), 0.0062, 16, 0.0008)
    st.add(bm, 'bipod yoke', 'body', 'parkerized', texel=1.1)
    for s in (-1, 1):
        x = s * 0.0290
        bm = kit.new()
        hs.cyl(bm, (x, -0.0050, -0.420), (x, -0.0050, -0.590), 0.0082, 16, 0.0012)
        st.add(bm, f'bipod leg {s}', 'body', 'nitride', texel=1.1)
        bm = kit.new()
        hs.cyl(bm, (x, -0.0050, -0.585), (x, -0.0050, -0.672), 0.0060, 14, 0.0006)
        st.add(bm, f'bipod stage {s}', 'body', 'steel')
        bm = kit.new()
        for i in range(5):
            hs.box(bm, (0.0090, 0.0030, 0.0036), (x, -0.0110, -(0.598 + i * 0.013)), 0.0006, 1)
        st.add(bm, f'bipod notches {s}', 'body', 'steel')
        bm = kit.new()
        hs.cyl(bm, (x, -0.0050, -0.586), (x, -0.0050, -0.600), 0.0092, 20, 0.0012)
        st.add(bm, f'bipod lock knurl {s}', 'body', 'knurl')
        bm = kit.new()
        kit.side(bm, hs.fillet([(0.668, -0.016), (0.696, -0.016), (0.700, -0.006), (0.690, 0.006), (0.668, 0.004)],
                               0.004, 3), x, 0.0170, 0.0030)
        st.add(bm, f'bipod foot {s}', 'body', 'rubber', texel=1.0)
        bm = kit.new()
        hs.sweep(bm, hs.helix((x * 0.86, 0.0085, -0.440), (x * 0.86, 0.0085, -0.540), 0.0036, 18, 8), 0.0008, 5)
        st.add(bm, f'bipod spring {s}', 'body', 'steel', weighted=False, smooth=60)


# ------------------------------------------------------------------ scope
def scope(st):
    y = SIGHT_Y
    part = 'factory-optic'
    # main tube and bells are open shells; the sight axis stays clear
    bm = kit.new()
    kit.ring_z(bm, 0, y, -0.018, 0.150, 0.0240, 0.0205, 36)
    st.add(bm, 'scope tube', part, 'scope', texel=1.7)
    bm = kit.new()
    prof = [(0.146, 0.0210), (0.146, 0.0242), (0.160, 0.0248), (0.222, 0.0372), (0.284, 0.0376), (0.286, 0.0364),
            (0.286, 0.0340), (0.222, 0.0338), (0.162, 0.0216)]
    kit.lathe_z(bm, 0, y, prof, 40, closed=True)
    st.add(bm, 'objective bell', part, 'scope', texel=1.7)
    bm = kit.new()
    kit.ring_z(bm, 0, y, 0.284, 0.318, 0.0388, 0.0356, 40, 0.0008)
    st.add(bm, 'sunshade', part, 'nitride', texel=1.2)
    bm = kit.new()
    kit.ring_z(bm, 0, y, 0.274, 0.2825, 0.0392, 0.0372, 40, 0.0004)
    st.add(bm, 'objective band', part, 'amber', texel=0.8)
    # eyepiece, magnification ring and rubber eye cup
    bm = kit.new()
    kit.lathe_z(bm, 0, y, [(-0.058, 0.0268), (-0.058, 0.0300), (-0.026, 0.0300), (-0.012, 0.0242), (-0.012, 0.0206),
                           (-0.028, 0.0268)], 36, closed=True)
    st.add(bm, 'eyepiece', part, 'scope', texel=1.7)
    bm = kit.new()
    kit.knurl_ring(bm, 0, y, -0.044, -0.026, 0.0318, 40, 0.0011, 0.0292)
    st.add(bm, 'magnification knurl', part, 'knurl', texel=1.3)
    bm = kit.new()
    kit.ring_z(bm, 0, y, -0.076, -0.056, 0.0314, 0.0256, 36, 0.0030)
    st.add(bm, 'eye cup', part, 'rubber', texel=1.0)
    # turret saddle with elevation, windage and parallax drums
    bm = kit.new()
    kit.lathe_z(bm, 0, y, [(0.078, 0.0236), (0.084, 0.0282), (0.122, 0.0282), (0.128, 0.0236), (0.122, 0.0222),
                           (0.084, 0.0222)], 36, closed=True)
    st.add(bm, 'turret saddle', part, 'scope', texel=1.5)
    for label, axis in (('elevation', (0, 1, 0)), ('windage', (1, 0, 0)), ('parallax', (-1, 0, 0))):
        base = (axis[0] * 0.026, y + axis[1] * 0.026, -0.103)
        tip = (axis[0] * 0.040, y + axis[1] * 0.040, -0.103)
        cap = (axis[0] * 0.052, y + axis[1] * 0.052, -0.103)
        bm = kit.new()
        hs.cyl(bm, base, tip, 0.0118, 28, 0.0010)
        st.add(bm, f'{label} drum', part, 'scope', texel=1.4)
        bm = kit.new()
        hs.cyl(bm, tip, cap, 0.0142, 20, 0.0014)
        st.add(bm, f'{label} cap knurl', part, 'knurl', texel=1.4)
    bm = kit.new()
    hs.box(bm, (0.0030, 0.0022, 0.0100), (0, y + 0.0526, -0.103), 0.0004, 1)
    st.add(bm, 'turret index', part, 'amber')
    # split rings on pedestals clamped to the rail
    for z, u in ((-0.012, 0.012), (-0.140, 0.140)):
        bm = kit.new()
        kit.ring_z(bm, 0, y, u - 0.009, u + 0.009, 0.0296, 0.0238, 36, 0.0014)
        for s in (-1, 1):
            hs.box(bm, (0.0070, 0.0130, 0.0180), (s * 0.0300, y, z), 0.0014, 2)
        st.add(bm, f'scope ring {u:.3f}', part, 'parkerized', texel=1.3)
        bm = kit.new()
        kit.side(bm, [(u - 0.009, 0.1475), (u + 0.009, 0.1475), (u + 0.007, y - 0.027), (u - 0.007, y - 0.027)], 0,
                 0.0170, 0.0016, [hs.slot(u, 0.168, 0.016, 0.0070, 4, math.pi / 2)])
        hs.box(bm, (0.0320, 0.0110, 0.0220), (0, 0.1470, z), 0.0016, 2)
        st.add(bm, f'scope ring base {u:.3f}', part, 'parkerized', texel=1.2)
        bm = kit.new()
        for s in (-1, 1):
            kit.screw(bm, s * 0.0335, y + 0.0040, z, (s, 0, 0), 0.0026, 0.0008)
            kit.screw(bm, s * 0.0335, y - 0.0040, z, (s, 0, 0), 0.0026, 0.0008)
            kit.screw(bm, s * 0.0160, 0.1470, z, (s, 0, 0), 0.0050, 0.0016, 6)
        st.add(bm, f'ring screws {u:.3f}', part, 'steel')
    # lenses (the sight picture itself is the HUD scope overlay)
    bm = kit.new()
    kit.lathe_z(bm, 0, y, [(0.276, 0.0), (0.2770, 0.0340), (0.2776, 0.0340), (0.2786, 0.0)], 40)
    st.add(bm, 'objective lens', part, 'lens-amber', weighted=False)
    bm = kit.new()
    kit.lathe_z(bm, 0, y, [(-0.060, 0.0), (-0.0596, 0.0262), (-0.0590, 0.0262), (-0.0584, 0.0)], 36)
    st.add(bm, 'ocular lens', part, 'lens', weighted=False)


# ------------------------------------------------------------------ bolt
def bolt(st):
    # carrier inside the action (the rig slides it back and lifts the handle)
    bm = kit.new()
    hs.cyl(bm, (0, BOLT_Y, -0.052), (0, BOLT_Y, 0.062), 0.0150, 24, 0.0012)
    st.add(bm, 'bolt body', 'bolt', 'steel', texel=1.2)
    bm = kit.new()
    kit.ring_z(bm, 0, BOLT_Y, -0.084, -0.060, 0.0205, 0.0100, 30, 0.0016)
    st.add(bm, 'bolt shroud', 'bolt', 'parkerized', texel=1.2)
    bm = kit.new()
    kit.knurl_ring(bm, 0, BOLT_Y, -0.102, -0.084, 0.0170, 28, 0.0012)
    hs.cyl(bm, (0, BOLT_Y, 0.102), (0, BOLT_Y, 0.110), 0.0070, 18, 0.0014)
    st.add(bm, 'cocking knurl', 'bolt', 'nitride', texel=1.2)
    # polished carrier seen through the ejection window
    bm = kit.new()
    hs.cyl(bm, (0.0385, 0.0720, -0.158), (0.0385, 0.0720, -0.070), 0.0072, 18, 0.0010)
    hs.box(bm, (0.0030, 0.0100, 0.0300), (0.0448, 0.0720, -0.104), 0.0008, 1)
    st.add(bm, 'port carrier', 'bolt', 'steel', texel=1.4)
    # handle and fluted knob at the procedural position (0.094, 0.059, 0.05)
    bm = kit.new()
    kit.cable(bm, [(0.012, BOLT_Y, 0.048), (0.040, BOLT_Y, 0.049), (0.060, 0.070, 0.050), (0.084, 0.062, 0.050)],
              0.0070, 12)
    st.add(bm, 'bolt arm', 'bolt', 'steel', smooth=60, texel=1.4)
    bm = kit.new()
    sections = []
    cx, cy, cz = 0.0955, 0.0580, 0.050
    for i in range(11):
        t = -1 + 2 * i / 10
        r = 0.0168 * math.sqrt(max(0.06, 1 - t * t * 0.92))
        along = t * 0.0180
        ring = []
        for k in range(24):
            a = math.tau * k / 24
            rr = r * (1.0 - (0.10 if k % 3 == 0 and abs(t) < 0.7 else 0.0))
            ring.append((cx + along * 0.955, cy - along * 0.297 + rr * math.cos(a),
                         cz + rr * math.sin(a)))
        sections.append(ring)
    hs.loft(bm, sections)
    st.add(bm, 'bolt knob', 'bolt', 'polymer', smooth=48, texel=1.6)


# ------------------------------------------------------------------ magazine
def magazine(st):
    tilt = hs.rot('X', 3.4, (0, -0.045, -0.245))
    bm = kit.new()
    hs.box(bm, (0.0460, 0.1040, 0.0740), (0, -0.046, -0.245), 0.0048, 2, tilt)
    st.add(bm, 'magazine body', 'mag', 'parkerized', texel=1.6)
    bm = kit.new()
    for s in (-1, 1):
        for dz in (-0.018, 0.018):
            hs.box(bm, (0.0030, 0.0720, 0.0090), (s * 0.0238, -0.058, -0.245 + dz), 0.0012, 2, tilt)
    st.add(bm, 'magazine ribs', 'mag', 'parkerized', texel=1.1)
    bm = kit.new()
    hs.box(bm, (0.0520, 0.0150, 0.0800), (0, -0.103, -0.245), 0.0036, 2, tilt)
    st.add(bm, 'magazine floor', 'mag', 'polymer', texel=1.2)
    bm = kit.new()
    for s in (-1, 1):
        hs.box(bm, (0.0016, 0.0360, 0.0080), (s * 0.0240, -0.060, -0.245), 0.0006, 1, tilt)
    st.add(bm, 'magazine witness', 'mag', 'void', texel=0.4)
    bm = kit.new()
    for s in (-1, 1):
        hs.box(bm, (0.0012, 0.0060, 0.0560), (s * 0.0240, -0.090, -0.245), 0.0004, 1, tilt)
    st.add(bm, 'magazine band inlay', 'mag', 'amber', texel=0.8)
    # top round seen when the box is out of the well
    bm = kit.new()
    hs.cyl(bm, (0, 0.010, -0.214), (0, 0.010, -0.268), 0.0100, 18, 0.0012)
    hs.cyl(bm, (0, 0.010, -0.268), (0, 0.010, -0.280), 0.0100, 18, 0.0006, r1=0.0062)
    st.add(bm, 'magazine shells', 'mag', 'brass', texel=1.0)
    bm = kit.new()
    hs.cyl(bm, (0, 0.010, -0.280), (0, 0.010, -0.299), 0.0060, 16, 0.0008, r1=0.0012)
    st.add(bm, 'magazine shells tip', 'mag', 'copper', texel=1.0)


def extra_surfaces(base, srgb):
    """Weapon-specific layered materials."""
    def heat(g):
        u = g.axis('Y')
        warp = g.noise(75.0, 3.0, 0.6)
        t = g.math('ADD', g.remap(u, 0.790, 0.845), g.remap(warp, 0.3, 0.7, -0.10, 0.10), clamp=True)
        ramp = g.node('ShaderNodeValToRGB')
        stops = [(0.00, srgb(70, 78, 94)), (0.30, srgb(120, 88, 56)), (0.55, srgb(92, 56, 112)),
                 (0.80, srgb(52, 86, 140)), (1.00, srgb(96, 100, 108))]
        elements = ramp.color_ramp.elements
        while len(elements) < len(stops):
            elements.new(0.5)
        for element, (pos, col) in zip(elements, stops):
            element.position = pos
            element.color = (*col, 1.0)
        g.links.new(t, ramp.inputs[0])
        return ramp.outputs[0]
    return {
        'heat': dict(base=base['blued']['base'], tint=heat, metal=0.62, rough=0.30, detail='brushed', grime=0.5,
                     bump=1.0, mottle=0.05, brush_axis=(1.0, 0.03, 1.0)),
        'brake': dict(base=srgb(74, 76, 82), metal=0.45, rough=0.46, detail='speckle', grime=0.85, bump=1.0,
                      wear=dict(BRAKE_WEAR), mottle=0.14),
        'scope': dict(base=srgb(40, 42, 47), metal=0.35, rough=0.34, detail='speckle', grime=0.35, bump=0.8,
                      wear=dict(color=(0.30, 0.30, 0.31), metal=0.7, rough=0.34, edge=0.55, scratch=0.10),
                      mottle=0.03),
    }


BRAKE_WEAR = {'color': (0.40, 0.39, 0.37), 'metal': 0.7, 'rough': 0.36, 'edge': 0.8, 'scratch': 0.25}
