"""What the packs do not have and a warlock needs: a long skirt, a short cape and wide sleeves.

Every piece is a grid of `columns` across and `rows` down. Its vertices carry their place in the
cloth, in metres across and down, in the map `source`: the paint uses it for weave, folds and trim.
"""

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import parts

# The skirt hangs from under the short leather flaps of the vest and is open in front.
SKIRT_COLUMNS, SKIRT_ROWS = 50, 9
SKIRT_CENTRE_Y = -0.004
# Height, half width and half depth.
SKIRT_OUTLINE = np.array([
    (1.02, 0.158, 0.132), (0.95, 0.200, 0.160), (0.80, 0.236, 0.200), (0.52, 0.262, 0.236),
    (0.12, 0.296, 0.284),
])
SKIRT_HEM = 0.135
# Half the opening in front, at the top and at the hem, in degrees.
SKIRT_OPENING = (3.0, 20.0)
SKIRT_FOLD = 0.027
# Metres of cloth for each radian around the body.
SKIRT_ROUND = 0.29
# Where the skirt is torn: degrees from the front, and how far up from the hem in metres.
TEARS = ((-128, 0.30), (-71, 0.19), (63, 0.27), (112, 0.16), (164, 0.23))

# The cape is laid over the shoulders by looking inwards from all around this point.
CAPE_COLUMNS, CAPE_ROWS = 44, 8
CAPE_CENTRE = np.array([0.0, -0.035, 1.40])
CAPE_TOP = 50.0
CAPE_OFFSET = 0.016
# Rounds of smoothing after which the shoulders are round.
EVEN = 3
CAPE_REACH = 0.250
# Degrees from the front, and how far below the horizon the cape reaches there.
CAPE_EDGE = ((34, -26), (60, -20), (90, -24), (120, -44), (150, -60), (180, -69))
CAPE_OPENING = (22.0, 34.0)

# Along the arm from the shoulder, in lengths of a bone: 1 is the elbow, 2 the wrist.
SLEEVE_COLUMNS = 14
SLEEVE = np.array([
    # along, radius, hang
    (0.05, 0.062, 0.000), (0.45, 0.066, 0.004), (0.76, 0.070, 0.008), (0.92, 0.074, 0.012),
    (1.08, 0.080, 0.014), (1.26, 0.090, 0.020), (1.48, 0.104, 0.034), (1.66, 0.118, 0.054),
])
ELBOW_BLEND = 0.22


def grid(name, points, across, down, closed=False):
    """A sheet through points[row, column]. `across` and `down` are its measures in metres."""
    rows, columns = points.shape[:2]
    faces, corners = [], []
    for row in range(rows - 1):
        for column in range(columns - 1):
            square = [(row, column), (row + 1, column), (row + 1, column + 1), (row, column + 1)]
            faces.append([r * columns + (c % (columns - 1) if closed else c) for r, c in square])
            corners += [(across[r, c], down[r, c]) for r, c in square]
    shape = bpy.data.meshes.new(name)
    shape.from_pydata(points.reshape(-1, 3).tolist(), [], faces)
    shape.uv_layers.new(name="source").data.foreach_set("uv", np.array(corners).ravel())
    mesh = bpy.data.objects.new(name, shape)
    bpy.context.scene.collection.objects.link(mesh)
    return mesh


def drop_loose(mesh):
    """A closed sheet repeats its first column. The repetition is not used by any face."""
    used = np.zeros(len(mesh.data.vertices), bool)
    used[[vertex for face in mesh.data.polygons for vertex in face.vertices]] = True
    parts.cut(mesh, ~used)


def folds(angle):
    """Uneven folds around the body, between -1 and 1."""
    return (np.sin(7 * angle + 0.6 + 0.9 * np.sin(2 * angle)) * 0.65
            + np.sin(13 * angle + 2.1 + 1.3 * np.sin(3 * angle)) * 0.35)


def skirt(new, chance):
    share = np.linspace(-1, 1, SKIRT_COLUMNS)
    fall = np.linspace(0, 1, SKIRT_ROWS) ** 0.9
    top = SKIRT_OUTLINE[0, 0]
    ragged = chance.uniform(-0.035, 0.045, SKIRT_COLUMNS)
    # The coat is shorter in front, so that he does not step on it.
    hem = SKIRT_HEM + ragged + 0.05 * np.cos(share * np.pi) ** 2 * (np.abs(share) < 0.5)
    points = np.empty((SKIRT_ROWS, SKIRT_COLUMNS, 3))
    angles = np.empty((SKIRT_ROWS, SKIRT_COLUMNS))
    level = SKIRT_OUTLINE[::-1]
    for row in range(SKIRT_ROWS):
        height = top + (hem - top) * fall[row]
        opening = np.radians(np.interp(fall[row], (0, 1), SKIRT_OPENING))
        angle = np.pi + share * (np.pi - opening)
        wide = np.interp(height, level[:, 0], level[:, 1])
        deep = np.interp(height, level[:, 0], level[:, 2])
        out = SKIRT_FOLD * folds(angle) * np.clip((0.97 - height) / 0.5, 0, 1)
        points[row] = np.column_stack([
            np.sin(angle) * (wide + out), SKIRT_CENTRE_Y - np.cos(angle) * (deep + out), height,
        ])
        angles[row] = angle
    across = (angles - np.pi) * SKIRT_ROUND
    down = top - points[:, :, 2]
    mesh = grid("skirt", points, across, down)
    tear(mesh, points, angles)
    bind_skirt(mesh, new)
    return mesh


