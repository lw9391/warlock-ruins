"""Every stone of the guardian: which shape, which bone, how many triangles. All of them are moulded
here into triangles with their normals, in Blender's axes (its side, back, up)."""

import importlib.util
import os
from dataclasses import dataclass, field
from typing import Callable

import bpy  # noqa: F401  (the builder of the jaguar needs it)
import numpy as np

import bones
import face
import hands
import visage
from rock import FOLDER, gradient, mesh_of

_spec = importlib.util.spec_from_file_location("beast_build", os.path.join(FOLDER, "../beast/build.py"))
beast = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(beast)

BASALT, BONE, EYE, CRACK, TOOTH, LID, FLAME = range(7)
FLIP = np.array([1.0, -1.0, 1.0])
# Metres under the surface of another stone from which a triangle is left out.
BURIED = 0.03
# Two flat faces that meet at more than this angle keep a sharp edge.
SHARP = np.cos(np.radians(34))


@dataclass
class Piece:
    name: str
    bone: str
    kind: int
    triangles: int = 0
    shape: Callable | None = None
    low: tuple = ()
    high: tuple = ()
    step: float = 0.012
    # How much finer than the others its picture is.
    finer: float = 1.0
    flat: np.ndarray | None = None
    # How brightly fire burns at each corner of it, 0 to 1.
    fire: np.ndarray | None = None
    # Triangles x 3 corners x 3, and the normals at them, once moulded.
    corners: np.ndarray = field(default=None, repr=False)
    normals: np.ndarray = field(default=None, repr=False)


def table():
    rows = [
        Piece("skull", "head", BASALT, 1500, face.skull, (-1.05, -1.05, 0.60), (1.05, 1.20, 2.70), 0.014, 1.0),
        Piece("crown", "head", BASALT, 430, face.crown, (-1.15, -1.02, 2.30), (1.15, 0.98, 3.14), 0.013, 0.9),
        Piece("jaw", "jaw", BASALT, 760, face.jaw, (-0.86, -0.34, 0.56), (0.86, 1.18, 1.62), 0.012, 1.1),
        Piece("mask_brow", "mask_brow", BONE, 520, visage.plate("mask_brow"), (-0.95, 0.40, 1.80), (0.95, 1.40, 2.90), 0.008, 1.7),
        Piece("mask_l", "mask_l", BONE, 640, visage.plate("mask_l"), (-0.25, 0.10, 0.80), (1.38, 1.52, 2.40), 0.008, 1.7),
        Piece("mask_r", "mask_r", BONE, 560, visage.plate("mask_r"), (-1.38, 0.10, 0.80), (0.10, 1.52, 2.40), 0.008, 1.7),
    ]
    for number, count in enumerate((230, 190, 170)):
        rows.append(Piece(f"course_{number}", ("base", "neck_1", "neck_2")[number], BASALT, count, face.course(number),
                          (-1.45, -1.50, -0.05), (1.45, 0.85, 0.70), 0.014, 0.65))
    for letter, sign in (("l", 1), ("r", -1)):
        low, high = sorted((0.72 * sign, 1.12 * sign))
        rows.append(Piece(f"ear_{letter}", f"ear_{letter}", BASALT, 190, face.ear, (low, -0.42, 1.22), (high, 0.24, 2.36), 0.010, 1.0))
    for name, (foot, tip, wide, thick) in face.SPIKES.items():
        foot, tip = np.array(foot), np.array(tip)
        low, high = np.minimum(foot, tip) - wide - 0.06, np.maximum(foot, tip) + wide + 0.06
        rows.append(Piece(name, name, BASALT, 110, face.crest(name), tuple(low), tuple(high), 0.009, 0.95))

    for letter, sign in (("l", 1), ("r", -1)):
        middle = bones.BOWL * [sign, 1, 0]
        rows.append(Piece(f"bowl_{letter}", "base", BASALT, 210, face.bowl(sign), tuple(middle - [0.45, 0.45, 0.05]),
                          tuple(middle + [0.45, 0.45, 0.50]), 0.011, 0.8))

    middle = bones.PALM
    rows += [
        Piece("palm_l", "palm_l", BASALT, 420, hands.palm, tuple(middle - [0.56, 0.50, 0.18]), tuple(middle + [0.26, 0.42, 0.20]), 0.008, 1.35),
        Piece("edge_l", "edge_l", BASALT, 190, hands.edge, tuple(middle - [-0.08, 0.50, 0.18]), tuple(middle + [0.48, 0.42, 0.20]), 0.008, 1.35),
        Piece("wrist_l", "wrist_l", BASALT, 130, hands.wrist, tuple(middle - [0.34, 0.70, 0.16]), tuple(middle + [0.34, -0.32, 0.16]), 0.008, 1.1),
    ]
    for name in bones.FINGERS:
        for number in (1, 2, 3):
            rows.append(_stone(name, number, "l", 124 if number < 3 else 96))
    rows.append(_stone("ring", 3, "r", 80, broken=True))

    for (kind, both), name in (((EYE, face.eyes()), "eye"), ((LID, face.lids()), "lid"), ((TOOTH, face.teeth()), "teeth")):
        for letter, flat in zip("lr", both):
            bone = {"eye": "head", "lid": f"lid_{letter}", "teeth": "jaw"}[name]
            rows.append(Piece(f"{name}_{letter}", bone, kind, flat=flat, finer=0.7))
    for name in ("embers", *bones.FLAMES):
        both, fire = face.embers() if name == "embers" else face.flame(name)
        for letter, flat in zip("lr", both):
            corners = fire if letter == "l" else fire[:, ::-1]
            rows.append(Piece(f"{name}_{letter}", "base" if name == "embers" else f"{name}_{letter}", FLAME, flat=flat, finer=0.12, fire=corners))
    for name in visage.CRACKS:
        rows.append(Piece(name, name, CRACK, flat=visage.cracks(name) - [0, visage.SUNK, 0], finer=0.35))
    return rows


