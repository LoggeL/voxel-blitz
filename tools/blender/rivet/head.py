"""Alpine rescue helmet, snow goggles, communications set and fitted wind mask."""

from math import cos, exp, pi, sin


def _headlamp(m):
    """Recessed spot and flood reflectors in a weather-sealed brow lamp."""
    # Taper the shoe into the dome, keeping the brow clear for fitted
    # helmets and the Bastion signal band (which ends at y = .104).
    m.loft('head', 'Lamp / curved mounting shoe', 'rubber', [
        (.106,.044,.012,0,-.139), (.111,.050,.018,0,-.132),
        (.146,.050,.029,0,-.106), (.155,.039,.027,0,-.096),
    ], segments=16, exponent=.36)
    m.box('head', 'Lamp / tilt housing', 'cloth', (0,.130,-.142),
          (.092,.044,.030), bevel=.009)
    m.box('head', 'Lamp / recessed bezel', 'rubber', (0,.130,-.156),
          (.076,.037,.008), bevel=.005)
    m.box('head', 'Lamp / switch boot', 'orange', (.017,.152,-.139),
          (.030,.008,.015), bevel=.003)
    for side in (-1, 1):
        for i in range(3):
            m.box('head', 'Lamp / dial grip', 'rubber',
                  (side*.046,.121+.009*i,-.142), (.005,.004,.016), bevel=.001)

    for x, radius, lens in ((.013,.017,'ink'), (-.021,.011,'orange')):
        # A turned lip, deep parabolic well and central diffuser. Keep the
        # reflector separate from the goggles' team mirror coating.
        angles = [i*pi/9 for i in range(19)]
        rows = [[(x+r*radius*cos(a), .130+r*radius*sin(a), z) for a in angles]
                for r,z in [(1,-.159), (.94,-.165), (.79,-.165), (.67,-.162), (.31,-.161)]]
        m.surface('head', 'Lamp / turned reflector', 'metal', rows)
        m.ellipsoid('head', 'Lamp / diffuser', lens, (x,.130,-.161),
                    (.45*radius,.45*radius,.0025), segments=12, rings=5)


