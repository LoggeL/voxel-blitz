"""QV-6 QUARRY. Authoring coordinates in metres, u = -game Z, v = game Y.
The two clamp arms open sideways around a real gap. The salvaged chunk is
a play-time object, never baked into the tool or its shadow.
"""

import math

import bmesh
from mathutils import Matrix

import hardsurface as hs
import kit

TAU = math.tau
AXLE = 0.243
FORK = 0.458
MARKERS = {
    'muzzle': (0, 0.146, -0.674),
    'grip': (0.045, 0.015, -0.090),
    'support': (-0.050, -0.034, -0.365),
    'sight': (0, 0.158, -0.160),
    'leftFork': (-0.060, 0.071, -FORK),
    'rightFork': (0.060, 0.071, -FORK),
    'rotor': (0, 0.063, -AXLE),
    'latch': (-0.057, -0.004, -0.175),
    'trigger': (0, -0.024, -0.134),
    'core': (0, 0.146, -0.570),
    'needle': (-0.042, 0.103, 0.057),
}
PARTS = ['body', 'mag', 'trigger', 'rotor', 'leftFork', 'rightFork', 'latch', 'needle']
PARTS += [f'cell{i}' for i in range(6)]
# Rotate the entire instrument, including its needle, as a unit towards the eye.
DIAL = Matrix.Translation(MARKERS['needle']) @ Matrix.Rotation(-0.405, 4, 'Y') @ Matrix.Rotation(-0.38, 4, 'X')
WORLD_DROP = (
    'bolts',
    'screws',
    'engraved',
    'stipple ridges',
    'inlay',
    'line clip',
    'wire wrap',
    'sleeve ribs',
    'slats',
    'flutes',
    'secondary port',
    'cartridge contacts',
    'tread',
    'dial ticks',
    'arc marks',
    'clip ribs',
    'graticule',
    'inspection label',
    'serial',
    'fixing',
    'tongues',
    'ramp',
)
BODY = 'body'
new = kit.new
box = hs.box
side = kit.side
fillet = hs.fillet


def build(st):
    shell(st)
    instrument(st)
    handle(st)
    bank(st)
    flywheel(st)
    bridge(st)
    for s, joint in [(-1, 'leftFork'), (1, 'rightFork')]:
        jaw(st, s, joint)
    for ob in st.objects:
        orient_shells(ob.data)


def orient_shells(mesh):
    """Keep mirrored chamfers outward-facing in the single-sided game material.

    Blender's normal recalculation can reverse thin bevelled plates. Check
    each closed island independently. Open strips have deliberate winding.
    """
    bm = new()
    bm.from_mesh(mesh)
    todo = set(bm.faces)
    flipped = False
    while todo:
        shell = [todo.pop()]
        closed = True
        for face in shell:
            for edge in face.edges:
                closed &= edge.is_manifold
                for other in edge.link_faces:
                    if other in todo:
                        shell.append(other)
                        todo.remove(other)
        if not closed:
            continue
        origin = shell[0].verts[0].co
        volume = sum(f.normal.dot(f.verts[0].co - origin) * f.calc_area() for f in shell)
        if volume < 0:
            bmesh.ops.reverse_faces(bm, faces=shell)
            flipped = True
    if flipped:
        bm.normal_update()
        bm.to_mesh(mesh)
    bm.free()


