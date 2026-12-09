"""Tactical field gloves in the viewmodel's palm frame: dorsal +Y, fingertips -Z, thumb -X.

Each pose is built the way a moulded glove reads: palm, thenar and hypothenar pads, the
thumb web, knuckles and tapered finger stalls are separate closed volumes that the build
script fuses into one skin (voxel union), so no daylight opens between neighbouring
parts. The hard details (knuckle guard, finger armour, cuff, strap) are then laid onto
that skin by sampling it with rays.

Poses:
  grip     full fist (vertical foregrips, tube handles, pickaxe, grenades, medkit)
  trigger  firing hand: index hooked into the trigger guard, thumb high on the back strap
  support  relaxed open hand (ledges, tablet, open palm)
  cradle   support hand under a fore-end: fingers wrap up the far side, thumb runs
           forward along the near side
"""
from math import cos, exp, pi, radians, sin, sqrt, tau

from rivet.model import cross, dot, unit

KNUCKLE_Y = 0.003

# name, knuckle x, knuckle z, phalanx lengths, radii at the three joints
FINGERS = [
    ('index', -.0310, -.0440, (.036, .023, .021), (.0112, .0098, .0086)),
    ('middle', -.0102, -.0480, (.040, .026, .022), (.0114, .0100, .0087)),
    ('ring', .0103, -.0455, (.037, .025, .021), (.0109, .0096, .0084)),
    ('pinky', .0300, -.0395, (.029, .019, .019), (.0099, .0087, .0076)),
]

# Thumb metacarpal root, buried in the palm.
THUMB_BASE = (-.026, -.008, .024)
THUMB_LENGTHS = (.032, .031, .025)
THUMB_RADII = (.0150, .0126, .0111, .0094)

# flexion per joint (degrees), splay per finger (degrees, negative toward the thumb),
# thumb segment directions
POSES = {
    'grip': (
        [(68, 82, 46), (74, 88, 48), (77, 90, 48), (80, 88, 46)],
        [-1.0, 0.0, 1.0, 2.5],
        [(-.56, -.46, -.69), (.02, -.58, -.81), (.66, -.36, -.66)],
    ),
    # The index hooks back into the trigger guard: a straighter one pokes out of the gun's far
    # side as a loose finger, because the receiver hides its root from the eye.
    'trigger': (
        [(26, 80, 56), (72, 88, 48), (76, 90, 48), (79, 88, 46)],
        [-2.0, 0.0, 1.0, 2.5],
        [(-.58, -.30, -.76), (-.05, -.40, -.91), (.40, -.22, -.89)],
    ),
    'support': (
        [(16, 26, 14), (20, 30, 16), (22, 32, 16), (26, 36, 18)],
        [-5.0, -1.5, 2.0, 6.0],
        [(-.74, -.10, -.66), (-.52, -.06, -.85), (-.34, -.06, -.94)],
    ),
    'cradle': (
        [(34, 58, 36), (40, 62, 38), (44, 64, 38), (48, 64, 36)],
        [-2.5, -0.5, 1.5, 4.0],
        [(-.82, -.32, -.47), (-.68, -.24, -.69), (-.60, -.12, -.79)],
    ),
}

# z, half width, dorsal radius, palm radius, offset toward the thumb.
PALM = [
    (-.047, .0330, .0090, .0085, -.0006), (-.042, .0405, .0128, .0125, -.0008),
    (-.033, .0420, .0150, .0158, -.0006), (-.020, .0418, .0158, .0172, -.0010),
    (-.004, .0405, .0156, .0182, -.0016), (.010, .0385, .0158, .0188, -.0018),
    (.022, .0350, .0166, .0182, -.0008), (.034, .0328, .0174, .0170, 0),
    (.048, .0322, .0182, .0172, 0), (.060, .0326, .0188, .0178, 0),
    (.064, .0300, .0172, .0162, 0),
]

CUFF_Z0, CUFF_Z1 = .0465, .0760


def add(a, b):
    return (a[0]+b[0], a[1]+b[1], a[2]+b[2])


def sub(a, b):
    return (a[0]-b[0], a[1]-b[1], a[2]-b[2])


def mul(a, s):
    return (a[0]*s, a[1]*s, a[2]*s)


def along(p, d, t):
    return (p[0]+d[0]*t, p[1]+d[1]*t, p[2]+d[2]*t)


