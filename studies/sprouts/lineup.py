"""Scissors for the twelve *assembled* people of plate 01.

Coordinates are local to the SVG's named person-NN groups, in sheet pixels. The neckline
passes under the chin, kerchief knot or braid. The side cuts continue the side seams under
the sleeves. Inks are resolved before cutting, since the trace paints over earlier colours.
"""
from collections import defaultdict
from pathlib import Path
import xml.etree.ElementTree as ET

from shapely import affinity
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

# The original indexed paper inks, each already a material of Midgard.
hex_codes = "f5bd86 ca8b59 96543e 503632 8a9e64 526549 b86147 763e36 e4d5ba aaa094 758094 414453 d6a455".split()
codes = "pobugvrxalsdy"
colors = dict(zip(codes, ["folkSkinFair", "folkSkinFair.shade", "folkLeather", "folkLeather.shade",
                          "folkGreen", "folkGreen.shade", "folkRusset", "folkBoot", "folkOat",
                          "folkOat.shade", "folkSlate", "folkSlate.shade", "folkWood"]))
code_of = dict(zip(("#" + h for h in hex_codes), codes))

# Pelvis centre, neckline from left to right, near/far side at armpit and waist,
# pair dyed by the tree, skin inks, hair inks, and sleeve/cuff materials.
people = [
    (62, [(4,77),(33,76),(45,70),(60,82),(75,89),(110,84)], (42,91,39,93), 'gv', 'po', 'bu', 'cloth','folkOat'),
    (65, [(0,80),(35,78),(51,77),(77,88),(99,80)], (43,89,40,94), 'rx', 'bu', 'du', 'cloth','folkSkinFair'),
    (66, [(0,97),(38,96),(53,76),(71,73),(87,81),(110,76)], (53,93,47,93), 'al', 'po', 'yob', 'cloth','folkSlate'),
    (68, [(0,83),(36,79),(52,72),(76,85),(96,76),(120,74)], (49,99,48,100), 'ls', 'bu', 'du', 'folkOat','folkOat'),
    (66, [(0,100),(28,98),(44,78),(54,72),(75,77),(94,85),(120,78)], (48,96,45,94), 'vg', 'yo', 'rbx', 'folkOat','folkOat.shade'),
    (69, [(0,83),(29,82),(43,76),(55,67),(65,76),(87,91),(110,91)], (45,97,45,98), 'rx', 'po', 'svd', 'cloth','folkOat'),
    (68, [(0,99),(28,100),(43,75),(61,70),(85,77),(106,86),(124,76)], (46,100,43,102), 'sl', 'po', 'duy', 'folkOat','folkOat'),
    (66, [(0,83),(32,82),(48,70),(60,73),(79,85),(108,83)], (45,92,42,98), 'gv', 'po', 'oyb', 'folkOat','folkOat'),
    (72, [(0,82),(26,82),(44,83),(67,89),(88,93),(111,82),(131,66)], (47,101,44,104), 'gv', 'po', 'yob', 'folkRusset','folkOat'),
    (72, [(0,113),(26,111),(40,88),(51,75),(69,80),(90,82),(101,77),(111,103),(136,111)], (49,101,48,103), 'rx', 'bu', 'ud', 'folkOat','folkOat'),
    (67, [(0,74),(27,73),(44,68),(60,71),(82,87),(104,78),(124,75)], (47,93,45,97), 'ls', 'po', 'svd', 'cloth','folkOat'),
    (65, [(0,137),(17,137),(26,117),(34,89),(45,71),(61,72),(84,81),(111,77)], (43,96,42,98), 'gv', 'po', 'yob', 'folkOat','folkOat'),
]
# Mantles cross the shoulder and retain their own back edge past the sleeve. Heads with a covering
# use the painted hood/kerchief for the crown at small sizes as well.
mantles = {4:'lsd', 7:'lsd', 9:'gvd', 10:'rx', 12:'gv'}
cover = {9:'gv', 10:'al'}
hair_ink = ['b','d','y','d','r','s','d','o','y','u','s','y']
skin_ink = ['p','b','p','b','y','p','p','p','p','b','p','p']
default_tree = [0,1,2,3,0,1,3,0,0,1,3,0]


def polygons(shape, smallest=0):
    for p in getattr(shape, "geoms", [shape]):
        if p.geom_type == "Polygon" and p.area > smallest:
            yield p
        elif p.geom_type in ("GeometryCollection", "MultiPolygon"):
            yield from polygons(p, smallest)