def _stone(name, number, letter, count, broken=False):
    places, _ = bones.finger(name)
    around = np.array([0.17, 0.17, 0.13])
    a, b = places[number - 1], places[number]
    shape = hands.stone(name, number, broken)
    return Piece(f"{name}_{number}_{letter}", f"{name}_{number}_{letter}", BASALT, count, shape,
                 tuple(np.minimum(a, b) - around), tuple(np.maximum(a, b) + around), 0.006, 1.35)


def buried(piece, rows):
    """Triangles that nobody will ever see: inside of a stone that carries this one, or under the neck."""
    places = piece.corners.reshape(-1, 3) * FLIP
    hidden = np.zeros(len(piece.corners), bool)
    if piece.shape is None:
        return hidden
    for other in rows:
        carries = other.bone == piece.bone or (piece.name.startswith("crest") and other.name in ("crown", "skull"))
        if other is not piece and other.shape and carries:
            hidden |= (other.shape(places).reshape(-1, 3) < -BURIED).all(1)
    if piece.name.startswith(("course", "bowl")):
        down = np.cross(piece.corners[:, 1] - piece.corners[:, 0], piece.corners[:, 2] - piece.corners[:, 0])
        hidden |= down[:, 2] < -0.8 * np.linalg.norm(down, axis=1)
    return hidden


def flip(shape):
    """The same shape for points in Blender's axes."""
    return lambda p: shape(p * FLIP)


def soften(corners, points, triangles):
    """Normals at the corners: smooth over blunt edges, sharp over the others."""
    across = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    unit = across / np.maximum(np.linalg.norm(across, axis=1, keepdims=True), 1e-12)
    around = [[] for _ in range(len(points))]
    for number, three in enumerate(triangles):
        for corner in three:
            around[corner].append(number)
    result = np.empty_like(corners)
    for number, three in enumerate(triangles):
        for i, corner in enumerate(three):
            near = [other for other in around[corner] if unit[other] @ unit[number] > SHARP]
            total = across[near].sum(0)
            result[number, i] = total / np.linalg.norm(total)
    return result


def largest(points, triangles):
    """Without crumbs that the noise has cut off."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    links = np.concatenate([triangles[:, [0, 1]], triangles[:, [1, 2]]])
    _, part = connected_components(coo_matrix((np.ones(len(links)), links.T), (len(points),) * 2), False)
    size = np.bincount(part[triangles[:, 0]])
    return triangles[size[part[triangles[:, 0]]] > 0.03 * len(triangles)]


def _middles(piece):
    """For each flat triangle a point behind it."""
    middle = piece.corners.mean(1)
    if piece.kind in (EYE, CRACK):
        return middle + [0, 1, 0]
    if piece.name.startswith("embers"):
        return middle - [0, 0, 1]
    size = 3 if piece.kind == TOOTH else len(middle)
    return np.repeat(middle.reshape(-1, size, 3).mean(1), size, 0)


def mould(piece, share):
    """Gives a piece its triangles; `share` of what the table says."""
    if piece.flat is not None:
        piece.corners = piece.flat * FLIP
        across = np.cross(piece.corners[:, 1] - piece.corners[:, 0], piece.corners[:, 2] - piece.corners[:, 0])
        # Eyes and cracks look ahead; the sides of a tooth or a lid look away from its middle.
        away = piece.corners.mean(1) - _middles(piece)
        wrong = (across * away).sum(1) < 0
        piece.corners[wrong] = piece.corners[wrong][:, ::-1]
        if piece.fire is not None:
            piece.fire = np.where(wrong[:, None], piece.fire[:, ::-1], piece.fire)
        across[wrong] *= -1
        piece.normals = np.repeat((across / np.linalg.norm(across, axis=1, keepdims=True))[:, None], 3, 1)
        return
    low, high = np.array(piece.low), np.array(piece.high)
    points, triangles = mesh_of(flip(piece.shape), (low[0], -high[1], low[2]), (high[0], -low[1], high[2]), piece.step)
    triangles = largest(points, triangles)
    used, triangles = np.unique(triangles, return_inverse=True)
    points, triangles = points[used], triangles.reshape(-1, 3)
    points, triangles = beast.fewer(points, triangles, round(piece.triangles * share))
    # Thinning cuts corners off: every corner goes back to the surface.
    distance = piece.shape(points * FLIP)
    near = np.abs(distance) < 0.03
    points[near] -= gradient(flip(piece.shape), points[near]) * distance[near][:, None]
    corners = points[triangles]
    area = np.linalg.norm(np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]), axis=1)
    triangles = triangles[area > 1e-8]
    piece.corners = points[triangles]
    piece.normals = soften(piece.corners, points, triangles)