def shell(st):
    # A continuous load-carrying spine. The ceramic top panels step down
    # onto a visible black gasket all the way around the aft cap.
    m = new()
    side(
        m,
        fillet(
            [
                (-0.040, 0.033),
                (-0.040, 0.073),
                (-0.020, 0.100),
                (0.156, 0.101),
                (0.201, 0.114),
                (0.247, 0.094),
                (0.324, 0.103),
                (0.402, 0.102),
                (0.402, 0.016),
                (0.308, 0.002),
                (0.170, 0.002),
                (0.149, -0.021),
                (0.056, -0.021),
                (0.045, 0.016),
                (-0.017, 0.016),
            ],
            0.007,
            2,
        ),
        0,
        0.079,
        0.0045,
    )
    st.add(m, 'cast backbone', BODY, 'graphite')
    m = new()
    # Chamfered ceramic shell and inset graphite seal strips.
    outline = [
        (-0.046, 0.058),
        (-0.046, 0.080),
        (-0.024, 0.103),
        (0.069, 0.103),
        (0.094, 0.088),
        (0.129, 0.088),
        (0.151, 0.113),
        (0.186, 0.113),
        (0.177, 0.051),
        (0.155, 0.050),
        (0.142, 0.066),
        (0.077, 0.066),
        (0.056, 0.050),
        (-0.017, 0.050),
    ]
    side(m, fillet(outline, 0.006, 3), 0, 0.087, 0.0036)
    st.add(m, 'rear gasket', BODY, 'rubber')
    m = new()
    side(
        m,
        fillet(
            [
                (-0.048, 0.062),
                (-0.048, 0.084),
                (-0.024, 0.109),
                (0.061, 0.109),
                (0.086, 0.090),
                (0.081, 0.069),
                (0.062, 0.054),
                (-0.028, 0.054),
            ],
            0.006,
            3,
        ),
        0,
        0.093,
        0.0035,
    )
    side(
        m,
        fillet(
            [
                (0.087, 0.071),
                (0.090, 0.091),
                (0.117, 0.109),
                (0.165, 0.109),
                (0.178, 0.090),
                (0.162, 0.055),
                (0.147, 0.055),
                (0.135, 0.070),
            ],
            0.005,
            3,
        ),
        0,
        0.093,
        0.0035,
    )
    st.add(m, 'rear ceramic cap', BODY, 'bone', texel=1.3)
    m = new()
    side(
        m,
        fillet([(-0.032, 0.053), (0.054, 0.053), (0.040, 0.012), (-0.018, 0.012), (-0.032, 0.018)], 0.004, 2),
        0,
        0.091,
        0.0025,
    )
    st.add(m, 'heel bumper', BODY, 'polymer')
    m = new()
    for i in range(5):
        box(m, (0.066, 0.0035, 0.005), (0, 0.020 + 0.006 * i, 0.041), 0.0008, 1)
    for i in range(5):
        box(m, (0.004, 0.003, 0.022), (0.006 + 0.006 * i, 0.109, -0.025), 0.0006, 1)
    st.add(m, 'rear cooling slats', BODY, 'nitride', texel=1.3)
    m = new()
    for s in (-1, 1):
        for i in range(4):
            side(
                m,
                hs.slot(0.001 + 0.012 * i, 0.032, 0.024, 0.0043, 2, math.radians(65)),
                s * 0.045,
                0.003,
                0.0005,
                segs=1,
            )
    st.add(m, 'heel flutes', BODY, 'rubber')
    m = new()
    kit.side_screws(m, [(-0.021, 0.067), (0.059, 0.069), (0.151, 0.068), (0.123, 0.092)], 0.0465, r=0.0038)
    for x, u in ((-0.031, 0.055), (0.031, 0.055), (0.031, -0.010), (-0.031, 0.126), (0.031, 0.126)):
        kit.screw(m, x, 0.109, -u, (0, 1, 0), 0.0035, 0.0011)
    st.add(m, 'heel bolts', BODY, 'nitride')
    # A fluted control on the far shoulder, clear of the line of sight.
    m = new()
    for y0, y1, r in ((0.100, 0.110, 0.026), (0.110, 0.114, 0.021), (0.114, 0.122, 0.025)):
        hs.cyl(m, (0.006, y0, -0.013), (0.006, y1, -0.013), r, 24, 0.001)
    st.add(m, 'rear dial base', BODY, 'nitride', texel=1.3)
    m = new()
    for i in range(24):
        a = TAU * i / 24
        x, z = 0.006 + 0.025 * math.cos(a), -0.013 + 0.025 * math.sin(a)
        box(m, (0.002, 0.007, 0.0022), (x, 0.118, z), 0, 1, hs.rot('Y', -math.degrees(a), (x, 0.118, z)))
    st.add(m, 'dial flutes', BODY, 'knurl')
    m = new()
    box(m, (0.003, 0.001, 0.012), (0.006, 0.1222, -0.028), 0.0003, 1)
    st.add(m, 'dial inlay', BODY, 'orange')
    m = new()
    # Fine calibration marks run across the ceramic below the thumbwheel.
    hub = (0.006, 0.1092, -0.013)
    for i in range(-5, 6):
        length = 0.005 if i % 5 == 0 else 0.0025
        box(m, (0.0017, 0.00055, length), (0.006, 0.1092, -0.043), 0, 1, hs.rot('Y', i * 14, hub))
    st.add(m, 'engraved selector scale', BODY, 'nitride', texel=1.5)
    # Overmoulded lower cradle and service connector on either side.
    m = new()
    for s in (-1, 1):
        side(
            m,
            fillet(
                [
                    (0.032, 0.015),
                    (0.064, 0.023),
                    (0.150, 0.023),
                    (0.162, 0.013),
                    (0.162, -0.006),
                    (0.148, -0.016),
                    (0.102, -0.017),
                    (0.089, -0.005),
                    (0.038, -0.005),
                ],
                0.004,
                3,
            ),
            s * 0.037,
            0.015,
            0.0018,
        )
    st.add(m, 'rear bridge', BODY, 'graphite')
    m = new()
    for s in (-1, 1):
        side(
            m,
            fillet(
                [
                    (0.040, 0.010),
                    (0.050, 0.012),
                    (0.058, -0.003),
                    (0.145, -0.003),
                    (0.156, 0.010),
                    (0.172, 0.010),
                    (0.176, -0.008),
                    (0.155, -0.022),
                    (0.064, -0.022),
                    (0.040, -0.009),
                ],
                0.004,
                2,
            ),
            s * 0.047,
            0.009,
            0.0015,
        )
    st.add(m, 'rear frame cleats', BODY, 'orange')
    m = new()
    kit.side_screws(m, [(0.054, -0.004), (0.150, -0.012)], 0.0515, r=0.0035)
    st.add(m, 'cleat bolts', BODY, 'nitride')
    # Recessed electrical connector panel with a braided return lead.
    for s in (-1, 1):
        m = new()
        side(m, hs.rect(0.077, 0.016, 0.155, 0.063, 0.008, 3), s * 0.043, 0.012, 0.002)
        st.add(m, f'power junction {s}', BODY, 'nitride', texel=1.35)
        m = new()
        for u in (0.084, 0.149):
            for y in (0.022, 0.057):
                kit.screw(m, s * 0.049, y, -u, (s, 0, 0), 0.0025, 0.001, 6)
        st.add(m, f'junction screws {s}', BODY, 'steel')
        m = new()
        for i, y in enumerate((0.029, 0.046)):
            hs.cyl(m, (s * 0.047, y, -0.101), (s * 0.058, y, -0.101), 0.008, 8, 0.001)
            hs.cyl(m, (s * 0.050, y, -0.167), (s * 0.059, y, -0.167), 0.0075, 8, 0.0008)
        st.add(m, f'junction collets {s}', BODY, 'steel')
        for i, y in enumerate((0.029, 0.046)):
            m = new()
            # Ribbed lead keeps the chamfered hard surfaces visibly distinct.
            pts = [
                (s * 0.054, y, -0.101),
                (s * 0.061, y, -0.101),
                (s * 0.069, y - 0.004, -0.114),
                (s * 0.069, y - 0.006, -0.145),
                (s * 0.063, y, -0.166),
                (s * 0.054, y, -0.167),
            ]
            kit.cable(m, pts, 0.0048, 7, 0.13)
            st.add(m, f'braided lead {s} {i}', BODY, 'orange' if i else 'braid', smooth=58, weighted=False)
        m = new()
        box(m, (0.017, 0.034, 0.010), (s * 0.067, 0.032, -0.13), 0.0025)
        st.add(m, f'line clip {s}', BODY, 'graphite')
        m = new()
        kit.screw(m, s * 0.075, 0.032, -0.13, (s, 0, 0), 0.0025, 0.001, 6)
        st.add(m, f'line clip bolts {s}', BODY, 'steel')
    m = new()
    # A rear-facing speed mark on the cap.
    for x in (0.003, 0.014, 0.025):
        box(m, (0.006, 0.012, 0.001), (x, 0.073, 0.0482), 0.0004, 1, hs.rot('Z', -24, (x, 0.073, 0.048)))
    st.add(m, 'upper registration inlay', BODY, 'orange', texel=1.4)