def bake_lineup(parts, parse, polyline, rings_of, bake_part):
    root = ET.parse(Path(__file__).with_name("pawnfolk-people.svg"))
    groups = {g.get('id'): g for g in root.findall('{*}g')}
    cast = []
    for number, (axis, neck, sides, dye, skin, hair, sleeve, cuff) in enumerate(people, 1):
        group = groups[f'person-{number:02d}']
        painted, covered = defaultdict(list), Polygon()
        for path in reversed(group.findall('{*}path')):
            shape = Polygon()
            for contour in parse(path.get('d')):
                pts = polyline(contour)
                if len(pts) >= 3:
                    shape = shape.symmetric_difference(Polygon(pts).buffer(0))
            color = code_of[path.get('fill')]
            painted[color].append(shape.difference(covered))
            covered = covered.union(shape)
        inks = {color: unary_union(shapes) for color, shapes in painted.items()}
        ground = covered.bounds[3]
        scale = 96 / (ground - covered.bounds[1])

        def dyed(c):
            return 'cloth' if c == dye[0] else 'cloth.shade' if c == dye[1] else colors[c]

        def make(name, layers, origin):
            # Tiny overlaps under neighbouring fills prevent antialias cracks at the shared edge.
            all_ink = unary_union([s for _, s in layers])
            if all_ink.is_empty:
                return
            placed = []
            for ink, region in layers:
                region = unary_union(list(polygons(region, 1.1)))
                if region.is_empty:
                    continue
                region = region.buffer(.30, quad_segs=2).intersection(all_ink)
                shape = affinity.affine_transform(region, [scale, 0, 0, scale, 45-axis*scale-origin[0], 96-ground*scale-origin[1]])
                placed.append((ink, rings_of(shape)))
            parts[f'{name}-{number}'] = bake_part(placed)

        head_zone = Polygon([(-30,-20),(170,-20),(170,neck[-1][1]),*reversed(neck),(-30,neck[0][1])])
        head = {c:s.intersection(head_zone) for c,s in inks.items()}
        face = covered.intersection(head_zone)
        # The vectoriser sometimes leaves a subpixel channel between two neighbouring inks.
        # An uninterrupted underpainting follows their actual common outer silhouette.
        def paper(shape):
            return unary_union([Polygon(poly.exterior, [r for r in poly.interiors if Polygon(r).area > 14])
                                for poly in polygons(shape.buffer(.70).buffer(-.70), 4)])
        face = paper(face)
        # Put the lead skin colour behind the complete portrait. Its hair/beard share the same
        # registration as the cheek, ear and eye for every tilt, including a left-facing reflection.
        face_tone = colors[skin_ink[number-1]]
        cap_fabric = cover.get(number, '')
        def head_ink(c):
            return dyed(c) if c in dye and (number == 9 or c not in hair) else colors[c]
        portrait = [(face_tone,face)] + [(head_ink(c),s) for c,s in head.items() if head_ink(c) != face_tone]
        make('face', portrait, (46,35))
        # Only the visible lower locks and cheeks remain below a helmet. The crown is rebuilt by the cap.
        # The inclined brow follows the ear to the forehead. Headgear is registered to that same brow.
        head_left = [21,18,17,22,19,16,26,20,32,31,20,22][number-1]
        head_right = [105,104,109,111,112,106,111,105,116,113,103,110][number-1]
        brow = [39,39,39,40,39,39,39,38,40,39,40,39][number-1]
        under_hat = Polygon([(-20,65),(head_left, brow+10),(head_right,brow-9),(165,brow-9),(165,170),(-20,170)])
        # Remove the fabric behind a helmet. Rounded face/back hair carry through from the original drawing.
        hatted = [(ink,s.intersection(under_hat)) for ink,s in portrait[1:] if ink not in ('cloth','cloth.shade')]
        hatted_face = face.intersection(under_hat)
        if cap_fabric:
            hatted_face = unary_union([s for c,s in head.items() if c not in cap_fabric]).intersection(under_hat)
            hatted = [(ink,s.intersection(hatted_face)) for ink,s in hatted]
        make('hatted', [(face_tone,hatted_face), *hatted], (46,35))
        crown = unary_union([s for c,s in head.items() if c not in set(skin) and c != dye[0] or c in cap_fabric])
        crown = unary_union(list(polygons(crown, 8)))
        make('face-base', [(face_tone,face)], (46,35))
        crown_tone = 'cloth' if number == 9 else 'folkOat' if number == 10 else colors[hair_ink[number-1]]
        make('crown', [(crown_tone,crown)], (46,35))
        make('hat-base', [(face_tone,hatted_face)], (46,35))

        # Rest portraits and outfits stay exactly on the paper. The gait bake uses the
        # garment printed in each action cel and its original waist and hem.
        nl,fr,nw,fw=sides
        trunk = Polygon([(nl+4,67),(fr-9,67),(fr,90),(fr,116),(fw,137),(fw+4,153),(162,168),
                         (162,205),(-12,205),(-12,168),(nw-7,151),(nw,134),(nw+3,118),(nl,110),(nl,90)])
        lining = {4:'folkGreen',7:'folkOat',9:'folkRusset',10:'folkOat',12:'folkOat'}.get(number,'cloth')
        whole = paper(covered)
        layers = [(lining,whole)]
        for c,region in inks.items():
            layers += [(head_ink(c),region.intersection(head_zone)),(dyed(c),region.difference(head_zone))]
        make('relaxed', layers, (45,66.5))
        hands = unary_union([s for c,s in inks.items() if c in skin]).intersection(box(-5,122,160,159)).difference(trunk)
        boots = unary_union([s for c,s in inks.items() if c in "budx"]).intersection(box(-5,165,160,210))
        make('rest-boots',[('folkBoot.shade',boots)],(45,66.5))
        make('rest-cloth',[('cloth',whole.difference(head_zone).difference(boots).difference(hands))],(45,66.5))
        make('rest-skin',[(face_tone,face.union(hands))],(45,66.5))
        make('rest-crown',[(crown_tone,crown)],(45,66.5))
        brow_x = (head_left+head_right)/2
        cast.append(dict(skin=face_tone, hair=crown_tone, sleeve=sleeve, cuff=cuff, lining=lining,
                         mantle=number in mantles, tree=default_tree[number-1],
                         hat=[round(45+(brow_x-axis)*scale-46,2),round(96+(brow+7-ground)*scale-35,2),
                              round((head_right-head_left+10)*scale,2)]))
    return cast