def length(a):
    return sqrt(dot(a, a))


def lerp(a, b, t):
    return a + (b-a)*t


# --- skeleton ------------------------------------------------------------------

def finger_chain(index, pose):
    """Joint points of one finger (knuckle, PIP, DIP, tip) and its lateral axis."""
    name, x, z, lengths, radii = FINGERS[index]
    bends, yaws, _ = POSES[pose]
    yaw = radians(yaws[index])
    points = [(x, KNUCKLE_Y, z)]
    flex = 0.0
    for bend, span in zip(bends[index], lengths):
        flex += radians(bend)
        d = (sin(yaw)*cos(flex), -sin(flex), -cos(yaw)*cos(flex))
        points.append(along(points[-1], d, span))
    lateral = (cos(yaw), 0.0, sin(yaw))
    return {'name': name, 'points': points, 'radii': (radii[0], radii[1], radii[2], radii[2]*.83),
            'lateral': lateral}


def thumb_chain(pose):
    dirs = [unit(d) for d in POSES[pose][2]]
    points = [THUMB_BASE]
    for d, span in zip(dirs, THUMB_LENGTHS):
        points.append(along(points[-1], d, span))
    # The nail faces up and away from the palm; the lateral axis closes the frame.
    nail = unit((-.55, .80, .22))
    lateral = unit(cross(nail, dirs[1]))
    if lateral[0] < 0:
        lateral = mul(lateral, -1)
    return {'name': 'thumb', 'points': points, 'radii': THUMB_RADII, 'lateral': lateral}


def skeleton(pose):
    return [finger_chain(i, pose) for i in range(4)] + [thumb_chain(pose)]


def frame_at(tangent, lateral):
    """Orthonormal (lateral, dorsal) for a station whose tube runs along `tangent`."""
    side = unit(sub(lateral, mul(tangent, dot(lateral, tangent))))
    return side, unit(cross(side, tangent))


def path_samples(chain, step=.0016, smooth=.0048):
    """Resample a joint polyline, round its corners; returns (point, tangent, radius, s) and knots."""
    points = chain['points']
    radii = chain['radii']
    knots, total = [0.0], 0.0
    for a, b in zip(points, points[1:]):
        total += length(sub(b, a))
        knots.append(total)

    def segment(s):
        for k in range(len(points)-1):
            if s <= knots[k+1] or k == len(points)-2:
                return k, (s-knots[k]) / max(1e-9, knots[k+1]-knots[k])

    def at(s):
        s = min(max(s, 0.0), total)
        k, t = segment(s)
        return tuple(lerp(points[k][i], points[k+1][i], t) for i in range(3))

    weights = [1, 2, 3, 4, 5, 4, 3, 2, 1]

    def smoothed(s):
        window = [at(s + smooth*(j/4.0)) for j in range(-4, 5)]
        return tuple(sum(w*p[i] for w, p in zip(weights, window))/25.0 for i in range(3))

    count = int(total/step) + 1
    stations = [(smoothed(total*j/count) if 0 < j < count else at(total*j/count), total*j/count)
                for j in range(count+1)]
    out = []
    for j, (p, s) in enumerate(stations):
        tangent = unit(sub(stations[min(count, j+1)][0], stations[max(0, j-1)][0]))
        k, t = segment(s)
        # A stall tapers smoothly: bulging joints with necked links read as sausages.
        r = lerp(radii[k], radii[k+1], t)
        out.append((p, tangent, r, s))
    return out, knots


# --- closed volumes for the union ----------------------------------------------

