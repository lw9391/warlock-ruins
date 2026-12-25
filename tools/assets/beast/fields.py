"""The tools for moulding are those of the sculpted warlock (../heroes/own/shape.py)."""

import os
import sys

sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../heroes/own"))

from shape import (along, bump, capsule, cut, ellipsoid, flat_capsule, gradient, join, mesh_of, noise,  # noqa: F401
                   normals_of, smoothstep, unit)
