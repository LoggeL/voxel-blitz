"""Texel painting for the first-person gloves and sleeve.

Every covered atlas texel arrives with its glove-local (or joint-local) position and
normal, so seams, stitch rows, panel cuts, joint creases, weaves and wear are measured
in millimetres on the surface itself instead of being projected.

Glove slots are painted as a grey multiplier (the colour lives in the material factor,
which is what character skins replace); the sleeve is painted in its own colours.
Returns albedo (linear), roughness and height (metres) per texel.
"""
import numpy as np

import field_sleeves
from glove import FINGERS, frame_at, skeleton

TAU = 2*np.pi


def srgb_to_linear(hexcode):
    c = np.array([int(hexcode[i:i+2], 16)/255 for i in (0, 2, 4)])
    return np.where(c <= .04045, c/12.92, ((c+.055)/1.055)**2.4)


def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.uint32)*np.uint32(374761393) + iy.astype(np.uint32)*np.uint32(668265263)
         + iz.astype(np.uint32)*np.uint32(2147483647) + np.uint32(seed*1013904223 % (2**32)))
    h = (h ^ (h >> np.uint32(13)))*np.uint32(1274126177)
    h ^= h >> np.uint32(16)
    return (h & np.uint32(0xffffff)).astype(np.float32)/float(0xffffff)


def noise(p, scale, seed=0):
    """Value noise in [0, 1] with features of about `scale` metres."""
    q = p/scale
    i = np.floor(q).astype(np.int64)
    f = (q - i).astype(np.float32)
    f = f*f*(3-2*f)
    out = np.zeros(len(p), np.float32)
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = ((f[:, 0] if dx else 1-f[:, 0])*(f[:, 1] if dy else 1-f[:, 1])
                     * (f[:, 2] if dz else 1-f[:, 2]))
                out += w*_hash(i[:, 0]+dx, i[:, 1]+dy, i[:, 2]+dz, seed)
    return out


def smooth(a, b, x):
    t = np.clip((x-a)/(b-a), 0, 1)
    return t*t*(3-2*t)


def line(d, width):
    return np.exp(-(d/width)**2)


def dashes(s, period=.0026, duty=.35):
    return smooth(-duty-.25, -duty+.25, np.sin(TAU*s/period))


class Layer:
    def __init__(self, n, albedo, rough):
        self.albedo = np.full(n, albedo, np.float32)
        self.rough = np.full(n, rough, np.float32)
        self.height = np.zeros(n, np.float32)

    def mix(self, mask, albedo=None, rough=None):
        if albedo is not None:
            self.albedo = self.albedo*(1-mask) + albedo*mask
        if rough is not None:
            self.rough = self.rough*(1-mask) + rough*mask

    def groove(self, d, width=.00045, depth=.00035, shade=.30):
        g = line(d, width)
        self.height -= depth*g
        self.albedo *= 1 - shade*g

    def stitch(self, d, s, mask=1.0, width=.00034):
        g = line(d, width)*dashes(s)*mask
        self.height += .00024*g
        self.albedo = self.albedo*(1-g*.8) + .98*g*.8
        self.rough = self.rough*(1-g) + .62*g


def finger_field(p, chain):
    """Closest station of a finger chain per texel: excess over its radius, s, dorsal/side."""
    pts = np.array(chain['points'], np.float32)
    radii = np.array(chain['radii'], np.float32)
    n = len(p)
    best = np.full(n, 1e9, np.float32)
    out_s = np.zeros(n, np.float32)
    out_d = np.zeros(n, np.float32)
    out_l = np.zeros(n, np.float32)
    out_r = np.zeros(n, np.float32)
    start = 0.0
    for k in range(len(pts)-1):
        a, b = pts[k], pts[k+1]
        seg = b - a
        span = float(np.linalg.norm(seg))
        t_hat = seg/span
        t = np.clip((p - a) @ t_hat, 0, span)
        radial = p - (a + t[:, None]*t_hat)
        dist = np.linalg.norm(radial, axis=1)
        r = radii[k] + (radii[k+1]-radii[k])*(t/span)
        excess = dist - r
        side, dorsal = frame_at(tuple(float(v) for v in t_hat), chain['lateral'])
        unit_r = radial/np.maximum(dist, 1e-6)[:, None]
        pick = excess < best
        best = np.where(pick, excess, best)
        out_s = np.where(pick, start + t, out_s)
        out_d = np.where(pick, unit_r @ np.array(dorsal, np.float32), out_d)
        out_l = np.where(pick, unit_r @ np.array(side, np.float32), out_l)
        out_r = np.where(pick, r, out_r)
        start += span
    return best, out_s, out_d, out_l, out_r


