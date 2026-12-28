# Original proof-of-concept models (gloved hands, pistol, butterfly knife), authored for this project.
# Camera sits at the origin looking down +Y; X is right, Z is up. Each builder returns pose(clip, t).
import math

import bpy
from mathutils import Euler, Vector

PI = math.pi


def material(name, color, rough=0.5, metal=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m


def link(obj, parent=None, mat=None):
    if obj.name not in bpy.context.scene.collection.objects:
        bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    if mat:
        obj.data.materials.clear()
        obj.data.materials.append(mat)
    return obj


def empty(name, parent=None, at=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    e.location = at
    return link(e, parent)


def mesh(name, verts, faces, parent, mat, bevel=0.0, smooth=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    obj = link(bpy.data.objects.new(name, data), parent, mat)
    if bevel:
        mod = obj.modifiers.new('bevel', 'BEVEL')
        mod.width, mod.segments = bevel, 3
    for p in data.polygons:
        p.use_smooth = smooth or bool(bevel)
    return obj


def prism(name, outline, width, parent, mat, bevel=0.02):
    """Extrude a side outline [(y, z)] across X."""
    n = len(outline)
    verts = [(x, y, z) for x in (-width / 2, width / 2) for y, z in outline]
    faces = [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
    faces += [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    return mesh(name, verts, faces, parent, mat, bevel)


def capsules(name, chains, parent, mat, voxel=0.028):
    """One organic surface from chains of (point, radius): spheres along each segment, then remeshed."""
    import bmesh
    bm = bmesh.new()
    for chain in chains:
        for (a, ra), (b, rb) in zip(chain, chain[1:]):
            a, b = Vector(a), Vector(b)
            steps = max(2, int((b - a).length / (min(ra, rb) * 0.35)) + 1)
            for i in range(steps + 1):
                f = i / steps
                made = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=ra + (rb - ra) * f)
                bmesh.ops.translate(bm, verts=made['verts'], vec=a.lerp(b, f))
    data = bpy.data.meshes.new(name)
    bm.to_mesh(data)
    bm.free()
    obj = link(bpy.data.objects.new(name, data), parent, mat)
    remesh = obj.modifiers.new('remesh', 'REMESH')
    remesh.mode, remesh.voxel_size, remesh.use_smooth_shade = 'VOXEL', voxel, True
    smooth = obj.modifiers.new('smooth', 'SMOOTH')
    smooth.factor, smooth.iterations = 0.6, 4
    return obj


def materials():
    return dict(
        glove=material('glove', (0.035, 0.028, 0.06), 0.62),
        pad=material('pad', (0.012, 0.01, 0.022), 0.8),
        sleeve=material('sleeve', (0.085, 0.032, 0.17), 0.85),
        cuff=material('cuff', (0.02, 0.55, 0.45), 0.6),
        steel=material('steel', (0.11, 0.115, 0.14), 0.34, 0.85),
        polymer=material('polymer', (0.022, 0.022, 0.028), 0.55),
        bright=material('bright', (0.55, 0.57, 0.62), 0.25, 1.0),
        dark=material('dark', (0.006, 0.006, 0.008), 0.9),
        accent=material('accent', (1.0, 0.55, 0.03), 0.4),
        # Anything using the 'skin' material is written to the mask sheet and takes the knife finish in game.
        skin=material('skin', (0.62, 0.64, 0.7), 0.3, 0.9),
    )


def forearm(parent, m, wrist, elbow):
    wrist, elbow = Vector(wrist), Vector(elbow)
    mid = wrist.lerp(elbow, 0.22)
    capsules('cuff', [[(wrist.lerp(elbow, 0.1), 0.245), (mid, 0.265)]], parent, m['cuff'])
    capsules('sleeve', [[(mid, 0.3), (elbow, 0.52)]], parent, m['sleeve'], 0.045)
    capsules('wrist', [[(wrist, 0.22), (wrist.lerp(elbow, 0.14), 0.235)]], parent, m['glove'])


def ease(keys, t):
    """keys: [(t, value)], smoothstepped; values are numbers or tuples."""
    t = max(keys[0][0], min(keys[-1][0], t))
    i = 1
    while i < len(keys) - 1 and keys[i][0] < t:
        i += 1
    (t0, a), (t1, b) = keys[i - 1], keys[i]
    f = (t - t0) / (t1 - t0) if t1 > t0 else 1
    f = f * f * (3 - 2 * f)
    if isinstance(a, tuple):
        return tuple(x + (y - x) * f for x, y in zip(a, b))
    return a + (b - a) * f


def pistol():
    m = materials()
    root = empty('root')
    gun = empty('gun', root)
    # y forward, z up, origin at the web of the shooting hand.
    slide = empty('slide', gun)
    prism('slide', [(-0.3, 0.2), (-0.3, 0.46), (-0.24, 0.52), (1.3, 0.52), (1.4, 0.44), (1.4, 0.2)], 0.3, slide, m['steel'], 0.035)
    for i in range(5):
        prism('serration', [(-0.22 + i * 0.07, 0.24), (-0.22 + i * 0.07, 0.48), (-0.19 + i * 0.07, 0.48), (-0.19 + i * 0.07, 0.24)], 0.312, slide, m['dark'], 0.004)
    prism('port', [(0.35, 0.36), (0.35, 0.527), (0.75, 0.527), (0.75, 0.36)], 0.2, slide, m['dark'], 0.008)
    prism('rearsight', [(-0.24, 0.5), (-0.24, 0.6), (-0.12, 0.6), (-0.1, 0.5)], 0.2, slide, m['polymer'], 0.01)
    prism('notch', [(-0.245, 0.55), (-0.245, 0.62), (-0.1, 0.62), (-0.1, 0.55)], 0.06, slide, m['dark'], 0.0)
    prism('frontsight', [(1.2, 0.51), (1.22, 0.6), (1.29, 0.6), (1.32, 0.51)], 0.05, slide, m['accent'], 0.006)
    prism('muzzle', [(1.39, 0.27), (1.39, 0.41), (1.42, 0.41), (1.42, 0.27)], 0.13, slide, m['dark'], 0.05)
    prism('stripe', [(0.82, 0.3), (0.82, 0.34), (1.3, 0.34), (1.3, 0.3)], 0.31, slide, m['accent'], 0.004)
    prism('frame', [(-0.34, 0.2), (1.32, 0.2), (1.32, 0.06), (0.62, 0.02), (0.55, -0.02), (0.02, -0.02), (-0.34, 0.1)], 0.28, gun, m['polymer'], 0.03)
    prism('grip', [(0.26, 0.04), (-0.26, 0.08), (-0.58, -0.86), (-0.5, -0.92), (-0.1, -0.92)], 0.27, gun, m['polymer'], 0.06)
    prism('guard', [(0.62, 0.02), (0.66, -0.3), (0.2, -0.36), (0.14, -0.3), (0.56, -0.25), (0.54, 0.02)], 0.09, gun, m['polymer'], 0.015)
    trigger = empty('trigger', gun, (0, 0.34, 0.02))
    prism('trigger', [(0.0, 0.0), (0.06, -0.01), (0.01, -0.14), (0.04, -0.22), (-0.01, -0.23), (-0.05, -0.12)], 0.07, trigger, m['steel'], 0.01)
    mag = empty('mag', gun)
    prism('mag', [(0.17, -0.02), (-0.18, 0.0), (-0.48, -0.9), (-0.13, -0.92)], 0.19, mag, m['steel'], 0.02)
    prism('floorplate', [(-0.08, -0.9), (-0.55, -0.9), (-0.58, -1.0), (-0.09, -1.02)], 0.29, mag, m['dark'], 0.025)

    right = empty('right', root)
    # palm behind and to the right of the grip, three fingers round the front strap
    capsules('palm', [
        [((0.17, -0.3, -0.02), 0.17), ((0.19, -0.47, -0.5), 0.23)],
        [((0.0, -0.4, 0.02), 0.13), ((0.16, -0.42, -0.35), 0.2)],
        [((0.17, -0.3, -0.05), 0.15), ((0.2, -0.1, -0.3), 0.13)],
    ], right, m['glove'])
    fingers = [[((0.21, -0.28 - i * 0.07, -0.22 - i * 0.21), 0.125), ((0.19, 0.08 - i * 0.09, -0.3 - i * 0.21), 0.112),
                ((-0.03, 0.17 - i * 0.1, -0.33 - i * 0.21), 0.103), ((-0.2, 0.03 - i * 0.1, -0.35 - i * 0.21), 0.092)]
               for i in range(3)]
    for i, f in enumerate(fingers):
        capsules(f'finger{i}', [f], right, m['glove'], 0.022)
    capsules('thumb', [[((0.05, -0.38, -0.08), 0.15), ((-0.2, -0.18, 0.01), 0.115), ((-0.22, 0.18, 0.08), 0.092)]], right, m['glove'])
    index = empty('index', right, (0.2, -0.16, -0.02))
    capsules('index', [[((0, 0, 0), 0.115), ((0.0, 0.38, -0.08), 0.095), ((-0.14, 0.5, -0.13), 0.085), ((-0.2, 0.45, -0.14), 0.078)]], index, m['glove'], 0.022)
    capsules('knuckles', [[((0.29, -0.24, -0.06), 0.1), ((0.29, -0.38, -0.6), 0.11)]], right, m['pad'])
    forearm(right, m, (0.22, -0.55, -0.55), (1.9, -2.4, -3.6))

    left = empty('left', root)  # support hand: only seen bringing the fresh magazine
    capsules('lpalm', [[((-0.2, 0.0, -0.25), 0.2), ((-0.3, -0.2, -0.55), 0.22)]], left, m['glove'])
    for i in range(3):
        capsules(f'lfinger{i}', [[((-0.2 + i * 0.02, 0.05 - i * 0.15, -0.14 - i * 0.04), 0.1), ((0.05, 0.1 - i * 0.16, -0.08 - i * 0.04), 0.085), ((0.16, 0.0 - i * 0.16, -0.02), 0.075)]], left, m['glove'], 0.022)
    capsules('lthumb', [[((-0.3, -0.2, -0.35), 0.13), ((-0.14, -0.3, -0.02), 0.085)]], left, m['glove'])
    forearm(left, m, (-0.34, -0.28, -0.66), (-1.5, -1.2, -2.3))

    muzzle = empty('muzzle', slide, (0, 1.46, 0.34))
    home = Vector((1.75, 4.5, -1.1)) * 0.9  # along the view ray: bigger, same spot
    aim = (math.radians(4), math.radians(-6), math.radians(13))  # pitch, roll, yaw toward the crosshair

    def pose(clip, t):
        at, rot = Vector((0, 0, 0)), Vector((0, 0, 0))
        back = squeeze = 0.0
        drop, hand = 0.0, (-2.2, -0.6, -2.0)
        if clip == 'idle':
            at.z = math.sin(t * 2 * PI) * 0.018
            rot.x = math.sin(t * 2 * PI) * 0.008
        elif clip == 'equip':
            at += Vector(ease([(0, (0.5, -0.3, -1.6)), (0.75, (0, 0, 0.04)), (1, (0, 0, 0))], t))
            rot += Vector(ease([(0, (-0.8, 0.5, 0.2)), (0.75, (0.05, 0, 0)), (1, (0, 0, 0))], t))
            back = ease([(0, 0), (0.55, 0), (0.75, 0.42), (1, 0)], t)
        elif clip == 'attack':
            kick = ease([(0, 0), (0.18, 1), (1, 0)], t)
            at.y -= 0.22 * kick
            at.z += 0.06 * kick
            rot.x += 0.28 * kick
            back = ease([(0, 0), (0.15, 0.44), (0.3, 0.44), (0.7, 0)], t)
            squeeze = ease([(0, 1), (0.35, 1), (1, 0)], t)
        elif clip == 'reload':
            tilt = ease([(0, 0), (0.18, 1), (0.8, 1), (1, 0)], t)
            at += Vector((-0.3, 0, 0.36)) * tilt
            rot += Vector((0.28, -0.4, 0.12)) * tilt
            drop = ease([(0, 0), (0.18, 0), (0.34, 3.6), (0.42, 3.6), (0.56, 0.55), (0.66, 0)], t)
            hand = ease([(0, (-2.2, -0.6, -2.0)), (0.34, (-2.0, -0.4, -1.8)), (0.56, (-0.18, -0.2, -1.15)),
                         (0.66, (0.0, -0.05, -0.62)), (0.72, (-0.05, -0.1, -0.8)), (1, (-2.2, -0.6, -2.0))], t)
            if 0.34 < t < 0.45:
                drop = 3.6  # the empty one has left the screen; the fresh one comes up in the hand
            back = ease([(0, 0), (0.78, 0), (0.83, 0.42), (0.86, 0.42), (0.92, 0)], t)
        elif clip == 'inspect':
            look = ease([(0, 0), (0.16, 1), (0.82, 1), (1, 0)], t)
            at += Vector((-0.55, 0.1, 0.28)) * look
            rot += Vector(ease([(0, (0, 0, 0)), (0.18, (0.15, -0.2, 0.95)), (0.42, (0.2, -0.45, 1.15)),
                                (0.62, (0.1, 1.0, -0.15)), (0.82, (0.15, 1.15, -0.05)), (1, (0, 0, 0))], t))
            back = ease([(0, 0), (0.4, 0), (0.47, 0.3), (0.56, 0.3), (0.62, 0)], t)
        root.location = home + at
        root.rotation_euler = Euler((aim[0] + rot.x, aim[1] + rot.y, aim[2] + rot.z))
        slide.location.y = -back
        trigger.rotation_euler.x = -0.35 * squeeze
        index.rotation_euler.z = 0.1 * squeeze
        mag.location = (0, -0.34 * drop, -0.94 * drop)
        left.location = hand
        # the support arm is hidden outside the reload so it never pokes into other clips
        for o in left.children_recursive:
            o.hide_render = clip != 'reload'

    return pose, muzzle


def butterfly():
    m = materials()
    root = empty('root')
    right = empty('right', root)
    knife = empty('knife', right, (0, 0, 0))  # origin: the pivot pins; the knife lies in the XZ plane

    def handle(name, side, parent, y):
        h = empty(name, parent, (0, y, 0))
        x = side * 0.085
        def bar(x0, x1, z0, z1, mat, depth, bevel):
            outline = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
            verts = [(px, py, pz) for py in (-depth / 2, depth / 2) for px, pz in outline]
            faces = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
            mesh(name, verts, faces, h, mat, bevel)
        bar(x - 0.075, x + 0.075, -1.5, 0.09, m['skin'], 0.09, 0.035)
        for i in range(4):  # the milled windows that make a balisong read as one
            bar(x - 0.035, x + 0.035, -0.34 - i * 0.29, -0.13 - i * 0.29, m['dark'], 0.098, 0.03)
        bar(x - 0.03, x + 0.03, -0.045, 0.015, m['bright'], 0.13, 0.028)  # pivot pin
        return h

    def plate(name, pts, depth, parent, mat, bevel):
        n = len(pts)
        verts = [(x, y, z) for y in (-depth / 2, depth / 2) for x, z in pts]
        faces = [tuple(range(n)), tuple(range(n, 2 * n))[::-1]]
        faces += [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
        return mesh(name, verts, faces, parent, mat, bevel)

    safe = handle('safe', -1, knife, -0.05)
    bite = handle('bite', 1, knife, 0.05)
    blade = empty('blade', knife)
    plate('blade', [(-0.14, -0.05), (-0.13, 0.82), (-0.09, 1.12), (0.0, 1.38), (0.04, 1.38), (0.13, 1.0), (0.155, 0.6), (0.11, 0.2), (0.14, -0.05)], 0.05, blade, m['skin'], 0.012)
    plate('edge', [(0.035, 0.25), (0.09, 0.62), (0.075, 1.02), (0.015, 1.34), (0.04, 1.34), (0.13, 1.0), (0.155, 0.6), (0.11, 0.25)], 0.056, blade, m['bright'], 0.004)
    plate('fuller', [(-0.07, 0.15), (-0.07, 0.8), (-0.04, 0.8), (-0.04, 0.15)], 0.056, blade, m['dark'], 0.01)

    # Right fist, palm toward the camera's left, wrapped round the safe handle below the pivot.
    hold = empty('fist', right, (0, 0, -0.78))
    capsules('palm', [[((0.27, 0.05, -0.05), 0.24), ((0.34, -0.05, -0.5), 0.27)], [((0.16, 0.2, 0.05), 0.15), ((0.2, 0.15, -0.55), 0.18)]], hold, m['glove'])
    for i in range(4):
        z = 0.12 - i * 0.21
        r = 0.118 - i * 0.006
        capsules(f'finger{i}', [[((0.25, 0.14, z - 0.06), r + 0.012), ((-0.02, 0.19, z), r), ((-0.24, 0.04, z), r - 0.008), ((-0.17, -0.13, z - 0.02), r - 0.02)]], hold, m['glove'], 0.022)
    thumb = empty('thumb', hold, (0.3, -0.08, -0.08))
    capsules('thumb', [[((0, 0, 0), 0.165), ((-0.1, -0.09, 0.2), 0.125), ((-0.33, -0.1, 0.27), 0.095)]], thumb, m['glove'], 0.022)
    capsules('knuckles', [[((0.37, -0.1, 0.0), 0.11), ((0.43, -0.16, -0.48), 0.12)]], hold, m['pad'])
    forearm(hold, m, (0.4, -0.08, -0.55), (1.5, -1.0, -2.5))

    tip = empty('tip', blade, (0, 0, 1.4))
    home = Vector((1.72, 4.6, -0.66))

    def pose(clip, t):
        at, tilt = Vector((0, 0, 0)), Vector((0, 0.38, 0))  # y is the roll in the screen plane
        swing = flip = 0.0  # swing: bite handle about the pivot; flip: blade about the pivot
        lift = 0.0  # thumb out of the way while things spin
        if clip == 'idle':
            at.z = math.sin(t * 2 * PI) * 0.02
        elif clip == 'equip':
            at += Vector(ease([(0, (0.6, 0, -1.7)), (0.4, (0, 0, 0.08)), (0.85, (0, 0, -0.03)), (1, (0, 0, 0))], t))
            flip = ease([(0, PI), (0.28, PI), (0.62, 0.0), (1, 0.0)], t)
            swing = ease([(0, 0.0), (0.2, 0.0), (0.55, 2 * PI + 0.25), (0.75, 2 * PI - 0.08), (1, 2 * PI)], t)
            tilt.y += ease([(0, -0.6), (0.6, 0.2), (1, 0)], t)
            lift = ease([(0, 0), (0.25, 1), (0.65, 1), (0.9, 0)], t)
        elif clip in ('attack', 'attack2'):
            s = 1 if clip == 'attack' else -1
            at += Vector(ease([(0, (0, 0, 0)), (0.18, (0.35 * s, -0.1, 0.45)), (0.45, (-1.15 - 0.15 * s, 0.5, 0.15 - 0.25 * s)),
                               (0.62, (-1.2, 0.4, -0.05 - 0.25 * s)), (1, (0, 0, 0))], t))
            tilt += Vector(ease([(0, (0, 0, 0)), (0.18, (0.1, 0.5, 0.3 * s)), (0.45, (-0.5, -1.55, -0.5 * s)),
                                 (0.62, (-0.4, -1.75, -0.4 * s)), (1, (0, 0, 0))], t))
        elif clip == 'inspect':
            at += Vector(ease([(0, (0, 0, 0)), (0.1, (-0.55, 0, 0.35)), (0.9, (-0.55, 0, 0.35)), (1, (0, 0, 0))], t))
            # close, roll, double fan, reopen
            flip = ease([(0, 0), (0.12, 0), (0.24, PI), (0.46, PI), (0.6, 2 * PI), (0.74, 2 * PI), (0.86, 2 * PI), (1, 2 * PI)], t)
            swing = ease([(0, 0), (0.22, 0), (0.36, -2 * PI), (0.46, -2 * PI), (0.6, -2 * PI), (0.66, -2 * PI), (0.86, 2 * PI), (1, 2 * PI)], t)
            tilt.y += ease([(0, 0), (0.2, -0.45), (0.36, 0.5), (0.55, -0.3), (0.75, 0.4), (1, 0)], t)
            tilt.z += ease([(0, 0), (0.6, 0), (0.72, PI * 0.5), (0.84, 0), (1, 0)], t)
            lift = ease([(0, 0), (0.1, 1), (0.88, 1), (1, 0)], t)
        root.location = home + at
        right.rotation_euler = Euler((tilt.x, tilt.y, tilt.z))
        bite.rotation_euler.y = swing
        blade.rotation_euler.y = flip
        thumb.rotation_euler = Euler((0, 0.5 * lift, -0.35 * lift))

    return pose, tip


# clip -> frame count. Counts are spread over the game's own durations, so they set smoothness, not speed.
MODELS = {
    'pistol': (pistol, {'idle': 30, 'equip': 14, 'attack': 10, 'reload': 44, 'inspect': 54}),
    'butterfly': (butterfly, {'idle': 30, 'equip': 16, 'attack': 18, 'attack2': 18, 'inspect': 54}),
}
