"""Read the closed ink contours in the Aurum traces. All outputs stay in drawing order."""
import re
import numpy as np
import xml.etree.ElementTree as ET

def read_groups(file):
    groups = {}
    for g in ET.parse(file).getroot().findall('{*}g'):
        offset = np.array(list(map(float, re.findall(r'[-.\d]+', g.get('transform','translate(0 0)')))))
        layers = []
        for path in g.findall('{*}path'):
            rings = []
            for sub in re.split('M', path.get('d'))[1:]:
                pts = []
                for cmd, coords in re.findall(r'([MLC])([^MLCZ]*)','M'+sub):
                    v = list(map(float,re.findall(r'-?(?:\d+\.?\d*|\.\d+)',coords)))
                    if cmd in 'ML':
                        pts.extend(zip(v[::2],v[1::2]))
                    else:
                        for i in range(0,len(v),6):
                            a,b,c,d = np.array([pts[-1],v[i:i+2],v[i+2:i+4],v[i+4:i+6]])
                            length=np.linalg.norm(b-a)+np.linalg.norm(c-b)+np.linalg.norm(d-c)
                            count=max(2,min(34,round(length/3)))
                            for t in np.arange(1,count+1)/count:
                                pts.append((1-t)**3*a+3*t*(1-t)**2*b+3*t*t*(1-t)*c+t**3*d)
                if len(pts)>=3:rings.append(np.array(pts)+offset)
            layers.append((path.get('fill'),rings))
        groups[g.get('id')]=layers
    return groups
