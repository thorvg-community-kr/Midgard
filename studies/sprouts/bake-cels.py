# /// script
# dependencies = ["numpy", "opencv-python-headless", "pillow"]
# ///
"""Expose the approved whole drawings and register coloured in-betweens to the same marks.

uv run --script studies/sprouts/bake-cels.py
Each cel carries its original silhouette, contact points and paper inks. A signed-distance
in-between changes the contours themselves. An implement travels on the arc between its
two drawn bearings. The approved drawing is sampled directly at either end of each interval.
"""
from pathlib import Path
import base64, json, math
from functools import lru_cache
from PIL import Image
import cv2
import numpy as np
from cel_marks import here, marks, source
from cel_wardrobe import garments
import cel_breakdowns as breakdown

root=here.parents[1]
W,H=352,268
origin=np.array([134,234])
yy,xx=np.mgrid[:H,:W].astype('float32')
grid=np.stack((xx,yy),axis=2)
rgb=np.array([list(bytes.fromhex(v['hex'][1:])) for v in source['sourceInkIndex'].values()],dtype='float32')
# Each ink is named for its occurrence on paper. Paint slots recolour exposed skin, cloth and working faces.
ink=['','folkSkinFair','folkSkinFair.shade','folkLeather','folkLeather.shade','folkGreen','folkGreen.shade',
     'folkRusset','folkBoot','folkOat','folkOat.shade','folkSlate','folkSlate.shade','folkWood']
@lru_cache(None)
def trace(sheet):
    # The indexed masters are the approval plates. Read their original colour boundaries
    # directly so an antialiased SVG edge cannot acquire a neighbouring palette slot.
    path=here/'cels'/Path(sheet).with_suffix('.png')
    with Image.open(path) as im:
        if im.mode!='P' or im.getpalette()[:len(rgb)*3]!=rgb.flatten().astype(int).tolist():
            raise ValueError(f'Unexpected pawnfolk palette in {path.name}')
        return np.array(im)

def poly(coords,x,y):
    p=np.zeros((H,W),np.uint8)
    cv2.fillPoly(p,[np.array(coords,np.int32)-np.array([x,y],np.int32)+origin.astype(np.int32)],1)
    return p!=0

def disc(pt,rx,ry):
    return ((xx-pt[0])/rx)**2+((yy-pt[1])/ry)**2<=1

def capsule(pt,to,radius):
    v=to-pt
    u=np.clip(((xx-pt[0])*v[0]+(yy-pt[1])*v[1])/max(1,v@v),0,1)
    return (xx-pt[0]-u*v[0])**2+(yy-pt[1]-u*v[1])**2<radius**2

def polygon_line(points,lo=-2000,hi=2000):
    return [(lo,-2000),(hi,-2000),(hi,points[-1][1]),*reversed(points),(lo,points[0][1])]

# The bottom edge of the original head where another actor's hand, a shield or a lifted
# sleeve passes in front. Points run from nape to chin. The rest follows the inked edge.
necks={
 'axe-windup':[(158,835),(180,839),(197,850),(211,862),(235,865)],
 'axe-overhead':[(524,834),(542,838),(558,855),(573,877),(593,872)],
 'pick-up':[(485,375),(502,375),(525,388),(548,405),(569,409)],
 'maul-overhead':[(493,1068),(500,1076),(508,1094),(521,1107),(551,1114)],
 'struck-recoil':[(714,368),(747,367),(769,356),(807,355),(822,340)],
 'bow-nock':[(95,862),(113,870),(145,870),(165,865),(199,846)],
 'bow-draw':[(397,862),(419,870),(440,854),(461,849),(478,855),(501,847)],
 'bow-loose':[(736,861),(752,851),(782,849),(788,861),(809,866),(847,849)],
 'bow-recover':[(1078,863),(1102,877),(1132,872),(1161,860),(1184,845)]}
# The far actor in the tending and exchange cels is a different world object.
keep={
 'kneel-reach':[(199,1062),(349,1062),(349,1175),(324,1176),(315,1216),(199,1216)],
 'kneel-tend':[(916,1075),(1095,1075),(1078,1179),(1042,1181),(1045,1193),(1018,1197),(1015,1215),(916,1215)],
 'offer-reach':[(34,870),(178,870),(178,1060),(34,1060)],
 'offer-share':[(395,871),(586,871),(597,931),(560,943),(546,953),(536,964),(526,978),(510,1007),(510,1060),(395,1060)],
 'offer-release':[(707,870),(877,870),(877,954),(843,964),(836,1060),(707,1060)]}
shield_shapes={
 'sword-gather':(214,155,32,50),'sword-lift':(546,148,28,48),'sword-cut':(813,160,24,45),
 'sword-finish':(1168,174,25,47),'brace-raise':(201,367,35,53),'brace-plant':(539,422,43,55),
 'struck-recoil':(871,362,41,45),'struck-settle':(1190,426,32,51),
 'spear-chamber':(189,649,28,50),'spear-thrust':(505,652,22,47),'spear-retract':(818,644,29,51)}
