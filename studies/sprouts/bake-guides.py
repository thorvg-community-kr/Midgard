"""Export the artists' registration marks. No image or traced outline is an input."""
from pathlib import Path
import json
from cel_marks import marks, source

dest = Path(__file__).resolve().parents[2] / 'packages/native-renderer/src/assets/sprout-guides.json'
guides = {}
for n, (axis, floor, points) in marks.items():
    guides[n] = [int(q) for x,y in points for q in (x-axis,y-floor)]
dest.write_text(json.dumps(guides,separators=(',',':'))+'\n')

# Keep the simulation clock and inks in a small independent document.
metadata_source=json.loads((dest.parent/'sprouts.json').read_text())
meta={k:metadata_source[k] for k in ('height','ground','clips','inks','looks')}
meta['keys']={n:{a:v[a] for a in ('phase','cue','lift')} for n,v in metadata_source['keys'].items() if 'phase' in v}
# The follow crosses the paper shortly after the hit, giving the heavy return enough time.
meta['keys']['maul-follow']['phase']=.77
meta['cast']=[{k:v for k,v in p.items() if k not in ('hat','lining','mantle','tree')} for p in metadata_source['cast']]
# Use the existing warm skin and hair pairs. A single shaded grey or tan slot in
# the old cel could not turn toward the world's light without losing its identity.
for person in meta['cast']:
    if person['skin']=='folkLeather': person['skin']='folkSkinDeep'
    person['hair']={'folkSlate.shade':'folkHairDeep','folkSkinFair.shade':'folkHairFlax'}.get(person['hair'],person['hair'])
(dest.parent/'sprout-metadata.json').write_text(json.dumps(meta,separators=(',',':'))+'\n')
