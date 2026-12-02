"""Smoothing for the baked outlines of Odin's wolves and ravens: small jags (fur tufts, hackles, toes) are rounded
away and the outline is written again with few points or few cubics. Pure Python, shared by both bakes.

smooth(loop, sigma): a closed polyline resampled evenly and blurred along its length by a Gaussian of `sigma` (the
loop's own units), then grown back about its middle to its first area, so a part keeps its size.
thin(loop, tolerance): Ramer-Douglas-Peucker on a closed polyline.
fit(loop, tolerance): a closed polyline as cubics (Schneider's fit, split at the worst point with a shared tangent).
"""
import math


def area(points):
    return sum(points[i - 1][0] * p[1] - p[0] * points[i - 1][1] for i, p in enumerate(points)) / 2


def oriented(points):
    """The same loop wound one way (positive area), so loops merged in one fill never cut holes in each other."""
    return points if area(points) >= 0 else points[::-1]


def resample(points, step):
    closed = points + [points[0]]
    lengths = [math.dist(closed[i], closed[i + 1]) for i in range(len(points))]
    total = sum(lengths)
    n = max(12, int(total / step))
    out, at, i, run = [], 0.0, 0, 0.0
    for k in range(n):
        target = total * k / n
        while i < len(lengths) - 1 and run + lengths[i] < target:
            run += lengths[i]
            i += 1
        t = (target - run) / (lengths[i] or 1e-9)
        a, b = closed[i], closed[i + 1]
        out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def smooth(points, sigma):
    if sigma <= 0 or len(points) < 4:
        return points
    step = sigma / 4
    pts = resample(points, step)
    n = len(pts)
    reach = min(n // 2, int(3 * sigma / step))
    weights = [math.exp(-0.5 * (k * step / sigma) ** 2) for k in range(-reach, reach + 1)]
    total = sum(weights)
    out = []
    for i in range(n):
        x = y = 0.0
        for k, w in zip(range(-reach, reach + 1), weights):
            p = pts[(i + k) % n]
            x += w * p[0]
            y += w * p[1]
        out.append((x / total, y / total))
    before, after = abs(area(points)), abs(area(out))
    if after > 1e-9:
        cx, cy = sum(p[0] for p in out) / n, sum(p[1] for p in out) / n
        k = math.sqrt(before / after)
        out = [(cx + (x - cx) * k, cy + (y - cy) * k) for x, y in out]
    return out


def thin(points, tolerance):
    def run(a, b):
        if b <= a + 1:
            return []
        (ax, ay), (bx, by) = points[a], points[b]
        span = math.hypot(bx - ax, by - ay) or 1e-9
        far, worst = a, 0
        for i in range(a + 1, b):
            gap = abs((bx - ax) * (ay - points[i][1]) - (ax - points[i][0]) * (by - ay)) / span
            if gap > worst:
                far, worst = i, gap
        return run(a, far) + [far] + run(far, b) if worst > tolerance else []
    if len(points) < 4:
        return points
    half = max(range(len(points)), key=lambda i: math.dist(points[0], points[i]))
    keep = [0] + run(0, half) + [half] + run(half, len(points) - 1) + [len(points) - 1]
    return [points[i] for i in keep]


# ---- Schneider's fit ----

def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1])


def _add(a, b):
    return (a[0] + b[0], a[1] + b[1])


def _mul(a, k):
    return (a[0] * k, a[1] * k)


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1]


def _unit(a):
    n = math.hypot(*a) or 1e-9
    return (a[0] / n, a[1] / n)


def _bez(p, t):
    u = 1 - t
    return (u ** 3 * p[0][0] + 3 * u * u * t * p[1][0] + 3 * u * t * t * p[2][0] + t ** 3 * p[3][0],
            u ** 3 * p[0][1] + 3 * u * u * t * p[1][1] + 3 * u * t * t * p[2][1] + t ** 3 * p[3][1])


def _bez1(p, t):
    u = 1 - t
    return (3 * u * u * (p[1][0] - p[0][0]) + 6 * u * t * (p[2][0] - p[1][0]) + 3 * t * t * (p[3][0] - p[2][0]),
            3 * u * u * (p[1][1] - p[0][1]) + 6 * u * t * (p[2][1] - p[1][1]) + 3 * t * t * (p[3][1] - p[2][1]))


def _bez2(p, t):
    u = 1 - t
    return (6 * u * (p[2][0] - 2 * p[1][0] + p[0][0]) + 6 * t * (p[3][0] - 2 * p[2][0] + p[1][0]),
            6 * u * (p[2][1] - 2 * p[1][1] + p[0][1]) + 6 * t * (p[3][1] - 2 * p[2][1] + p[1][1]))


def _params(points):
    u = [0.0]
    for i in range(1, len(points)):
        u.append(u[-1] + math.dist(points[i], points[i - 1]))
    return [x / (u[-1] or 1) for x in u]


