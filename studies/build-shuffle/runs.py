# Prints each builder's runs of one activity: from when to when, how far it went and where it ended against its place.
import json, sys, math
d = json.load(open(sys.argv[1]))
only = int(sys.argv[2]) if len(sys.argv) > 2 else None
by = {}
for r in d['log']: by.setdefault(r['id'], []).append(r)
for id, rows in by.items():
    if only is not None and id != only: continue
    print('builder', id)
    run = None
    def flush():
        if run: print(f"  {run['t0']:6.2f}-{run['t1']:6.2f} {run['act']:22s} walked {run['w']:5.2f} carry {run['c']} prod {run['p']} end-off-place {run['off']}")
    prev = None
    for r in rows:
        key = (r['activity'], r['carrying'], r['product'])
        step = math.hypot(r['x'] - prev['x'], r['y'] - prev['y']) if prev else 0
        off = round(math.hypot(r['x'] - r['spot'][0], r['y'] - r['spot'][1]), 2) if r['spot'] else None
        if not run or run['key'] != key:
            flush(); run = {'key': key, 't0': r['t'], 'act': r['activity'], 'w': 0, 'c': r['carrying'], 'p': r['product']}
        run['t1'] = r['t']; run['w'] += step; run['off'] = off
        prev = r
    flush()