def knit(layer, p, mask, albedo=.80):
    u = p[:, 0] + .45*p[:, 1]
    v = p[:, 2] + .30*p[:, 1]
    weave = np.sin(TAU*u/.00145)*np.sin(TAU*v/.0017)
    rib = np.sin(TAU*(u + v*.15)/.0036)
    tone = albedo*(1 + .09*weave + .05*rib)
    layer.mix(mask, tone, .90)
    layer.height += mask*(.000085*weave + .00005*rib)


def leather(layer, p, mask, albedo=.60, rough=.62):
    grain = np.abs(noise(p, .00125, 3)*2 - 1)
    pore = noise(p, .00062, 5)
    tone = albedo*(.90 + .20*grain)*(.96 + .08*noise(p, .006, 7))
    layer.mix(mask, tone, rough + .12*(1-grain))
    layer.height += mask*(.00013*np.sqrt(grain) + .00004*pore)


def paint_skin(pose, p, nrm):
    n = len(p)
    layer = Layer(n, .70, .8)
    chains = skeleton(pose)
    fields = [finger_field(p, c) for c in chains]
    excess = np.stack([f[0] for f in fields])
    s_all = np.stack([f[1] for f in fields])
    minimum_s = np.array([.012, .012, .012, .012, .030], np.float32)[:, None]
    usable = np.where(s_all > minimum_s, excess, 1e9)
    which = np.argmin(usable, axis=0)
    on_finger = usable[which, np.arange(n)] < .0032
    palm = ~on_finger

    # --- palm and back of the hand --------------------------------------------------
    back = palm & (nrm[:, 1] > .02)
    front = palm & ~back
    knit(layer, p, back.astype(np.float32))
    leather(layer, p, front.astype(np.float32))
    edge = np.abs(nrm[:, 1] - .02)*.0135
    m = palm.astype(np.float32)
    layer.groove(np.where(palm, edge, 1), .0005, .00034, .26)
    layer.stitch(np.where(palm, np.abs(edge-.0016), 1), p[:, 2] + p[:, 0], m)

    # Three tailored seams down the back of the hand.
    top = (back & (nrm[:, 1] > .45)).astype(np.float32)*smooth(-.040, -.030, p[:, 2])*(1-smooth(.022, .036, p[:, 2]))
    for x0, x1 in [(-.0205, -.0120), (.0001, .0000), (.0206, .0130)]:
        t = np.clip((p[:, 2] + .035)/.065, 0, 1)
        d = np.abs(p[:, 0] - (x0 + (x1-x0)*t))
        d = np.where(top > .01, d, 1)
        layer.groove(d, .00045, .0003, .22)
        layer.stitch(np.abs(d-.0014), p[:, 2], top)

    # Overlaid synthetic-leather reinforcements on the palm and thumb crotch.
    for cx, cz, rx, rz, angle, side in [(-.021, .004, .0150, .0300, -.42, -1), (.020, .027, .0135, .0200, .30, -1),
                                        (.000, -.0335, .0330, .0070, .02, -1), (-.030, -.004, .0120, .0200, -.75, 0)]:
        c, s = np.cos(angle), np.sin(angle)
        u = (p[:, 0]-cx)*c + (p[:, 2]-cz)*s
        v = -(p[:, 0]-cx)*s + (p[:, 2]-cz)*c
        r = ((np.abs(u)/rx)**2.6 + (np.abs(v)/rz)**2.6)**(1/2.6)
        dist = (r - 1)*min(rx, rz)
        facing = palm & ((nrm[:, 1] < -.25) if side < 0 else (np.abs(nrm[:, 1]) < .9))
        inside = (smooth(.0004, -.0004, dist)*facing).astype(np.float32)
        leather(layer, p, inside, .50, .55)
        layer.height += .0006*inside
        d = np.where(facing, np.abs(dist), 1)
        layer.groove(d, .00045, .00025, .30)
        layer.stitch(np.where(facing, np.abs(dist+.0015), 1), np.arctan2(v, u)*(rx+rz)*.5, facing.astype(np.float32))

    # --- fingers ----------------------------------------------------------------------
    for index, chain in enumerate(chains):
        mine = (on_finger & (which == index))
        if not mine.any():
            continue
        _, s, d, l, r = fields[index]
        total = 0.0
        knots = []
        for a, b in zip(chain['points'], chain['points'][1:]):
            total += float(np.linalg.norm(np.subtract(b, a)))
            knots.append(total)
        theta = np.arctan2(l, d)
        arc = r*np.abs(np.abs(theta) - np.pi/2*1.06)
        m = mine.astype(np.float32)
        tip = smooth(total-.0178, total-.0162, s)*m
        dorsal = smooth(-.06, .10, d)*m*(1-tip)
        under = m*(1-dorsal)
        knit(layer, p, dorsal)
        leather(layer, p, under, .58)
        leather(layer, p, tip, .47, .52)
        far = np.where(mine, arc, 1)
        layer.groove(far, .00046, .00038, .34)
        layer.stitch(np.where(mine, np.abs(arc-.0015), 1), s, m)
        ring = np.where(mine, np.abs(s - (total-.0170)), 1)
        layer.groove(ring, .00046, .0003, .28)
        layer.stitch(np.where(mine, np.abs(s - (total-.0152)), 1), theta*r, m)
        for knot in knots[:-1]:
            near = np.exp(-((s-knot)/.0048)**2)*m
            inner = near*smooth(.2, -.5, d)
            layer.groove(np.where(mine & (d < -.15), np.abs(s-knot-.0006), 1), .00075, .00042, .26)
            layer.groove(np.where(mine & (d < -.15), np.abs(s-knot+.0026), 1), .0005, .00022, .16)
            fold = np.sin(TAU*(s-knot)/.0034 + 2.5*noise(p, .004, 11))
            layer.height += .00020*fold*near*smooth(.2, .8, d) + .00006*fold*inner

    # --- wear and grime ------------------------------------------------------------
    scuff = smooth(.46, .74, noise(p, .0075, 21))*smooth(.35, .75, noise(p, .0021, 23))
    exposed = np.zeros(n, np.float32)
    for index, chain in enumerate(chains):
        tip = np.array(chain['points'][-1], np.float32)
        exposed = np.maximum(exposed, np.exp(-(np.linalg.norm(p - tip, axis=1)/.020)**2).astype(np.float32))
    exposed = np.maximum(exposed, ((nrm[:, 1] < -.5) & palm).astype(np.float32)*.7)
    worn = scuff*exposed
    layer.albedo += .17*worn
    layer.rough -= .12*worn
    dust = noise(p, .022, 31) - .5
    layer.albedo *= 1 + .16*dust
    return layer