gear_of={'idle':'axe','axe':'axe','pick':'pick','hammer':'hammer','cut':'sword','thrust':'spear','bow':'bow','maul':'maul','take':'hammer'}
# Exact sheet regions for low-hanging or foreshortened tools, bow/quiver and packs.
gear_polys={
 'breathe-out':[(122,162),(134,159),(175,194),(155,229),(126,225),(124,202),(151,190)],
 'breathe-in':[(477,157),(491,155),(528,191),(506,231),(477,227),(477,199),(503,188)],
 'hammer-gather':[(142,181),(151,187),(196,148),(201,137),(173,122),(159,143),(167,148)],
 'hammer-follow':[(1165,172),(1176,179),(1209,128),(1180,113),(1173,132),(1186,139)],
 'pick-up':[(416,388),(420,337),(453,304),(486,295),(466,333),(489,352),(500,381),(488,379),(453,347)],
 'offer-share':[(491,997),(501,1005),(562,941),(581,943),(596,930),(562,895),(542,910),(535,929),(543,939)],
 'offer-release':[(757,1004),(770,1010),(836,945),(855,960),(877,931),(835,895),(811,924),(820,940)]}
for n,pts in {
 'bow-nock':[(171,888),(208,898),(248,836),(263,836),(261,886),(225,921),(260,937),(250,942),(198,923),(178,933)],
 'bow-draw':[(444,854),(520,790),(533,786),(570,822),(576,851),(606,852),(606,865),(572,866),(573,892),(533,947),(522,947),(444,867)],
 'bow-loose':[(869,786),(879,783),(906,814),(917,848),(917,889),(880,948),(869,943),(891,890),(893,836)],
 'bow-recover':[(1122,898),(1168,903),(1225,843),(1232,846),(1230,891),(1191,922),(1160,936),(1149,931)]}.items():gear_polys[n]=pts
packs={
 'carry-near':[(814,83),(851,82),(876,98),(878,111),(867,122),(854,158),(815,145)],
 'carry-far':[(1171,75),(1203,75),(1233,93),(1232,109),(1217,125),(1210,155),(1170,134)],
 'bow-nock':[(60,831),(96,834),(123,862),(113,905),(92,900)],
 'bow-draw':[(373,829),(409,829),(437,860),(426,902),(409,904)],
 'bow-loose':[(707,831),(743,831),(771,862),(757,904),(746,903)],
 'bow-recover':[(1041,829),(1074,830),(1107,860),(1091,906),(1072,896)]}

# These cuts lie on the necklines of the nine role drawings. The bounded polygons
# leave a spear passing beside the face and the hammer above the shoulder on the body cel.
role_heads={
 'axe-cloth':[(68,54),(164,54),(164,88),(154,98),(153,124),(143,134),(126,128),(112,119),(99,126),(75,121)],
 'pick-cloth':[(343,54),(430,54),(432,85),(425,100),(430,119),(422,134),(403,134),(387,122),(374,120),(349,124)],
 'hammer-cloth':[(620,55),(721,55),(719,91),(711,99),(711,122),(699,136),(683,128),(669,122),(635,120)],
 'load-cloth':[(922,61),(1016,57),(1020,92),(1008,101),(1008,125),(997,136),(969,125),(948,125),(939,112),(922,105)],
 'club-cloth':[(1183,55),(1279,56),(1277,93),(1266,101),(1267,122),(1250,132),(1233,125),(1217,121),(1183,126)],
 'sword-cloth':[(60,543),(163,544),(163,582),(154,601),(158,614),(151,633),(132,641),(113,617),(92,616),(71,628)],
 'spear-cloth':[(352,548),(444,547),(450,581),(443,598),(446,611),(431,629),(405,624),(389,611),(375,623),(352,624)],
 'bow-cloth':[(590,547),(700,547),(700,604),(686,624),(666,636),(646,624),(630,620),(609,644),(591,625)],
 'maul-cloth':[(871,546),(978,548),(977,585),(969,601),(974,619),(963,638),(943,638),(926,622),(904,625),(875,627)]}
