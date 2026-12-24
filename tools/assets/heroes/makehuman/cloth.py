"""The warlock's clothes as grids of vertices, and cloth simulation to drape them.

Every garment is cut as rectangular patches of a fine grid. Every DETAIL-th row and column of the
draped grid becomes the game's mesh, so the coarse mesh lies on the fine one, its edges follow the
cloth, and the patches are their own texture layout.
"""

import math

import bpy
import numpy as np

DETAIL = 4  # fine cells for each coarse one, both ways

# Coarse cells. Columns run around the body from the middle of the chest over his left side.
ROBE_COLUMNS = 56
TORSO_ROWS = 13
SKIRT_ROWS = 16
ARMHOLE_COLUMNS = 6
ARMHOLE_ROWS = (5, 11)  # from the belt up
SLEEVE_ROWS = 13
COWL_COLUMNS = 44
MANTLE_ROWS = 8
HOOD_ROWS = 15

BELT = {"z": 1.045, "centre": -0.036, "width": 0.166, "depth": 0.121}


def smoothstep(low, high, x):
    t = np.clip((np.asarray(x, float) - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def through(keys, x):
    """A smooth curve through (x, value, value...) keys."""
    from scipy.interpolate import PchipInterpolator
    keys = np.array(keys, float)
    return PchipInterpolator(keys[:, 0], keys[:, 1:])(np.clip(x, keys[0, 0], keys[-1, 0]))


class Garment:
    """Vertices, and patches: each a grid of vertex numbers and a grid telling which cells exist."""

    def __init__(self):
        self.points = np.zeros((0, 3))
        self.patches = {}

    def add(self, points):
        first = len(self.points)
        self.points = np.vstack([self.points, points.reshape(-1, 3)])
        return np.arange(first, len(self.points)).reshape(points.shape[:-1])

    def faces(self, step=1):
        found = []
        for ids, cells in self.patches.values():
            ids, cells = ids[::step, ::step], cells[::step, ::step]
            quads = np.stack([ids[:-1, :-1], ids[:-1, 1:], ids[1:, 1:], ids[1:, :-1]], -1)
            found.append(quads[cells])
        return np.vstack(found)


def smoothing(faces, count):
    """A matrix that moves every value half way to the mean of its neighbours."""
    from scipy import sparse
    pairs = np.vstack([faces[:, [k, (k + 1) % 4]] for k in range(4)])
    links = sparse.coo_matrix((np.ones(len(pairs)), pairs.T), (count, count)).tocsr()
    links = ((links + links.T) > 0).astype(float)
    total = np.asarray(links.sum(1)).ravel()
    alone = total == 0
    mean = sparse.diags(1 / np.where(alone, 1, total)) @ links
    return 0.5 * sparse.identity(count) + 0.5 * (mean + sparse.diags(alone.astype(float)))


def smooth(values, faces, times):
    step = smoothing(faces, len(values))
    for _ in range(times):
        values = step @ values
    return values


def cells_of(ids):
    return np.ones((ids.shape[0] - 1, ids.shape[1] - 1), bool)


def ring(angles, width, front, back, centre, z):
    """Points around the body; angle 0 is the front, a quarter turn his left."""
    y = -np.cos(angles)
    return np.stack([width * np.sin(angles), centre + np.where(y < 0, front, back) * y,
                     np.broadcast_to(z, angles.shape)], -1)


# Height, half width, depth to the front and to the back, of the robe before it is belted.
TORSO = [
    (0.00, 1.045, 0.196, 0.148, 0.136), (0.25, 1.170, 0.200, 0.146, 0.140),
    (0.50, 1.290, 0.208, 0.148, 0.145), (0.70, 1.400, 0.220, 0.134, 0.140),
    (0.82, 1.478, 0.210, 0.115, 0.125), (0.92, 1.518, 0.140, 0.095, 0.100),
    (1.00, 1.545, 0.080, 0.092, 0.080),
]
SKIRT = [
    (0.00, 1.045, 0.205, 0.150, 0.140), (0.15, 0.900, 0.235, 0.175, 0.170),
    (0.50, 0.560, 0.300, 0.240, 0.240), (1.00, 0.050, 0.390, 0.330, 0.340),
]
SKIRT_PLEATS = 19


def make_robe(rng):
    """Torso, skirt and sleeves in one piece, wide, as it is before the belt and gravity."""
    robe = Garment()
    columns = ROBE_COLUMNS * DETAIL
    angles = np.arange(columns) / columns * 2 * math.pi
    rows = []
    for t in np.arange(SKIRT_ROWS * DETAIL, 0, -1) / (SKIRT_ROWS * DETAIL):
        z, width, front, back = through(SKIRT, t)
        pleat = 1 + 0.05 * smoothstep(0, 0.4, t) * np.sin(
            angles * SKIRT_PLEATS + 1.3 * np.sin(2 * angles + 0.5) + 0.8 * np.sin(5 * angles))
        rows.append(ring(angles, width * pleat, front * pleat, back * pleat, -0.022, z))
    for t in np.arange(TORSO_ROWS * DETAIL + 1) / (TORSO_ROWS * DETAIL):
        z, width, front, back = through(TORSO, t)
        rows.append(ring(angles, width, front, back, -0.022, z))
    grid = np.array(rows)
    grid += rng.normal(0, 0.0004, grid.shape)
    ids = robe.add(grid)
    ids = np.hstack([ids, ids[:, :1]])
    split = SKIRT_ROWS * DETAIL
    skirt, torso = ids[: split + 1], ids[split:]
    cells = cells_of(torso)
    r0, r1 = (r * DETAIL for r in ARMHOLE_ROWS)
    half = ARMHOLE_COLUMNS * DETAIL // 2
    for quarter in (1, 3):
        middle = columns * quarter // 4
        cells[r0:r1, middle - half: middle + half] = False
    robe.patches["skirt"] = (skirt, cells_of(skirt))
    robe.patches["torso"] = (torso, cells)
    for side, quarter in (("l", 1), ("r", 3)):
        middle = columns * quarter // 4
        front, back = (middle - half, middle + half) if side == "l" else (middle + half, middle - half)
        add_sleeve(robe, torso, (r0, r1), front, back, side)
    return robe


# His left arm, as in skeleton.json, and past it the hand.
ARM = np.array([(0.192, -0.016, 1.415), (0.360, -0.021, 1.228), (0.486, -0.200, 1.108), (0.507, -0.245, 1.080)])
# Along the arm: half width, height above the arm, depth below it.
SLEEVE = [(0.0, 0.085, 0.110, 0.110), (0.25, 0.072, 0.078, 0.092), (0.5, 0.070, 0.070, 0.098),
          (0.8, 0.088, 0.070, 0.135), (1.0, 0.095, 0.068, 0.165)]
SLEEVE_END = 0.515  # metres from the shoulder


def arm_frame(along):
    """Point, direction and upward direction of the left arm this many metres from the shoulder."""
    lengths = np.linalg.norm(np.diff(ARM, axis=0), axis=1)
    marks = np.concatenate([[0], np.cumsum(lengths)])

    def at(s):
        s = np.clip(s, 0, marks[-1])
        k = min(np.searchsorted(marks, s, "right") - 1, len(lengths) - 1)
        return ARM[k] + (ARM[k + 1] - ARM[k]) * (s - marks[k]) / lengths[k]

    window = np.linspace(-0.08, 0.08, 9)
    centre = np.mean([at(along + w) for w in window * min(1, along / 0.08)], 0)
    ahead = at(along + 0.09) - at(along - 0.09)
    ahead /= np.linalg.norm(ahead)
    up = np.array([0, 0, 1.0]) - ahead * ahead[2]
    return centre, ahead, up / np.linalg.norm(up)


def add_sleeve(robe, torso, rows, front, back, side):
    """A wide tube from the armhole along the arm. The seam runs along the bottom."""
    r0, r1 = rows
    step = 1 if back > front else -1
    middle = (front + back) // 2
    # Around the hole: from the lowest point to the front, up, over to the back, down and home.
    hole = ([torso[r0, c] for c in range(middle, front, -step)]
            + [torso[r, front] for r in range(r0, r1)]
            + [torso[r1, c] for c in range(front, back, step)]
            + [torso[r, back] for r in range(r1, r0, -1)]
            + [torso[r0, c] for c in range(back, middle, -step)])
    count = len(hole)
    mirror = 1 if side == "l" else -1
    edge = robe.points[hole] * (mirror, 1, 1)
    angles = np.arange(count) / count * 2 * math.pi  # 0 is the bottom, a quarter turn the front
    grids = []
    total = SLEEVE_ROWS * DETAIL
    for k in range(1, total + 1):
        t = k / total
        centre, ahead, up = arm_frame(t * SLEEVE_END)
        forward = np.cross(up, ahead)
        forward *= -np.sign(forward[1])
        width, above, below = through(SLEEVE, t)
        rise = -np.cos(angles)
        shape = (centre + np.outer(np.sin(angles) * width, forward)
                 + np.outer(np.where(rise > 0, above, below) * rise, up))
        blend = smoothstep(0, 0.45, t)
        travel = centre - arm_frame(0)[0]
        grids.append((edge + travel) * (1 - blend) + shape * blend)
    ids = robe.add(np.array(grids) * (mirror, 1, 1))
    ids = np.vstack([np.array(hole)[None], ids])
    ids = np.hstack([ids, ids[:, :1]])
    if side == "l":
        ids = ids[:, ::-1]  # so that the faces look outwards
    robe.patches[f"sleeve_{side}"] = (ids, cells_of(ids))


# From the hem of the mantle up to the neck: half width, front, back, height at front, side and back.
MANTLE = [
    (0.0, 0.345, 0.255, 0.285, 1.330, 1.330, 1.235), (0.3, 0.290, 0.215, 0.240, 1.400, 1.425, 1.340),
    (0.6, 0.210, 0.165, 0.185, 1.455, 1.500, 1.450), (0.85, 0.125, 0.125, 0.135, 1.495, 1.530, 1.520),
    (1.0, 0.100, 0.118, 0.115, 1.515, 1.545, 1.545),
]
# The hood from the side. Up from the neck: y and z of its front edge, then of its back edge.
HOOD = [
    (0.0, -0.140, 1.515, 0.093, 1.545), (0.2, -0.165, 1.575, 0.108, 1.610),
    (0.5, -0.182, 1.680, 0.128, 1.695), (0.667, -0.186, 1.748, 0.143, 1.732),
    (0.833, -0.182, 1.799, 0.168, 1.757), (1.0, -0.170, 1.816, 0.200, 1.765),
]
HOOD_WIDTH = [(0.0, 0.100), (0.25, 0.104), (0.5, 0.108), (0.667, 0.094), (0.833, 0.055), (1.0, 0.0)]
HOOD_TOP_ARCH = 0.062


def make_cowl(rng):
    """Mantle and hood in one piece. The hood is a sheet folded over the head and sewn on top."""
    cowl = Garment()
    columns = COWL_COLUMNS * DETAIL
    around = np.arange(columns + 1) / columns
    angles = around * 2 * math.pi
    rows = []
    for t in np.arange(MANTLE_ROWS * DETAIL + 1) / (MANTLE_ROWS * DETAIL):
        width, front, back, z_front, z_side, z_back = through(MANTLE, t)
        sideways = np.sin(angles) ** 2
        z = z_side * sideways + np.where(np.cos(angles) > 0, z_front, z_back) * (1 - sideways)
        wave = 1 + 0.05 * (1 - t) * np.sin(angles * 11 + 1.1 * np.sin(3 * angles))
        rows.append(ring(angles, width * wave, front * wave, back * wave, -0.022, z))
    neck = rows[-1]
    for t in np.arange(1, HOOD_ROWS * DETAIL + 1) / (HOOD_ROWS * DETAIL):
        front_y, front_z, back_y, back_z = through(HOOD, t)
        width = through(HOOD_WIDTH, t)[0]
        forward = np.abs(around * 2 - 1)  # 1 at the opening, 0 at the back
        across = np.sin(forward * 1.9)
        y = back_y + (front_y - back_y) * (1 - np.cos(forward * math.pi)) / 2
        z = back_z + (front_z - back_z) * forward + HOOD_TOP_ARCH * t * np.sin(forward * math.pi)
        x = np.sign(0.5 - around) * width * np.clip(across, 0, 1)
        shape = np.stack([x, y, z], -1)
        blend = smoothstep(0, 0.3, t)
        rows.append(shape * blend + (neck + (0, 0, t * 0.33)) * (1 - blend))
    grid = np.array(rows)
    grid += rng.normal(0, 0.0003, grid.shape)
    ids = cowl.add(grid)
    split = MANTLE_ROWS * DETAIL
    ids[: split + 1, -1] = ids[: split + 1, 0]  # closed below the throat
    half = columns // 2
    ids[-1, half + 1:] = ids[-1, half - 1:: -1]  # the seam on top
    cowl.patches["mantle"] = (ids[: split + 1], cells_of(ids[: split + 1]))
    cowl.patches["hood"] = (ids[split:], cells_of(ids[split:]))
    return cowl


def mesh_object(name, points, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(np.asarray(points).tolist(), [], np.asarray(faces).tolist())
    mesh.update()
    mesh.shade_smooth()
    item = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(item)
    return item


HEAVY = {"mass": 0.35, "stretch": 25, "shear": 8, "bend": 1.2}  # a thick, worn wool


def drape(garment, colliders, pins, goal, frames, pin_frames, stiffness=HEAVY, quality=4):
    """Lets the garment fall over the colliders. Pinned vertices move to `goal` in `pin_frames`."""
    used, faces = np.unique(garment.faces(), return_inverse=True)
    faces = faces.reshape(-1, 4)
    cloth = mesh_object("draped", garment.points[used], faces)
    cloth.shape_key_add(name="cut")
    moved = cloth.shape_key_add(name="goal")
    moved.data.foreach_set("co", goal[used].astype(np.float32).ravel())
    moved.value = 0
    moved.keyframe_insert("value", frame=1)
    moved.value = 1
    moved.keyframe_insert("value", frame=pin_frames)
    group = cloth.vertex_groups.new(name="pins")
    for weight in np.unique(pins[used]):
        if weight > 0:
            group.add(np.flatnonzero(pins[used] == weight).tolist(), float(weight), "REPLACE")
    bodies = []
    for k, (points, body_faces) in enumerate(colliders):
        body = mesh_object(f"collider{k}", points, body_faces)
        body.modifiers.new("collision", "COLLISION")
        body.collision.thickness_outer = 0.004
        body.collision.cloth_friction = 12
        bodies.append(body)
    modifier = cloth.modifiers.new("cloth", "CLOTH")
    settings, contact = modifier.settings, modifier.collision_settings
    settings.quality = quality
    settings.mass = stiffness["mass"]
    settings.tension_stiffness = settings.compression_stiffness = stiffness["stretch"]
    settings.shear_stiffness = stiffness["shear"]
    settings.bending_stiffness = stiffness["bend"]
    settings.tension_damping = settings.compression_damping = settings.shear_damping = 10
    settings.air_damping = 2
    settings.vertex_group_mass = "pins"
    contact.distance_min = 0.004
    contact.collision_quality = 2
    modifier.point_cache.frame_end = frames
    scene = bpy.context.scene
    scene.frame_end = frames
    for frame in range(1, frames + 1):
        scene.frame_set(frame)
    evaluated = cloth.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    result = np.empty(len(evaluated.vertices) * 3, np.float32)
    evaluated.vertices.foreach_get("co", result)
    points = garment.points.copy()
    points[used] = result.reshape(-1, 3)
    for item in [cloth, *bodies]:
        bpy.data.objects.remove(item)
    scene.frame_set(1)
    return points


def drape_robe(robe, body):
    """Ties the belt and lets the rest hang. The edge of the neck stays, hidden by the mantle."""
    pins, goal = np.zeros(len(robe.points)), robe.points.copy()
    torso = robe.patches["torso"][0]
    belt = np.concatenate([robe.patches["skirt"][0][-3:-1, :-1], torso[:3, :-1]])
    angles = np.arange(belt.shape[1]) / belt.shape[1] * 2 * math.pi
    for row, z in zip(belt, np.linspace(-0.022, 0.022, len(belt))):
        goal[row] = ring(angles, BELT["width"], BELT["depth"], BELT["depth"], BELT["centre"], BELT["z"] + z)
        pins[row] = 1
    pins[torso[-1]] = 1
    return drape(robe, [body], pins, goal, frames=75, pin_frames=22)


def shell(*surfaces, voxel=0.010, gap=0.011):
    """One clean closed surface around several untidy ones, for a second layer of cloth to lie on."""
    from scipy import ndimage, spatial
    from skimage import measure
    cloud = np.vstack([np.vstack([points[faces].mean(1), points[faces].mean(1) * 0.5 + points[faces[:, 0]] * 0.5])
                       for points, faces in surfaces])
    cloud = cloud[cloud[:, 2] > 1.1]
    low = cloud.min(0) - 4 * voxel
    size = np.ceil((cloud.max(0) + 4 * voxel - low) / voxel).astype(int)
    grid = np.stack(np.meshgrid(*[np.arange(n) * voxel for n in size], indexing="ij"), -1) + low
    distance = spatial.cKDTree(cloud).query(grid.reshape(-1, 3), distance_upper_bound=0.05)[0].reshape(size)
    distance = np.minimum(distance, 0.05)
    solid = distance < gap
    for k in range(size[2]):  # slice by slice, because the body is open at the waist
        solid[:, :, k] = ndimage.binary_fill_holes(solid[:, :, k])
    distance = np.where(solid & (distance >= gap), -0.01, distance)
    distance = ndimage.gaussian_filter(distance, 1.3)
    points, faces, _, _ = measure.marching_cubes(distance, gap)
    points = points * voxel + low
    middle = (points[faces[:, 1]] - points[faces[:, 0]], points[faces[:, 2]] - points[faces[:, 0]])
    normal = np.cross(*middle)
    centre = points[faces].mean(1)
    inside = distance[tuple(np.clip(np.round((centre + 0.012 * normal / (np.linalg.norm(normal, axis=1)[:, None]
                      + 1e-12) - low) / voxel).astype(int), 0, size - 1).T)] < gap
    faces[inside] = faces[inside][:, ::-1]
    return points, faces


def drape_cowl(cowl, robe, body):
    """Lays the cowl over the robe. The hood is held softly, its edge firmly, or it would cover the face."""
    pins, goal = np.zeros(len(cowl.points)), cowl.points.copy()
    hood = cowl.patches["hood"][0]
    rows, columns = hood.shape
    up = np.arange(rows)[:, None] / (rows - 1)
    forward = np.abs(np.arange(columns)[None] / (columns - 1) * 2 - 1)
    hold = smoothstep(0.1, 0.45, up) * (0.04 + 0.5 * smoothstep(0.8, 1.0, forward) + 0.25 * smoothstep(0.93, 1, up))
    pins[hood] = np.round(hold, 2)
    return drape(cowl, [shell(robe, body)], pins, goal, frames=60, pin_frames=2)