def instrument(st):
    # A machined ferrule nests the inclined gauge in the rear helmet.
    m = new()
    hs.lathe(
        m,
        [(-0.036, 0.025), (-0.036, 0.035), (-0.020, 0.037), (-0.013, 0.034), (-0.012, 0.030), (-0.019, 0.026)],
        seg=28,
        matrix=DIAL,
        closed=True,
    )
    st.add(m, 'dial support collar', BODY, 'bone', texel=1.65)
    m = new()
    for i in range(8):
        a = TAU * (i + 0.5) / 8
        washer = DIAL @ Matrix.Rotation(a, 4, 'Z')
        hs.lathe(
            m,
            [(0.003, 0), (0.003, 0.0017), (0.0065, 0.0017), (0.007, 0.0012), (0.007, 0)],
            seg=6,
            origin=(0.029, 0, 0),
            matrix=washer,
        )
    st.add(m, 'gauge bezel bolts', BODY, 'nitride', texel=1.7)
    m = new()
    for s in (-1, 1):
        for i in range(3):
            site = (s * 0.027, 0.098, -0.078 - 0.009 * i)
            box(m, (0.015, 0.009, 0.005), site, 0.001, 1, hs.rot('Y', 17 * s, site))
    st.add(m, 'inspection deck slats', BODY, 'nitride', texel=1.4)
    # The dial is a physical, tilted face, arc, moving pointer and lens.
    m = new()
    hs.lathe(
        m,
        [
            (-0.055, 0),
            (-0.055, 0.019),
            (-0.039, 0.028),
            (-0.018, 0.028),
            (-0.017, 0.031),
            (-0.009, 0.032),
            (0.001, 0.032),
            (0.004, 0.029),
            (0.004, 0.026),
            (-0.006, 0.024),
            (-0.006, 0),
        ],
        seg=36,
        matrix=DIAL,
    )
    st.add(m, 'instrument pod', BODY, 'nitride', texel=1.6)
    m = new()
    hs.lathe(
        m,
        [
            (-0.003, 0.030),
            (0.000, 0.033),
            (0.004, 0.033),
            (0.006, 0.031),
            (0.006, 0.0265),
            (0.004, 0.0257),
            (0.003, 0.0268),
            (0.002, 0.029),
        ],
        seg=40,
        matrix=DIAL,
        closed=True,
    )
    st.add(m, 'dial bezel', BODY, 'steel', texel=1.7)
    m = new()
    hs.lathe(m, [(-0.006, 0), (-0.006, 0.0245), (-0.001, 0.025), (-0.001, 0)], seg=36, matrix=DIAL)
    st.add(m, 'dial face', BODY, 'void', texel=1.8)
    for name, color, start, end in [('rest', 'bone', 0, 19), ('high', 'orange', 19, 25)]:
        m = new()
        for i in range(start, end):
            a = 2.09 - 4.18 * i / 24
            h = 0.005 if i % 4 == 0 else 0.0025
            w = 0.0021 if i % 4 == 0 else 0.0012
            box(m, (w, h, 0.001), (0, 0.023 - h / 2, -0.00015), 0, 1, DIAL @ Matrix.Rotation(a, 4, 'Z'))
        st.add(m, 'dial ticks ' + name, BODY, color, texel=2.2)
    m = new()
    # One cyan calibrated arc and one warning arc, close to the glass.
    hs.lathe(
        m,
        [(0, 0.0235), (0, 0.0248), (0.0008, 0.0248), (0.0008, 0.0235)],
        seg=52,
        matrix=DIAL,
        closed=True,
        sweep=0.513,
        phase=0.42,
    )
    st.add(m, 'arc marks', BODY, 'cell', weighted=False)
    m = new()
    hs.lathe(
        m,
        [(0, 0.0235), (0, 0.0248), (0.0008, 0.0248), (0.0008, 0.0235)],
        seg=52,
        matrix=DIAL,
        closed=True,
        sweep=0.145,
        phase=-0.518,
    )
    st.add(m, 'dial warning', BODY, 'orange', texel=2.2)
    m = new()
    box(m, (0.011, 0.002, 0.001), (0, -0.013, 0.0001), 0, 1, DIAL)
    for x in (-0.0038, 0, 0.0038):
        box(m, (0.002, 0.003, 0.001), (x, -0.010, 0.0001), 0, 1, DIAL)
    st.add(m, 'dial graticule', BODY, 'bone', texel=2.1)
    m = new()
    pointer = [(-0.0017, -0.006), (-0.001, 0.018), (0, 0.022), (0.001, 0.018), (0.0017, -0.006)]
    hs.plate(m, pointer, [], 0.001, 0.0002, 1, DIAL @ Matrix.Rotation(2.09, 4, 'Z') @ hs.plane_xy(0.0017))
    st.add(m, 'moving pointer', 'needle', 'needle')
    m = new()
    hs.lathe(m, [(0, 0), (0, 0.0045), (0.0026, 0.0045), (0.0035, 0.003), (0.0035, 0)], seg=16, matrix=DIAL)
    st.add(m, 'gauge spindle', BODY, 'steel', texel=1.6)
    m = new()
    hs.lathe(m, [(0.004, 0), (0.004, 0.026), (0.005, 0.026), (0.006, 0.019), (0.0066, 0)], seg=28, matrix=DIAL)
    st.add(m, 'meter window', BODY, 'glass', weighted=False)


