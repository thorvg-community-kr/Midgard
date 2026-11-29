#!/usr/bin/env python3
"""Refits the baked outlines of the background with the fewest cubic segments that stay within a tolerance.

The tolerance is a third of a screen pixel at the closest zoom of the game (12), so 1/36 of a world pixel, measured at
the largest size each asset is ever drawn. Every outline is cut at its corners (a joint whose two tangents differ by
more than `corner` degrees, and both ends of every straight line), so sharp corners stay sharp and lines stay lines;
each smooth run between corners is fitted by Schneider's algorithm (fit with the run's own end tangents, reparametrise
by Newton steps, split at the worst point with one shared tangent so the join stays smooth) and kept only when the fit
has fewer segments than the run it replaces. The result is checked both ways against a dense sampling of the original
(the Hausdorff distance); an outline that does not pass keeps its original segments.

    python3 studies/asset-budget/refit.py [--write] [--report FILE] [--tolerance WORLD_PX]

Without --write it only reports. It can be run again: an outline already as lean as the tolerance allows is left as
it is. Assets refitted (only the background; units, monsters and Odin are left alone):
  shore-cutouts.json   the fir (needles, boughs, rime) and its trunk
  first-land.json      the skull, ribs, ice and vents
  world-wreath.json    the leaves of the World Tree's sprays and the wreath's
"""
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "packages/native-renderer/src/assets"
TOLERANCE = (1 / 3) / 12  # world pixels: a third of a screen pixel at zoom 12
if "--tolerance" in sys.argv:
    TOLERANCE = float(sys.argv[sys.argv.index("--tolerance") + 1])
CORNER = 12.0  # degrees between tangents that make a joint a corner
SAMPLES = 40  # samples a source segment


def bez(p, t):
    u = 1 - t
    return (
        u * u * u * p[0][0] + 3 * u * u * t * p[1][0] + 3 * u * t * t * p[2][0] + t * t * t * p[3][0],
        u * u * u * p[0][1] + 3 * u * u * t * p[1][1] + 3 * u * t * t * p[2][1] + t * t * t * p[3][1],
    )


def bez1(p, t):
    u = 1 - t
    return (
        3 * (u * u * (p[1][0] - p[0][0]) + 2 * u * t * (p[2][0] - p[1][0]) + t * t * (p[3][0] - p[2][0])),
        3 * (u * u * (p[1][1] - p[0][1]) + 2 * u * t * (p[2][1] - p[1][1]) + t * t * (p[3][1] - p[2][1])),
    )


def bez2(p, t):
    u = 1 - t
    return (
        6 * (u * (p[2][0] - 2 * p[1][0] + p[0][0]) + t * (p[3][0] - 2 * p[2][0] + p[1][0])),
        6 * (u * (p[2][1] - 2 * p[1][1] + p[0][1]) + t * (p[3][1] - 2 * p[2][1] + p[1][1])),
    )


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1])


def add(a, b):
    return (a[0] + b[0], a[1] + b[1])


def mul(a, k):
    return (a[0] * k, a[1] * k)


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1]


def norm(a):
    return math.hypot(a[0], a[1])


def unit(a):
    n = norm(a)
    return (a[0] / n, a[1] / n) if n > 1e-12 else (0.0, 0.0)


def start_tangent(seg):
    """Unit direction a segment leaves its start in (a coincident handle falls back to the next point)."""
    for q in seg[1:]:
        d = sub(q, seg[0])
        if norm(d) > 1e-9:
            return unit(d)
    return (0.0, 0.0)


def end_tangent(seg):
    """Unit direction a segment arrives at its end in."""
    for q in reversed(seg[:-1]):
        d = sub(seg[-1], q)
        if norm(d) > 1e-9:
            return unit(d)
    return (0.0, 0.0)


# ---- Schneider's fit (Graphics Gems, "An algorithm for automatically fitting digitized curves") ----


def fit_cubic(points, left, right, tol, depth=0):
    """Cubics through `points` (a list of (x, y)), leaving along unit `left` and arriving along unit `right`."""
    if len(points) == 2:
        d = norm(sub(points[1], points[0])) / 3
        return [[points[0], add(points[0], mul(left, d)), add(points[1], mul(right, -d)), points[1]]]
    u = chord_params(points)
    bez_curve = generate(points, u, left, right)
    error, split = max_error(points, bez_curve, u)
    if error < tol:
        return [bez_curve]
    if error < tol * 16:
        for _ in range(20):
            u = reparam(points, u, bez_curve)
            bez_curve = generate(points, u, left, right)
            error, split = max_error(points, bez_curve, u)
            if error < tol:
                return [bez_curve]
    if depth > 24:
        return None
    split = max(1, min(len(points) - 2, split))
    center = unit(sub(points[split - 1], points[split + 1]))
    a = fit_cubic(points[: split + 1], left, center, tol, depth + 1)
    b = fit_cubic(points[split:], mul(center, -1), right, tol, depth + 1)
    return None if a is None or b is None else a + b


