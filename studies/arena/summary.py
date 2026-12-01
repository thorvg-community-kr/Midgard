"""Summarises the runs of run15.ts: python3 studies/arena/summary.py <jsonl ...>"""
import sys, json
for f in sys.argv[1:]:
    for l in open(f):
        try:
            r = json.loads(l)
        except Exception:
            continue
        print(r['layout'], r['seed'], 'land', r['land'], 'fell', r['fell'], 'felled', r['felled'], 'lost', r['lost'], 'made', r['made'], 'L', r['level'],
              'tent', r['tent'], 'fire', r['campfire'], 'toRim', round(r['toRim']['median'], 1), 'view', {k: round(v, 1) for k, v in r['view'].items()})