def classify(name,clip):
    k=source['keys'][name]; axis,floor,coords=marks[name]; x,y=int(axis),int(floor)
    pts=np.float32(coords)-[axis,floor]+origin
    off=origin.astype(int)-[x,y]; src=trace(k['sheet']); pix=np.zeros((H,W),np.uint8)
    x0,y0,x1,y1=k['bounds']
    x0=max(x0,-off[0]);y0=max(y0,-off[1]);x1=min(x1,W-off[0]);y1=min(y1,H-off[1])
    pix[y0+off[1]:y1+off[1],x0+off[0]:x1+off[0]]=src[y0:y1,x0:x1]
    if name in keep:pix[~poly(keep[name],x,y)]=0
    if name=='kneel-tend':
        # The tending fingers lie on another person's sleeve. Keep the peach fingers
        # and the child's own rolled cuff when that second actor is absent in the world.
        other=(xx-off[0]>1044)&(yy-off[1]>1165)&np.isin(pix,[9,10,11,12])
        pix[other]=0
    neck,eye,hip,back,lead,hand,far,tip=pts
    gs=(clip in gear_of and name!='offer-reach')
    # Coordinates of the painted wrist remain fixed to the adjacent sleeve. The thumb sits above the haft.
    hand_zone=disc(hand,16,16) | disc(far,15,15)
    hand_inks=np.isin(pix,[1,2,13]) & hand_zone
    if clip=='bow' and name in ('bow-draw','bow-loose'):hand_inks&=~((xx>hand[0]+13)&(xx<far[0]-12))
    head_span=(xx>=eye[0]-100)&(xx<eye[0]+40)&(yy>eye[1]-68)
    nx,ny=coords[0]; ex,ey=coords[1]
    line=necks.get(name,[(ex-86,ny-5),(nx-14,ny-4),(nx-6,ny-7),(nx+3,ny+4),(ex-11,ey+24),(ex+17,ey+29)])
    head=head_span & poly(polygon_line(line),x,y)
    if clip!='bow':head &= ~np.isin(pix,[5,6])
    if clip not in ('bow','thrust'):head &= ~np.isin(pix,[9,10,11])
    # Carry an entire connected lock across the registration cut, including the last
    # tiny upturned fringe. Otherwise another portrait leaves the end of this hair on paper.
    for c in [1,2,3,4,7,8,12,13]:
        _,labels,stats,_=cv2.connectedComponentsWithStats((pix==c).astype('uint8'))
        for j in range(1,len(stats)):
            cross=labels==j
            if stats[j,cv2.CC_STAT_TOP]<neck[1]+2 and (head&cross).sum()>.55*stats[j,cv2.CC_STAT_AREA]:
                head|=cross
    hand_inks &= ~head | (np.hypot(xx-hand[0],yy-hand[1])<12) | (np.hypot(xx-far[0],yy-far[1])<12)
    # The resting hand in shield drawings is behind the shield. Do not cut it out of the face.
    if clip in ('brace','struck'):hand_inks &= ~head
    sh=np.zeros_like(head)
    if name in shield_shapes:
        sx,sy,rx,ry=shield_shapes[name]; sh=disc(np.array([sx,sy])+off,rx+2,ry+2)&np.isin(pix,[3,4,7,8,12])
    gear=np.zeros_like(head)
    if gs:
        if name in gear_polys:gear=poly(gear_polys[name],x,y)
        else:
            gh=gear_of[clip]; direction=tip-hand; direction/=max(1,np.linalg.norm(direction))
            start=hand-direction*(60 if gh=='spear' else 13)
            gear=capsule(start,tip+direction*(5 if gh=='spear' else 9),5 if gh in ('axe','pick','maul','spear') else 8)
            if gh in ('axe','maul','hammer','pick'):gear|=disc(tip,26 if gh!='hammer' else 16,37 if gh=='pick' else 25)
        gear &= ~np.isin(pix,[5,6]) & ~hand_inks
        # An axe blade is pale metal and its haft is timber. A neighbouring beard or boot stays in its cel.
        gear &= (~head | np.isin(pix,[9,10,11]))
        if clip=='bow':gear &= ~head
    pack=poly(packs[name],x,y) if name in packs else np.zeros_like(head)
    pack &= ~np.isin(pix,[5,6]) & ~hand_inks
    head &= ~gear & ~hand_inks & ~pack
    if name in shield_shapes:
        # Follow the disc's leather, even where its top edge crosses the face window.
        sx,sy,rx,ry=shield_shapes[name]
        inside=disc(np.array([sx,sy])+off,rx-2,ry-2)&np.isin(pix,[3,4,7,8,12])
        head &= ~inside
    if name=='sword-gather':
        # The printed shield rim touches the beard and the back of the raised fist
        # sits beside the hair. Only the ink around the eye belongs to this portrait.
        cheek=head & (pix!=0) & (xx<eye[0]+8)
        _,islands=cv2.connectedComponents(cheek.astype('uint8'))
        face=islands==islands[round(eye[1]),round(eye[0])]
        hand_inks |= head & ~face & hand_zone & np.isin(pix,[1,2,13])
        head=face
    if name in role_heads:
        head=poly(role_heads[name],x,y)&(pix!=0)
        if name!='bow-cloth':head&=~np.isin(pix,[5,6,9,10,11]) if name not in ('spear-cloth','load-cloth') else np.ones_like(head)
        hand_inks &= ~head
    sh &= ~gear & ~head & ~hand_inks
    # Foreground sleeve inks for a changed outfit. The drawing also contains the whole
    # body underneath, to keep its silhouette uninterrupted when the arm crosses the belt.
    shoulder=neck+np.array([-8,11]); arm=(capsule(shoulder,hand,14)|disc(hand,18,18)|disc(far,16,16))
    if clip in ('axe','maul','hammer','pick','thrust','bow','take'):
        arm|=capsule(shoulder+np.array([14,1]),far,12)
    arm &= ~head & ~gear & ~sh & ~pack
    arm &= (yy<hip[1]+10)|hand_zone
    body=(pix!=0)&~head&~gear&~sh&~pack
    # Discard isolated remnants of the other actor, a held item or an old crown.
    count,labels,stats,_=cv2.connectedComponentsWithStats(body.astype('uint8'))
    for j in range(1,count):
        island=labels==j
        if stats[j,cv2.CC_STAT_AREA]<130 and not (hand_inks&island).any():
            body[island]=False
    arm &= body
    # Armour on sheet 04 shares its slate with the booted legs. Only the cloth takes dye.
    lower=body & (yy>hip[1]+22) & np.isin(pix,[3,4,8,11,12])
    pix[lower]+=16
    zones={'body':body,'sleeve':arm&body,'head':head,'tool':gear,'shield':sh,'pack':pack,'fingers':hand_inks&body}
    result={key:np.where(mask,pix,0).astype(np.uint8) for key,mask in zones.items()}
    if name.endswith('-cloth') or gs:
        # One intact, armed drawing including every cuff and the full haft. Colour
        # slots identify the working face without cutting the tool out of the scene.
        armed=pix.copy()
        armed[head|sh|pack]=0
        paint=gear & (armed>0)
        armed[paint]+=32
        result['armed']=armed
    role_dye={'pick-cloth':(13,2),'hammer-cloth':(7,8),'load-cloth':(11,10),'sword-cloth':(3,8),'spear-cloth':(9,10),'maul-cloth':(11,12)}.get(name)
    for zone in ('body','armed','fingers'):
        if zone not in result:continue
        plate=result[zone]
        if role_dye and zone!='fingers':
            for i,c in enumerate(role_dye):
                plate[(plate==c)&~hand_inks]=48+i
        for c in (1,2,13):
            plate[(plate==c)&hand_inks]=50+(c==2)
    return pts,result