def _generate(points, u, left, right):
    first, last = points[0], points[-1]
    c00 = c01 = c11 = x0 = x1 = 0.0
    for p, t in zip(points, u):
        a1, a2 = _mul(left, 3 * t * (1 - t) ** 2), _mul(right, 3 * t * t * (1 - t))
        c00, c01, c11 = c00 + _dot(a1, a1), c01 + _dot(a1, a2), c11 + _dot(a2, a2)
        tmp = _sub(p, _bez([first, first, last, last], t))
        x0, x1 = x0 + _dot(a1, tmp), x1 + _dot(a2, tmp)
    det = c00 * c11 - c01 * c01
    al = (x0 * c11 - x1 * c01) / det if abs(det) > 1e-12 else 0
    ar = (c00 * x1 - c01 * x0) / det if abs(det) > 1e-12 else 0
    seg = math.dist(first, last)
    if al < 1e-6 * seg or ar < 1e-6 * seg:
        al = ar = seg / 3
    return [first, _add(first, _mul(left, al)), _add(last, _mul(right, ar)), last]


def _error(points, curve, u):
    worst, at = 0.0, len(points) // 2
    for i in range(1, len(points) - 1):
        d = math.dist(_bez(curve, u[i]), points[i])
        if d > worst:
            worst, at = d, i
    return worst, at


def _reparam(points, u, curve):
    out = []
    for p, t in zip(points, u):
        d = _sub(_bez(curve, t), p)
        q1, q2 = _bez1(curve, t), _bez2(curve, t)
        den = _dot(q1, q1) + _dot(d, q2)
        out.append(min(1.0, max(0.0, t - _dot(d, q1) / den)) if abs(den) > 1e-12 else t)
    return out


def _fit(points, left, right, tol, depth=0):
    if len(points) == 2:
        d = math.dist(points[0], points[1]) / 3
        return [[points[0], _add(points[0], _mul(left, d)), _add(points[1], _mul(right, d)), points[1]]]
    u = _params(points)
    curve = _generate(points, u, left, right)
    error, split = _error(points, curve, u)
    if error < tol:
        return [curve]
    for _ in range(12):
        u = _reparam(points, u, curve)
        curve = _generate(points, u, left, right)
        error, split = _error(points, curve, u)
        if error < tol:
            return [curve]
    if depth > 20:
        return [curve]
    split = max(1, min(len(points) - 2, split))
    center = _unit(_sub(points[split - 1], points[split + 1]))
    return _fit(points[:split + 1], left, center, tol, depth + 1) + _fit(points[split:], _mul(center, -1), right, tol, depth + 1)


def fit(points, tolerance):
    """A smooth closed polyline as cubics, starting at its sharpest turn: a list of [p0, c1, c2, p3]."""
    n = len(points)

    def turn(i):
        a, b = _unit(_sub(points[i], points[i - 1])), _unit(_sub(points[(i + 1) % n], points[i]))
        return 1 - _dot(a, b)
    start = max(range(n), key=turn)
    pts = points[start:] + points[:start] + [points[start]]
    left = _unit(_sub(pts[1], pts[0]))
    right = _unit(_sub(pts[-2], pts[-1]))
    return _fit(pts, left, right, tolerance)


def closed(points, width, pixel=2.0):
    """The outline with every notch narrower than `width` filled (a morphological closing of the filled shape, drawn at
    `pixel` units a pixel and traced again): fewer feather cuts, the same reach. The outer boundary only."""
    from PIL import Image, ImageDraw, ImageFilter
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    pad = width * 2
    x0, y0 = min(xs) - pad, min(ys) - pad
    w, h = int((max(xs) + pad - x0) / pixel) + 2, int((max(ys) + pad - y0) / pixel) + 2
    im = Image.new("L", (w, h), 0)
    ImageDraw.Draw(im).polygon([((x - x0) / pixel, (y - y0) / pixel) for x, y in points], fill=255)
    k = max(3, int(width / pixel) | 1)
    im = im.filter(ImageFilter.MaxFilter(k)).filter(ImageFilter.MinFilter(k))
    px = im.load()
    inside = lambda x, y: 0 <= x < w and 0 <= y < h and px[x, y] > 127
    # Moore-neighbour tracing from the topmost-leftmost filled pixel.
    start = next((x, y) for y in range(h) for x in range(w) if inside(x, y))
    around = [(-1, 0), (-1, -1), (0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1)]
    out, at, came = [start], start, 0
    while True:
        for i in range(8):
            d = (came + i) % 8
            nx, ny = at[0] + around[d][0], at[1] + around[d][1]
            if inside(nx, ny):
                at, came = (nx, ny), (d + 5) % 8
                break
        else:
            break
        if at == start:
            break
        out.append(at)
    loop = [(x0 + (x + 0.5) * pixel, y0 + (y + 0.5) * pixel) for x, y in out]
    return loop if (area(loop) >= 0) == (area(points) >= 0) else loop[::-1]
