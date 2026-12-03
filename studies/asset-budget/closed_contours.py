"""Remove redundant line vertices from closed filled paths after the bake's coordinate rounding."""
from fractions import Fraction


def between(start, point, end):
    if point == start or point == end:
        return True
    if not all(min(a, c) <= b <= max(a, c) for a, b, c in zip(start, point, end)):
        return False
    # Parse the written coordinates exactly so a nearly straight corner survives.
    ax, ay, bx, by, cx, cy = (Fraction(str(v)) for p in (start, point, end) for v in p)
    return (bx - ax) * (cy - ay) == (by - ay) * (cx - ax)


def compact_contour(contour):
    """Keep the start, all cubic handles, and any turn or reversal in the lines."""
    kept = [contour[0]]
    for segment in contour[1:]:
        if len(segment) == 2:
            if segment == kept[-1][-2:]:
                continue
            if len(kept) > 1 and len(kept[-1]) == 2 and between(kept[-2][-2:], kept[-1], segment):
                kept.pop()
        kept.append(segment)
    # The renderer closes the last edge to the start.
    while len(kept) > 2 and len(kept[-1]) == 2 and between(kept[-2][-2:], kept[-1], kept[0]):
        kept.pop()
    return kept if len(kept) >= 3 else contour
