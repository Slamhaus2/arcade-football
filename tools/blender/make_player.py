"""Builds the PS1-style football player and exports it as a GLB.

Run (no Blender window needed):
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python tools/blender/make_player.py -- <out.glb> [preview_dir]

The body is rigid-skinned, the way PS1 games did it: every body part is a separate
low-poly piece weighted 100% to one bone, so joints "break" a little when bent.
The character stands on z=0 facing -Y (Blender's front view); in the exported glTF
that becomes y-up, facing +Z.

Material names matter: the game recolours "Jersey", "Pants", "Helmet" and "Trim"
per team.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else "player.glb")
PREVIEW = os.path.abspath(argv[1]) if len(argv) > 1 else None

# ---------------------------------------------------------------- scene reset
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24

# ---------------------------------------------------------------- materials
MATS = {
    "Jersey": (0.75, 0.10, 0.10),
    "Pants": (0.85, 0.85, 0.85),
    "Helmet": (0.75, 0.10, 0.10),
    "Trim": (0.95, 0.95, 0.95),
    "Skin": (0.62, 0.42, 0.30),
    "Mask": (0.55, 0.55, 0.58),
    "Shoe": (0.08, 0.08, 0.08),
    "Number": (0.95, 0.95, 0.95),   # textured in the game with the player's number
}
mat_index = {}
materials = []
for i, (name, rgb) in enumerate(MATS.items()):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1.0)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Roughness"].default_value = 1.0
    materials.append(m)
    mat_index[name] = i

# ---------------------------------------------------------------- skeleton
# name: (head, tail, parent)
BONES = {
    "hips": ((0, 0, 0.95), (0, 0, 1.05), None),
    "spine": ((0, 0, 1.05), (0, 0, 1.52), "hips"),
    "head": ((0, 0, 1.55), (0, 0, 1.86), "spine"),
    "upperarm.L": ((0.31, 0, 1.47), (0.31, 0, 1.18), "spine"),
    "forearm.L": ((0.31, 0, 1.18), (0.31, 0, 0.92), "upperarm.L"),
    "upperarm.R": ((-0.31, 0, 1.47), (-0.31, 0, 1.18), "spine"),
    "forearm.R": ((-0.31, 0, 1.18), (-0.31, 0, 0.92), "upperarm.R"),
    "thigh.L": ((0.11, 0, 0.95), (0.11, 0, 0.50), "hips"),
    "shin.L": ((0.11, 0, 0.50), (0.11, 0, 0.06), "thigh.L"),
    "thigh.R": ((-0.11, 0, 0.95), (-0.11, 0, 0.50), "hips"),
    "shin.R": ((-0.11, 0, 0.50), (-0.11, 0, 0.06), "thigh.R"),
}

arm_data = bpy.data.armatures.new("Rig")
rig = bpy.data.objects.new("Rig", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, (h, t, parent) in BONES.items():
    eb = arm_data.edit_bones.new(name)
    eb.head, eb.tail = Vector(h), Vector(t)
    eb.roll = 0
    if parent:
        eb.parent = arm_data.edit_bones[parent]
        eb.use_connect = False
bpy.ops.object.mode_set(mode="OBJECT")

# ---------------------------------------------------------------- mesh parts
# Two bodies share the rig: "Player" and a stockier "Lineman". The game shows one.
bone_ids = {name: i for i, name in enumerate(BONES)}


def build_body(obj_name, bulk):
    """bulk: 0 = skill player, 1 = lineman (wider torso, gut, thicker limbs)."""
    bm = bmesh.new()
    deform = bm.verts.layers.deform.verify()
    uv = bm.loops.layers.uv.verify()

    def _finish(verts, faces, mat, bone, uvs=None):
        vs = [bm.verts.new(v) for v in verts]
        for v in vs:
            v[deform][bone_ids[bone]] = 1.0
        for f in faces:
            face = bm.faces.new([vs[i] for i in f])
            face.material_index = mat_index[mat]
            if uvs:
                for loop, i in zip(face.loops, f):
                    loop[uv].uv = uvs[i]

    def box(center, size, mat, bone, taper=(1.0, 1.0)):
        """Box; taper scales the top face's x and y (for tapered torsos/limbs)."""
        cx, cy, cz = center
        sx, sy, sz = (s / 2 for s in size)
        verts = []
        for z, (tx, ty) in ((-sz, (1, 1)), (sz, taper)):
            for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                verts.append((cx + x * sx * tx, cy + y * sy * ty, cz + z))
        faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        _finish(verts, faces, mat, bone)

    def limb(top, bottom, r_top, r_bot, mat, bone, sides=5):
        """Low-poly prism between two points on the same vertical."""
        verts = []
        for (x, y, z), r in ((top, r_top), (bottom, r_bot)):
            for i in range(sides):
                a = 2 * math.pi * i / sides + math.pi / sides
                verts.append((x + r * math.cos(a), y + r * math.sin(a), z))
        faces = [tuple(range(sides)), tuple(reversed(range(sides, 2 * sides)))]
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((i, sides + i, sides + j, j))
        _finish(verts, faces, mat, bone)

    def blob(center, radii, mat, bone, rings=4, segs=8):
        """Low-poly ellipsoid (helmet, gut)."""
        cx, cy, cz = center
        rx, ry, rz = radii
        verts = [(cx, cy, cz + rz)]
        for r in range(1, rings):
            phi = math.pi * r / rings
            for s_ in range(segs):
                th = 2 * math.pi * s_ / segs
                verts.append((cx + rx * math.sin(phi) * math.cos(th),
                              cy + ry * math.sin(phi) * math.sin(th),
                              cz + rz * math.cos(phi)))
        verts.append((cx, cy, cz - rz))
        faces = []
        for s_ in range(segs):
            faces.append((0, 1 + s_, 1 + (s_ + 1) % segs))
        for r in range(rings - 2):
            a, b = 1 + r * segs, 1 + (r + 1) * segs
            for s_ in range(segs):
                t = (s_ + 1) % segs
                faces.append((a + s_, b + s_, b + t, a + t))
        last = len(verts) - 1
        base = 1 + (rings - 2) * segs
        for s_ in range(segs):
            faces.append((base + s_, last, base + (s_ + 1) % segs))
        _finish(verts, faces, mat, bone)

    def number_panel(y, z0, z1, w, back):
        """A flat quad just off the torso; u runs left to right as seen by the viewer."""
        verts = [(-w, y, z0), (w, y, z0), (w, y, z1), (-w, y, z1)]
        if back:
            uvs = [(1, 0), (0, 0), (0, 1), (1, 1)]
            _finish(verts, [(3, 2, 1, 0)], "Number", "spine", uvs)
        else:
            uvs = [(0, 0), (1, 0), (1, 1), (0, 1)]
            _finish(verts, [(0, 1, 2, 3)], "Number", "spine", uvs)

    k = 1 + 0.22 * bulk      # torso width
    d = 1 + 0.25 * bulk      # torso depth
    t = 1 + 0.25 * bulk      # limb thickness
    # torso + pads
    box((0, 0, 0.97), (0.34 * k, 0.22 * d, 0.18), "Pants", "hips")
    box((0, 0, 1.22), (0.40 * k, 0.24 * d, 0.34), "Jersey", "spine", taper=(1.25, 1.15))
    box((0, 0, 1.47), (0.66 * (1 + 0.12 * bulk), 0.34 * d, 0.14), "Jersey", "spine", taper=(0.80, 0.85))   # shoulder pads
    if bulk:
        blob((0, -0.07, 1.06), (0.21, 0.19, 0.13), "Jersey", "spine", rings=4, segs=6)  # the gut
    front = -0.138 * d - 0.008  # just in front of the tapered chest
    number_panel(front, 1.24 if bulk else 1.20, 1.38, 0.10 * k, back=False)
    number_panel(0.138 * d + 0.006, 1.08, 1.38, 0.13 * k, back=True)
    box((0, 0, 1.56), (0.10 * k, 0.10 * k, 0.06), "Skin", "head")                            # neck
    # helmet + facemask
    blob((0, 0.01, 1.70), (0.15, 0.17, 0.16), "Helmet", "head")
    box((0, -0.165, 1.64), (0.20, 0.05, 0.10), "Mask", "head")
    # arms
    for side, sgn in (("L", 1), ("R", -1)):
        x = 0.31 * sgn
        limb((x, 0, 1.49), (x, 0, 1.18), 0.075 * t, 0.06 * t, "Jersey", f"upperarm.{side}")
        limb((x, 0, 1.18), (x, 0, 0.97), 0.055 * t, 0.045 * t, "Skin", f"forearm.{side}")
        box((x, 0, 0.92), (0.07 * t, 0.08 * t, 0.09), "Skin", f"forearm.{side}")             # hand
    # legs
    for side, sgn in (("L", 1), ("R", -1)):
        x = 0.11 * sgn
        limb((x, 0, 0.95), (x, 0, 0.50), 0.10 * t, 0.075 * t, "Pants", f"thigh.{side}")
        limb((x, 0, 0.50), (x, 0, 0.10), 0.07 * t, 0.055 * t, "Trim", f"shin.{side}")       # socks
        box((x, -0.05, 0.05), (0.11 * t, 0.26, 0.10), "Shoe", f"shin.{side}")

    mesh = bpy.data.meshes.new(obj_name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    ob = bpy.data.objects.new(obj_name, mesh)
    scene.collection.objects.link(ob)
    for m in materials:
        mesh.materials.append(m)
    for name in BONES:
        ob.vertex_groups.new(name=name)
    for poly in mesh.polygons:
        poly.use_smooth = False
    ob.parent = rig
    mod = ob.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    return ob


body = build_body("Player", 0)
lineman = build_body("Lineman", 1)

# ---------------------------------------------------------------- posing helpers
# Angles are given around WORLD axes of the rest pose and converted to each bone's
# local space, so nobody has to remember bone rolls.
#   pitch: around world X. A bone hanging DOWN swings its tip BACK for +deg;
#          a bone pointing UP tips FORWARD for +deg.
#   roll:  around world Y (sideways). For an arm hanging down on the left (+X)
#          side, -deg raises it out to the side; mirror for the right.
#   yaw:   around world Z (twist).
bones_rest = {b.name: b.matrix_local.to_3x3() for b in arm_data.bones}


def q_world(bone, axis, deg):
    local_axis = bones_rest[bone].inverted() @ Vector(axis)
    return Quaternion(local_axis.normalized(), math.radians(deg))


def pose_rot(bone, pitch=0.0, roll=0.0, yaw=0.0):
    return (q_world(bone, (0, 0, 1), yaw) @ q_world(bone, (0, 1, 0), roll)
            @ q_world(bone, (1, 0, 0), pitch))


def pose_loc(bone, world_offset):
    return bones_rest[bone].inverted() @ Vector(world_offset)


def apply_pose(pose):
    """pose: {bone: dict(pitch=, roll=, yaw=, loc=)}; unspecified bones are reset."""
    for pb in rig.pose.bones:
        spec = pose.get(pb.name, {})
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = pose_rot(pb.name, spec.get("pitch", 0), spec.get("roll", 0), spec.get("yaw", 0))
        pb.location = pose_loc(pb.name, spec.get("loc", (0, 0, 0)))


def key_pose(frame):
    for pb in rig.pose.bones:
        pb.keyframe_insert("rotation_quaternion", frame=frame)
        pb.keyframe_insert("location", frame=frame)


def mirror(pose):
    out = {}
    for name, spec in pose.items():
        if name.endswith(".L"):
            n = name[:-2] + ".R"
        elif name.endswith(".R"):
            n = name[:-2] + ".L"
        else:
            n = name
        s = dict(spec)
        if "roll" in s:
            s["roll"] = -s["roll"]
        if "yaw" in s:
            s["yaw"] = -s["yaw"]
        out[n] = s
    return out


def arms_relaxed():
    return {"upperarm.L": {"roll": -8}, "upperarm.R": {"roll": 8},
            "forearm.L": {"pitch": -15}, "forearm.R": {"pitch": -15}}


# ---------------------------------------------------------------- poses
IDLE = {**arms_relaxed(), "spine": {"pitch": 4}}
IDLE_BREATH = {"upperarm.L": {"roll": -11}, "upperarm.R": {"roll": 11},
               "forearm.L": {"pitch": -18}, "forearm.R": {"pitch": -18},
               "spine": {"pitch": 1}, "head": {"pitch": 4}}

# Upright "ready" crouch (QB in shotgun, receivers, DBs)
READY = {
    "hips": {"loc": (0, 0.06, -0.14)},
    "spine": {"pitch": 28},
    "head": {"pitch": -22},
    "thigh.L": {"pitch": -30}, "shin.L": {"pitch": 45},
    "thigh.R": {"pitch": -30}, "shin.R": {"pitch": 45},
    "upperarm.L": {"pitch": -25, "roll": -10}, "forearm.L": {"pitch": -40},
    "upperarm.R": {"pitch": -25, "roll": 10}, "forearm.R": {"pitch": -40},
}

READY_SETTLE = {  # a small bounce on the balls of the feet
    **READY,
    "hips": {"loc": (0, 0.06, -0.11)},
    "thigh.L": {"pitch": -25}, "shin.L": {"pitch": 38},
    "thigh.R": {"pitch": -25}, "shin.R": {"pitch": 38},
    "upperarm.L": {"pitch": -28, "roll": -10}, "forearm.L": {"pitch": -44},
    "upperarm.R": {"pitch": -28, "roll": 10}, "forearm.R": {"pitch": -44},
}

# Three-point stance (linemen): low, back flat, right hand on the turf
STANCE = {
    "hips": {"loc": (0, 0.12, -0.40)},
    "spine": {"pitch": 75},
    "head": {"pitch": -60},
    "thigh.L": {"pitch": -85}, "shin.L": {"pitch": 90},
    "thigh.R": {"pitch": -70, "roll": 0}, "shin.R": {"pitch": 95},
    "upperarm.R": {"pitch": -5, "roll": 5}, "forearm.R": {"pitch": 0},
    "upperarm.L": {"pitch": -40, "roll": -10}, "forearm.L": {"pitch": -60},
}

RUN_A = {  # left leg forward, right arm forward; hips and shoulders twist against each other
    "spine": {"pitch": 14, "yaw": 12},
    "head": {"pitch": -10},
    "hips": {"yaw": -5, "loc": (0, 0, -0.03)},
    "thigh.L": {"pitch": -45}, "shin.L": {"pitch": 30},
    "thigh.R": {"pitch": 30}, "shin.R": {"pitch": 70},
    "upperarm.R": {"pitch": -45, "roll": 8}, "forearm.R": {"pitch": -80},
    "upperarm.L": {"pitch": 40, "roll": -8}, "forearm.L": {"pitch": -60},
}
RUN_PASS = {  # legs passing under the body, highest point
    "spine": {"pitch": 12},
    "head": {"pitch": -8},
    "hips": {"loc": (0, 0, 0.03)},
    "thigh.L": {"pitch": 5}, "shin.L": {"pitch": 40},
    "thigh.R": {"pitch": -15}, "shin.R": {"pitch": 95},
    "upperarm.R": {"pitch": 0, "roll": 8}, "forearm.R": {"pitch": -75},
    "upperarm.L": {"pitch": 0, "roll": -8}, "forearm.L": {"pitch": -75},
}

THROW_COCK = {
    **READY,
    "spine": {"pitch": 10, "yaw": 35},
    "upperarm.R": {"pitch": 0, "roll": 95}, "forearm.R": {"pitch": -100},
    "upperarm.L": {"pitch": -70, "roll": -10}, "forearm.L": {"pitch": -20},
}
THROW_RELEASE = {
    **READY,
    "spine": {"pitch": 25, "yaw": -30},
    "upperarm.R": {"pitch": -120, "roll": 10}, "forearm.R": {"pitch": -20},
    "upperarm.L": {"pitch": 20, "roll": -15}, "forearm.L": {"pitch": -50},
}
THROW_FOLLOW = {
    **READY,
    "spine": {"pitch": 35, "yaw": -35},
    "upperarm.R": {"pitch": -60, "roll": -20}, "forearm.R": {"pitch": -20},
    "upperarm.L": {"pitch": 30, "roll": -15}, "forearm.L": {"pitch": -50},
}

# Catching. Arms raised past horizontal: a NEGATIVE roll on the left arm brings the hand in
# toward the middle (the opposite of a hanging arm).
LIGHT_KNEES = {
    "hips": {"loc": (0, 0.03, -0.07)},
    "thigh.L": {"pitch": -18}, "shin.L": {"pitch": 30},
    "thigh.R": {"pitch": -14}, "shin.R": {"pitch": 26},
}
REACH_START = {
    **LIGHT_KNEES,
    "spine": {"pitch": 10},
    "head": {"pitch": -12},
    "upperarm.L": {"pitch": -60, "roll": 6}, "forearm.L": {"pitch": -45},
    "upperarm.R": {"pitch": -60, "roll": -6}, "forearm.R": {"pitch": -45},
}
REACH = {  # hands up and out in front of the face, thumbs together
    **LIGHT_KNEES,
    "spine": {"pitch": 6},
    "head": {"pitch": -20},
    "upperarm.L": {"pitch": -106, "roll": -28}, "forearm.L": {"pitch": -28},
    "upperarm.R": {"pitch": -106, "roll": 28}, "forearm.R": {"pitch": -28},
}
SNAG = {  # the ball hits his hands: elbows give a little, knees soak it up
    "hips": {"loc": (0, 0.04, -0.12)},
    "thigh.L": {"pitch": -26}, "shin.L": {"pitch": 42},
    "thigh.R": {"pitch": -20}, "shin.R": {"pitch": 36},
    "spine": {"pitch": 14},
    "head": {"pitch": -8},
    "upperarm.L": {"pitch": -94, "roll": -24}, "forearm.L": {"pitch": -45},
    "upperarm.R": {"pitch": -94, "roll": 24}, "forearm.R": {"pitch": -45},
}
GATHER = {  # pulled into the chest, hunched over it
    "hips": {"loc": (0, 0.04, -0.10)},
    "thigh.L": {"pitch": -24}, "shin.L": {"pitch": 38},
    "thigh.R": {"pitch": -18}, "shin.R": {"pitch": 32},
    "spine": {"pitch": 20},
    "head": {"pitch": 5},
    "upperarm.L": {"pitch": -30, "roll": 12}, "forearm.L": {"pitch": -115},
    "upperarm.R": {"pitch": -30, "roll": -12}, "forearm.R": {"pitch": -115},
}
# the ball tucked high and tight under the right arm, the left hand covering it
TUCK_R = {"upperarm.R": {"pitch": -12, "roll": 4}, "forearm.R": {"pitch": -100, "yaw": 25}}
TUCK = {
    **LIGHT_KNEES,
    "spine": {"pitch": 12},
    "head": {"pitch": -8},
    **TUCK_R,
    "upperarm.L": {"pitch": -35, "roll": 22}, "forearm.L": {"pitch": -95},
}


def carry(pose):
    """A running pose with the ball tucked away: the right arm stops pumping."""
    out = dict(pose)
    out.update(TUCK_R)
    return out


# Going up for the ball ("play the ball"): load, jump with both hands high, land
LEAP_LOAD = {
    "hips": {"loc": (0, 0.05, -0.22)},
    "spine": {"pitch": 24},
    "head": {"pitch": -15},
    "thigh.L": {"pitch": -50}, "shin.L": {"pitch": 75},
    "thigh.R": {"pitch": -45}, "shin.R": {"pitch": 70},
    "upperarm.L": {"pitch": 35, "roll": -8}, "forearm.L": {"pitch": -20},
    "upperarm.R": {"pitch": 35, "roll": 8}, "forearm.R": {"pitch": -20},
}
LEAP_UP = {
    "hips": {"loc": (0, 0, 0.38)},
    "spine": {"pitch": -4},
    "head": {"pitch": -30},
    "thigh.L": {"pitch": -45}, "shin.L": {"pitch": 75},
    "thigh.R": {"pitch": -8}, "shin.R": {"pitch": 35},
    "upperarm.L": {"pitch": -168, "roll": -6}, "forearm.L": {"pitch": -12},
    "upperarm.R": {"pitch": -168, "roll": 6}, "forearm.R": {"pitch": -12},
}
LEAP_LAND = {**GATHER, "hips": {"loc": (0, 0.04, -0.2)},
             "thigh.L": {"pitch": -45}, "shin.L": {"pitch": 70},
             "thigh.R": {"pitch": -38}, "shin.R": {"pitch": 62}}

BLOCK = {
    "hips": {"loc": (0, 0.05, -0.15)},
    "spine": {"pitch": 35},
    "head": {"pitch": -30},
    "thigh.L": {"pitch": -45}, "shin.L": {"pitch": 50},
    "thigh.R": {"pitch": 10}, "shin.R": {"pitch": 30},
    "upperarm.L": {"pitch": -75, "roll": 10}, "forearm.L": {"pitch": -30},
    "upperarm.R": {"pitch": -75, "roll": -10}, "forearm.R": {"pitch": -30},
}

BLOCK_B = {  # the other foot driving, hands punching again
    **BLOCK,
    "hips": {"loc": (0, 0.05, -0.13)},
    "thigh.L": {"pitch": 10}, "shin.L": {"pitch": 30},
    "thigh.R": {"pitch": -45}, "shin.R": {"pitch": 50},
    "upperarm.L": {"pitch": -85, "roll": 10}, "forearm.L": {"pitch": -15},
    "upperarm.R": {"pitch": -65, "roll": -10}, "forearm.R": {"pitch": -45},
}

DIVE_LAUNCH = {  # pushing off, already reaching
    "hips": {"pitch": 35, "loc": (0, -0.12, -0.2)},
    "head": {"pitch": -35},
    "thigh.L": {"pitch": -50}, "shin.L": {"pitch": 60},
    "thigh.R": {"pitch": 30}, "shin.R": {"pitch": 15},
    "upperarm.L": {"pitch": -130, "roll": -12}, "forearm.L": {"pitch": -15},
    "upperarm.R": {"pitch": -130, "roll": 12}, "forearm.R": {"pitch": -15},
}

# Diving tackle: body nearly flat, arms reaching forward
DIVE = {
    "hips": {"pitch": 75, "loc": (0, -0.35, -0.55)},
    "head": {"pitch": -55},
    "upperarm.L": {"pitch": -165, "roll": -12}, "forearm.L": {"pitch": -10},
    "upperarm.R": {"pitch": -165, "roll": 12}, "forearm.R": {"pitch": -10},
    "thigh.L": {"pitch": 10}, "thigh.R": {"pitch": 25}, "shin.R": {"pitch": 30},
}

# Flat on his back
DOWN = {
    "hips": {"pitch": -88, "loc": (0, 0.05, -0.80)},
    "head": {"pitch": 15},
    "upperarm.L": {"roll": -60}, "forearm.L": {"pitch": -30},
    "upperarm.R": {"roll": 60}, "forearm.R": {"pitch": -30},
    "thigh.L": {"pitch": -20}, "shin.L": {"pitch": 35},
    "thigh.R": {"pitch": 5},
}


# Juke: plant the outside foot and throw the body the other way
JUKE_PLANT = {
    "hips": {"loc": (0, 0, -0.14)},
    "spine": {"pitch": 18, "roll": 20},
    "head": {"pitch": -12, "roll": -10},
    "thigh.R": {"pitch": -10, "roll": 28}, "shin.R": {"pitch": 25},
    "thigh.L": {"pitch": -35}, "shin.L": {"pitch": 55},
    "upperarm.R": {"pitch": -50, "roll": 10}, "forearm.R": {"pitch": -85},
    "upperarm.L": {"pitch": 10, "roll": -50}, "forearm.L": {"pitch": -30},
}
JUKE_CUT = {
    **RUN_PASS,
    "spine": {"pitch": 14, "roll": -12},
}

# Spin move: the whole body turns a full circle on the hips


def spin_pose(deg):
    pose = dict(RUN_PASS)
    pose["hips"] = {"yaw": deg, "loc": (0, 0, -0.06)}
    pose["upperarm.L"] = {"pitch": -20, "roll": -55}
    pose["upperarm.R"] = {"pitch": -50, "roll": 10}
    pose["forearm.R"] = {"pitch": -85}
    return pose


# Late hit: jolted, flung backwards, flat on his back
KNOCK_JOLT = {
    "spine": {"pitch": -25},
    "head": {"pitch": 35},
    "upperarm.L": {"pitch": -110, "roll": -40}, "forearm.L": {"pitch": -20},
    "upperarm.R": {"pitch": -110, "roll": 40}, "forearm.R": {"pitch": -20},
    "thigh.L": {"pitch": -25}, "shin.L": {"pitch": 20},
}
KNOCK_AIR = {
    "hips": {"pitch": -50, "loc": (0, 0.1, 0.05)},
    "head": {"pitch": 30},
    "upperarm.L": {"pitch": -150, "roll": -50}, "forearm.L": {"pitch": -10},
    "upperarm.R": {"pitch": -150, "roll": 50}, "forearm.R": {"pitch": -10},
    "thigh.L": {"pitch": -55}, "shin.L": {"pitch": 40},
    "thigh.R": {"pitch": -35}, "shin.R": {"pitch": 20},
}

# Passing windup: ball cocked well back, held there until the button is let go
WINDUP = {
    **READY,
    "spine": {"pitch": 6, "yaw": 50},
    "head": {"pitch": -15, "yaw": -40},
    "upperarm.R": {"pitch": 30, "roll": 85}, "forearm.R": {"roll": 85},
    "upperarm.L": {"pitch": -80, "roll": -15}, "forearm.L": {"pitch": -15},
    "thigh.R": {"pitch": 15}, "shin.R": {"pitch": 30},
}

# Kick: plant the left foot with the right leg drawn back, swing through, follow up high
KICK_PLANT = {
    "spine": {"pitch": 8},
    "head": {"pitch": -20},
    "hips": {"loc": (0, 0, -0.06)},
    "thigh.L": {"pitch": -20}, "shin.L": {"pitch": 25},
    "thigh.R": {"pitch": 45}, "shin.R": {"pitch": 95},
    "upperarm.L": {"pitch": -30, "roll": -70}, "forearm.L": {"pitch": -20},
    "upperarm.R": {"pitch": 20, "roll": 60}, "forearm.R": {"pitch": -20},
}
KICK_STRIKE = {
    "spine": {"pitch": -8},
    "head": {"pitch": -10},
    "hips": {"loc": (0, 0, -0.02)},
    "thigh.L": {"pitch": -5}, "shin.L": {"pitch": 10},
    "thigh.R": {"pitch": -70}, "shin.R": {"pitch": 15},
    "upperarm.L": {"pitch": -60, "roll": -75}, "forearm.L": {"pitch": -20},
    "upperarm.R": {"pitch": 35, "roll": 55}, "forearm.R": {"pitch": -20},
}
KICK_FOLLOW = {
    "spine": {"pitch": -18},
    "head": {"pitch": 0},
    "hips": {"loc": (0, 0, 0.04)},
    "thigh.L": {"pitch": 5}, "shin.L": {"pitch": 5},
    "thigh.R": {"pitch": -115}, "shin.R": {"pitch": 5},
    "upperarm.L": {"pitch": -80, "roll": -60}, "forearm.L": {"pitch": -20},
    "upperarm.R": {"pitch": 45, "roll": 50}, "forearm.R": {"pitch": -20},
}

# Sprint (turbo): leaning harder, longer strides, arms pumping
SPRINT_A = {
    "spine": {"pitch": 26, "yaw": 14},
    "head": {"pitch": -22, "yaw": -8},
    "hips": {"yaw": -6, "loc": (0, -0.02, -0.06)},
    "thigh.L": {"pitch": -65}, "shin.L": {"pitch": 40},
    "thigh.R": {"pitch": 40}, "shin.R": {"pitch": 85},
    "upperarm.R": {"pitch": -65, "roll": 8}, "forearm.R": {"pitch": -85},
    "upperarm.L": {"pitch": 55, "roll": -8}, "forearm.L": {"pitch": -55},
}
SPRINT_PASS = {
    "spine": {"pitch": 24},
    "head": {"pitch": -20},
    "hips": {"loc": (0, -0.02, 0.02)},
    "thigh.L": {"pitch": 0}, "shin.L": {"pitch": 50},
    "thigh.R": {"pitch": -25}, "shin.R": {"pitch": 110},
    "upperarm.R": {"pitch": 0, "roll": 8}, "forearm.R": {"pitch": -80},
    "upperarm.L": {"pitch": 0, "roll": -8}, "forearm.L": {"pitch": -80},
}

# Wrap-up tackle: reach, drive through, go down on top, kneel, back up
TACKLE_REACH = {
    "hips": {"loc": (0, -0.05, -0.18)},
    "spine": {"pitch": 45},
    "head": {"pitch": -35},
    "thigh.L": {"pitch": -55}, "shin.L": {"pitch": 60},
    "thigh.R": {"pitch": 25}, "shin.R": {"pitch": 40},
    "upperarm.L": {"pitch": -85, "roll": 25}, "forearm.L": {"pitch": -45},
    "upperarm.R": {"pitch": -85, "roll": -25}, "forearm.R": {"pitch": -45},
}
TACKLE_DRIVE = {
    "hips": {"pitch": 40, "loc": (0, -0.25, -0.35)},
    "head": {"pitch": -40},
    "thigh.L": {"pitch": -10}, "shin.L": {"pitch": 50},
    "thigh.R": {"pitch": 40}, "shin.R": {"pitch": 20},
    "upperarm.L": {"pitch": -110, "roll": 35}, "forearm.L": {"pitch": -70},
    "upperarm.R": {"pitch": -110, "roll": -35}, "forearm.R": {"pitch": -70},
}
TACKLE_LAND = {
    "hips": {"pitch": 80, "loc": (0, -0.45, -0.70)},
    "head": {"pitch": -50},
    "thigh.L": {"pitch": 5}, "shin.L": {"pitch": 30},
    "thigh.R": {"pitch": 15}, "shin.R": {"pitch": 45},
    "upperarm.L": {"pitch": -130, "roll": 35}, "forearm.L": {"pitch": -70},
    "upperarm.R": {"pitch": -130, "roll": -35}, "forearm.R": {"pitch": -70},
}

# On one knee (getting up)
KNEEL = {
    "hips": {"loc": (0, 0.05, -0.42)},
    "spine": {"pitch": 15},
    "head": {"pitch": -10},
    "thigh.L": {"pitch": -85}, "shin.L": {"pitch": 85},
    "thigh.R": {"pitch": 5}, "shin.R": {"pitch": 95},
    "upperarm.L": {"pitch": -30, "roll": -10}, "forearm.L": {"pitch": -50},
    "upperarm.R": {"pitch": 10, "roll": 10}, "forearm.R": {"pitch": -20},
}
# Sitting up off his back, hands pushing on the turf
SIT_UP = {
    "hips": {"pitch": -35, "loc": (0, 0.15, -0.78)},
    "spine": {"pitch": 45},
    "head": {"pitch": -10},
    "thigh.L": {"pitch": -80}, "shin.L": {"pitch": 110},
    "thigh.R": {"pitch": -60}, "shin.R": {"pitch": 80},
    "upperarm.L": {"pitch": 40, "roll": -20}, "forearm.L": {"pitch": 0},
    "upperarm.R": {"pitch": 40, "roll": 20}, "forearm.R": {"pitch": 0},
}

# Handoff: the QB turns and pushes the ball into the back's belly
HAND_OUT = {
    **READY,
    "spine": {"pitch": 20, "yaw": 25},
    "upperarm.R": {"pitch": -70, "roll": -15}, "forearm.R": {"pitch": -15},
    "upperarm.L": {"pitch": -60, "roll": 15}, "forearm.L": {"pitch": -30},
}

# ---------------------------------------------------------------- celebrations (after the whistle)
# Arms raised past horizontal: +roll on the left arm swings it OUT (the opposite of a hanging arm).
ARMS_V = {  # both arms up in a V
    "upperarm.L": {"pitch": -165, "roll": 22}, "forearm.L": {"pitch": -8},
    "upperarm.R": {"pitch": -165, "roll": -22}, "forearm.R": {"pitch": -8},
}
# Spike: ball cocked high in the right hand, slammed into the turf, then both arms up
SPIKE_UP = {
    **LIGHT_KNEES,
    "spine": {"pitch": -8, "yaw": 15},
    "head": {"pitch": -10},
    "upperarm.R": {"pitch": -175, "roll": -5}, "forearm.R": {"pitch": -30},
    "upperarm.L": {"pitch": -40, "roll": -30}, "forearm.L": {"pitch": -20},
}
SPIKE_SLAM = {
    "hips": {"loc": (0, 0.05, -0.2)},
    "thigh.L": {"pitch": -55}, "shin.L": {"pitch": 60},
    "thigh.R": {"pitch": 15}, "shin.R": {"pitch": 35},
    "spine": {"pitch": 45, "yaw": -10},
    "head": {"pitch": -30},
    "upperarm.R": {"pitch": -15, "roll": 5}, "forearm.R": {"pitch": -5},
    "upperarm.L": {"pitch": 40, "roll": -25}, "forearm.L": {"pitch": -30},
}
SPIKE_SHOUT = {
    "hips": {"loc": (0, 0, -0.04)},
    "thigh.L": {"pitch": -10, "roll": -10}, "thigh.R": {"pitch": -10, "roll": 10},
    "shin.L": {"pitch": 15}, "shin.R": {"pitch": 15},
    "spine": {"pitch": -14},
    "head": {"pitch": -28},
    **ARMS_V,
}
# Jump: hop up and down, arms up
HOP_LOAD = {
    "hips": {"loc": (0, 0.04, -0.16)},
    "spine": {"pitch": 14},
    "head": {"pitch": -15},
    "thigh.L": {"pitch": -40}, "shin.L": {"pitch": 60},
    "thigh.R": {"pitch": -40}, "shin.R": {"pitch": 60},
    "upperarm.L": {"pitch": -120, "roll": 30}, "forearm.L": {"pitch": -30},
    "upperarm.R": {"pitch": -120, "roll": -30}, "forearm.R": {"pitch": -30},
}
HOP_UP = {
    "hips": {"loc": (0, 0, 0.3)},
    "spine": {"pitch": -6},
    "head": {"pitch": -25},
    "thigh.L": {"pitch": -25}, "shin.L": {"pitch": 55},
    "thigh.R": {"pitch": -10}, "shin.R": {"pitch": 40},
    **ARMS_V,
}
# Flex: double biceps, chest out, rocking side to side
FLEX = {
    "hips": {"loc": (0, 0, -0.08)},
    "thigh.L": {"pitch": -15, "roll": -14}, "shin.L": {"pitch": 25},
    "thigh.R": {"pitch": -15, "roll": 14}, "shin.R": {"pitch": 25},
    "spine": {"pitch": -10},
    "head": {"pitch": -20},
    "upperarm.L": {"roll": -88}, "forearm.L": {"roll": -95},
    "upperarm.R": {"roll": 88}, "forearm.R": {"roll": 95},
}
FLEX_B = {
    **FLEX,
    "hips": {"loc": (0, 0, -0.12)},
    "spine": {"pitch": 8, "yaw": 12},
    "head": {"pitch": -5, "yaw": -10},
    "upperarm.L": {"roll": -78, "pitch": -15}, "forearm.L": {"roll": -110},
    "upperarm.R": {"roll": 78, "pitch": -15}, "forearm.R": {"roll": 110},
}
# Point: the first-down signal, right arm thrust downfield
POINT = {
    "hips": {"loc": (0, 0, -0.04)},
    "thigh.L": {"pitch": -25}, "shin.L": {"pitch": 20},
    "thigh.R": {"pitch": 10}, "shin.R": {"pitch": 10},
    "spine": {"pitch": 6, "yaw": 20},
    "head": {"pitch": -8, "yaw": -15},
    "upperarm.R": {"pitch": -95, "roll": 8}, "forearm.R": {"pitch": -3},
    "upperarm.L": {"pitch": 20, "roll": -15}, "forearm.L": {"pitch": -40},
}
POINT_PULL = {
    **POINT,
    "spine": {"pitch": 10, "yaw": 5},
    "upperarm.R": {"pitch": -60, "roll": 8}, "forearm.R": {"pitch": -70},
}
# Dejected: hands on the helmet, head down
DEJECTED = {
    "hips": {"loc": (0, 0, -0.02)},
    "spine": {"pitch": 10},
    "head": {"pitch": 28},
    "upperarm.L": {"roll": -125, "pitch": -15}, "forearm.L": {"roll": -115},
    "upperarm.R": {"roll": 125, "pitch": -15}, "forearm.R": {"roll": 115},
}
DEJECTED_B = {
    **DEJECTED,
    "spine": {"pitch": 16, "yaw": 8},
    "head": {"pitch": 38, "yaw": -6},
}

# ---------------------------------------------------------------- items (mounts, the gun)
# Riding a motorbike or a pig: sat up on it, knees out, hands forward on the bars / the ears.
RIDE = {
    "spine": {"pitch": 22},
    "head": {"pitch": -18},
    "thigh.L": {"pitch": -78, "roll": -18}, "shin.L": {"pitch": 95},
    "thigh.R": {"pitch": -78, "roll": 18}, "shin.R": {"pitch": 95},
    "upperarm.L": {"pitch": -62, "roll": -14}, "forearm.L": {"pitch": -28},
    "upperarm.R": {"pitch": -62, "roll": 14}, "forearm.R": {"pitch": -28},
}
RIDE_B = {**RIDE, "spine": {"pitch": 26}, "head": {"pitch": -22}}
# On a teammate's back: legs wrapped round his waist, arms round his shoulders, whooping
PIGGY = {
    "spine": {"pitch": 18},
    "head": {"pitch": -25},
    "thigh.L": {"pitch": -70, "roll": -32}, "shin.L": {"pitch": 75},
    "thigh.R": {"pitch": -70, "roll": 32}, "shin.R": {"pitch": 75},
    "upperarm.L": {"pitch": -95, "roll": -22}, "forearm.L": {"pitch": -55},
    "upperarm.R": {"pitch": -150, "roll": 15}, "forearm.R": {"pitch": -10},
}
PIGGY_B = {**PIGGY, "upperarm.R": {"pitch": -165, "roll": 25}, "forearm.R": {"pitch": -25}, "head": {"pitch": -30}}


def piggy_carry(pose):
    """The man doing the carrying: running legs, arms hooked back under the rider's knees."""
    out = dict(pose)
    out.update({
        "spine": {"pitch": 30},
        "head": {"pitch": -28},
        "upperarm.L": {"pitch": 35, "roll": -30}, "forearm.L": {"pitch": -70},
        "upperarm.R": {"pitch": 35, "roll": 30}, "forearm.R": {"pitch": -70},
    })
    return out


# Gun out: right arm straight at the target, left hand cupping it
AIM = {
    **LIGHT_KNEES,
    "spine": {"pitch": 4, "yaw": 12},
    "head": {"pitch": -4, "yaw": -10},
    "upperarm.R": {"pitch": -90, "yaw": 22}, "forearm.R": {"pitch": -2},
    "upperarm.L": {"pitch": -84, "yaw": -38}, "forearm.L": {"pitch": -20},
}
AIM_KICK = {**AIM, "upperarm.R": {"pitch": -112, "yaw": 22}, "forearm.R": {"pitch": -15}, "spine": {"pitch": -4, "yaw": 12}}

# action name: list of (frame, pose)
ACTIONS = {
    "Idle": [(1, IDLE), (13, IDLE_BREATH), (25, IDLE)],
    "Ready": [(1, READY), (7, READY_SETTLE), (13, READY)],
    "Stance": [(1, STANCE), (24, STANCE)],
    "Run": [(1, RUN_A), (5, RUN_PASS), (9, mirror(RUN_A)), (13, mirror(RUN_PASS)), (17, RUN_A)],
    "Throw": [(1, WINDUP), (3, THROW_RELEASE), (8, THROW_FOLLOW), (12, THROW_FOLLOW)],
    "Windup": [(1, THROW_COCK), (5, WINDUP), (10, WINDUP)],
    "Kick": [(1, KICK_PLANT), (4, KICK_PLANT), (7, KICK_STRIKE), (11, KICK_FOLLOW), (15, KICK_FOLLOW)],
    "Catch": [(1, SNAG), (3, GATHER), (6, TUCK), (12, TUCK)],
    "Reach": [(1, REACH_START), (4, REACH), (12, REACH)],
    "Leap": [(1, LEAP_LOAD), (4, LEAP_UP), (11, LEAP_UP), (15, LEAP_LAND), (19, READY)],
    "Carry": [(1, carry(RUN_A)), (5, carry(RUN_PASS)), (9, carry(mirror(RUN_A))), (13, carry(mirror(RUN_PASS))), (17, carry(RUN_A))],
    "CarrySprint": [(1, carry(SPRINT_A)), (4, carry(SPRINT_PASS)), (7, carry(mirror(SPRINT_A))), (10, carry(mirror(SPRINT_PASS))), (13, carry(SPRINT_A))],
    "Block": [(1, BLOCK), (7, BLOCK_B), (13, BLOCK)],
    "Dive": [(1, DIVE_LAUNCH), (4, DIVE), (12, DIVE)],
    "Down": [(1, DOWN), (12, DOWN)],
    "Juke": [(1, JUKE_PLANT), (4, JUKE_PLANT), (7, JUKE_CUT), (9, RUN_A)],
    "Spin": [(1, spin_pose(0)), (4, spin_pose(120)), (7, spin_pose(240)), (10, spin_pose(360)), (12, RUN_A)],
    "Sprint": [(1, SPRINT_A), (4, SPRINT_PASS), (7, mirror(SPRINT_A)), (10, mirror(SPRINT_PASS)), (13, SPRINT_A)],
    "Tackle": [(1, TACKLE_REACH), (4, TACKLE_DRIVE), (8, TACKLE_LAND), (11, TACKLE_LAND), (15, KNEEL), (21, IDLE)],
    "GetUp": [(1, DOWN), (6, SIT_UP), (12, KNEEL), (18, IDLE)],
    "Handoff": [(1, READY), (4, HAND_OUT), (9, HAND_OUT), (14, READY)],
    "Spike": [(1, SPIKE_UP), (5, SPIKE_UP), (8, SPIKE_SLAM), (12, SPIKE_SLAM), (17, SPIKE_SHOUT), (40, SPIKE_SHOUT)],
    "Jump": [(1, HOP_LOAD), (4, HOP_UP), (7, HOP_UP), (10, HOP_LOAD), (13, HOP_LOAD)],
    "Flex": [(1, FLEX), (9, FLEX_B), (17, FLEX)],
    "Point": [(1, READY), (4, POINT), (9, POINT), (12, POINT_PULL), (15, POINT), (40, POINT)],
    "Dejected": [(1, DEJECTED), (13, DEJECTED_B), (25, DEJECTED)],
    "Knockdown": [(1, KNOCK_JOLT), (4, KNOCK_AIR), (8, DOWN), (10, {**DOWN, "head": {"pitch": 40}}), (14, DOWN)],
    "Ride": [(1, RIDE), (7, RIDE_B), (13, RIDE)],
    "Piggy": [(1, PIGGY), (5, PIGGY_B), (9, PIGGY)],
    "PiggyRun": [(1, piggy_carry(RUN_A)), (5, piggy_carry(RUN_PASS)), (9, piggy_carry(mirror(RUN_A))), (13, piggy_carry(mirror(RUN_PASS))), (17, piggy_carry(RUN_A))],
    "Aim": [(1, READY), (3, AIM), (8, AIM), (9, AIM_KICK), (12, AIM)],
}

rig.animation_data_create()
built = []
for name, keys in ACTIONS.items():
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    rig.animation_data.action = action
    for frame, pose in keys:
        apply_pose(pose)
        key_pose(frame)
    # constant interpolation would be too steppy at 24fps; the game steps it to ~12fps
    built.append(action)

# push every action to its own NLA track so the exporter sees all of them
for action in built:
    track = rig.animation_data.nla_tracks.new()
    track.name = action.name
    strip = track.strips.new(action.name, int(action.frame_range[0]), action)
    strip.name = action.name
rig.animation_data.action = None

# ---------------------------------------------------------------- preview renders
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.render.resolution_x = 360
    scene.render.resolution_y = 360
    scene.render.film_transparent = False
    world = bpy.data.worlds.new("W")
    scene.world = world
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 2.4
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    views = {
        "front": ((0, -6, 1.0), (math.radians(90), 0, 0)),
        "side": ((6, 0, 1.0), (math.radians(90), 0, math.radians(90))),
    }
    for track in rig.animation_data.nla_tracks:
        track.mute = True
    lineman.hide_render = True
    for action in built:
        rig.animation_data.action = action
        frames = sorted({int(f) for f, _ in ACTIONS[action.name]})
        for frame in frames[:4]:
            scene.frame_set(frame)
            for vname, (loc, rot) in views.items():
                cam.location = loc
                cam.rotation_euler = rot
                scene.render.filepath = os.path.join(PREVIEW, f"{action.name}_{frame:02d}_{vname}.png")
                bpy.ops.render.render(write_still=True)
    rig.animation_data.action = bpy.data.actions["Stance"]
    scene.frame_set(1)
    lineman.hide_render, body.hide_render = False, True
    for vname, (loc, rot) in views.items():
        cam.location = loc
        cam.rotation_euler = rot
        scene.render.filepath = os.path.join(PREVIEW, f"Lineman_{vname}.png")
        bpy.ops.render.render(write_still=True)
    rig.animation_data.action = bpy.data.actions["Idle"]
    scene.frame_set(1)
    for vname, (loc, rot) in views.items():
        cam.location = loc
        cam.rotation_euler = rot
        scene.render.filepath = os.path.join(PREVIEW, f"LinemanIdle_{vname}.png")
        bpy.ops.render.render(write_still=True)
    body.hide_render = False
    rig.animation_data.action = None
    for track in rig.animation_data.nla_tracks:
        track.mute = False

# ---------------------------------------------------------------- export
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True)
body.select_set(True)
lineman.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_animations=True,
    export_animation_mode="NLA_TRACKS",
    export_skins=True,
    export_yup=True,
    export_apply=False,
)
print("EXPORTED", OUT)
