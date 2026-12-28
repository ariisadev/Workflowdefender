# Renders a weapon into transparent sprite sheets plus atlas.json. Usage: README.md next to this file.
#   blender -b --factory-startup --disable-autoexec --offline-mode -P tools/weapons/render.py -- pistol
#   blender -b --factory-startup --disable-autoexec --offline-mode -P tools/weapons/render.py -- butterfly --blend my.blend --out local-assets/weapons/butterfly
import argparse
import json
import math
import os
import sys
import tempfile

import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

# The window of the 480x270 first-person view that gets rendered: left edge relative to screen centre, top, size.
WINDOW = {'x': -60, 'y': 40, 'w': 300, 'h': 230}
FOCAL = 270  # pixels on the 270-line screen; matches the game's gun camera
CLIPS = ('idle', 'equip', 'attack', 'attack2', 'reload', 'inspect')
COLUMNS = 8


def args():
    p = argparse.ArgumentParser()
    p.add_argument('model', help='atlas name: pistol, butterfly, or any name with --blend')
    p.add_argument('--blend', help='render a rigged .blend you have the rights to, instead of the built-in model')
    p.add_argument('--out', help='output directory (default: src/weapons/<model>, or local-assets/ with --blend)')
    p.add_argument('--colors', help='JSON {"material name": "#rrggbb"} recolour, for extra skins')
    p.add_argument('--scale', type=float, default=2.0, help='render pixels per screen pixel')
    p.add_argument('--samples', type=int, default=24)
    p.add_argument('--clips', help='comma separated subset, for quick previews')
    a = p.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    if not a.out:
        base = 'local-assets/weapons' if a.blend or a.colors else 'src/weapons'
        a.out = os.path.join(HERE, '..', '..', base, a.model)
    return a


def look_at(obj, at):
    obj.rotation_euler = (Vector(at) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def studio():
    """The camera and lights every weapon is rendered with, so they match each other."""
    scene = bpy.context.scene
    cam = bpy.data.cameras.new('fp')
    cam.sensor_fit, cam.sensor_width = 'HORIZONTAL', 36
    cam.lens = FOCAL * 36 / WINDOW['w']
    cam.shift_x = (WINDOW['x'] + WINDOW['w'] / 2) / WINDOW['w']
    cam.shift_y = -(WINDOW['y'] + WINDOW['h'] / 2 - 135) / WINDOW['w']
    obj = bpy.data.objects.new('fp', cam)
    obj.rotation_euler = (math.pi / 2, 0, 0)
    scene.collection.objects.link(obj)
    scene.camera = obj
    for name, at, color, power in (('key', (-2.5, 0.5, 2.5), (1.0, 1.0, 1.0), 260),
                                   ('rim', (4.5, 6.5, 1.0), (1.0, 1.0, 1.0), 420),
                                   ('fill', (3.5, 0.0, -1.0), (1.0, 1.0, 1.0), 90),
                                   ('top', (0.5, 4.0, 3.5), (1.0, 1.0, 1.0), 160)):
        light = bpy.data.lights.new(name, 'AREA')
        light.color, light.energy, light.size = color, power, 2.0
        lo = bpy.data.objects.new(name, light)
        lo.location = at
        look_at(lo, (1.2, 4.5, -0.8))
        scene.collection.objects.link(lo)
    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.09, 0.08, 0.14, 1)
    scene.world = world


def from_blend(path):
    """An external rig: its own camera and animation; timeline markers named like CLIPS start each clip."""
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(path), use_scripts=False)
    scene = bpy.context.scene
    marks = sorted(scene.timeline_markers, key=lambda m: m.frame)
    spans = {}
    for i, m in enumerate(marks):
        end = marks[i + 1].frame - 1 if i + 1 < len(marks) else scene.frame_end
        if m.name in CLIPS:
            spans[m.name] = (m.frame, end)
    if 'idle' not in spans or not scene.camera:
        sys.exit('the .blend needs a scene camera and a timeline marker named "idle" (plus equip/attack/reload/inspect)')

    def pose(clip, t):
        a, b = spans[clip]
        scene.frame_set(round(a + (b - a) * t))

    return pose, bpy.data.objects.get('muzzle'), {k: b - a + 1 for k, (a, b) in spans.items()}


def recolor(path):
    with open(path) as f:
        colors = json.load(f)
    linear = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    for name, hexa in colors.items():
        mat = bpy.data.materials.get(name)
        if not mat:
            sys.exit(f'no material named {name!r}')
        rgb = [linear(int(hexa[i:i + 2], 16) / 255) for i in (1, 3, 5)]
        nodes = mat.node_tree.nodes
        paint = nodes.get('Cartoon Color')
        socket = paint.inputs[1] if paint else nodes['Principled BSDF'].inputs['Base Color']
        socket.default_value = (*rgb, 1)