def handle(st):
    m = new()
    kit.loft_grip(
        m,
        [
            (-0.011, 0.087, 0.034, 0.018, 0),
            (-0.025, 0.086, 0.031, 0.018, 0),
            (-0.041, 0.083, 0.027, 0.016, 0.001),
            (-0.058, 0.078, 0.028, 0.017, 0),
            (-0.071, 0.074, 0.027, 0.018, 0.002),
            (-0.083, 0.070, 0.028, 0.018, 0),
            (-0.098, 0.066, 0.028, 0.018, 0.002),
            (-0.112, 0.062, 0.029, 0.019, 0),
            (-0.127, 0.059, 0.030, 0.018, 0.001),
            (-0.140, 0.054, 0.032, 0.018, 0),
            (-0.144, 0.053, 0.031, 0.018, 0),
        ],
        n=20,
    )
    st.add(m, 'grip sleeve', BODY, 'rubber')
    m = new()
    for s in (-1, 1):
        side(
            m,
            fillet([(0.069, -0.033), (0.102, -0.035), (0.076, -0.131), (0.037, -0.128)], 0.006, 2),
            s * 0.016,
            0.004,
            0.0016,
        )
    st.add(m, 'rubber check pads', BODY, 'stipple', texel=1.4)
    m = new()
    for s in (-1, 1):
        for i in range(8):
            u = 0.084 - i * 0.0034
            y = -0.045 - i * 0.010
            side(m, hs.slot(u, y, 0.024, 0.0026, 1, math.radians(-18)), s * 0.018, 0.0016, 0.0005, segs=1)
    st.add(m, 'stipple ridges', BODY, 'knurl')
    m = new()
    outer = fillet(
        [
            (0.05, -0.015),
            (0.116, -0.014),
            (0.166, -0.023),
            (0.157, -0.072),
            (0.092, -0.075),
            (0.089, -0.052),
            (0.056, -0.030),
        ],
        0.006,
        2,
    )
    opening = fillet([(0.110, -0.025), (0.156, -0.028), (0.149, -0.065), (0.101, -0.065)], 0.007, 3)
    side(m, outer, 0, 0.018, 0.0018, [opening])
    st.add(m, 'guard', BODY, 'graphite')
    m = new()
    side(
        m,
        fillet(
            [(0.124, -0.017), (0.143, -0.017), (0.136, -0.041), (0.139, -0.055), (0.130, -0.059), (0.124, -0.043)],
            0.003,
            3,
        ),
        0,
        0.013,
        0.0016,
    )
    st.add(m, 'clutch trigger', 'trigger', 'orange', texel=1.2)
    m = new()
    # Rounded heel with a hollow tether attachment.
    side(
        m,
        fillet([(0.021, -0.131), (0.088, -0.138), (0.087, -0.161), (0.019, -0.154)], 0.006, 3),
        0,
        0.042,
        0.002,
        [hs.slot(0.053, -0.147, 0.049, 0.008, 3, math.radians(-6))],
    )
    st.add(m, 'tether loop', BODY, 'graphite')
    m = new()
    kit.side_screws(m, [(0.026, -0.143), (0.081, -0.149)], 0.021, r=0.0031)
    st.add(m, 'heel loop screws', BODY, 'steel')
    # A U-grip below the shroud, with a narrow gap above the rubber wrap.
    m = new()
    for u in (0.317, 0.407):
        box(m, (0.042, 0.016, 0.024), (0, 0.009, -u), 0.003, 2)
    st.add(m, 'carry lugs', BODY, 'nitride')
    m = new()
    for u, paint in [(0.317, 1), (0.407, -1)]:
        arc = [(0, 0.01, -u), (0, -0.023, -u)]
        arc += [
            (0, -0.023 - 0.011 * math.sin(a * math.pi / 10), -u - paint * 0.011 * (1 - math.cos(a * math.pi / 10)))
            for a in range(1, 6)
        ]
        arc += [(0, -0.034, -u - paint * 0.025)]
        hs.sweep(m, arc, 0.009, 14)
    st.add(m, 'carry handle', BODY, 'steel')
    m = new()
    kit.lathe_z(
        m, 0, -0.034, [(0.327, 0), (0.327, 0.013), (0.332, 0.016), (0.393, 0.016), (0.397, 0.013), (0.397, 0)], 20
    )
    st.add(m, 'support grip', BODY, 'knurl', texel=1.3)
    m = new()
    for u in (0.329, 0.393):
        kit.ring_z(m, 0, -0.034, u, u + 0.004, 0.0164, 0.011, 18, 0.0005)
    st.add(m, 'support collars', BODY, 'graphite')