def build_head(m):
    part = 'head'

    def coords(angles, levels, point):
        return [[point(angle, level) for angle in angles] for level in levels]

    def steps(start, end, count):
        return [start + (end - start) * i / count for i in range(count + 1)]

    def closed_skin(label, material, rings):
        """The profile runs from neck to crown; each ring starts at the nape."""
        sides = len(rings[0])
        verts = [point for ring in rings for point in ring]
        faces = []
        for j in range(len(rings) - 1):
            for i in range(sides):
                a = j * sides + i
                b = j * sides + (i + 1) % sides
                faces.append((a, a + sides, b + sides, b))
        faces.append(tuple(range(sides)))
        top = len(verts) - sides
        faces.append(tuple(top + i for i in reversed(range(sides))))
        m.mesh(part, label, material, verts, faces)

    def stripe(label, material, centerline, halfwidth, layers, point, across=5):
        """A strip laid onto a curved surface in its angular coordinates."""
        rows = []
        for v in layers:
            start, end = centerline(v) - halfwidth(v), centerline(v) + halfwidth(v)
            rows.append([point(u, v) for u in steps(start, end, across)])
        m.surface(part, label, material, rows)

    # Sections through the balaclava. The jaw narrows into the chin, while a
    # shaped centre gore expands over the nose and folds at the bridge.
    # height, half-width, depth, aft centre, protrusion of the front gore
    mask = [
        (-.242, .065, .058, .003, .000),
        (-.210, .071, .070, .003, .006),
        (-.174, .073, .077, .002, .009),
        (-.158, .075, .083, -.002, .014),
        (-.151, .082, .092, -.005, .034),
        (-.143, .087, .101, -.006, .044),
        (-.121, .094, .108, -.008, .045),
        (-.089, .105, .121, -.003, .036),
        (-.064, .112, .127, .000, .035),
        (-.043, .117, .131, .001, .044),
        (-.026, .122, .139, .003, .054),
        (-.012, .124, .142, .003, .046),
        (.002, .125, .142, .004, .040),
        (.022, .125, .141, .004, .022),
        (.053, .125, .140, .007, .008),
        (.086, .108, .120, .009, .000),
    ]
    angles = steps(-pi, pi, 48)[:-1]

    def cloth_at(a, r, lift=0):
        y, rx, rz, zc, nose = r
        jaw = exp(-((y + .143) / .047) ** 2)
        cheek = sin(a) ** 2 * max(0, cos(a))
        # Across the jaw the gore is broad; it narrows abruptly over the
        # bridge of the nose. The mandible rises behind the chin toward the ear.
        breadth = .43 + .40 * jaw
        return ((rx + lift) * sin(a), y + .064 * jaw * cheek,
                zc - (rz + lift) * cos(a) - nose * exp(-(a / breadth) ** 2))

    def cloth_height(a, height, lift=0):
        for r0, r1 in zip(mask, mask[1:]):
            if r0[0] <= height <= r1[0]:
                t = (height - r0[0]) / (r1[0] - r0[0])
                r = [x + t * (y - x) for x, y in zip(r0, r1)]
                return cloth_at(a, r, lift)
        return cloth_at(a, mask[0] if height < mask[0][0] else mask[-1], lift)

    closed_skin('Windproof hood / nose and chin gores', 'cloth',
                [[cloth_at(a, r) for a in angles] for r in mask])

    # Fabric gathers under the chin instead of stretching the cheek fabric
    # all the way to the sternum. The back rises with the nape; alternating
    # diagonal rolls bunch where the gaiter meets the jacket collar.
    gaiter = [
        (-.240,.077,.073),(-.211,.080,.077),(-.198,.087,.083),
        (-.193,.085,.080),(-.187,.078,.075),(-.181,.084,.081),
        (-.173,.090,.085),(-.166,.089,.083),(-.160,.080,.076),
        (-.152,.079,.077),
    ]
    gathered = []
    for j, (height, rx, rz) in enumerate(gaiter):
        t = j / (len(gaiter)-1)
        row = []
        for a in steps(-pi, pi, 26):
            slope = .009*sin(a + .65 + t*1.4) + .003*sin(3*a+t*6)
            rise = -.011*t*cos(a) + slope*sin(pi*t*.8)
            row.append((rx*sin(a), height+rise, .002-rz*cos(a)))
        gathered.append(row)
    m.surface(part, 'Hood / gathered neck warmer', 'cloth', gathered)

    # A bound lower edge follows the underside of the jaw and turns upward
    # at the ears. This distinct undercut separates the fitted face cover
    # from the gathered fabric on the throat.
    jaw_angles = steps(-1.37,1.37,36)
    hem_rows = []
    for dy, lift in [(0,.001),(.002,.0025),(.004,.002)]:
        hem_rows.append([cloth_height(a,-.151+.033*sin(a)**2+dy,lift) for a in jaw_angles])
    m.surface(part, 'Wind mask / bound jawline', 'rubber', hem_rows)

    for side in (-1, 1):
        # Saddle seams curve outwards to the cheekbones and disappear behind
        # the helmet; the front knit panel meets the smoother side gussets.
        seam = [(.31,-.147),(.37,-.134),(.47,-.121),(.61,-.089),
                (.78,-.064),(.98,-.043),(1.13,-.026),(1.20,-.012),(1.25,.002)]
        points = [cloth_height(side*a, y, .0015) for a,y in seam]
        m.tube(part, 'Mask / bound cheek seam', 'rubber', points, .0018, sides=5)
        for seq, start, end in [(mask[2:9], 1.47, 1.18), (mask[1:5], 2.7, 2.42)]:
            line = [cloth_at(side * a, r, .0012)
                    for a, r in zip(steps(start, end, len(seq) - 1), seq)]
            m.tube(part, 'Mask / flatlock', 'dark', line, .0011, sides=5)

        # Bias-cut cheek gussets wrap the jaw. The louvres follow the convex
        # surface, each with a shadowed slit under a raised cloth lip.
        def panel(a, t):
            side_t = (abs(a) - .17) / .77
            y = -.131 + .033 * side_t + t * (.064 - .011 * side_t)
            lift = .002 + .004 * sin(t * pi)
            return cloth_height(a, y, lift)
        panel_angles = steps(.17, .94, 10) if side == 1 else steps(-.94, -.17, 10)
        m.surface(part, 'Wind mask / molded cheek facing', 'rubber',
                  coords(panel_angles, steps(0, 1, 6), panel))
        # Turn the panel edges back into the balaclava to seal side views.
        panel_edge = [panel(a, 0) for a in panel_angles]
        panel_edge += [panel(panel_angles[-1], t) for t in steps(0,1,6)[1:]]
        panel_edge += [panel(a, 1) for a in reversed(panel_angles[:-1])]
        panel_edge += [panel(panel_angles[0], t) for t in steps(1,0,6)[1:]]
        m.surface(part, 'Wind mask / cheek binding', 'rubber',
                  [[(.91*x,y,.91*z) for x,y,z in panel_edge], panel_edge])
        m.tube(part, 'Wind mask / piping', 'rubber',
               [panel(a, .97) for a in panel_angles], .0016, sides=5)
        for i in range(4):
            vent_angles = steps(.245, .49 + .08*i, 6)
            if side < 0:
                vent_angles = [-a for a in reversed(vent_angles)]
            rows = []
            for dt, depth in [(-.06,.002),(.030,.003),(.045,.005),(.092,.001)]:
                row = []
                for j,a in enumerate(vent_angles):
                    x,y,z = panel(a, .19 + .18*i + dt)
                    lift = -.001 if j in (0, len(vent_angles)-1) else depth
                    row.append((x+lift*sin(a), y, z-lift*cos(a)))
                rows.append(row)
            m.surface(part, 'Mask / breathing slit', 'rubber', rows[:2])
            m.surface(part, 'Mask / raised vent rib', 'dark', rows[1:])

    # The sidewalls descend over the temples and nape. Their raised ear cut
    # clears the cups; the frontal brim sits above the lens without a flat peak.
    def crown(a, t, lift=0):
        cf = cos(a)
        earpiece = exp(-((abs(a) - 1.65) / .46) ** 2)
        hem = -.045 + .111 * ((cf + 1) / 2) ** 1.65 + .024 * earpiece
        q = t * pi / 2
        radius = cos(q)
        nose = max(0, cf) ** 5 * .016 * exp(-t / .17)
        return (((.144 + lift) * radius) * sin(a),
                hem + (.185 + lift - hem) * sin(q),
                .013 - ((.174 + lift + nose) * radius) * cf)

    hoops = steps(-pi, pi, 48)[:-1]
    shells = [[crown(a, t) for a in hoops]
              for t in (0, .028, .085, .17, .27, .38, .49, .61, .73, .84, .93, .985)]
    closed_skin('Composite high-cut shell', 'shell', shells)

    def trim_hem(a, t):
        x, y, z = crown(a, t, .0016)
        return x, y - .0045, z

    m.surface(part, 'Shell / rolled protective rim', 'rubber',
              coords(steps(-pi, pi, 64), [0, .020], trim_hem))
    # A shallow brow sheds water over the top seal of the goggles. Build
    # its return separately so its rolled leading edge catches grazing light.
    brow_angles = steps(-1.12,1.12,36)
    def brow(a, reach, rise):
        root = crown(a,.050,.0008)
        edge = (1 - (abs(a)/1.12)**2) ** .72
        return (root[0] + .006*reach*edge*sin(a),
                root[1] - reach*.003*edge + rise*edge,
                root[2] - .023*reach*edge*cos(a))
    m.surface(part, 'Brow / molded rain peak', 'shell',
              [[brow(a,d,h) for a in brow_angles] for d,h in
               [(1,-.001),(.80,.0015),(.22,.0018),(0,0)]])
    m.surface(part, 'Brow / impact edging', 'rubber',
              [[brow(a,d,h) for a in brow_angles] for d,h in
               [(1,-.005),(1,-.001)]])
    for side in (-1,1):
        root = crown(side*.46,.14,.002)
        m.ellipsoid(part, 'Shell / recessed brow fixing', 'metal', root,
                    (.003,.0036,.0027), segments=9, rings=5)

    for side in (-1, 1):
        # Expand the footprint before laying down the coloured insert. This
        # leaves a narrow seal following the same contour on both sides.
        for name,mat,width,height,lift in [
                ('seal', 'rubber', 1., .0, .0016),
                ('team panel', 'suit', .92, .016, .0023)]:
            def panel_center(t):
                return side * (1.04 + t * .11)
            def panel_width(t):
                s = (t - (.06 + height)) / (.56 - 2 * height)
                return width * (.30 + .17 * sin(pi * max(0, min(1, s))) ** .55)
            stripe('Shell / temporal ' + name, mat, panel_center, panel_width,
                   steps(.06 + height, .62 - height, 10), lambda a, t: crown(a, t, lift))

        # A bonded version of the ridgeline badge on the upper arm. Subdivide
        # each stroke so even its long diagonals follow the curved side panel.
        ridge = [(.845,.258), (1.004,.429), (1.115,.323), (1.225,.465), (1.343,.273)]
        lower = []
        for (u,t),(u1,t1) in zip(ridge,ridge[1:]):
            lower.extend((u+(u1-u)*i/4,t+(t1-t)*i/4) for i in range(4))
        lower.append(ridge[-1])
        if side < 0:
            lower.reverse()
        m.surface(part, 'Shell / Alpine badge', 'ink',
                  [[crown(side*u,t+d,.004) for u,t in lower] for d in (0,.040)])
        stripe('Shell / squad tab', 'orange', lambda t: side*1.10,
               lambda t: .105, [.209,.234], lambda a, t: crown(a,t,.004))

        # Longitudinal channels on the rear quarter, set into a small gasket.
        for n, u in enumerate((2.02, 2.26, 2.50)):
            for label,mat,hw,h,lift in [('surround', 'metal', .061, 0, .0013),
                                        ('aperture', 'rubber', .043, .012, .0022)]:
                lo, hi = .22 + .025 * n + h, .56 + .025 * n - h
                stripe('Rear channel / ' + label, mat,
                       lambda t: side * (u - .18 * t),
                       lambda t: hw * (.6 + .4 * sin(pi * (t-lo)/(hi-lo))),
                       steps(lo, hi, 5), lambda a, t: crown(a, t, lift), across=2)

    # Orange crown tape bends over the dome, with separate front and rear
    # patches so there is no pinching texture at the pole.
    stripe('Helmet / high visibility rescue tape', 'orange',
           lambda t: 0, lambda t: .056 / max(.24, cos(t * pi / 2)),
           steps(.35, .90, 12), lambda a, t: crown(a, t, .0022))
    for y in (.61, .68):
        stripe('Tape / reflective break', 'ink', lambda t: 0,
               lambda t: .055 / cos(t * pi / 2), [y, y+.012],
               lambda a, t: crown(a, t, .0029))
    _headlamp(m)

    # The orange stripe returns at the nape, flanked by reflective slashes.
    # Wrap angles past pi back around the same elliptical shell profile.
    stripe('Helmet / rear rescue tape', 'orange', lambda t: pi,
           lambda t: .058 / max(.24, cos(t*pi/2)), steps(.12,.90,15),
           lambda a, t: crown(a, t, .0023))
    for side in (-1, 1):
        stripe('Helmet / rear retroreflector', 'metal',
               lambda t: pi + side*(.18+.45*t), lambda t: .074,
               steps(.14,.41,7), lambda a, t: crown(a, t, .0024), across=3)
        # A pair of pressed flutes adds stiffness where the shell turns
        # into the crown. Each ridge fades flush at both ends.
        flute = []
        for i in range(13):
            t = i/12
            center = pi + side*(.51+.13*t)
            flute.append([crown(center + u, .15+.62*t, lift*sin(pi*t)+.0008)
                          for u, lift in [(-.058,0),(-.028,.004),(.028,.004),(.058,0)]])
        m.surface(part, 'Shell / rear reinforcement flute', 'shell', flute)

    # The back strap is laid below the helmet rim and behind both cups.
    def strap(a, t):
        return (.139 * sin(a), -.038 + .028*t - .030 * (1 - cos(a)) / 2,
                .012 - .154 * cos(a))
    m.surface(part, 'Goggle / woven retention strap', 'rubber',
              coords(steps(1.04, 2*pi-1.04, 40), [0,.16,.84,1], strap))
    m.box(part, 'Strap / tensioner saddle', 'cloth', (0,-.061,.158),
          (.091,.032,.018), bevel=.006)
    m.box(part, 'Strap / cam buckle', 'rubber', (0,-.061,.169),
          (.052,.026,.014), bevel=.004)
    m.box(part, 'Strap / release tab', 'orange', (0,-.061,.177),
          (.033,.012,.005), bevel=.002)
    for side in (-1,1):
        for name, mat, x, y, z, rx, ry, rz in (
                ('Circumaural ear cushion', 'rubber', .133,-.022,.021,.022,.068,.057),
                ('Comm earcup alloy body', 'metal', .142,-.023,.020,.021,.061,.052),
                ('Comm earcup molded side', 'rubber', .153,-.025,.019,.015,.049,.043),
                ('Comm earcup rescue cap', 'orange', .163,-.026,.019,.007,.037,.031)):
            m.ellipsoid(part, name, mat, (side*x, y, z), (rx,ry,rz), segments=16, rings=8)
        # Follow the shell so the yoke seats at both ends, above the cup.
        m.tube(part, 'Ear defender / suspension arch', 'rubber',
               [(side*.135,.042,-.051), (side*.148,.053,-.023),
                (side*.150,.056,.019), (side*.144,.048,.063),
                (side*.136,.033,.088)], .007, sides=7)
        for x,y,z in [(.135,.043,-.050), (.136,.033,.087)]:
            m.ellipsoid(part, 'Ear defender / hinge boss', 'cloth',
                        (side*x,y,z), (.012,.015,.015), segments=10, rings=5)
            m.ellipsoid(part, 'Ear defender / hinge pin', 'metal',
                        (side*(x+.010),y,z), (.004,.006,.006), segments=8, rings=4)
        # Recessed horizontal sound ports.
        for i in range(3):
            zhalf = .018-.003*i
            m.tube(part, 'Comms / baffled opening', 'rubber',
                   [(side*x,-.018-.009*i,.019+dz)
                    for x, dz in [(.168,-zhalf),(.169,0),(.168,zhalf)]], .0024, sides=6)
        for z in (-.010,.047):
            m.ellipsoid(part, 'Communication cup / pivot', 'metal',
                        (side*.163,-.025,z), (.004,.005,.005), segments=8, rings=4)
        m.tube(part, 'Ear defender / rear wishbone', 'metal',
               [(side*.136,.033,.088),(side*.152,.017,.074),
                (side*.161,-.007,.053),(side*.164,-.025,.046)],
               .0045, sides=7)
        m.tube(part, 'Ear defender / front wishbone', 'metal',
               [(side*.135,.042,-.051),(side*.151,.026,-.041),
                (side*.160,-.005,-.022),(side*.162,-.024,-.010)],
               .0045, sides=7)
        # Broad tape flattens against the mask on the way to the chin.
        tape = []
        for a, y in [(.58,-.145),(.68,-.133),(.85,-.110),(1.03,-.086),
                     (1.17,-.062),(1.34,-.042)]:
            tape.append([cloth_height(u, y, .003) for u in
                         sorted((side*(a-.073), side*(a+.073)))])
        m.surface(part, 'Liner / split retention web', 'rubber', tape)

    # A toric single lens. The bridge cut brings the bottom edge up over the
    # nose. Both lower corners recede toward the temples. A positive radial
    # lift follows the local surface, including around the side of the face.
    def goggle(a, v, lift=0):
        u = a / 1.24
        edge = abs(u) ** 3
        lo = -.045 + .048 * exp(-(u/.20)**2) + .028 * edge
        hi = .065 - .026 * edge
        bulge = .011 * sin(pi*v) * (1 - .44*edge)
        return ((.153 + bulge + lift) * sin(a), lo + (hi-lo)*v,
                -.010 - (.174 + bulge + lift) * cos(a))

    # A thickness return visible around the edges makes the goggles stand
    # proud of the gaiter and prevents see-through gaps in steep side views.
    corners = [(a, 0) for a in steps(-1.24, 1.24, 40)]
    corners += [(1.24, v) for v in steps(0, 1, 8)[1:]]
    corners += [(a, 1) for a in steps(1.24, -1.24, 40)[1:]]
    corners += [(-1.24, v) for v in steps(1, 0, 8)[1:]]
    m.surface(part, 'Goggle / molded frame return', 'rubber',
              [[goggle(a,v,lift) for a,v in corners] for lift in (-.012,.0008)])
    # Only the reveal around the lens needs a front surface. Reclaim the
    # hidden central area and keep the visible edge matched to the lens.
    for lo, hi in [(0,.095),(.905,1)]:
        m.surface(part, 'Goggle / horizontal frame reveal', 'rubber',
                  coords(steps(-1.24,1.24,44), [lo,hi], goggle))
    for lo, hi in [(-1.24,-1.16),(1.16,1.24)]:
        m.surface(part, 'Goggle / end frame reveal', 'rubber',
                  coords([lo,hi], steps(.095,.905,7), goggle))
    m.surface(part, 'Goggle / amber toric lens', 'visor',
              coords(steps(-1.18,1.18,44), steps(.077,.925,10),
                     lambda a,v: goggle(a,v,.0028)))

    for side in (-1,1):
        # Two spring clips keep the removable lens seated at the temples.
        for v in (.22,.80):
            m.tube(part, 'Lens / spring retainer', 'metal',
                   [goggle(side*a,v,.004) for a in steps(1.14,1.23,4)],
                   .0024, sides=5)
    # Tucked mic boom stays tight to the cheek and clear of the stock.
    m.tube(part, 'Comms / flexible boom', 'rubber',
           [(-.161,-.042,-.003),(-.158,-.053,-.038),(-.151,-.065,-.082),
            (-.134,-.072,-.112),(-.106,-.079,-.114),(-.084,-.078,-.119)],
           .0035, sides=8)
    m.ellipsoid(part, 'Comms / windscreen', 'rubber', (-.078,-.078,-.120),
                (.015,.008,.008), segments=14, rings=7)