def tear(mesh, points, angles):
    """Opens the skirt from the hem upwards and lets the two sides hang apart."""
    import bmesh
    shape = bmesh.new()
    shape.from_mesh(mesh.data)
    shape.verts.ensure_lookup_table()
    split, columns = [], []
    for degrees, height in TEARS:
        column = int(np.argmin(np.abs(np.degrees(angles[-1]) - 180 - degrees)))
        columns.append(column)
        for row in range(1, SKIRT_ROWS - 1):
            if points[row, column, 2] < SKIRT_HEM + height:
                pair = [shape.verts[(row + k) * SKIRT_COLUMNS + column] for k in (0, 1)]
                split.append(shape.edges.get(pair))
    places = {tuple(edge.verts[k].co) for edge in split for k in (0, 1)}
    bmesh.ops.split_edges(shape, edges=split)
    for vertex in shape.verts:
        if tuple(vertex.co) not in places or len(vertex.link_faces) > 2:
            continue
        middle = sum((face.calc_center_median() for face in vertex.link_faces), Vector())
        middle /= len(vertex.link_faces)
        low = min(1.0, max(0.0, (0.45 - vertex.co.z) / 0.3))
        vertex.co = vertex.co.lerp(Vector((middle.x, middle.y, vertex.co.z)), 0.45 * low)
    shape.to_mesh(mesh.data)
    shape.free()


def bind_skirt(mesh, new):
    """Every vertex follows the two nearest of the six strips, and the hips near the belt."""
    places = ("front_l", "side_l", "back_l", "back_r", "side_r", "front_r")
    ways = [np.arctan2(new.head[f"robe_{place}_1"][0], -new.head[f"robe_{place}_1"][1])
            for place in places]
    points = parts.points_of(mesh)
    way = np.arctan2(points[:, 0], -(points[:, 1] - SKIRT_CENTRE_Y))
    names = ["pelvis"] + [f"robe_{place}_{half}" for place in places for half in (1, 2)]
    table = np.zeros((len(points), len(names)))
    hips = np.clip((points[:, 2] - 0.88) / 0.08, 0, 1)
    knee = np.clip((0.524 - points[:, 2]) / 0.16 + 0.5, 0, 1)
    table[:, 0] = hips
    for k in range(6):
        first, second = ways[k], ways[(k + 1) % 6]
        wide = (second - first) % (2 * np.pi)
        gone = (way - first) % (2 * np.pi)
        between = gone < wide
        for strip, share in ((k, 1 - gone / wide), ((k + 1) % 6, gone / wide)):
            for half, part in ((0, 1 - knee), (1, knee)):
                table[between, 1 + 2 * strip + half] += ((1 - hips) * share * part)[between]
    parts.write_weights(mesh, names, table)


def cape(under, new, chance):
    """A short cape that lies on the shoulders and on the `under` parts."""
    tree = BVHTree.FromPolygons(*merged(under))
    share = np.linspace(-1, 1, CAPE_COLUMNS)
    reach = np.empty((CAPE_ROWS, CAPE_COLUMNS))
    ways = np.empty((CAPE_ROWS, CAPE_COLUMNS, 3))
    ragged = chance.uniform(-3.0, 2.5, CAPE_COLUMNS)
    angles = np.empty(CAPE_COLUMNS)
    for column, side in enumerate(share):
        for row, fall in enumerate(np.linspace(0, 1, CAPE_ROWS)):
            opening = np.interp(fall, (0, 1), CAPE_OPENING)
            degrees = 180 + side * (180 - opening)
            edge = np.interp(abs(((degrees + 180) % 360) - 180), *zip(*CAPE_EDGE)) + ragged[column]
            up = np.radians(CAPE_TOP + (edge - CAPE_TOP) * fall)
            turn = np.radians(degrees)
            way = np.array([np.sin(turn) * np.cos(up), -np.cos(turn) * np.cos(up), np.sin(up)])
            start = CAPE_CENTRE + way
            hit = tree.ray_cast(Vector(start), Vector(-way), 1.0)[0]
            found = np.linalg.norm(np.array(hit) - CAPE_CENTRE) if hit else 0.1
            reach[row, column], ways[row, column] = min(found, CAPE_REACH), way
        angles[column] = turn
    reach = drape(reach) + CAPE_OFFSET
    low = np.linspace(0, 1, CAPE_ROWS)[:, None]
    reach += 0.017 * folds(angles * 1.3 + 1.0) * low + 0.006 * low
    points = CAPE_CENTRE + ways * reach[..., None]
    steps = np.linalg.norm(np.diff(points, axis=0), axis=2)
    # Measured from the lower edge, where the trim is.
    down = np.vstack([np.cumsum(steps[::-1], axis=0)[::-1], np.zeros(CAPE_COLUMNS)])
    across = np.repeat((angles - np.pi)[None] * 0.22, CAPE_ROWS, 0)
    mesh = grid("cape", points, across, down)
    bind_like(mesh, under)
    return mesh