def bank(st):
    m = new()
    # The cartridge withdraws vertically. Its chamfered lips enter a real recess.
    side(
        m,
        fillet(
            [(0.159, 0.019), (0.297, 0.019), (0.297, -0.013), (0.291, -0.023), (0.171, -0.023), (0.159, -0.012)],
            0.004,
            2,
        ),
        0,
        0.101,
        0.002,
    )
    st.add(m, 'service bay', BODY, 'graphite')
    m = new()
    side(
        m,
        fillet(
            [
                (0.165, -0.026),
                (0.175, -0.018),
                (0.285, -0.018),
                (0.293, -0.028),
                (0.293, -0.1),
                (0.279, -0.114),
                (0.181, -0.114),
                (0.165, -0.099),
            ],
            0.005,
            3,
        ),
        0,
        0.082,
        0.003,
    )
    st.add(m, 'cell cassette', 'mag', 'polymer', texel=1.2)
    m = new()
    for s in (-1, 1):
        side(
            m,
            hs.rect(0.168, -0.098, 0.290, -0.037, 0.005, 3),
            s * 0.041,
            0.007,
            0.0018,
            [hs.rect(0.178 + 0.018 * i, -0.083, 0.190 + 0.018 * i, -0.051, 0.002, 2) for i in range(6)],
            1,
        )
    st.add(m, 'cell windows', 'mag', 'graphite', texel=1.6)
    m = new()
    for s in (-1, 1):
        for u in (0.169, 0.289):
            for y in (-0.038, -0.095):
                side(m, hs.rect(u - 0.008, y - 0.01, u + 0.008, y + 0.01, 0.004, 2), s * 0.0415, 0.01, 0.0015, (), 1)
    st.add(m, 'armoured corners', 'mag', 'nitride')
    m = new()
    kit.side_screws(m, [(u, y) for u in (0.169, 0.289) for y in (-0.038, -0.095)], 0.0465, r=0.0028)
    st.add(m, 'cartridge screws', 'mag', 'steel')
    m = new()
    for i in range(6):
        u = 0.184 + 0.018 * i
        for s in (-1, 1):
            box(m, (0.004, 0.032, 0.012), (s * 0.040, 0.0 - 0.067, -u), 0.0006, 1)
        box(m, (0.026, 0.018, 0.010), (0, -0.016, -u), 0.0008, 1)
    st.add(m, 'cartridge contacts', 'mag', 'copper')
    for i in range(6):
        m = new()
        for s in (-1, 1):
            box(m, (0.0026, 0.024, 0.009), (s * 0.0422, -0.067, -0.184 - 0.018 * i), 0.0008, 1)
        st.add(m, f'independent lamp {i}', f'cell{i}', 'cell')
    m = new()
    side(
        m,
        fillet(
            [
                (0.167, -0.093),
                (0.179, -0.103),
                (0.28, -0.103),
                (0.29, -0.093),
                (0.29, -0.103),
                (0.28, -0.119),
                (0.179, -0.119),
                (0.167, -0.103),
            ],
            0.004,
            2,
        ),
        0,
        0.093,
        0.002,
    )
    st.add(m, 'cassette bumper', 'mag', 'orange')
    m = new()
    for i in range(6):
        box(m, (0.074, 0.004, 0.007), (0, -0.1195, -0.194 - 0.014 * i), 0.001, 1)
    st.add(m, 'rubber tread', 'mag', 'rubber')
    m = new()
    side(
        m,
        fillet(
            [
                (0.163, 0.005),
                (0.177, 0.01),
                (0.220, 0.006),
                (0.239, 0.000),
                (0.239, -0.015),
                (0.220, -0.016),
                (0.212, -0.011),
                (0.166, -0.013),
            ],
            0.003,
            3,
        ),
        -0.057,
        0.012,
        0.002,
    )
    st.add(m, 'quick release', 'latch', 'orange', texel=1.5)
    m = new()
    hs.cyl(m, (-0.049, -0.004, -0.175), (-0.066, -0.004, -0.175), 0.007, 14, 0.0008)
    st.add(m, 'lever axle', BODY, 'graphite')
    m = new()
    for i in range(5):
        box(m, (0.003, 0.014, 0.002), (-0.064, -0.006, -0.216 - i * 0.004), 0.0005, 1)
    st.add(m, 'clip ribs', 'latch', 'graphite')
    m = new()
    box(m, (0.044, 0.011, 0.132), (0, -0.032, -0.229), 0.002)
    st.add(m, 'cartridge saddle', 'mag', 'steel')
    m = new()
    for i in (-1, 1):
        for x in (-0.023, 0, 0.023):
            u = 0.229 + i * 0.064
            box(m, (0.010, 0.041, 0.002), (x, -0.068, -u), 0.0008, 1)
    st.add(m, 'cassette ribs', 'mag', 'rubber')
    m = new()
    for x in (-0.036, 0.036):
        for i in range(6):
            box(m, (0.005, 0.014, 0.006), (x, -0.017, -0.188 - i * 0.017), 0.001, 1)
    st.add(m, 'contact tongues', 'mag', 'copper')


