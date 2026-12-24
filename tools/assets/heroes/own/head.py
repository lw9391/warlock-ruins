"""Fits the sculpted head of face.py to the skeleton and to the hood."""

import numpy as np

import face
import weights
from body import HEAD_AT
from part import GUTTER, PICTURE, Part, drop, fewer

TRIANGLES = 2400
STEP = 0.09                 # of the detailed head, centimetres
FACE_SHARE = 0.74           # share of the picture's width for the front half of the head
LEAN = 0.35                 # gives undersides such as that of the chin room in the picture


def _hidden(p):
    """What the hood and the scarf cover whatever he does. Metres from the eyes."""
    return (p[:, 2] < -0.152) | ((p[:, 1] > 0.045) & (p[:, 2] > -0.050)) | ((p[:, 1] > -0.020) & (p[:, 2] > 0.055))


def _rolled_out(p):
    """Across is the angle around the head, -1 to 1 with the front finer; down is mostly height."""
    turn = np.arctan2(p[..., 0], -(p[..., 1] - 0.01)) / np.pi
    beyond = (np.abs(turn) - 0.5) * 2
    across = np.where(beyond < 0, turn * 2 * FACE_SHARE, np.sign(turn) * (FACE_SHARE + beyond * (1 - FACE_SHARE)))
    return turn, across / 2 + 0.5, LEAN * np.clip(p[..., 1], -0.12, 0.05) - p[..., 2]


def head(rectangle):
    vertices, faces, linear = face.sculpt(STEP)
    vertices = vertices / 100
    colours = np.where(linear <= 0.0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - 0.055)
    low, low_faces = drop(vertices, faces, ~_hidden(vertices[faces].mean(1)))
    low, low_faces = fewer(low, low_faces, TRIANGLES)
    turn, across, down = _rolled_out(low[low_faces])
    # Triangles over the seam at the back take all corners from the same side.
    over = np.ptp(turn, axis=1) > 1
    across = np.where(over[:, None] & (across < 0.5), across + 1, across)
    across -= np.where(over, np.maximum(across.max(1) - 1, 0), 0)[:, None]
    down = (down - down.min()) / np.ptp(down)
    x0, y0, x1, y1 = rectangle
    corners = np.stack([x0 + GUTTER + across * (x1 - x0 - 2 * GUTTER), PICTURE - y0 - GUTTER - down * (y1 - y0 - 2 * GUTTER)], -1)
    low = low + HEAD_AT
    follow = weights.smooth(weights.head_and_neck(low), low_faces, len(low), 2)
    return Part("head", low, list(low_faces), corners.reshape(-1, 2) / PICTURE, follow, vertices + HEAD_AT, faces, colours)