def drape(reach, rounds=2):
    """Cloth spans hollows: smoothed, but never below what it lies on."""
    result = reach.copy()
    for _ in range(rounds):
        padded = np.pad(result, 1, mode="edge")
        around = (padded[:-2, 1:-1] + padded[2:, 1:-1] + padded[1:-1, :-2] + padded[1:-1, 2:]) / 4
        result = np.maximum(reach, around)
    for _ in range(EVEN):
        padded = np.pad(result, 1, mode="edge")
        result = 0.5 * result + 0.125 * (padded[:-2, 1:-1] + padded[2:, 1:-1]
                                         + padded[1:-1, :-2] + padded[1:-1, 2:])
    return result


def merged(meshes):
    points, faces = [], []
    for mesh in meshes:
        start = len(points)
        points += [vertex.co.copy() for vertex in mesh.data.vertices]
        faces += [[start + k for k in face.vertices] for face in mesh.data.polygons]
    return points, faces


def bind_like(mesh, under, near=24):
    """Weights as the parts below have them, evened out over the nearest vertices."""
    from scipy.spatial import cKDTree
    names = sorted({group.name for part in under for group in part.vertex_groups})
    tables = []
    for part in under:
        own, table = parts.weights_of(part)
        full = np.zeros((len(table), len(names)))
        full[:, [names.index(name) for name in own]] = table
        tables.append(full)
    tree = cKDTree(np.vstack([parts.points_of(part) for part in under]))
    distance, chosen = tree.query(parts.points_of(mesh), near)
    share = 1 / (distance + 0.03) ** 2
    table = (np.vstack(tables)[chosen] * share[..., None]).sum(1)
    parts.write_weights(mesh, names, table / table.sum(1, keepdims=True))


def sleeve(new, side, chance):
    """A wide sleeve that opens towards the wrist and hangs down from the forearm."""
    shoulder, elbow, wrist = (new.head[f"{bone}_{side}"]
                              for bone in ("upperarm", "lowerarm", "hand"))
    upper, lower = parts.unit(elbow - shoulder), parts.unit(wrist - elbow)
    rows = len(SLEEVE)
    points = np.empty((rows, SLEEVE_COLUMNS + 1, 3))
    # Backwards, so that the outside of the sleeve is the front of its faces.
    turn = np.linspace(2 * np.pi, 0, SLEEVE_COLUMNS + 1)
    for row, (along, radius, hang) in enumerate(SLEEVE):
        bend = np.clip((along - 1) / (2 * ELBOW_BLEND) + 0.5, 0, 1)
        way = parts.unit(upper * (1 - bend) + lower * bend)
        middle = shoulder + (elbow - shoulder) * min(along, 1) + (wrist - elbow) * max(along - 1, 0)
        below = parts.unit(np.array([0, 0, -1.0]) - way * -way[2])
        aside = np.cross(way, below)
        wave = 0.05 * radius * np.sin(5 * turn + row * 0.5 + (side == "l"))
        ring = (radius + wave)[:, None] * (np.cos(turn)[:, None] * below + np.sin(turn)[:, None] * aside)
        points[row] = middle + ring + below * hang * np.clip(np.cos(turn), -0.4, 1)[:, None]
    ragged = chance.uniform(-0.014, 0.016, SLEEVE_COLUMNS)
    points[-1] += np.append(ragged, ragged[0])[:, None] * lower
    across = np.repeat(turn[None] * 0.09, rows, 0)
    length = SLEEVE[:, 0] * np.linalg.norm(elbow - shoulder)
    # Measured from the open end, where the trim is.
    down = np.repeat((length[-1] - length)[:, None], SLEEVE_COLUMNS + 1, 1)
    mesh = grid(f"sleeve_{side}", points, across, down, closed=True)
    drop_loose(mesh)
    bind_sleeve(mesh, side, shoulder, elbow, upper, lower)
    return mesh


def bind_sleeve(mesh, side, shoulder, elbow, upper, lower):
    points = parts.points_of(mesh)
    length = np.linalg.norm(elbow - shoulder)
    # Past the elbow along the middle of the two bones, in lengths of a bone.
    past = (points - elbow) @ parts.unit(upper + lower) / length
    bend = np.clip(past / (2 * ELBOW_BLEND) + 0.5, 0, 1)
    parts.write_weights(mesh, [f"upperarm_{side}", f"lowerarm_{side}"],
                        np.column_stack([1 - bend, bend]))