def chord_params(points):
    u = [0.0]
    for i in range(1, len(points)):
        u.append(u[-1] + norm(sub(points[i], points[i - 1])))
    total = u[-1] or 1
    return [x / total for x in u]


def generate(points, u, left, right):
    first, last = points[0], points[-1]
    c = [[0.0, 0.0], [0.0, 0.0]]
    x = [0.0, 0.0]
    for p, t in zip(points, u):
        a1 = mul(left, 3 * t * (1 - t) ** 2)
        a2 = mul(right, 3 * t * t * (1 - t))
        c[0][0] += dot(a1, a1)
        c[0][1] += dot(a1, a2)
        c[1][1] += dot(a2, a2)
        base = bez([first, first, last, last], t)
        tmp = sub(p, base)
        x[0] += dot(a1, tmp)
        x[1] += dot(a2, tmp)
    c[1][0] = c[0][1]
    det = c[0][0] * c[1][1] - c[1][0] * c[0][1]
    alpha_l = (x[0] * c[1][1] - x[1] * c[0][1]) / det if abs(det) > 1e-12 else 0
    alpha_r = (c[0][0] * x[1] - c[1][0] * x[0]) / det if abs(det) > 1e-12 else 0
    seg = norm(sub(last, first))
    eps = 1e-6 * seg
    if alpha_l < eps or alpha_r < eps:
        alpha_l = alpha_r = seg / 3
    return [first, add(first, mul(left, alpha_l)), add(last, mul(right, alpha_r)), last]


def max_error(points, curve, u):
    worst, at = 0.0, len(points) // 2
    for i in range(1, len(points) - 1):
        d = norm(sub(bez(curve, u[i]), points[i]))
        if d > worst:
            worst, at = d, i
    return worst, at


def reparam(points, u, curve):
    out = []
    for p, t in zip(points, u):
        d = sub(bez(curve, t), p)
        q1, q2 = bez1(curve, t), bez2(curve, t)
        num = dot(d, q1)
        den = dot(q1, q1) + dot(d, q2)
        out.append(min(1.0, max(0.0, t - num / den)) if abs(den) > 1e-12 else t)
    return out


# ---- outlines ----


def sample(segments, per=SAMPLES):
    """Dense points along segments (each a list of 2 or 4 points)."""
    out = [segments[0][0]]
    for seg in segments:
        if len(seg) == 2:
            for k in range(1, per + 1):
                t = k / per
                out.append((seg[0][0] + (seg[1][0] - seg[0][0]) * t, seg[0][1] + (seg[1][1] - seg[0][1]) * t))
        else:
            for k in range(1, per + 1):
                out.append(bez(seg, k / per))
    return out


def seg_distance(p, a, b):
    ab = sub(b, a)
    l2 = dot(ab, ab)
    t = 0 if l2 == 0 else max(0, min(1, dot(sub(p, a), ab) / l2))
    return norm(sub(p, add(a, mul(ab, t))))


def hausdorff(a_pts, b_pts):
    def one_way(xs, ys):
        worst = 0.0
        for p in xs:
            best = min(seg_distance(p, ys[i], ys[i + 1]) for i in range(len(ys) - 1))
            worst = max(worst, best)
        return worst

    return max(one_way(a_pts, b_pts), one_way(b_pts, a_pts))


def refit_loop(segments, tol):
    """Segments of one closed outline in world pixels; returns the refitted segments."""
    n = len(segments)
    corner = []
    for i in range(n):
        prev, seg = segments[i - 1], segments[i]
        if len(prev) == 2 or len(seg) == 2:
            corner.append(True)
            continue
        a, b = end_tangent(prev), start_tangent(seg)
        angle = math.degrees(math.acos(max(-1, min(1, dot(a, b))))) if norm(a) and norm(b) else 180
        corner.append(angle > CORNER)
    starts = [i for i in range(n) if corner[i]]
    if not starts:
        starts = [0]
    out = []
    for k, s in enumerate(starts):
        e = starts[(k + 1) % len(starts)]
        run = []
        i = s
        while True:
            run.append(segments[i])
            i = (i + 1) % n
            if i == e:
                break
        if len(run) == 1 or len(run[0]) == 2:
            out.extend(run)
            continue
        # A run of cubics between corners: fit it from its own end tangents.
        pts = sample(run, 24)
        dedup = [pts[0]]
        for p in pts[1:]:
            if norm(sub(p, dedup[-1])) > 1e-9:
                dedup.append(p)
        fitted = fit_cubic(dedup, start_tangent(run[0]), mul(end_tangent(run[-1]), -1), tol * 0.8)
        if fitted is None or len(fitted) >= len(run) or any(len(set(map(tuple, c))) < 2 for c in fitted):
            out.extend(run)
        else:
            out.extend(fitted)
    # Starting where the original starts keeps the files' outlines comparable.
    first = segments[0][0]
    for i, seg in enumerate(out):
        if norm(sub(seg[0], first)) < 1e-9:
            out = out[i:] + out[:i]
            break
    return out