def paint_armour(p, nrm):
    n = len(p)
    layer = Layer(n, .74, .50)
    pebble = noise(p, .00085, 41)
    layer.albedo *= .94 + .12*pebble
    layer.height += .00007*pebble
    # Flex channels between the knuckle domes.
    guard = (p[:, 2] < -.028) & (nrm[:, 1] > .2) & (np.abs(p[:, 0]) < .043)
    for x in (-.0206, .0000, .0202):
        d = np.where(guard, np.abs(p[:, 0]-x), 1)
        layer.groove(d, .00065, .00045, .30)
    rib = np.sin(TAU*p[:, 2]/.0052)
    layer.height += .00009*smooth(.5, .95, rib)
    scrape = smooth(.55, .78, noise(p, .005, 43))*smooth(.5, .8, noise(p*np.array([1, 1, .18]), .0009, 47))
    layer.albedo += .30*scrape*smooth(.3, .9, nrm[:, 1])
    layer.rough += .2*scrape - .10*noise(p, .012, 49)
    return layer


def paint_webbing(p, nrm):
    n = len(p)
    layer = Layer(n, .74, .92)
    a = np.arctan2(p[:, 1]/.0227, p[:, 0]/.0362)
    s = a*.03
    rib = np.sin(TAU*p[:, 2]/.00115)
    cross = np.sin(TAU*s/.0019)
    layer.albedo *= 1 + .12*rib + .05*cross + .12*(noise(p, .003, 51)-.5)
    layer.height += .00011*rib + .00004*cross
    radius = np.hypot(p[:, 0]/.0362, p[:, 1]/.0229)
    closure = (a > np.radians(56)) & (a < np.radians(142)) & (radius > 1.012)
    fuzz = noise(p, .0007, 53)
    layer.mix(closure.astype(np.float32), .80 + .24*(fuzz-.5), .96)
    layer.height += closure*.00014*fuzz
    border = np.minimum(np.minimum(np.abs(p[:, 2]-.0516), np.abs(p[:, 2]-.0652)),
                        np.minimum(np.abs(a-np.radians(63)), np.abs(a-np.radians(135)))*.030)
    layer.stitch(np.where(closure, border, 1), p[:, 2] + s, closure.astype(np.float32))
    for z in (.0540, .0622):
        layer.stitch(np.where(~closure, np.abs(p[:, 2]-z), 1), s, (~closure).astype(np.float32))
    layer.albedo += .14*smooth(.6, .85, noise(p, .004, 57))*smooth(.2, .9, nrm[:, 1])
    return layer


