"""The field uniform sleeve in the first-person arm frames.

A slim tailored sleeve rather than the third-person jacket scaled down: a stitched wrist
cuff with a hook-and-loop adjuster, fabric that bunches only where a bent arm creases it
(above the cuff and inside the elbow), an elbow reinforcement patch and a quiet upper arm.
Cross sections are ellipses (wider than deep at the wrist); angle 90 degrees is +Y, the
back of the forearm / outer side of the upper arm.
"""
from math import atan2, cos, exp, pi, radians, sin, tau

from rivet.model import unit

CUFF_END = .030     # forearm z where the cuff band ends

# z, half width, half depth
FOREARM = [
    (-.006, .0344, .0244), (-.004, .0368, .0270), (.000, .0374, .0280), (.028, .0374, .0280),
    (.034, .0336, .0254), (.048, .0346, .0272), (.075, .0364, .0304), (.120, .0392, .0348),
    (.175, .0416, .0388), (.235, .0428, .0412), (.285, .0420, .0412), (.318, .0388, .0388),
    (.332, .0316, .0316), (.338, .0180, .0180),
]
UPPER = [
    (-.030, .0190, .0190), (-.022, .0334, .0334), (-.008, .0398, .0400), (.025, .0428, .0434),
    (.090, .0440, .0450), (.170, .0462, .0476), (.250, .0488, .0508), (.310, .0494, .0514),
    (.345, .0440, .0454), (.358, .0296, .0306), (.362, .0134, .0144),
]
# fold z, angle (deg), angular spread (rad), tilt along z per radian, depth, width
FOREARM_FOLDS = [
    # Slack bunched above the cuff: three near-rings that read in the silhouette.
    (.042, 100, 2.3, .004, .0050, .0044), (.056, 40, 2.1, -.007, .0048, .0048),
    (.072, 130, 2.0, .010, .0044, .0054),
    (.038, -150, 1.2, .007, .0026, .0036), (.051, -30, 1.3, -.006, .0030, .0042),
    (.063, -90, 1.1, -.008, .0036, .0046),
    # Long diagonal pulls from the wrist to the inside of the elbow.
    (.098, 60, 1.4, .030, .0042, .0070), (.128, 150, 1.2, -.032, .0036, .0072),
    (.152, 20, 1.2, .034, .0040, .0080), (.184, 110, 1.3, .030, .0032, .0078),
    (.205, -140, 1.0, -.022, .0030, .0080),
    (.247, -80, 1.2, .010, .0042, .0070), (.265, -120, .9, -.012, .0036, .0062),
    (.283, -50, 1.0, .006, .0044, .0066), (.302, -100, 1.1, -.004, .0036, .0060),
]
UPPER_FOLDS = [
    (.016, -90, 1.1, .008, .0036, .0070), (.034, -50, .9, -.012, .0030, .0070),
    (.060, -130, .9, .016, .0022, .0090), (.150, 60, 1.0, .030, .0016, .0110),
    (.250, -90, 1.2, -.020, .0022, .0100),
]


def profile_at(profile, z):
    for low, high in zip(profile, profile[1:]):
        if z <= high[0]:
            t = min(1.0, max(0.0, (z-low[0])/(high[0]-low[0])))
            return low[1] + (high[1]-low[1])*t, low[2] + (high[2]-low[2])*t
    return profile[-1][1], profile[-1][2]


def wrap(angle):
    return (angle + pi) % tau - pi


def fold_height(folds, z, a):
    total = 0.0
    for z0, deg, spread, tilt, depth, width in folds:
        delta = wrap(a - radians(deg))
        weight = exp(-(delta/spread)**2)
        if weight < 1e-3:
            continue
        along = z - z0 - tilt*sin(delta)*2.0
        total += depth*weight*(exp(-(along/width)**2) - .55*exp(-((along - 1.35*width)/width)**2))
    # Slack cloth is never a clean tube.
    total += .00055*sin(z*143 + 3.0*sin(a*2 + z*31))*sin(a*3 + z*57)
    total += .00030*sin(z*331 + a*5.0 + 2.0*sin(a*2.0))
    return total


def elbow_patch(z, a):
    """Signed 0..1 mask of the sewn elbow reinforcement on the back of the forearm."""
    u = (z - .245)/.062
    v = wrap(a - radians(95))/1.05
    d = (u**4 + v**4)**.25
    return min(1.0, max(0.0, (1.0 - d)/.07))