# ---- the asset formats ----


def ink_to_segments(contour, sx, sy):
    """A contour of cutout-ink.ts: a start, then [x, y] lines and [x1, y1, x2, y2, x, y] cubics; closed."""
    at = (contour[0][0] * sx, contour[0][1] * sy)
    segs = []
    for p in contour[1:]:
        if len(p) == 2:
            q = (p[0] * sx, p[1] * sy)
            segs.append([at, q])
        else:
            q = (p[4] * sx, p[5] * sy)
            segs.append([at, (p[0] * sx, p[1] * sy), (p[2] * sx, p[3] * sy), q])
        at = q
    if norm(sub(at, segs[0][0])) > 1e-9:
        segs.append([at, segs[0][0]])  # the close
    return segs


def segments_to_ink(segs, sx, sy, digits, original):
    out = [list(original[0])]
    kept = {}
    for p in original[1:]:
        kept[tuple(p)] = True
    closing = len(segs[-1]) == 2 and norm(sub(segs[-1][1], segs[0][0])) < 1e-9 and len(original[-1]) == 2 and (
        original[-1][0] * sx,
        original[-1][1] * sy,
    ) != segs[0][0]
    body = segs[:-1] if closing else segs
    for seg in body:
        if len(seg) == 2:
            out.append(rounded([seg[1][0] / sx, seg[1][1] / sy], digits, original))
        else:
            out.append(
                rounded(
                    [seg[1][0] / sx, seg[1][1] / sy, seg[2][0] / sx, seg[2][1] / sy, seg[3][0] / sx, seg[3][1] / sy],
                    digits,
                    original,
                )
            )
    return out


def rounded(values, digits, original):
    """A segment as it was in the file when it is unchanged, else rounded to `digits` places."""
    for p in original:
        if len(p) == len(values) and all(abs(a - b) < 1e-9 for a, b in zip(p, values)):
            return list(p)
    return [round(v, digits) for v in values]


def loop_to_segments(loop, s):
    at = (loop[0] * s, loop[1] * s)
    segs = []
    for i in range(2, len(loop), 6):
        q = (loop[i + 4] * s, loop[i + 5] * s)
        segs.append([at, (loop[i] * s, loop[i + 1] * s), (loop[i + 2] * s, loop[i + 3] * s), q])
        at = q
    return segs


def segments_to_loop(segs, s, digits):
    out = [round(segs[0][0][0] / s, digits), round(segs[0][0][1] / s, digits)]
    for seg in segs:
        if len(seg) == 2:
            a, b = seg
            c1, c2 = add(a, mul(sub(b, a), 1 / 3)), add(a, mul(sub(b, a), 2 / 3))
            seg = [a, c1, c2, b]
        for q in seg[1:]:
            out += [round(q[0] / s, digits), round(q[1] / s, digits)]
    return out


def loop_area(loop):
    pts = [(loop[0], loop[1])] + [(loop[i + 4], loop[i + 5]) for i in range(2, len(loop), 6)]
    return sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts))) / 2


def reversed_loop(loop):
    """The same closed outline traced the other way round."""
    knots = [(loop[0], loop[1])]
    handles = []
    for i in range(2, len(loop), 6):
        handles.append(((loop[i], loop[i + 1]), (loop[i + 2], loop[i + 3])))
        knots.append((loop[i + 4], loop[i + 5]))
    out = [*knots[-1]]
    for k in range(len(handles) - 1, -1, -1):
        c1, c2 = handles[k]
        out += [*c2, *c1, *knots[k]]
    return out


def same_loop(segs, original_segs):
    return len(segs) == len(original_segs) and all(
        all(norm(sub(a, b)) < 1e-9 for a, b in zip(x, y)) for x, y in zip(segs, original_segs)
    )


def refit_ink(contour, sx, sy, digits):
    segs = ink_to_segments(contour, sx, sy)
    new = refit_loop(segs, TOLERANCE)
    if same_loop(new, segs):
        return contour, 0, len(segs), len(segs)
    out = segments_to_ink(new, sx, sy, digits, contour)
    error = hausdorff(sample(segs), sample(ink_to_segments(out, sx, sy)))
    if error > TOLERANCE:
        return contour, error, len(segs), len(segs)
    return out, error, len(segs), len(ink_to_segments(out, sx, sy))