def warp_maps(src,dst,zone):
    # Inverse registration is local: weights vanish away from their guide. The displacement
    # field has a bounded translation at infinity, keeping the surrounding paper clear.
    weight=np.full((H,W),.0000001,np.float32)
    dx=np.zeros_like(weight);dy=dx.copy()
    if zone=='fingers':ids=[(5,5),(6,6)]
    elif zone=='tool': ids=[(5,7)]
    elif zone=='head':ids=[(0,1)]
    elif zone=='shield':ids=[(6,6)]
    elif zone=='pack':ids=[(0,2)]
    elif zone=='core':ids=[(0,0),(2,0),(2,2),(3,3),(4,4),(2,3),(2,4)]
    else:ids=[(0,0),(2,0),(2,2),(3,3),(4,4),(2,3),(2,4),(5,5),(6,6),(0,5),(0,6)]
    for i,j in ids:
        a,b=dst[i],dst[j]; sa,sb=src[i],src[j]; v=b-a; sv=sb-sa; length=v@v
        qx,qy=xx-a[0],yy-a[1]
        if i==j or length<9:
            dist=qx*qx+qy*qy
            mx,my=sa[0]-a[0],sa[1]-a[1]
        else:
            t=np.clip((qx*v[0]+qy*v[1])/length,0,1)
            dist=(qx-v[0]*t)**2+(qy-v[1]*t)**2
            c=v@sv/length; s=(v[0]*sv[1]-v[1]*sv[0])/length
            mx=sa[0]-a[0]+(c-1)*qx-s*qy; my=sa[1]-a[1]+s*qx+(c-1)*qy
        if len(ids)==1: return (xx+mx).astype('float32'),(yy+my).astype('float32')
        w=(1+dist/85)**-2.1
        if i==j:w*=2
        dx+=w*mx;dy+=w*my;weight+=w
    return xx+dx/weight, yy+dy/weight

def sdf(mask):
    p=mask.astype(np.uint8)
    if not p.any():return np.full(p.shape,-75,np.float32)
    return cv2.distanceTransform(p,cv2.DIST_L2,3)-cv2.distanceTransform(1-p,cv2.DIST_L2,3)

def morph(a,b,ma,mb,t):
    if not a.any() and not b.any():return a
    # Register both drawings into the new pose before interpolating their outlines.
    a=cv2.remap(a,*ma,cv2.INTER_NEAREST); b=cv2.remap(b,*mb,cv2.INTER_NEAREST)
    mask=((1-t)*sdf(a!=0)+t*sdf(b!=0))>0
    if not mask.any():return np.zeros_like(a)
    # A colour newly revealed around a bent knee may be absent at the other key.
    # Keep it on its own boundary, growing it from the first exposed pixels.
    best=np.full((H,W),-1e4,np.float32); out=np.zeros_like(a)
    for c in np.union1d(np.unique(a),np.unique(b)):
        if not c:continue
        aa=a==c;bb=b==c
        if aa.any() and bb.any(): score=(1-t)*sdf(aa)+t*sdf(bb)
        elif aa.any():score=sdf(aa)-16*t
        else:score=sdf(bb)-16*(1-t)
        good=mask&(score>best);out[good]=c;best[good]=score[good]
    return out