def sleeve_mesh(profile, folds, z0, z1, rows, sides, patch=False):
    zs = []
    anchors = [z for z, *_ in profile if z0 <= z <= z1]
    for low, high in zip(anchors, anchors[1:]):
        steps = max(1, round((high-low)/((z1-z0)/rows)))
        zs.extend(low + (high-low)*i/steps for i in range(steps))
    zs.append(anchors[-1])
    verts = []
    for z in zs:
        rx, ry = profile_at(profile, z)
        free = 1.0
        if folds is FOREARM_FOLDS:
            # The cuff band is pulled tight; folds only start above it.
            free = min(1.0, max(0.0, (z - CUFF_END)/.012))
        edge = min(1.0, max(0.0, min(z - z0, z1 - z)/.012))
        for i in range(sides):
            a = i*tau/sides
            lift = fold_height(folds, z, a)*free*edge
            if patch:
                lift += .0011*elbow_patch(z, a)
            verts.append(((rx+lift)*cos(a), (ry+lift)*sin(a), z))
    faces = []
    for j in range(len(zs)-1):
        for i in range(sides):
            a, b = j*sides+i, j*sides+(i+1) % sides
            faces.append((a, b, b+sides, a+sides))
    faces.append(tuple(reversed(range(sides))))
    faces.append(tuple(range(len(verts)-sides, len(verts))))
    return verts, faces


def cuff_tab():
    """The hook-and-loop adjuster pulled across the back of the cuff."""
    columns, lines = 22, 8
    rows = []
    for j in range(lines):
        v = j/(lines-1)
        z = .0065 + (.0225 - .0065)*v
        rx, ry = profile_at(FOREARM, z)
        row = []
        for i in range(columns):
            u = i/(columns-1)
            a = radians(48) + radians(88)*u
            t = min(1.0, min(u, 1-u)/.08)*min(1.0, min(v, 1-v)/.16)
            lift = -.0004 + .0019*t
            row.append(((rx+lift)*cos(a), (ry+lift)*sin(a), z))
        rows.append(row)
    verts = [p for row in rows for p in row]
    faces = []
    for y in range(lines-1):
        for x in range(columns-1):
            i = y*columns+x
            faces.append((i, i+columns, i+columns+1, i+1))
    # Face away from the arm.
    fixed = []
    for face in faces:
        a, b, c = (verts[k] for k in face[:3])
        u = tuple(b[k]-a[k] for k in range(3))
        w = tuple(c[k]-a[k] for k in range(3))
        n = (u[1]*w[2]-u[2]*w[1], u[2]*w[0]-u[0]*w[2], u[0]*w[1]-u[1]*w[0])
        fixed.append(face if n[0]*a[0] + n[1]*a[1] >= 0 else tuple(reversed(face)))
    return verts, fixed


def shoulder_cap():
    sections = [(-.074, .020, .019), (-.064, .040, .037), (-.042, .052, .048), (-.016, .058, .056),
                (.006, .057, .057), (.024, .052, .049), (.040, .040, .038), (.052, .024, .023),
                (.058, .008, .009)]
    count = 28
    verts, faces = [], []
    for z, rx, ry in sections:
        for i in range(count):
            a = i*tau/count
            verts.append((rx*cos(a), ry*sin(a), z))
    for j in range(len(sections)-1):
        for i in range(count):
            a, b = j*count+i, j*count+(i+1) % count
            faces.append((a, b, b+count, a+count))
    faces.extend([tuple(reversed(range(count))), tuple(range(len(verts)-count, len(verts)))])
    return verts, faces


def build_sleeves(model):
    model.mesh('forearm', 'Forearm sleeve', 'suit fabric',
               *sleeve_mesh(FOREARM, FOREARM_FOLDS, -.006, .338, 92, 56, patch=True))
    model.mesh('forearm', 'Forearm cuff adjuster', 'suit fabric', *cuff_tab())
    model.mesh('upperarm', 'Upper arm sleeve', 'suit fabric',
               *sleeve_mesh(UPPER, UPPER_FOLDS, -.030, .362, 44, 40))
    model.mesh('shoulder', 'Shoulder jacket lining', 'suit fabric', *shoulder_cap())