def tube_volume(samples, lateral, sides=28, depth=.93, pad=.97, joints=()):
    """A closed tube with rounded ends along `samples` of (point, tangent, radius, s).

    `joints` are arc lengths where a finger bends: a low knuckle on the back and a narrow
    crease on the palm side, which is what makes a stall read as a jointed finger.
    """
    rings = []
    first, last = samples[0], samples[-1]
    for k in range(4, 0, -1):
        a = k/5 * pi/2
        p, t, r, _ = first
        rings.append((along(p, t, -r*.8*sin(a)), t, r*cos(a)))
    rings += [(p, t, r) for p, t, r, _ in samples]
    arcs = [first[3]]*4 + [item[3] for item in samples] + [last[3]]*5
    for k in range(1, 6):
        a = k/5.4 * pi/2
        p, t, r, _ = last
        rings.append((along(p, t, r*.95*sin(a)), t, r*cos(a)))
    verts = []
    for (p, t, r), at in zip(rings, arcs):
        side, dorsal = frame_at(t, lateral)
        knuckle = 1 + sum(.065*exp(-((at-j)/.0046)**2) for j in joints)
        crease = 1 - sum(.13*exp(-((at-j)/.0021)**2) for j in joints)
        for i in range(sides):
            a = i*tau/sides
            u = cos(a)*r
            v = sin(a)*r*(depth*knuckle if sin(a) >= 0 else depth*pad*crease)
            verts.append(tuple(p[k] + side[k]*u + dorsal[k]*v for k in range(3)))
    faces = []
    for j in range(len(rings)-1):
        for i in range(sides):
            a, b = j*sides+i, j*sides+(i+1) % sides
            faces.append((a, a+sides, b+sides, b))
    faces.append(tuple(range(sides)))
    faces.append(tuple(reversed(range(len(verts)-sides, len(verts)))))
    return verts, faces


def capsule(points, radii, lateral=(1, 0, 0), depth=1.0, sides=24):
    samples, _ = path_samples({'points': points, 'radii': radii, 'lateral': lateral},
                              step=.003, smooth=.003)
    return tube_volume(samples, lateral, sides, depth, 1.0)


def ellipsoid_volume(center, radii, segments=24, rings=14):
    cx, cy, cz = center
    verts = [(cx, cy-radii[1], cz)]
    for j in range(1, rings):
        phi = -pi/2 + j*pi/rings
        for i in range(segments):
            a = i*tau/segments
            verts.append((cx+radii[0]*cos(phi)*sin(a), cy+radii[1]*sin(phi), cz-radii[2]*cos(phi)*cos(a)))
    top = len(verts)
    verts.append((cx, cy+radii[1], cz))
    faces = []
    for i in range(segments):
        a, b = 1+i, 1+(i+1) % segments
        faces.append((0, a, b))
        for j in range(rings-2):
            faces.append((a, a+segments, b+segments, b))
            a, b = a+segments, b+segments
        faces.append((a, top, b))
    return verts, faces


def superellipse_loft(sections, sides=48, power=2.6):
    """Closed loft along Z of (z, half width, top, bottom, x shift) sections."""
    verts = []
    for z, width, top, bottom, shift in sections:
        for i in range(sides):
            a = i*tau/sides
            c, s = cos(a), sin(a)
            x = shift + width*(1 if c >= 0 else -1)*abs(c)**(2/power)
            y = (top if s >= 0 else -bottom)*abs(s)**(2/power)
            verts.append((x, y, z))
    faces = []
    for j in range(len(sections)-1):
        for i in range(sides):
            a, b = j*sides+i, j*sides+(i+1) % sides
            faces.append((a, b, b+sides, a+sides))
    faces.append(tuple(reversed(range(sides))))
    faces.append(tuple(range(len(verts)-sides, len(verts))))
    return verts, faces


def glove_volumes(pose):
    """Closed shells the build fuses into the glove skin."""
    chains = skeleton(pose)
    volumes = [superellipse_loft(PALM)]
    for chain in chains[:4]:
        points = chain['points']
        # Root each stall well inside the palm so the knuckle flows into it, and pull the
        # tip back by the rounded cap so the finger keeps its true length.
        start = add(points[0], (0, -.001, .016))
        tip = points[-1]
        short = along(tip, unit(sub(tip, points[-2])), -chain['radii'][3]*.55)
        rooted = dict(chain, points=[start] + points[:-1] + [short],
                      radii=(chain['radii'][0]*.96,) + chain['radii'])
        samples, knots = path_samples(rooted)
        volumes.append(tube_volume(samples, chain['lateral'], depth=.87, joints=knots[2:-1]))
        volumes.append(ellipsoid_volume(add(points[0], (0, .0042, .0035)), (.0086, .0086, .0115)))
    thumb = chains[4]
    points = thumb['points']
    short = along(points[-1], unit(sub(points[-1], points[-2])), -THUMB_RADII[3]*.55)
    samples, knots = path_samples(dict(thumb, points=points[:-1] + [short]))
    volumes.append(tube_volume(samples, thumb['lateral'], depth=.86, joints=knots[2:-1]))
    joint1, joint2 = points[1], points[2]
    # Thenar eminence, hypothenar edge, the web between thumb and index.
    volumes.append(capsule([(-.014, -.012, .036), (-.027, -.0115, .013), joint1], (.0120, .0158, .0124)))
    volumes.append(capsule([(.019, -.009, .036), (.029, -.0075, .004), (.030, -.004, -.028)],
                           (.0128, .0118, .0090)))
    web_end = (FINGERS[0][1]+.002, -.001, FINGERS[0][2]+.020)
    middle = tuple(lerp(joint1[i], joint2[i], .45) for i in range(3))
    volumes.append(capsule([middle, tuple((middle[i]+web_end[i])/2 for i in range(3)), web_end],
                           (.0086, .0080, .0086), depth=.62))
    volumes.append(capsule([joint1, (-.024, -.004, -.014), (-.014, -.004, -.026)],
                           (.0100, .0100, .0092), depth=.7))
    return volumes


