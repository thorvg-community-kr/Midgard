"""Blocking from sheets 03–05, in the 96-unit figure space. X increases towards the target.

Each key gives the pelvis (forward displacement, height above the ground), then each boot
(horizontal station, clearance of its lowest point, clockwise pitch). A shared station is a
planted foot. Aerial clearance of the whole puppet is the source key's separate lift.
"""
stand = (0,32, -10,0,0, 11,0,0)
keys = {
    "breathe-out": stand, "breathe-in": (0,32.4,-10,0,0,11,0,0), "gone-last": stand,
    "walk-contact": (0,29, 22,0,-29, -20,0,5),
    "walk-down": (1,25, 13,0,1, -19,1,31),
    "walk-pass": (0,31, 0,0,0, 12,9,18),
    "walk-rise": (0,32, -12,0,35, 17,12,-13),
    "run-catch": (1,27, 23,0,-27, -21,10,65),
    "run-compress": (1,23, 9,0,0, -22,17,76),
    "run-toeoff": (1,29, -22,0,59, 28,13,-10),
    "run-flight": (2,24, -13,7,59, 13,8,36),
    "carry-near": (0,30,-17,0,8,12,0,0), "carry-far": (2,32,13,10,8,-10,0,0),
    "axe-windup": (-2,32,-14,0,0,14,0,0), "axe-overhead": (-3,33,-14,0,0,14,0,0),
    "axe-strike": (5,26,-18,0,12,14,0,0), "axe-follow": (8,22,-20,0,26,14,0,0),
    "kneel-reach": (1,17,-23,0,153,20,0,0), "kneel-tend": (3,16,-23,0,155,20,0,0),
    "sword-gather": (-2,31,-14,0,0,13,0,0), "sword-lift": (-2,30,-14,0,0,17,6,-17),
    "sword-cut": (5,27,-17,0,8,19,0,0), "sword-finish": (9,23,-18,0,19,19,0,0),
    "brace-raise": (0,31,-14,0,0,14,0,0), "brace-plant": (4,22,-17,0,20,14,0,0),
    "struck-recoil": (-5,30,-13,0,0,19,11,-29), "struck-settle": (1,24,-15,0,1,16,0,0),
    "spear-chamber": (-5,26,-17,0,0,15,0,0), "spear-thrust": (6,24,-18,0,9,19,0,0), "spear-retract": (-1,28,-17,0,0,19,0,0),
    "bow-nock": (0,31,-13,0,0,13,0,0), "bow-draw": (-1,32,-13,0,0,13,0,0),
    "bow-loose": (-2,32,-13,0,0,13,0,0), "bow-recover": (0,30,-13,0,0,13,0,0),
    "maul-gather": (-4,23,-15,0,0,15,0,0), "maul-overhead": (-2,34,-15,0,0,15,0,0),
    "maul-strike": (7,24,-20,0,11,17,0,0), "maul-follow": (10,22,-19,5,45,17,0,0),
    "hammer-gather": (-1,27,-16,0,0,16,0,0), "hammer-up": (-3,32,-16,0,0,16,0,0),
    "hammer-hit": (5,25,-17,0,10,16,0,0), "hammer-follow": (0,28,-16,0,0,16,0,0),
    "pick-set": (-1,29,-15,0,0,15,0,0), "pick-up": (-4,32,-16,0,0,15,0,0),
    "pick-hit": (6,23,-18,0,14,16,0,0), "pick-pull": (-2,28,-16,0,2,16,0,0),
    "hop-crouch": (1,18,-10,0,0,10,0,0), "hop-air": (1,21,-8,5,58,10,8,38),
    "hop-land": (2,17,-10,0,0,10,0,0),
    "offer-reach": (2,29,-15,0,3,13,0,0), "offer-share": (4,28,-15,0,6,13,0,0), "offer-release": (0,31,-14,0,0,13,0,0),
}