def paint_cuff(p, nrm):
    layer = Layer(len(p), .70, .86)
    pebble = noise(p, .0009, 61)
    layer.albedo *= .90 + .20*pebble
    layer.height += .00009*pebble
    a = np.arctan2(p[:, 1], p[:, 0])
    for z in (.0488, .0726):
        layer.groove(np.abs(p[:, 2]-z), .0004, .0003, .2)
        layer.stitch(np.abs(p[:, 2]-z-.0014), a*.03)
    layer.albedo *= 1 + .18*(noise(p, .014, 63)-.5)
    return layer


def paint_hardware(p, nrm):
    layer = Layer(len(p), .70, .42)
    layer.albedo *= .9 + .2*noise(p, .002, 71)
    return layer


# Close tones: a loud pattern flattens the creases that give the sleeve its shape.
CAMO = [srgb_to_linear(h) for h in ('44515c', '3b4651', '4d5861')]
CUFF_CLOTH = srgb_to_linear('3d4954')
PATCH_CLOTH = srgb_to_linear('333b43')
TAB_CLOTH = srgb_to_linear('2c333a')
FADED = srgb_to_linear('747b7e')


def fold_relief(folds, z, a):
    """The mesh creases of field_sleeves.fold_height, per texel (metres, without the fine noise)."""
    total = np.zeros(len(z))
    for z0, deg, spread, tilt, depth, width in folds:
        delta = (a - np.radians(deg) + np.pi) % TAU - np.pi
        along = z - z0 - tilt*np.sin(delta)*2.0
        total += depth*np.exp(-(delta/spread)**2)*(np.exp(-(along/width)**2)
                                                  - .55*np.exp(-((along - 1.35*width)/width)**2))
    return total