# --- details laid onto the fused skin --------------------------------------------

def smooth_window(t, edge):
    """1 inside [edge, 1-edge], easing to 0 at both ends of a unit interval."""
    t = min(max(min(t, 1-t)/edge, 0.0), 1.0)
    return t*t*(3-2*t)


def grid_surface(rows):
    h, w = len(rows), len(rows[0])
    verts = [p for row in rows for p in row]
    faces = []
    for y in range(h-1):
        for x in range(w-1):
            i = y*w+x
            faces.append((i, i+1, i+w+1, i+w))
    return verts, faces


def orient(verts, faces, outward):
    """Wind every face so its normal follows `outward(centroid)`."""
    out = []
    for face in faces:
        a, b, c = (verts[i] for i in face[:3])
        normal = cross(sub(b, a), sub(c, a))
        centroid = tuple(sum(verts[i][k] for i in face)/len(face) for k in range(3))
        out.append(face if dot(normal, outward(centroid)) >= 0 else tuple(reversed(face)))
    return out


def knuckle_z(x):
    xs = [f[1] for f in FINGERS]
    zs = [f[2] for f in FINGERS]
    if x <= xs[0]:
        return zs[0]
    for k in range(3):
        if x <= xs[k+1]:
            return lerp(zs[k], zs[k+1], (x-xs[k])/(xs[k+1]-xs[k]))
    return zs[3]


def knuckle_guard(cast):
    """Moulded guard with soft domes over the knuckles, bedded into the skin."""
    columns, lines = 48, 14
    x0, x1 = -.0405, .0385
    xs = [f[1] for f in FINGERS]
    rows = []
    for j in range(lines):
        v = j/(lines-1)
        row = []
        for i in range(columns):
            u = i/(columns-1)
            x = lerp(x0, x1, u)
            base = knuckle_z(x)
            # Scalloped outline: the guard reaches a little further over each knuckle.
            dome = max(exp(-((x-fx)/.0090)**2) for fx in xs)
            z = lerp(base - .0036 - .0012*dome, base + .0132 - .0006*(1-dome), v)
            hit = cast((x, .08, z), (0, -1, 0))
            y = hit[0][1] if hit else .008
            relief = .0011 + .0015*dome*exp(-((z-base-.0035)/.0074)**2)
            window = smooth_window(u, .10)*smooth_window(v, .18)
            row.append((x, y - .0009 + (relief+.0009)*window, z))
        rows.append(row)
    verts, faces = grid_surface(rows)
    return verts, orient(verts, faces, lambda c: (0, 1, 0))