gear_of.update({'club':'club','sword':'sword','spear':'spear'})
shield_shapes.update({'sword-cloth':(176,669,38,52),'spear-cloth':(377,674,39,52)})
packs.update({'load-cloth':[(900,101),(950,97),(975,112),(948,145),(947,188),(906,190)]})
gear_polys.update({
 'spear-cloth':[(454,751),(468,751),(480,568),(490,568),(480,519),(464,554),(460,572),(466,575)],
 'bow-cloth':[(645,623),(706,541),(720,535),(756,583),(762,617),(793,614),(793,626),(762,631),(757,683),(721,728),(709,722),(650,637)]})
def points(name):
    return np.array(marks[name][2],np.float32)-np.array(marks[name][:2])+origin

def intermediate(a,b,t,clip,name):
    pts=(1-t)*a+t*b
    if clip in ('axe','pick','maul','hammer','cut','thrust','take','bow'):
        h=6 if clip=='bow' else 5
        av=a[7]-a[h];bv=b[7]-b[h]
        if np.linalg.norm(av)>5 and np.linalg.norm(bv)>5:
            aa=np.arctan2(av[1],av[0]);bb=np.arctan2(bv[1],bv[0])
            delta=(bb-aa+np.pi)%(2*np.pi)-np.pi
            if name=='maul-overhead' and delta<0:delta+=2*np.pi
            if name=='maul-follow' and delta>0:
                # Recover over the belt. The shorter angular path buries the hammer
                # in the ground halfway back to its low, leftward gathering position.
                delta-=2*np.pi
                pts[5]+=np.array([-7,-17])*np.sin(np.pi*t)
            angle=aa+delta*t
            axis=np.array([np.cos(angle),np.sin(angle)])
            r=np.linalg.norm(av)*(1-t)+np.linalg.norm(bv)*t;pts[7]=pts[h]+r*axis
            if clip in ('axe','pick','maul','thrust'):
                gap=(1-t)*(a[6]-a[5])@(av/np.linalg.norm(av))+t*(b[6]-b[5])@(bv/np.linalg.norm(bv))
                pts[6]=pts[5]+gap*axis
    return pts

path_ids={};path_data=[]
def outlines(mask,tol,small=1):
    if not mask.any():return -1
    ys,xs=np.where(mask); x0=max(0,xs.min()-3);y0=max(0,ys.min()-3)
    px=mask[y0:ys.max()+4,x0:xs.max()+4].astype(np.uint8)*255
    # A continuous subpixel contour passes through the edges of the sampled paper inks.
    hi=cv2.resize(px,None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC)
    hi=cv2.GaussianBlur(hi,(5,5),1.15)
    _,hi=cv2.threshold(hi,111,255,cv2.THRESH_BINARY)
    curves,_=cv2.findContours(hi,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)
    packed=[]
    for curve in curves:
        if cv2.contourArea(curve)<small*4:continue
        c=cv2.approxPolyDP(curve,tol*2,True).reshape(-1,2)
        if len(c)<3:continue
        p=c[::-1]+2*(np.array([x0,y0])-origin)
        packed.extend([len(c),*p.flatten()])
    if not packed:return -1
    # Signed deltas in half-pixels leave most coordinates in a single byte.
    # Decode once when a compound outline first appears in a visible exposure.
    data=bytearray()
    def put(value):
        value=int(value)
        while value>=128:
            data.append((value&127)|128);value>>=7
        data.append(value)
    i=0
    while i<len(packed):
        count=packed[i];i+=1;put(count);x=y=0
        for _ in range(count):
            nx,ny=packed[i],packed[i+1];i+=2
            dx,dy=int(nx)-x,int(ny)-y
            put(2*dx if dx>=0 else -2*dx-1);put(2*dy if dy>=0 else -2*dy-1);x=int(nx);y=int(ny)
    key=bytes(data)
    if key not in path_ids:
        path_ids[key]=len(path_data);path_data.append(base64.b64encode(key).decode())
    return path_ids[key]

def cloth(clip):
    return (3,8) if clip in ('cut','brace','struck','sword') else (11,12) if clip in ('thrust','spear') else (9,10) if clip in ('maul','load') else (13,2) if clip=='pick-rest' else (5,6)
def pen(z,c,clip):
    if c>=48:return ['cloth','cloth.shade','skin','skin.shade'][int(c)-48]
    if z=='armed':z='body'
    if c>=32:return pen('tool',(c-32)%16,clip)
    if c>=16:return ink[c-16]
    if z in ('fingers','sleeve','body') and c in (1,2):
        return 'skin.shade' if c==2 else 'skin'
    if z=='shield':return ink[c]
    if z=='head':
        if clip in ('thrust','spear') and c in (9,10,11,12):return 'cap.shade' if c in (11,12) else 'cap'
        if clip=='bow' and c in (5,6):return 'cloth' if c==5 else 'cloth.shade'
        return ink[c]
    if z=='tool':
        if clip=='bow':return 'folkWood' if c in (2,13) else ink[c]
        if c in (9,10):return 'work'
        if c in (11,12):return 'work.shade'
        return ink[c]
    a,b=cloth(clip)
    if z in ('sleeve','body') and c in (a,b):return 'cloth' if c==a else 'cloth.shade'
    return ink[c]