def flywheel(st):
    # The copper winding stays on the stator. The heavy bridge with its
    # asymmetric counterweight and small turns marker spin in front of it.
    def radial(s):
        return hs.frame((0, 0.063, -AXLE), (0, 0, -s), (0, 1, 0))

    def ring(m, s, profile, n=40):
        hs.lathe(m, profile, seg=n, matrix=radial(s), closed=True)

    m = new()
    hs.cyl(m, (-0.050, 0.063, -AXLE), (0.050, 0.063, -AXLE), 0.065, 40, 0.002)
    st.add(m, 'axial housing', BODY, 'nitride')
    m = new()
    for s in (-1, 1):
        ring(m, s, [(0.040, 0.060), (0.042, 0.068), (0.055, 0.068), (0.064, 0.064), (0.064, 0.057), (0.052, 0.057)])
    st.add(m, 'rotor cradle', BODY, 'graphite', texel=1.3)
    m = new()
    for s in (-1, 1):
        ring(
            m,
            s,
            [
                (0.061, 0.056),
                (0.062, 0.066),
                (0.065, 0.065),
                (0.067, 0.064),
                (0.067, 0.055),
                (0.066, 0.054),
                (0.063, 0.054),
            ],
        )
    st.add(m, 'retaining rings', BODY, 'nitride', texel=1.65)
    m = new()
    for s in (-1, 1):
        ring(m, s, [(0.057, 0.022), (0.056, 0.051), (0.062, 0.051), (0.062, 0.022)], 32)
    st.add(m, 'copper toroid', BODY, 'copper')
    # Wound segments are separate facets. Light catches the raised outer
    # edge of each winding, with a dark slot between neighbouring conductors.
    m = new()
    for s in (-1, 1):
        frame = radial(s)
        for i in range(40):
            a = TAU * i / 40
            sections = []
            for r, h in (
                (0.023, 0.054),
                (0.024, 0.061),
                (0.030, 0.0645),
                (0.044, 0.0645),
                (0.049, 0.061),
                (0.050, 0.054),
            ):
                sections.append(
                    [
                        (r * math.cos(a + b), r * math.sin(a + b), h - j)
                        for b, j in ((-0.070, 0.002), (-0.043, 0), (0.043, 0), (0.070, 0.002))
                    ]
                )
            hs.loft(m, sections, matrix=frame, closed=False, cap=False)
    st.add(m, 'wire wrap', BODY, 'polished-copper', texel=1.7)
    m = new()
    for s in (-1, 1):
        ring(m, s, [(0.061, 0.0535), (0.065, 0.0535), (0.068, 0.052), (0.068, 0.051), (0.060, 0.051)])
        ring(m, s, [(0.060, 0.019), (0.067, 0.019), (0.067, 0.022), (0.065, 0.024), (0.060, 0.024)], 28)
    st.add(m, 'polished race', BODY, 'steel', texel=1.4)
    m = new()
    for s in (-1, 1):
        for i in range(8):
            a = TAU * (i + 0.35) / 8
            kit.screw(
                m, s * 0.067, 0.063 + 0.060 * math.sin(a), -AXLE - 0.060 * math.cos(a), (s, 0, 0), 0.0032, 0.0012, 6
            )
    st.add(m, 'ring bolts', BODY, 'steel', texel=1.5)
    m = new()
    for s in (-1, 1):
        hs.cyl(m, (s * 0.042, 0.063, -AXLE), (s * 0.070, 0.063, -AXLE), 0.019, 24, 0.001)
        ring(m, s, [(0.067, 0.014), (0.067, 0.018), (0.072, 0.020), (0.076, 0.019), (0.076, 0.014)], 24)
        for angle in (0.44, 0.44 + math.pi):
            # The counterweights stop short of the stationary outer race.
            tab = fillet([(0.010, -0.007), (0.033, -0.006), (0.046, -0.009), (0.049, 0.011), (0.010, 0.010)], 0.002, 2)
            hs.plate(m, tab, [], 0.008, 0.0014, 2, radial(s) @ Matrix.Rotation(angle, 4, 'Z') @ hs.plane_xy(0.0725))
    st.add(m, 'balance wheel', 'rotor', 'graphite', texel=1.65)
    m = new()
    for s in (-1, 1):
        ring(m, s, [(0.065, 0.004), (0.067, 0.013), (0.074, 0.015), (0.077, 0.013), (0.077, 0.005)], 24)
        for a in (0.44, 0.44 + math.pi):
            kit.screw(
                m,
                s * 0.0765,
                0.063 + 0.041 * math.sin(a),
                -AXLE - s * 0.041 * math.cos(a),
                (s, 0, 0),
                0.0032,
                0.0014,
                8,
            )
    st.add(m, 'drive cup', 'rotor', 'steel', texel=1.45)
    m = new()
    for s in (-1, 1):
        hs.cyl(m, (s * 0.070, 0.063, -AXLE), (s * 0.078, 0.063, -AXLE), 0.0075, 6, 0.001)
        for i in range(4):
            a = 0.44 + math.pi
            p = radial(s) @ Matrix.Rotation(a, 4, 'Z')
            box(m, (0.002, 0.013, 0.0007), (0.022 + i * 0.004, 0.002, 0.0767), 0, 1, p)
    st.add(m, 'hub fastener and timing bars', 'rotor', 'orange', texel=1.55)
    m = new()
    for s in (-1, 1):
        # The white fender breaks just before the hot side of the rotor.
        hs.lathe(
            m,
            [
                (0.035, 0.069),
                (0.039, 0.075),
                (0.052, 0.075),
                (0.059, 0.073),
                (0.061, 0.070),
                (0.058, 0.067),
                (0.038, 0.067),
            ],
            seg=36,
            closed=True,
            matrix=radial(s),
            sweep=0.41,
            phase=0.27,
        )
    st.add(m, 'ceramic fender', BODY, 'bone', texel=1.5)
    m = new()
    for s in (-1, 1):
        for a in (0.41, 1.21, 2.4):
            kit.screw(
                m, s * 0.060, 0.063 + 0.071 * math.sin(a), -AXLE - s * 0.071 * math.cos(a), (s, 0, 0), 0.0025, 0.0011
            )
    st.add(m, 'fender bolts', BODY, 'nitride')
    # Continuous arch across the back of the copper housing.
    m = new()
    hs.lathe(
        m,
        [(-0.037, 0.063), (-0.037, 0.071), (0.037, 0.071), (0.037, 0.063)],
        seg=28,
        closed=True,
        matrix=radial(1),
        sweep=0.28,
        phase=0.69,
    )
    st.add(m, 'stator top', BODY, 'graphite', texel=1.45)
    m = new()
    for i in range(8):
        hs.lathe(
            m,
            [(-0.031, 0.070), (-0.031, 0.073), (0.031, 0.073), (0.031, 0.070)],
            seg=32,
            closed=True,
            matrix=radial(1),
            sweep=0.011,
            phase=0.866 + 0.19 * i,
        )
    st.add(m, 'stator slats', BODY, 'nitride', texel=1.5)