def finger_pads(chain, cast, spans):
    """Moulded armour segments on the back of one finger."""
    pads = []
    samples, knots = path_samples(chain)
    for label, (segment, t0, t1, half_angle, height) in spans.items():
        s0 = lerp(knots[segment], knots[segment+1], t0)
        s1 = lerp(knots[segment], knots[segment+1], t1)
        columns, lines = 9, 9
        rows = []
        for j in range(lines):
            s = lerp(s0, s1, j/(lines-1))
            nearest = min(samples, key=lambda item: abs(item[3]-s))
            p, tangent, r, at = nearest
            p = along(p, tangent, s - at)
            side, dorsal = frame_at(tangent, chain['lateral'])
            row = []
            for i in range(columns):
                u = i/(columns-1)
                angle = lerp(-half_angle, half_angle, u)
                outward = tuple(side[k]*sin(angle) + dorsal[k]*cos(angle) for k in range(3))
                hit = cast(along(p, outward, .030), mul(outward, -1))
                surface = hit[0] if hit and length(sub(hit[0], p)) < r*1.7 else along(p, outward, r*.93)
                window = smooth_window(u, .24)*smooth_window(j/(lines-1), .24)
                row.append(along(surface, outward, -.0007 + (height+.0007)*window))
            rows.append(row)
        verts, faces = grid_surface(rows)
        line = [item[0] for item in samples]

        def outward_of(c, line=line):
            return sub(c, min(line, key=lambda q: length(sub(c, q))))
        pads.append((label, verts, orient(verts, faces, outward_of)))
    return pads


def ring_loft(sections, sides=48):
    """Closed elliptical loft along Z of (z, rx, ry, cy)."""
    verts = []
    for z, rx, ry, cy in sections:
        for i in range(sides):
            a = i*tau/sides
            verts.append((rx*cos(a), cy+ry*sin(a), z))
    faces = []
    for j in range(len(sections)-1):
        for i in range(sides):
            a, b = j*sides+i, j*sides+(i+1) % sides
            faces.append((a, b, b+sides, a+sides))
    faces.append(tuple(reversed(range(sides))))
    faces.append(tuple(range(len(verts)-sides, len(verts))))
    return verts, faces


def build_gloves(model, fuse):
    """Add all four glove poses. `fuse(volumes, name)` returns (verts, faces, cast)."""
    for pose in POSES:
        title = pose.title()
        verts, faces, cast = fuse(glove_volumes(pose), title)
        model.mesh(pose, title+' palm shell', 'glove leather', verts, faces)
        chains = skeleton(pose)
        model.mesh(pose, title+' knuckle guard', 'ceramic armor', *knuckle_guard(cast))
        for chain in chains[:4]:
            # One thin panel per finger; a bead on every phalanx reads as knotted sausages.
            spans = {'proximal armour': (0, .30, .88, .98, .0009)}
            for label, pad_verts, pad_faces in finger_pads(chain, cast, spans):
                model.mesh(pose, f'{title} {chain["name"]} {label}', 'ceramic armor', pad_verts, pad_faces)
        for label, pad_verts, pad_faces in finger_pads(
                chains[4], cast, {'thumb armour': (1, .40, .92, .80, .0008)}):
            model.mesh(pose, f'{title} {label}', 'ceramic armor', pad_verts, pad_faces)

        # Neoprene cuff: it closes the end of the skin and carries the strap.
        model.mesh(pose, title+' wrist cuff', 'glove liner', *ring_loft([
            (CUFF_Z0, .0312, .0180, 0), (CUFF_Z0+.0015, .0340, .0204, 0), (.056, .0348, .0212, 0),
            (.070, .0352, .0218, 0), (CUFF_Z1-.0014, .0345, .0212, 0), (CUFF_Z1, .0316, .0188, 0)]))
        model.mesh(pose, title+' wrist strap', 'webbing', *ring_loft([
            (.0522, .0346, .0210, 0), (.0530, .0361, .0227, 0), (.0636, .0364, .0231, 0),
            (.0644, .0350, .0216, 0)]))
        # Hook-and-loop closure folded back over the strap, on the back of the wrist.
        columns, lines = 18, 9
        rows = []
        for j in range(lines):
            v = j/(lines-1)
            z = lerp(.0500, .0668, v)
            row = []
            for i in range(columns):
                u = i/(columns-1)
                a = lerp(radians(58), radians(140), u)
                lift = .0014*smooth_window(u, .10)*smooth_window(v, .14) - .0002
                row.append(((.0362+lift)*cos(a), (.0229+lift)*sin(a), z))
            rows.append(row)
        tab_verts, tab_faces = grid_surface(rows)
        model.mesh(pose, title+' strap closure', 'webbing', tab_verts,
                   orient(tab_verts, tab_faces, lambda c: (c[0], c[1], 0)))
        # Moulded pull tab at the free end of the closure.
        a = radians(58)
        model.box(pose, title+' strap pull tab', 'ceramic armor',
                  (.0372*cos(a), .0237*sin(a), .0584), (.0046, .0036, .0100), .0012)