def encode_zone(p,z,clip):
    zone=p>0
    if not zone.any():return []
    # Keep the whole booted body under all its colour planes. At a distance this one
    # outline supplies both trouser legs and soles, including the knee on the ground.
    underlying={'body':'folkBoot.shade','head':'skin','tool':'work','shield':'folkRusset','pack':'folkWood.shade',
                'fingers':'skin','sleeve':None,'armed':'folkBoot.shade'}[z]
    if z=='tool' and clip=='bow':underlying='folkWood'
    fine=[]
    if underlying:fine.append([underlying,outlines(zone,.50)])
    colours={}
    for c in np.unique(p):
        if not c:continue
        name=pen(z,c,clip)
        if name not in colours:colours[name]=np.zeros_like(zone)
        colours[name]|=p==c
    # Extend small colour planes just under neighbouring edges. The uninterrupted underpainting
    # also closes the sub-pixel seam left by the vectorizer between some adjacent inks.
    for name,mask in sorted(colours.items(),key=lambda kv:-np.count_nonzero(kv[1])):
        if name==underlying:continue
        # A colour continues under the following area by one sheet pixel. The visible
        # boundary belongs to the upper fill and no light contour shows between inks.
        overlap=cv2.dilate(mask.astype(np.uint8),np.ones((3,3),np.uint8))!=0
        rings=outlines(overlap & zone,.43,.45)
        if rings>=0:fine.append([name,rings])
    if z in ('body','armed'):
        fabric=np.isin(p,list(cloth(clip))+[5,6,7,9,10,11,48,49]) & (yy<origin[1]-13)
        coarse=[['base',outlines(zone,2.3,6)],['cloth',outlines(fabric,1.75,10)]]
        if z=='armed':coarse.append(['work',outlines((p>=32)&(p<48),1.35,4)])
    elif z=='head':
        crown=(zone & ~np.isin(p,[1,2,13])) if clip not in ('bow','thrust','spear') else np.isin(p,[5,6] if clip=='bow' else [9,10,11,12])
        coarse=[['skin',outlines(zone,1.9,6)],['crown',outlines(crown,1.7,8)]]
    elif z=='sleeve':coarse=[]
    else:
        name={'tool':'work','shield':'shield','pack':'pack','fingers':'skin'}[z]
        coarse=[[name,outlines(zone,1.45,5)]]
    return [[n,i] for n,i in fine if i>=0],[[n,i] for n,i in coarse if i>=0]

# Both nocks and the grip of the original bow, in sheet space. A string can be behind
# the arm at either key. Drawing the complete stave keeps that occlusion out of its contour.
bows={'bow-nock':((254,842),(210,909),(177,931)), 'bow-draw':((527,794),(554,863),(529,938)),
      'bow-loose':((877,793),(899,864),(877,939)), 'bow-recover':((1223,850),(1184,914),(1160,932)),
      'bow-cloth':((716,543),(751,629),(716,720))}
shield_turn={'struck-recoil':-39,'spear-cloth':18}
def guides(n):
    axis,floor,_=marks[n]; offset=origin-[axis,floor]
    bow=np.array(bows[n],float)+offset if n in bows else None
    if n in shield_shapes:
        sx,sy,rx,ry=shield_shapes[n]
        shield=np.array([sx+offset[0],sy+offset[1],rx-1.5,ry-1,shield_turn.get(n,0)])
    else:shield=None
    return bow,shield
def held_shapes(zones,pts,a,b,t):
    if not 0<t<1:return
    ga,sa=guides(a);gb,sb=guides(b)
    if sa is not None and sb is not None:
        x,y,rx,ry,angle=sa*(1-t)+sb*t
        mask=np.zeros((H,W),np.uint8)
        cv2.ellipse(mask,(round(x),round(y)),(round(rx),round(ry)),angle,0,360,7,-1,cv2.LINE_8)
        # A narrow dark rim belongs to the back edge of the shield, in its own frame.
        inside=np.zeros_like(mask)
        cv2.ellipse(inside,(round(x+1.8),round(y-1)),(round(rx-1),round(ry)),angle,0,360,1,-1)
        mask[mask!=0]=3
        mask[(mask!=0)&(inside==0)]=8
        zones['shield']=mask
    if ga is None or gb is None:return
    top,grip,bottom=ga*(1-t)+gb*t
    # Register the middle of the bow to the painted far knuckles on every exposure.
    shift=pts[6]-grip;top+=shift;bottom+=shift;grip=pts[6]
    chord=bottom-top;normal=np.array([chord[1],-chord[0]])/max(1,np.linalg.norm(chord))
    control=2*grip-(top+bottom)*.5
    edges=[]
    for q in np.linspace(0,1,43):
        pos=(1-q)**2*top+2*q*(1-q)*control+q*q*bottom
        tangent=(1-q)*(control-top)+q*(bottom-control)
        side=np.array([tangent[1],-tangent[0]])/max(1,np.linalg.norm(tangent))
        width=1.3+3.9*np.sin(np.pi*q)**.7
        edges.append((pos+width*side,pos-width*side))
    tool=np.zeros((H,W),np.uint8);integer=lambda v:tuple(np.rint(v).astype(int))
    loose=a=='bow-loose' or a=='bow-recover' or (b=='bow-loose' and t>=1)
    middle=(top+bottom)*.5 if loose else pts[5]
    cv2.polylines(tool,[np.rint([top,middle,bottom]).astype(np.int32)],False,12,2)
    cv2.fillPoly(tool,[np.rint([v[0] for v in edges]+[v[1] for v in edges[::-1]]).astype(np.int32)],13)
    if not loose:
        delta=grip-middle; u=delta/max(1,np.linalg.norm(delta));side=np.array([-u[1],u[0]])
        tip=grip+u*(35 if a!='bow-nock' else 41)
        cv2.line(tool,integer(middle),integer(tip),3,4)
        cv2.fillPoly(tool,[np.rint([tip,tip-u*14+side*5,tip-u*14-side*5]).astype(np.int32)],10)
    zones['tool']=tool