def bridge(st):
    # White shroud with offset split seams and large readable flank marking.
    m = new()
    side(
        m,
        fillet(
            [
                (0.279, 0.100),
                (0.305, 0.117),
                (0.393, 0.117),
                (0.410, 0.103),
                (0.410, 0.025),
                (0.391, 0.011),
                (0.299, 0.011),
                (0.282, 0.034),
                (0.301, 0.054),
                (0.301, 0.085),
            ],
            0.004,
            2,
        ),
        0,
        0.093,
        0.003,
    )
    st.add(m, 'compressor body', BODY, 'graphite')
    m = new()
    for s in (-1, 1):
        outline = [
            (0.295, 0.111),
            (0.308, 0.122),
            (0.383, 0.122),
            (0.400, 0.107),
            (0.400, 0.052),
            (0.391, 0.052),
            (0.383, 0.018),
            (0.311, 0.018),
            (0.301, 0.030),
            (0.313, 0.063),
            (0.308, 0.090),
        ]
        side(m, fillet(outline, 0.0035, 3), s * 0.048, 0.013, 0.0028)
    st.add(m, 'enamel flank', BODY, 'bone', texel=2.55)
    m = new()
    side(
        m,
        fillet(
            [(0.305, 0.111), (0.307, 0.122), (0.386, 0.122), (0.399, 0.107), (0.399, 0.094), (0.324, 0.094)], 0.004, 2
        ),
        0,
        0.089,
        0.0022,
    )
    st.add(m, 'enamel deck', BODY, 'bone', texel=1.75)
    m = new()
    for s in (-1, 1):
        side(
            m,
            fillet(
                [
                    (0.386, 0.018),
                    (0.394, 0.049),
                    (0.405, 0.049),
                    (0.405, 0.102),
                    (0.416, 0.095),
                    (0.416, 0.035),
                    (0.405, 0.018),
                ],
                0.0025,
                2,
            ),
            s * 0.045,
            0.015,
            0.0015,
        )
    st.add(m, 'segmented nose', BODY, 'bone', texel=1.35)
    m = new()
    kit.side_screws(m, [(0.321, 0.027), (0.380, 0.027), (0.387, 0.104), (0.316, 0.108)], 0.0545, r=0.0031)
    for x in (-0.033, 0.033):
        kit.screw(m, x, 0.122, -0.377, (0, 1, 0), 0.0032, 0.0011)
    st.add(m, 'shroud screws', BODY, 'nitride')
    # Service plugs sit low on the top deck, helping judge the pitch at hip.
    m = new()
    hs.cyl(m, (0, 0.120, -0.329), (0, 0.128, -0.329), 0.019, 24, 0.001)
    hs.cyl(m, (0, 0.128, -0.329), (0, 0.132, -0.329), 0.016, 24, 0.001)
    st.add(m, 'ceramic inspection cap', BODY, 'nitride', texel=1.5)
    m = new()
    box(m, (0.021, 0.001, 0.0025), (0, 0.1322, -0.329), 0.0004, 1)
    for i in range(3):
        x = -0.009 + 0.009 * i
        box(m, (0.006, 0.001, 0.012), (x, 0.1223, -0.366), 0.0003, 1, hs.rot('Y', 24, (x, 0.1223, -0.366)))
    st.add(m, 'cap indicator', BODY, 'orange', texel=1.8)
    m = new()
    for s in (-1, 1):
        side(
            m,
            fillet(
                [
                    (0.270, -0.001),
                    (0.299, 0.001),
                    (0.316, 0.016),
                    (0.405, 0.016),
                    (0.423, 0.029),
                    (0.437, 0.028),
                    (0.437, 0.002),
                    (0.427, -0.012),
                    (0.402, -0.012),
                    (0.393, 0.002),
                    (0.322, 0.002),
                    (0.307, -0.011),
                    (0.279, -0.011),
                ],
                0.003,
                2,
            ),
            s * 0.042,
            0.018,
            0.002,
        )
    st.add(m, 'orange chassis', BODY, 'orange', texel=1.55)
    m = new()
    kit.side_screws(m, [(0.293, -0.004), (0.32, 0.008), (0.390, 0.008), (0.422, 0.007)], 0.051, r=0.0031)
    st.add(m, 'chassis bolts', BODY, 'graphite')
    # Outer chromed sliders and dark wipers. The yoke spans their front ends.
    m = new()
    for s in (-1, 1):
        kit.ring_z(m, s * 0.039, 0.071, 0.399, 0.419, 0.024, 0.013, 16, 0.001)
        kit.ring_z(m, s * 0.039, 0.071, 0.421, 0.425, 0.017, 0.013, 16, 0.0008)
    st.add(m, 'wiper seals', BODY, 'nitride')
    m = new()
    for s in (-1, 1):
        hs.cyl(m, (s * 0.039, 0.071, -0.406), (s * 0.039, 0.071, -0.46), 0.013, 16, 0.0009)
    st.add(m, 'chrome sliders', BODY, 'steel', texel=1.4)
    m = new()
    kit.lathe_z(
        m, 0, 0.071, [(0.396, 0), (0.396, 0.022), (0.407, 0.022), (0.411, 0.017), (0.454, 0.017), (0.454, 0)], 20
    )
    st.add(m, 'return stem', BODY, 'graphite')
    m = new()
    for u in (0.412, 0.417, 0.422, 0.427, 0.432, 0.437, 0.442, 0.447):
        kit.lathe_z(m, 0, 0.071, [(u, 0.016), (u + 0.001, 0.019), (u + 0.003, 0.019), (u + 0.004, 0.016)], 16)
    st.add(m, 'sleeve ribs', BODY, 'copper')
    # The fixed rear yoke carries top and bottom pivot plates. Between the
    # plates each fork can swing freely. Neither pivot spans the cargo gap.
    m = new()
    for y in (0.033, 0.109):
        kit.deck(
            m,
            fillet(
                [
                    (-0.079, 0.454),
                    (-0.067, 0.439),
                    (-0.039, 0.436),
                    (0.039, 0.436),
                    (0.068, 0.439),
                    (0.079, 0.454),
                    (0.079, 0.468),
                    (0.064, 0.480),
                    (-0.064, 0.480),
                    (-0.079, 0.468),
                ],
                0.005,
                2,
            ),
            y,
            0.012,
            0.002,
        )
    kit.prism(m, kit.octagon(0.041, 0.032, 0.110, 0.012), -0.446, -0.472, 0.002)
    st.add(m, 'stationary yoke', BODY, 'graphite')
    m = new()
    for s in (-1, 1):
        hs.cyl(m, (s * 0.060, 0.025, -FORK), (s * 0.060, 0.117, -FORK), 0.012, 16, 0.001)
        kit.screw(m, s * 0.060, 0.117, -FORK, (0, 1, 0), 0.007, 0.002, 8)
        kit.screw(m, s * 0.060, 0.025, -FORK, (0, -1, 0), 0.007, 0.002, 8)
    st.add(m, 'fork bearings', BODY, 'steel')
    m = new()
    kit.ring_z(m, 0, 0.071, 0.469, 0.480, 0.029, 0.021, 24, 0.0015)
    kit.ring_z(m, 0, 0.071, 0.470, 0.478, 0.016, 0.009, 24, 0.0015)
    st.add(m, 'axial coupler', BODY, 'nitride')
    m = new()
    kit.ring_z(m, 0, 0.071, 0.472, 0.476, 0.021, 0.016, 24, 0.0005)
    for s in (-1, 1):
        box(m, (0.006, 0.001, 0.023), (s * 0.018, 0.1151, -0.458), 0.0004, 1)
    st.add(m, 'coupler light', BODY, 'field')