def refit_flat(loop, s, digits):
    segs = loop_to_segments(loop, s)
    new = refit_loop(segs, TOLERANCE)
    if same_loop(new, segs):
        return loop, 0, len(segs), len(segs)
    out = segments_to_loop(new, s, digits)
    error = hausdorff(sample(segs), sample(loop_to_segments(out, s)))
    if error > TOLERANCE:
        return loop, error, len(segs), len(segs)
    return out, error, len(segs), len(loop_to_segments(out, s))


# The largest size each asset is drawn at, in world pixels (see the painters).
FIR_WIDE = 2 * 9 * 1.55 * 1.5  # tree-painter.ts treeCrown: halfWidth at the largest size
FIR_HIGH = 30 * (2.55 * 1.55**0.75) * 1.25  # its height at the largest size and slenderness
TRUNK_WIDE, TRUNK_HIGH = FIR_WIDE / 2 * 0.44, 5 * 1.55 * 1.7
OUTCROP_WIDE = {"skull": 672, "rib": 370, "ice": 90 * 1.17, "vent": 68 * 1.17}
LEAF_SCALE = 0.45  # world-tree.ts leafSize; the wreath draws them at 0.4


def main():
    write = "--write" in sys.argv
    report = []
    totals = {}

    def note(asset, part, before, after, error):
        t = totals.setdefault(asset, [0, 0])
        t[0] += before
        t[1] += after
        if before != after:
            report.append(f"| {asset} | {part} | {before} | {after} | {error:.4f} |")

    # shore-cutouts.json: the fir and its trunk only.
    path = ASSETS / "shore-cutouts.json"
    cut = json.loads(path.read_text())
    for part, (sx, sy) in {"fir": (FIR_WIDE, FIR_HIGH), "trunk": (TRUNK_WIDE, TRUNK_HIGH)}.items():
        for ink, contours in cut[part].items():
            for i, contour in enumerate(contours):
                new, err, b, a = refit_ink(contour, sx, sy, 4)
                contours[i] = new
                note("shore-cutouts", f"{part}.{ink}[{i}]", b, a, err)
    if write:
        save(path, cut)

    # first-land.json: every outcrop's inks.
    path = ASSETS / "first-land.json"
    land = json.loads(path.read_text())
    for form, part in land.items():
        wide = OUTCROP_WIDE.get(form)
        if not wide:
            continue
        high = wide / part["aspect"]
        for ink, contours in part["inks"].items():
            for i, contour in enumerate(contours):
                new, err, b, a = refit_ink(contour, wide, high, 5)
                contours[i] = new
                note("first-land", f"{form}.{ink}[{i}]", b, a, err)
    if write:
        save(path, land)

    # world-wreath.json: the leaves.
    path = ASSETS / "world-wreath.json"
    kit = json.loads(path.read_text())
    for part, value in kit.items():
        if not isinstance(value, dict):
            continue
        for j, leaf in enumerate(value["leaves"]):
            for i, loop in enumerate(leaf["loops"]):
                new, err, b, a = refit_flat(loop, LEAF_SCALE, 2)
                leaf["loops"][i] = new
                note("world-wreath", f"{part}.leaves[{j}][{i}]", b, a, err)
    # Every leaf turns one way, so leaves of one tone drawn as one shape fill as one where they overlap.
    turned = 0
    for part, value in kit.items():
        if not isinstance(value, dict):
            continue
        for leaf in value["leaves"]:
            for i, loop in enumerate(leaf["loops"]):
                if loop_area(loop) > 0:
                    leaf["loops"][i] = reversed_loop(loop)
                    turned += 1
    report.append(f"| world-wreath | loops turned to the kit's one winding | {turned} | {turned} | 0 |")
    if write:
        save(path, kit)

    lines = [
        f"Tolerance {TOLERANCE:.4f} world px (1/3 px at zoom 12), corners over {CORNER} degrees kept.",
        "",
        "| asset | segments before | after |",
        "|---|---|---|",
        *[f"| {k} | {v[0]} | {v[1]} |" for k, v in totals.items()],
        "",
        "| asset | outline | segments before | after | largest distance (world px) |",
        "|---|---|---|---|---|",
        *report,
    ]
    text = "\n".join(lines)
    if "--report" in sys.argv:
        Path(sys.argv[sys.argv.index("--report") + 1]).write_text(text + "\n")
    print(text)


def save(path, data):
    """Writes an asset only when its data changed, in the file's own layout."""
    if json.loads(path.read_text()) != data:
        path.write_text(dump_like(data, path))


def dump_like(data, path):
    """Writes in the file's own layout: one line, or indented."""
    old = path.read_text()
    if old.count("\n") <= 1:
        return json.dumps(data, separators=(",", ":")) + ("\n" if old.endswith("\n") else "")
    indent = len(old.split("\n")[1]) - len(old.split("\n")[1].lstrip())
    return json.dumps(data, indent=indent) + ("\n" if old.endswith("\n") else "")


if __name__ == "__main__":
    main()