def complete_grip(pts,zones,clip,between):
    # A printed key only contains the visible pieces of a haft. Complete its wood under
    # the two palms before exposing it between drawings, where either palm can move away.
    if clip not in ('axe','maul','hammer','pick','thrust','take') or not zones['tool'].any():return
    if not between:return
    hand,far,tip=pts[5:8];delta=tip-hand;span=np.linalg.norm(delta)
    if span<8:return
    direction=delta/span
    shaft=np.zeros((H,W),np.uint8)
    butt=hand-direction*(43 if clip=='thrust' else 5)
    cv2.line(shaft,tuple(np.rint(butt).astype(int)),tuple(np.rint(tip-direction*4).astype(int)),3,5 if clip=='thrust' else 6)
    tool=zones['tool'];tool[(tool==0)&(shaft!=0)]=3
    if not between:return
    # These passing drawings open an elbow that is entirely behind the cheek at the
    # extremes. Paint its continuous sleeve through to the cuff and close the palm on the wood.
    body=zones['body']; fingers=zones['fingers']; sleeve=zones['sleeve']; neck=pts[0]
    for side,pt in enumerate((hand,far) if clip in ('axe','maul','pick','thrust') else (hand,)):
        center=tuple(np.rint(pt).astype(int))
        if np.count_nonzero(fingers[center[1]-5:center[1]+6,center[0]-5:center[0]+6])>83:continue
        shoulder=neck+np.array([-10+12*side,12]); segment=pt-shoulder
        elbow=shoulder+.50*segment+np.array([-8,11])
        verts=[]
        for t in np.linspace(0,1,13):
            curve=(1-t)**2*shoulder+2*(1-t)*t*elbow+t*t*pt
            tangent=2*(1-t)*(elbow-shoulder)+2*t*(pt-elbow)
            normal=np.array([-tangent[1],tangent[0]])/max(1,np.linalg.norm(tangent))
            r=(11-3*t)
            verts.append((curve+r*normal,curve-r*normal))
        edge=np.rint([v[0] for v in verts]+[v[1] for v in verts[::-1]]).astype(np.int32)
        paint=np.zeros_like(body)
        cv2.fillPoly(paint,[edge],cloth(clip)[side])
        wrist=.18*elbow+.82*pt
        cv2.line(paint,tuple(np.rint(wrist).astype(int)),center,9,14)
        cv2.ellipse(paint,center,(10,9),0,0,360,1,-1)
        bare=(body==0)&(paint!=0)
        body[bare]=paint[bare];sleeve[bare]=paint[bare]
        palm=paint==1
        body[palm]=1;fingers[palm]=1;sleeve[palm]=1