def jaw(st, s, joint):
    # Split knuckles lead into a deep, angled steel section and a replaceable
    # ceramic skid. All pieces keep their geometry on the fork's moving side.
    m = new()
    # Rise into an open capture volume above the sight-obscuring centreline.
    # The upper and lower bearing plates stay flat at the root of the arm.
    rings = []
    path = [
        (0.442, 0.058, 0.071, 0.010, 0.023),
        (0.446, 0.060, 0.071, 0.016, 0.029),
        (0.470, 0.063, 0.071, 0.019, 0.029),
        (0.479, 0.069, 0.073, 0.021, 0.029),
        (0.493, 0.080, 0.090, 0.024, 0.030),
        (0.525, 0.108, 0.133, 0.024, 0.030),
        (0.536, 0.115, 0.144, 0.022, 0.028),
        (0.552, 0.117, 0.146, 0.020, 0.025),
    ]
    for u, x, y, w, h in path:
        rings.append([(s * x + dx, dy, -u) for dx, dy in kit.octagon(w, y - h, y + h, 0.006)])
    hs.loft(m, rings)
    st.add(m, f'{joint} cast arm', joint, 'nitride', texel=1.5)
    # A raised lower knuckle rib with two inset dark-metal attachment bolts.
    m = new()
    for lateral in (-1, 1):
        rings = []
        for u, x, y, w, h in path[2:]:
            p = s * (x + lateral * w)
            rings.append([(p + dx, dy, -u) for dx, dy in kit.octagon(0.003, y - 0.014, y + 0.014, 0.002)])
        hs.loft(m, rings)
    st.add(m, f'{joint} strap', joint, 'graphite', texel=1.65)
    m = new()
    for u, x, y, w, h in (path[3], path[5]):
        kit.screw(m, s * (x + w + 0.0025), y, -u, (s, 0, 0.7), 0.005, 0.0020)
    st.add(m, f'{joint} fixing', joint, 'steel')
    m = new()
    for s2 in (-1, 1):
        hs.cyl(
            m, (s * (0.074 + s2 * 0.011), 0.095, -0.480), (s * (0.104 + s2 * 0.011), 0.151, -0.525), 0.004, 10, 0.00065
        )
    st.add(m, f'{joint} exposed rams', joint, 'steel')
    # Tie the two rams into a console on the rear-facing slope of each jaw.
    m = new()
    site = (s * 0.094, 0.136, -0.498)
    box(m, (0.046, 0.009, 0.019), site, 0.002, 2, hs.rot('Y', -s * 31, site) @ hs.rot('X', 44, site))
    st.add(m, f'{joint} ram brace', joint, 'orange')
    pad_start = len(st.objects)
    # The forward bumper is bevelled across its width. End plates are
    # charcoal against the off-white chips on the replaceable insulation.
    m = new()
    outline = [
        (0.513, 0.043),
        (0.532, 0.030),
        (0.658, 0.030),
        (0.674, 0.046),
        (0.674, 0.092),
        (0.654, 0.112),
        (0.534, 0.112),
        (0.513, 0.097),
    ]
    side(m, fillet(outline, 0.005, 3), s * 0.118, 0.050, 0.0035)
    st.add(m, f'{joint} head', joint, 'graphite', texel=1.4)
    m = new()
    outline = [(0.586, 0.031), (0.651, 0.031), (0.667, 0.048), (0.667, 0.088), (0.650, 0.112), (0.586, 0.112)]
    side(m, fillet(outline, 0.003, 2), s * 0.125, 0.041, 0.0022)
    st.add(m, f'{joint} ceramic pad', joint, 'bone', texel=1.65)
    m = new()
    for y in (0.028, 0.114):
        box(m, (0.043, 0.006, 0.063), (s * 0.124, y, -0.619), 0.0014, 2)
    st.add(m, f'{joint} skid', joint, 'bone', texel=1.65)
    m = new()
    side(m, hs.rect(0.536, 0.027, 0.584, 0.115, 0.004, 3), s * 0.125, 0.042, 0.0024)
    st.add(m, f'{joint} collar', joint, 'nitride', texel=1.3)
    m = new()
    for y in (0.031, 0.111):
        box(m, (0.043, 0.010, 0.008), (s * 0.126, y, -0.542), 0.001, 1)
    st.add(m, f'{joint} telltale', joint, 'orange')
    m = new()
    kit.side_screws(m, [(0.575, 0.039), (0.575, 0.103), (0.638, 0.043), (0.638, 0.100)], 0.146, sides=(s,), r=0.0038)
    for u in (0.599, 0.638):
        kit.screw(m, s * 0.13, 0.117, -u, (0, 1, 0), 0.0036, 0.001)
    st.add(m, f'{joint} screws', joint, 'graphite')
    m = new()
    # Open conductor pockets tilt above the near edge of the inner wall.
    u = 0.584
    hs.cyl(m, (s * 0.090, 0.071, -u), (s * 0.105, 0.071, -u), 0.029, 20, 0.0012)
    hs.cyl(m, (s * 0.086, 0.071, -u), (s * 0.091, 0.071, -u), 0.024, 20, 0.0008)
    st.add(m, f'{joint} pole shoes', joint, 'blued', texel=1.2)
    m = new()
    hs.cyl(m, (s * 0.084, 0.071, -u), (s * 0.0865, 0.071, -u), 0.020, 20, 0.0006)
    # The inboard light pipe terminates in a narrow rear-facing witness
    # window, legible even when the magnetic pole is nearly edge-on.
    p = (s * 0.097, 0.110, -u)
    box(m, (0.014, 0.005, 0.094), p, 0.0012, 2, hs.rot('Z', s * 32, p))
    box(m, (0.027, 0.0056, 0.0020), (s * 0.118, 0.0875, -0.510), 0.0007, 1)
    st.add(m, f'{joint} emitters', joint, 'field')
    m = new()
    box(m, (0.037, 0.013, 0.006), (s * 0.118, 0.0875, -0.513), 0.0015, 2)
    hs.cyl(m, (s * 0.083, 0.071, -u), (s * 0.085, 0.071, -u), 0.010, 16, 0.0007)
    for x in (0.103, 0.124):
        box(m, (0.011, 0.043, 0.004), (s * x, 0.071, -0.672), 0.001, 1)
    st.add(m, f'{joint} central cores', joint, 'nitride')
    m = new()
    for u in (0.546, 0.623):
        kit.screw(m, s * 0.093, 0.071, -u, (-s, 0, 0), 0.004, 0.0015)
        for y in (0.057, 0.085):
            box(m, (0.002, 0.007, 0.012), (s * 0.093, y, -u), 0.0008, 1)
    st.add(m, f'{joint} pole fixing', joint, 'steel')
    # Flatten the pads to keep the stone visible even at the tightest FOV.
    scale = Matrix.Diagonal((1, 1, 0.76, 1))
    lift = Matrix.Translation((0, 0, 0.146 - 0.071 * 0.76))
    for ob in st.objects[pad_start:]:
        ob.data.transform(lift @ scale)
