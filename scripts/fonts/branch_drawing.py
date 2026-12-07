"""Draw cell-aligned Git branch glyphs in Kitty's U+F5D0–U+F60D range."""

from math import cos, pi, sin

from fontTools.pens.ttGlyphPen import TTGlyphPen


FIRST_BRANCH_GLYPH = 0xF5D0
# Each pair of directions joins two edges with a curve. H and V draw full
# straight lines; > names the direction of a taper across the cell.
CONNECTIONS = (
    "H", "V", "L>R", "R>L", "U>D", "D>U", "DR", "DL", "UR", "UL",
    "V UR", "V DR", "UR DR", "V UL", "V DL", "UL DL",
    "H DL", "H DR", "DR DL", "H UL", "H UR", "UL UR",
    "V UL UR", "V DL DR", "H UL DL", "H UR DR",
    "V UL DR", "V UR DL", "H UL DR", "H UR DL",
)
# Each combination maps to a filled node followed by an outlined node.
NODE_EDGES = (
    "", "R", "L", "LR", "D", "U", "UD", "DR", "DL", "UR", "UL",
    "UDR", "UDL", "DLR", "ULR", "UDLR",
)
BRANCH_CODEPOINTS = range(
    FIRST_BRANCH_GLYPH, FIRST_BRANCH_GLYPH + len(CONNECTIONS) + 2 * len(NODE_EDGES)
)


def glyph_name(codepoint):
    return f"branchDrawing{codepoint:X}"


def branch_glyphs(width, ascent, descent):
    """Yield one glyph per branch character with strokes joined at cell edges."""
    half_stroke = width * 0.055
    radius = width * 0.26
    center_x = width / 2
    center_y = (ascent + descent) / 2
    # Extend by a fraction of a stroke to cover renderer rounding at cell edges.
    top = ascent + half_stroke
    bottom = descent - half_stroke
    edges = {"L": (0, center_y), "R": (width, center_y),
             "U": (center_x, top), "D": (center_x, bottom)}

    def polygon(pen, points, *, hole=False):
        area = sum(
            x * next_y - next_x * y
            for (x, y), (next_x, next_y) in zip(points, points[1:] + points[:1])
        )
        if (area > 0) != hole:
            points = points[::-1]
        rounded = [(round(x), round(y)) for x, y in points]
        pen.moveTo(rounded[0])
        for point in rounded[1:]:
            pen.lineTo(point)
        pen.closePath()

    def straight(pen, start, end, *, tapered=False):
        x1, y1 = start
        x2, y2 = end
        shift_x, shift_y = (0, half_stroke) if y1 == y2 else (half_stroke, 0)
        tip_x, tip_y = (0, 0) if tapered else (shift_x, shift_y)
        polygon(pen, [(x1 - shift_x, y1 - shift_y), (x2 - tip_x, y2 - tip_y),
                      (x2 + tip_x, y2 + tip_y), (x1 + shift_x, y1 + shift_y)])

    def curve(pen, vertical, horizontal):
        end_x = edges[horizontal][0]
        end_y = edges[vertical][1]
        radius_x = center_x - end_x
        radius_y = center_y - end_y
        points_outer, points_inner = [], []
        for step in range(13):
            angle = step * pi / 24
            for points, thickness in ((points_outer, half_stroke),
                                      (points_inner, -half_stroke)):
                points.append((
                    end_x + (radius_x + (thickness if radius_x > 0 else -thickness)) * cos(angle),
                    end_y + (radius_y + (thickness if radius_y > 0 else -thickness)) * sin(angle),
                ))
        polygon(pen, points_outer + points_inner[::-1])

    def circle(pen, size, *, hole=False):
        polygon(pen, [(center_x + size * cos(step * pi / 12),
                       center_y + size * sin(step * pi / 12))
                      for step in range(24)], hole=hole)

    for codepoint, strokes in enumerate(CONNECTIONS, FIRST_BRANCH_GLYPH):
        pen = TTGlyphPen(None)
        for stroke in strokes.split():
            if stroke == "H":
                straight(pen, edges["L"], edges["R"])
            elif stroke == "V":
                straight(pen, edges["D"], edges["U"])
            elif ">" in stroke:
                start, end = stroke.split(">")
                straight(pen, edges[start], edges[end], tapered=True)
            else:
                curve(pen, *stroke)
        yield codepoint, pen.glyph()

    first_node = FIRST_BRANCH_GLYPH + len(CONNECTIONS)
    for index, directions in enumerate(NODE_EDGES):
        for filled in (True, False):
            pen = TTGlyphPen(None)
            circle(pen, radius)
            if not filled:
                circle(pen, radius - 2 * half_stroke, hole=True)
            for direction in directions:
                x, y = edges[direction]
                # Meet the ring with a small overlap without covering its hole.
                offset = radius - half_stroke / 2
                if x == center_x:
                    join = center_x, center_y + (offset if y > center_y else -offset)
                else:
                    join = center_x + (offset if x > center_x else -offset), center_y
                straight(pen, (x, y), join)
            yield first_node + index * 2 + int(not filled), pen.glyph()