def packframe(pts,zones,clip,a,b,t=0):
    between=0<t<1
    zones={k:v.copy() for k,v in zones.items()}
    front=zones.pop('front',None)
    if front is None:complete_grip(pts,zones,clip,between)
    held_shapes(zones,pts,a,b,t)
    if between and 'armed' in zones:
        # The haft follows the same guide as the gripping hands. Reunite the registered
        # colour fields before vectorising so the outside is a single continuous drawing.
        plate=zones['body'].copy()
        tool=zones['tool']; held=(tool!=0)
        plate[held]=32+(tool[held]%16)
        palm=zones['fingers']!=0
        plate[palm]=zones['fingers'][palm]
        zones['armed']=plate
    if between and clip in breakdown.guides:
        # Colour registration can expose the tip of an old cuff behind the head once
        # the new arm crosses the shield. Inspect the entire painted figure together.
        silhouette=np.logical_or.reduce([v!=0 for v in zones.values()]).astype(np.uint8)
        count,labels,stats,_=cv2.connectedComponentsWithStats(silhouette)
        discard=np.zeros_like(silhouette,dtype=bool)
        for j in range(1,count):
            if stats[j,cv2.CC_STAT_AREA]<205:
                discard|=labels==j
        if discard.any():
            for plate in zones.values():
                plate[discard]=0
            if front is not None:front[discard]=0
    result={z:v for z,p in zones.items() if z!='sleeve' and (v:=encode_zone(p,z,clip))}
    if front is not None and front.any():result['front']=encode_zone(front,'sleeve',clip)
    body=zones['body']; hip=pts[2]
    if clip in ('walk','run','carry'):
        # The dynamic half of an armed gait is a complete, booted lower body up to the
        # waist. The role drawing covers the waist well inside its painted garment.
        step=body.copy()
        step[(yy<hip[1]-3)|(zones['fingers']!=0)]=0
        result['step']=encode_zone(step,'body',clip)
        feet=pts[3:5]; back=feet[0] if feet[0,0]<feet[1,0] else feet[1]
        boot=(yy>hip[1]+17)&(xx<(feet[0,0]+feet[1,0])/2)&np.isin(body,[3,4,8,12,19,20,24,27,28])
        if boot.any():
            result['stride']=[[['folkBoot',outlines(boot,.6)]],[]]
    if a.endswith('-cloth'):
        jacket=zones['armed'].copy()
        brown=np.isin(jacket,[19,20,24,27,28])
        jacket[(yy>hip[1]+14)&brown&(zones['fingers']==0)]=0
        jacket[(yy>hip[1]+49)&(jacket<32)]=0
        result['jacket']=encode_zone(jacket,'armed',clip)
    for zone,mask in garments(zones['body'],pts,clip,cloth,xx,yy).items():
        if not mask.any():continue
        fine=[['main',outlines(mask>0,.53)]]
        for c,name in ((2,'shade'),(3,'link')):
            if (mask==c).any():fine.append([name,outlines(mask==c,.45,.5)])
        result[zone]=[[(name,i) for name,i in fine if i>=0],[['main',outlines(mask>0,1.9,7)]]]
    return {'p':np.round(pts-origin,1).flatten().tolist(),'z':result}

def bake():
    cv2.setNumThreads(1)
    keys={}; tracks={};lookup={}
    roles=['axe','pick','hammer','load','club','sword','spear','bow','maul']
    work={**{k:[n for n in ns if n!='gone-puff'] for k,ns in source['clips'].items()},
          **{k+'-rest':[k+'-cloth'] for k in roles}}
    for clip,names in work.items():
        style=clip.removesuffix('-rest')
        frames=[]
        for n in names:
            marks0,z=classify(n,style);frames.append((marks0,z))
        drawings=dict(zip(names,frames))
        cores=[breakdown.core(z,p,xx,yy,cloth(style)) for p,z in frames] if style in breakdown.guides and len(names)>1 else []
        times=[]; track=[]
        looping=clip not in ('gone','hop','take','struck','kneel','brace') and len(names)>1
        for i,n in enumerate(names):
            pts,z=frames[i]
            key=len(keys); keys[key]=packframe(pts,z,style,n,n);lookup[n]=key
            at=source['keys'][n]['phase'];times.append(at);track.append(key)
            if i+1==len(names) and not looping:continue
            j=(i+1)%len(names);b,bz=frames[j]
            end=source['keys'][names[j]]['phase'] if j else 1
            steps=max(3,round((end-at)*24))
            for step in range(1,steps):
                t=step/steps; dest=intermediate(pts,b,t,style,n)
                bodymap=(warp_maps(pts,dest,'body'),warp_maps(b,dest,'body'))
                mid={}
                for zone,reg in z.items():
                    if zone=='armed':
                        mid[zone]=reg
                        continue
                    if not reg.any() and not bz[zone].any():mid[zone]=reg;continue
                    m=bodymap if zone in ('body','sleeve') else (warp_maps(pts,dest,zone),warp_maps(b,dest,zone))
                    mid[zone]=morph(reg,bz[zone],*m,t)
                if cores:
                    face,impl=breakdown.guides[style]
                    core_a,core_b=warp_maps(pts,dest,'core'),warp_maps(b,dest,'core')
                    base=morph(cores[i],cores[j],core_a,core_b,t)
                    mid['front']=breakdown.ink_frame(style,dest,mid,base,drawings[face],drawings[impl],cloth(style))
                track.append(len(keys));times.append(at+(end-at)*t);keys[len(keys)]=packframe(dest,mid,style,n,names[j],t)
        tracks[clip]={'times':[round(t,5) for t in times],'frames':track}
        print(clip,len(track),flush=True)
    out=root/'packages/native-renderer/src/assets/sprout-cels.json'
    out.write_text(json.dumps({'paths':path_data,'frames':list(keys.values()),'tracks':tracks,'keys':lookup},separators=(',',':'))+'\n')
    print(len(keys),'exposures',len(path_data),'compound paths',out.stat().st_size,'bytes',flush=True)

if __name__=='__main__':bake()