def paint_sleeve(part, p, nrm):
    n = len(p)
    layer = Layer(n, 1.0, .88)
    a = np.arctan2(p[:, 1], p[:, 0])
    u = a*.047
    z = p[:, 2]
    offset = {'forearm': 0.0, 'upperarm': .9, 'shoulder': 1.8}[part]
    q = p + offset
    warp = q + .014*(np.stack([noise(q, .03, 81), noise(q, .03, 82), noise(q, .03, 83)], axis=1) - .5)*2
    blot = noise(warp*np.array([1, 1, .6]), .024, 85)*.7 + noise(warp, .009, 86)*.3
    colour = np.tile(CAMO[0], (n, 1)).astype(np.float32)
    dark = smooth(.545, .565, blot)[:, None]
    colour = colour*(1-dark) + CAMO[1]*dark
    light = smooth(.575, .595, noise(warp*np.array([1, 1, .55]), .019, 87))[:, None]*(1-dark)
    colour = colour*(1-light) + CAMO[2]*light

    def cloth(mask, tone):
        return colour*(1-mask[:, None]) + tone*mask[:, None]

    weave = np.sin(TAU*u/.0013)*np.sin(TAU*z/.0013)
    grid_u = line((np.mod(u/.0062, 1)-.5)*.0062, .00042)
    grid_z = line((np.mod(z/.0062, 1)-.5)*.0062, .00042)
    grid = np.maximum(grid_u, grid_z)
    layer.height += .00005*weave + .00013*grid
    shade = 1 + .06*weave + .13*grid + .10*(noise(q, .0016, 89)-.5)
    # Fine creasing of washed cotton.
    crumple = noise(q*np.array([1, 1, 2.6]), .011, 91) - .5
    layer.height += .0011*crumple*np.abs(crumple)*2 + .00035*(noise(q, .0042, 93)-.5)
    stitch_lines = []

    if part == 'forearm':
        cuff = smooth(field_sleeves.CUFF_END+.0006, field_sleeves.CUFF_END-.0006, z)
        colour = cloth(cuff, CUFF_CLOTH)
        layer.groove(np.abs(z-field_sleeves.CUFF_END), .0007, .0007, .22)
        stitch_lines += [(np.abs(z-.0032), u), (np.abs(z-.0272), u), (np.abs(z-.0340), u)]
        patch = field_sleeves.elbow_patch
        mask = np.array([patch(float(zz), float(aa)) for zz, aa in zip(z, a)], np.float32)
        inside = smooth(.35, .65, mask)
        colour = cloth(inside, PATCH_CLOTH)
        border = np.where((mask > .02) & (mask < .98), np.abs(mask-.5)*.004, 1)
        layer.groove(border, .0006, .0004, .25)
        stitch_lines += [(np.where(mask > .6, np.abs((1-mask)*.004 + .0000), 1), u + z)]
        # The cuff adjuster stands proud of the band.
        rx = np.interp(z, [k[0] for k in field_sleeves.FOREARM], [k[1] for k in field_sleeves.FOREARM])
        ry = np.interp(z, [k[0] for k in field_sleeves.FOREARM], [k[2] for k in field_sleeves.FOREARM])
        radius = np.hypot(p[:, 0]/rx, p[:, 1]/ry)
        tab = ((z > .0066) & (z < .0224) & (a > np.radians(48)) & (a < np.radians(136))
               & (radius > 1.016)).astype(np.float32)
        colour = cloth(tab, TAB_CLOTH)
        fuzz = noise(q, .0008, 95)
        layer.height += tab*.00012*fuzz
        edge = np.minimum(np.minimum(np.abs(z-.0085), np.abs(z-.0205)),
                          np.minimum(np.abs(a-np.radians(53)), np.abs(a-np.radians(131)))*.045)
        stitch_lines += [(np.where(tab > .5, edge, 1), u + z)]
        seam_angles = (np.radians(152), np.radians(-88))
        fade = np.exp(-((z-.255)/.05)**2)*smooth(.2, .9, nrm[:, 1]) + line(z-.0015, .003)*.8
    else:
        seam_angles = (np.radians(160), np.radians(-90))
        fade = np.exp(-((z-.02)/.04)**2)*smooth(.2, .9, nrm[:, 1])*.7

    for angle in seam_angles:
        d = np.abs((a - angle + np.pi) % TAU - np.pi)*.045
        layer.groove(d, .0008, .0006, .24)
        stitch_lines += [(np.abs(d-.0022), z), (np.abs(d-.0046), z)]

    # Baked crease light: under flat sky light the folds would otherwise vanish into a tube.
    folds = field_sleeves.FOREARM_FOLDS if part == 'forearm' else field_sleeves.UPPER_FOLDS
    shade = shade*(1 + .34*np.clip(fold_relief(folds, z, a)/.0048, -1, .8))

    worn = np.clip(fade, 0, 1)*smooth(.38, .72, noise(q, .006, 97))
    colour = cloth(worn*.5, FADED)
    dust = noise(q, .035, 99) - .5
    colour = colour*(shade*(1 + .14*dust))[:, None]
    albedo = colour.astype(np.float32)
    stitched = np.zeros(n, np.float32)
    for d, s in stitch_lines:
        g = line(d, .00040)*dashes(s, .0030)
        stitched = np.maximum(stitched, g.astype(np.float32))
    layer.height += .00022*stitched
    albedo = albedo*(1 - stitched[:, None]*.7) + FADED*stitched[:, None]*.7
    albedo *= (1 - layer_shade(layer))[:, None]
    return albedo, layer.rough, layer.height


def layer_shade(layer):
    """Grooves darkened the grey `albedo` channel of a sleeve layer; reuse that as shading."""
    return np.clip(1 - layer.albedo, 0, .6)


GLOVE_PAINT = {
    'ceramic armor': paint_armour,
    'webbing': paint_webbing,
    'glove liner': paint_cuff,
    'hardware': paint_hardware,
}
