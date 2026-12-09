"""Shared helpers and surface library for the KRABER, CR-6 and ARCHER studies.

All coordinates are game gun space (+x right, +y up, -z muzzle). `u` is metres
toward the muzzle (u = -z), `v` is y, as in hardsurface.plate with plane_zy().
"""
import math

import bmesh
from mathutils import Matrix, Vector

import hardsurface as hs

TAU = math.tau


def new():
    return bmesh.new()


def zy(x=0.0):
    return hs.plane_zy(x)


def srgb(r, g, b):
    """sRGB bytes to the linear values Blender sockets expect."""
    def channel(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (channel(r), channel(g), channel(b))


def prism(bm, section, z0, z1, bevel=0.0010, holes=(), segs=2):
    """Cross-section (x, y) extruded along the bore from z0 to z1."""
    hs.plate(bm, section, holes, abs(z1 - z0), bevel, segs, hs.plane_xy((z0 + z1) / 2))


def side(bm, outline, x, thickness, bevel=0.0009, holes=(), segs=2):
    """Side profile (u, v) with thickness along x."""
    hs.plate(bm, outline, holes, thickness, bevel, segs, zy(x))


def deck(bm, outline, y, thickness, bevel=0.0007, holes=(), segs=2):
    """Top-view outline (x, u) with thickness along y."""
    hs.plate(bm, outline, holes, thickness, bevel, segs, hs.plane_xz(y))


def octagon(hw, y0, y1, ch):
    return [(-hw + ch, y0), (hw - ch, y0), (hw, y0 + ch), (hw, y1 - ch), (hw - ch, y1), (-hw + ch, y1),
            (-hw, y1 - ch), (-hw, y0 + ch)]


def lathe_z(bm, x, y, profile, seg=28, closed=False, phase=0.0):
    """Revolve (u, r) points about the bore-parallel axis through (x, y)."""
    pts = [(-u, r) for u, r in profile]
    hs.lathe(bm, pts, origin=(x, y, 0), seg=seg, closed=closed, phase=phase)


def ring_z(bm, x, y, u0, u1, r_out, r_in, seg=28, bevel=0.0006, phase=0.0):
    """Hollow ring or sleeve between two bore stations, chamfered."""
    be = min(bevel, (r_out - r_in) * 0.4, abs(u1 - u0) * 0.3)
    prof = [(u0, r_in + be), (u0, r_out - be), (u0 + be, r_out), (u1 - be, r_out), (u1, r_out - be),
            (u1, r_in + be), (u1 - be, r_in), (u0 + be, r_in)]
    lathe_z(bm, x, y, prof, seg=seg, closed=True, phase=phase)


def knurl_ring(bm, x, y, u0, u1, r, teeth=30, depth=0.0009, r_in=None):
    """Straight-knurled band: alternating radius around the axis."""
    pts = []
    for k in range(teeth * 2):
        a = TAU * k / (teeth * 2)
        rr = r if k % 2 == 0 else r - depth
        pts.append((x + rr * math.cos(a), y + rr * math.sin(a)))
    holes = []
    if r_in:
        holes.append([(x + r_in * math.cos(TAU * k / 24), y + r_in * math.sin(TAU * k / 24)) for k in range(24)])
    hs.plate(bm, pts, holes, abs(u1 - u0), 0.0004, 1, hs.plane_xy(-(u0 + u1) / 2))


def screw(bm, x, y, z, normal, r=0.0030, proud=0.0011, seg=8):
    """Socket-head fastener seated on a surface at (x, y, z) facing `normal`."""
    n = Vector(normal).normalized()
    ref = Vector((0, 1, 0)) if abs(n.y) < 0.9 else Vector((0, 0, 1))
    vx = ref.cross(n).normalized()
    vy = n.cross(vx)
    m = Matrix.Identity(4)
    for i in range(3):
        m[i][0], m[i][1], m[i][2], m[i][3] = vx[i], vy[i], n[i], (x, y, z)[i]
    prof = [(proud - 0.0009, 0), (proud - 0.0009, r * 0.50), (proud, r * 0.60), (proud, r - 0.0004),
            (proud - 0.0004, r), (-0.0004, r), (-0.0004, 0)]
    hs.lathe(bm, prof, seg=seg, matrix=m)


def side_screws(bm, spots, half_width, sides=(-1, 1), r=0.0030):
    """Fasteners at (u, v) on both walls of a body of the given half width."""
    for s in sides:
        for u, v in spots:
            screw(bm, s * half_width, v, -u, (s, 0, 0), r)


def rail(st, part, name, u0, u1, y_top, width=0.021, pitch=0.0100, mat='nitride', texel=0.8):
    """Picatinny rail whose lugs end at y_top (base 4.4 mm below)."""
    bm = new()
    hs.box(bm, (width * 0.74, 0.0046, u1 - u0), (0, y_top - 0.0068, -(u0 + u1) / 2), 0.0006, 1)
    st.add(bm, f'{name} base', part, mat, texel=texel * 0.7)
    bm = new()
    hw = width / 2
    u = u0 + 0.0006
    while u + 0.0054 <= u1:
        prof = [(-hw, -0.0046), (hw, -0.0046), (hw, -0.0022), (hw * 0.80, 0.0), (-hw * 0.80, 0.0), (-hw, -0.0022)]
        hs.plate(bm, [(px, y_top + py) for px, py in prof], [], 0.0054, 0.0004, 1, hs.plane_xy(-(u + 0.0027)))
        u += pitch
    st.add(bm, f'{name} lugs', part, mat, texel=texel)


def loft_grip(bm, stations, e=2.7, n=24):
    """Pistol grip from (v, centre u, half depth, half width, front groove) stations."""
    sections = []
    for v, cu, hd, hw, groove in stations:
        ring = []
        for px, pu in hs.superellipse(hw, hd, n, e):
            du = pu
            if pu > hd * 0.55:
                du -= groove * (pu - hd * 0.55) / (hd * 0.45)
            if pu < 0:
                px *= 1.0 - 0.10 * (-pu / hd)
            ring.append((px, v, -(cu + du)))
        sections.append(ring)
    hs.loft(bm, sections)


def cable(bm, points, radius, seg=8, ribs=0.0):
    """Smooth hose along a Catmull-Rom path; `ribs` modulates the radius into a braid."""
    pts = [Vector(p) for p in points]
    path = []
    steps = 9
    for i in range(len(pts) - 1):
        p0, p1 = pts[max(i - 1, 0)], pts[i]
        p2, p3 = pts[i + 1], pts[min(i + 2, len(pts) - 1)]
        for k in range(steps):
            t = k / steps
            t2, t3 = t * t, t * t * t
            path.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                               + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    path.append(pts[-1])
    radii = [radius * (1.0 - ribs * (i % 2)) for i in range(len(path))]
    hs.sweep(bm, path, radii, seg)


def bar(bm, a, b, w, h, bevel=0.0012):
    """Rectangular strut from a to b (in the y/z plane), `w` wide in x."""
    a, b = Vector(a), Vector(b)
    d = b - a
    length = d.length
    angle = math.degrees(math.atan2(d.y, -d.z))     # pitch up toward the muzzle
    mid = (a + b) / 2
    hs.box(bm, (w, h, length), tuple(mid), bevel, 2, hs.rot('X', angle, tuple(mid)))


# ---------------------------------------------------------------- surfaces
ALU = {'color': (0.62, 0.63, 0.64), 'metal': 0.75, 'rough': 0.34}
BARE = {'color': (0.42, 0.42, 0.43), 'metal': 0.80, 'rough': 0.32}


def surfaces():
    """Layered source materials shared by the three studies.

    Albedo and metalness are tuned against the game's daylight (see
    tools/render-gun-views.mjs): coatings stay mostly dielectric.
    """
    return {
        'olive': dict(base=srgb(98, 106, 70), metal=0.12, rough=0.56, detail='speckle', grime=0.70, bump=1.0,
                      wear=dict(color=srgb(150, 146, 128), metal=0.55, rough=0.40, edge=1.0, scratch=0.30),
                      mottle=0.11),
        'tan': dict(base=srgb(172, 150, 112), metal=0.05, rough=0.62, detail='speckle', grime=0.75, bump=1.0,
                    wear=dict(color=srgb(98, 88, 70), metal=0.15, rough=0.55, edge=0.8, scratch=0.22), mottle=0.10),
        'parkerized': dict(base=srgb(86, 90, 97), metal=0.30, rough=0.48, detail='speckle', grime=0.60, bump=1.0,
                           wear=dict(ALU, edge=0.85, scratch=0.34), mottle=0.07),
        'graphite': dict(base=srgb(96, 101, 110), metal=0.30, rough=0.42, detail='grain', grime=0.65, bump=1.0,
                         wear=dict(ALU, edge=0.95, scratch=0.36), mottle=0.07),
        'nitride': dict(base=srgb(56, 59, 65), metal=0.42, rough=0.38, detail='grain', grime=0.45, bump=1.0,
                        wear=dict(BARE, edge=0.70, scratch=0.16), mottle=0.04),
        'blued': dict(base=srgb(70, 78, 94), metal=0.62, rough=0.28, detail='brushed', grime=0.45, bump=1.0,
                      wear=dict(BARE, edge=0.6, scratch=0.14), mottle=0.08, brush_axis=(1.0, 0.03, 1.0)),
        'steel': dict(base=(0.52, 0.53, 0.55), metal=0.75, rough=0.30, detail='brushed', grime=0.70, bump=1.0,
                      mottle=0.08, rough_var=0.12),
        'polymer': dict(base=srgb(50, 52, 56), metal=0.0, rough=0.60, detail='grain', grime=0.45, bump=1.0,
                        wear=dict(color=srgb(84, 86, 90), metal=0.0, rough=0.72, edge=0.6, scratch=0.22),
                        mottle=0.06),
        'stipple': dict(base=srgb(44, 45, 49), metal=0.0, rough=0.70, detail='stipple', grime=0.35, bump=1.0,
                        wear=dict(color=srgb(76, 76, 80), metal=0.0, rough=0.52, edge=0.35, scratch=0.10),
                        mottle=0.05),
        'rubber': dict(base=srgb(36, 36, 38), metal=0.0, rough=0.84, detail='grain', grime=0.5, bump=2.0,
                       mottle=0.08, rough_var=0.06),
        'knurl': dict(base=srgb(52, 54, 60), metal=0.45, rough=0.40, detail='knurl', grime=0.6, bump=1.0,
                      wear=dict(BARE, edge=0.7, scratch=0.12), mottle=0.04),
        'brass': dict(base=(0.78, 0.54, 0.19), metal=0.75, rough=0.32, detail='brushed', grime=0.55, bump=1.0,
                      mottle=0.10),
        'copper': dict(base=(0.72, 0.33, 0.17), metal=0.75, rough=0.34, detail='brushed', grime=0.65, bump=1.0,
                       mottle=0.14),
        'amber': dict(base=srgb(226, 150, 30), metal=0.15, rough=0.46, detail='grain', grime=0.5, bump=1.0,
                      wear=dict(color=srgb(172, 150, 112), metal=0.5, rough=0.5, edge=0.6, scratch=0.16),
                      mottle=0.05),
        'hazard': dict(base=srgb(214, 168, 38), metal=0.05, rough=0.52, detail='grain', grime=0.65, bump=1.0,
                       wear=dict(color=srgb(70, 66, 52), metal=0.2, rough=0.55, edge=0.7, scratch=0.25),
                       mottle=0.07),
        'oxblood': dict(base=srgb(128, 34, 30), metal=0.35, rough=0.40, detail='speckle', grime=0.6, bump=1.0,
                        wear=dict(ALU, edge=0.9, scratch=0.28), mottle=0.08),
        'ceramic': dict(base=srgb(190, 182, 164), metal=0.0, rough=0.30, detail='speckle', grime=0.80, bump=0.6,
                        mottle=0.09),
        'braid': dict(base=srgb(48, 46, 48), metal=0.35, rough=0.50, detail='knurl', grime=0.55, bump=1.0,
                      mottle=0.06),
        'void': dict(base=(0.004, 0.004, 0.004), metal=0.0, rough=0.95, grime=0.0, mottle=0.0),
    }


# Surfaces that keep simple runtime materials instead of a place in the atlas.
RUNTIME = {
    'lens': dict(color=(0.10, 0.16, 0.24), alpha=0.30, rough=0.04, metal=0.0, glass=True),
    'lens-amber': dict(color=(0.30, 0.16, 0.03), alpha=0.38, rough=0.04, metal=0.0, glass=True),
    'glow-amber': dict(color=(1.0, 0.43, 0.03), emissive=(1.0, 0.43, 0.03), strength=1.6, rough=0.4),
    'glow-cyan': dict(color=(0.07, 0.80, 1.0), emissive=(0.07, 0.80, 1.0), strength=1.8, rough=0.35),
}