def render_pixels(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    shape = (img.size[1], img.size[0], 4)
    bpy.data.images.remove(img)
    return px.reshape(shape)  # rows bottom-up


def content_box(frames):
    """[left, top, width, height] holding every frame's pixels, on even numbers so masks halve cleanly."""
    ys, xs = np.nonzero(np.maximum.reduce([f[:, :, 3] for f in frames]) > 0.004)
    h, w = frames[0].shape[:2]
    if not len(xs):
        sys.exit('a clip rendered nothing: check the camera and the timeline markers')
    x0, x1 = int(xs.min()) & ~1, min(w, (int(xs.max()) + 2) & ~1)
    y0, y1 = int(ys.min()) & ~1, min(h, (int(ys.max()) + 2) & ~1)
    return [x0, h - y1, x1 - x0, y1 - y0]  # numpy rows run bottom-up


def save_sheet(frames, box, path, half=False):
    x0, top, bw, bh = box
    bottom = frames[0].shape[0] - top - bh
    frames = [f[bottom:bottom + bh, x0:x0 + bw] for f in frames]
    h, w = frames[0].shape[:2]
    rows = math.ceil(len(frames) / COLUMNS)
    sheet = np.zeros((rows * h, COLUMNS * w, 4), np.float32)
    for i, f in enumerate(frames):
        y = (rows - 1 - i // COLUMNS) * h
        x = (i % COLUMNS) * w
        sheet[y:y + h, x:x + w] = f
    covered = float((sheet[:, :, 3] > 0.02).mean())
    if not 0.001 < covered < 0.98:
        sys.exit(f'{path}: {covered:.1%} of the sheet is opaque; expected a weapon on a transparent background')
    img = bpy.data.images.new('sheet', COLUMNS * w, rows * h, alpha=True)
    img.pixels.foreach_set(sheet.ravel())
    if half:  # masks only say where the finish goes, so half resolution is plenty
        img.scale(img.size[0] // 2, img.size[1] // 2)
    img.filepath_raw, img.file_format = path, 'PNG'
    img.save()
    bpy.data.images.remove(img)


def mask_materials():
    """Swap to flat materials: white where the finish goes, a hole everywhere else."""
    def flat(name, kind):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nodes, links = m.node_tree.nodes, m.node_tree.links
        nodes.remove(nodes['Principled BSDF'])
        node = nodes.new(kind)
        if kind == 'ShaderNodeEmission':
            node.inputs['Color'].default_value = (1, 1, 1, 1)
        links.new(node.outputs[0], nodes['Material Output'].inputs['Surface'])
        return m

    white, hole = flat('mask-white', 'ShaderNodeEmission'), flat('mask-hole', 'ShaderNodeHoldout')
    saved = []
    for o in bpy.context.scene.objects:
        for slot in getattr(o, 'material_slots', []):
            saved.append((slot, slot.material))
            slot.material = white if slot.material and slot.material.name == 'skin' else hole
    return saved


def main():
    a = args()
    if a.blend:
        pose, muzzle, counts = from_blend(a.blend)
    else:
        import poc_models
        if a.model not in poc_models.MODELS:
            sys.exit(f'no built-in model {a.model!r}; have {sorted(poc_models.MODELS)} or pass --blend')
        bpy.ops.wm.read_factory_settings(use_empty=True)
        build, counts = poc_models.MODELS[a.model]
        studio()
        pose, muzzle = build()
    if a.colors:
        recolor(a.colors)

    scene = bpy.context.scene
    r = scene.render
    r.engine = 'BLENDER_EEVEE'
    scene.eevee.taa_render_samples = a.samples
    r.resolution_x, r.resolution_y = round(WINDOW['w'] * a.scale), round(WINDOW['h'] * a.scale)
    r.resolution_percentage = 100
    r.film_transparent = True
    r.image_settings.file_format, r.image_settings.color_mode = 'PNG', 'RGBA'
    scene.view_settings.view_transform = 'Standard'

    os.makedirs(a.out, exist_ok=True)
    atlas = {'version': 1, 'frame': [r.resolution_x, r.resolution_y], 'columns': COLUMNS, 'window': WINDOW, 'clips': {}}
    wanted = a.clips.split(',') if a.clips else list(counts)
    tinted = any(s.material and s.material.name == 'skin' for o in scene.objects for s in getattr(o, 'material_slots', []))
    with tempfile.TemporaryDirectory() as tmp:
        frame = os.path.join(tmp, 'f.png')
        for clip in wanted:
            n = counts[clip]
            images, masks, points = [], [], []
            for i in range(n):
                # idle loops, so it stops one step short of its start; the others end on their last pose
                pose(clip, i / n if clip == 'idle' else i / max(1, n - 1))
                bpy.context.view_layer.update()
                if muzzle:
                    u = world_to_camera_view(scene, scene.camera, muzzle.matrix_world.translation)
                    points.append([round(WINDOW['x'] + u.x * WINDOW['w'], 1), round(WINDOW['y'] + (1 - u.y) * WINDOW['h'], 1)])
                images.append(render_pixels(frame))
                if tinted:
                    saved = mask_materials()
                    scene.eevee.taa_render_samples = 8
                    masks.append(render_pixels(frame))
                    scene.eevee.taa_render_samples = a.samples
                    for slot, mat in saved:
                        slot.material = mat
            entry = {'frames': n, 'file': f'{clip}.png', 'box': content_box(images)}
            save_sheet(images, entry['box'], os.path.join(a.out, entry['file']))
            if masks:
                entry['mask'] = f'{clip}.mask.png'
                save_sheet(masks, entry['box'], os.path.join(a.out, entry['mask']), half=True)
            if points:
                entry['muzzle'] = points
            atlas['clips'][clip] = entry
            print(f'[weapons] {a.model}/{clip}: {n} frames')
    with open(os.path.join(a.out, 'atlas.json'), 'w') as f:
        json.dump(atlas, f, separators=(',', ':'))


main()
