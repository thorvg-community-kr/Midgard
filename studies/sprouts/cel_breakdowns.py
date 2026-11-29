"""Paint the breakdowns where a raised arm uncovers the cheek or crosses the shield.

The source keys stay intact. In a broad swing the torso, a complete cheek and a complete
blade supply the missing paint, and both sleeves are drawn right down to the closed hands.
"""
import cv2
import numpy as np

# A head and a working face that are seen unobstructed on the approved sheet.
guides = {
    'axe': ('axe-strike', 'axe-follow'), 'pick': ('pick-set', 'pick-set'),
    'hammer': ('hammer-gather', 'hammer-up'), 'cut': ('sword-gather', 'sword-gather'),
    'maul': ('maul-follow', 'maul-gather'), 'thrust': ('spear-retract', 'spear-thrust'),
}


def pixels(p):
    return tuple(np.rint(p).astype(int))


def core(inks, points, xx, yy, dye):
    body = inks['body'].copy()
    neck, _, hip = points[:3]
    height = max(15, hip[1]-neck[1])
    v = np.clip((yy-neck[1])/height, 0, 1)
    center = (1-v)*neck[0]+v*hip[0]
    torso = (abs(xx-center)<21+5*v) & (yy>neck[1]+2)
    arm = (inks['sleeve']!=0) | (inks['fingers']!=0)
    body[arm & ~torso] = 0
    body[arm & torso & np.isin(body,[1,2,13,50,51])] = dye[0]
    # Outside the trunk, a cuff or a cheek hidden on paper has no independent motion.
    body[(yy<neck[1]+12)&~torso] = 0
    return clean(body,70)


def clean(plate,minimum):
    count,labels,stats,_=cv2.connectedComponentsWithStats((plate!=0).astype(np.uint8))
    for j in range(1,count):
        if stats[j,cv2.CC_STAT_AREA]<minimum:
            plate[labels==j]=0
    return plate


def register(ink, a, b, dst_a, dst_b, stretch=True):
    from_v, to_v = b-a, dst_b-dst_a
    old, new = np.linalg.norm(from_v), np.linalg.norm(to_v)
    if min(old,new)<1:
        return np.zeros_like(ink)
    cos = np.dot(from_v,to_v)/(old*new)
    sin = (from_v[0]*to_v[1]-from_v[1]*to_v[0])/(old*new)
    scale = np.clip(new/old,.84,1.18) if stretch else 1
    rot = scale*np.array([[cos,-sin],[sin,cos]])
    transform = np.column_stack((rot, dst_a-rot@a))
    return cv2.warpAffine(ink,transform,(ink.shape[1],ink.shape[0]),flags=cv2.INTER_NEAREST)


def sleeve(paint, fingers, shoulder, hand, cloth, cuff, side, blocked):
    delta = hand-shoulder
    length = max(1,np.linalg.norm(delta))
    axis = delta/length
    normal = np.array([-axis[1],axis[0]])
    if normal@[-.8,.7]<0:
        normal=-normal
    elbow=(shoulder+hand)*.5+normal*np.clip(26-.26*length,3,18)
    wrist=hand+(elbow-hand)*(6/max(1,np.linalg.norm(elbow-hand)))
    vertices=[]
    for q in np.linspace(0,1,19):
        at=(1-q)**2*shoulder+2*(1-q)*q*elbow+q*q*wrist
        tangent=(1-q)*(elbow-shoulder)+q*(wrist-elbow)
        n=np.array([-tangent[1],tangent[0]])/max(1,np.linalg.norm(tangent))
        r=13-4*q
        vertices.append((at+r*n,at-r*n))
    cv2.fillPoly(paint,[np.rint([p[0] for p in vertices]+[p[1] for p in vertices[::-1]]).astype(np.int32)],cloth)
    cv2.circle(paint,pixels(shoulder),11,cloth,-1)
    along=(hand-elbow)/max(1,np.linalg.norm(hand-elbow))
    n=np.array([-along[1],along[0]])
    center=hand-11*along
    cuff_shape=[center-4*along+10*n,center-4*along-10*n,center+4*along-9*n,center+4*along+9*n]
    cv2.fillPoly(paint,[np.rint(cuff_shape).astype(np.int32)],cuff)
    if not blocked:
        cv2.ellipse(fingers,pixels(hand),(9,10),round(np.degrees(np.arctan2(axis[1],axis[0]))),0,360,51 if side else 50,-1)
        cv2.ellipse(fingers,pixels(hand+[-1.2,-1.5]),(8,8),0,0,360,50,-1)


def ink_frame(clip,pts,mid,base,face,implement,dye):
    fp,f=face;tp,tool_key=implement
    mid['head']=clean(register(f['head'],fp[0],fp[1],pts[0],pts[1]),30)
    hand,far,tip=pts[5:8]
    near=np.zeros_like(base);back=near.copy();fingers=back.copy()
    two=clip in ('axe','pick','maul','thrust')
    raised=hand[1]<pts[0,1]+9
    near_dye,far_dye=dye
    if clip in ('cut','maul','thrust'):
        near_dye,far_dye=11,12
    for side,(pt,ink,arm) in enumerate([(far,far_dye,back),(hand,near_dye,near)]):
        if side==0 and not two and clip =='cut':
            continue
        shoulder=pts[0]+np.array([7 if side==0 else -10,14])
        sleeve(arm,fingers,shoulder,pt,ink,11 if clip in ('cut','maul','thrust') else 9,
               side,clip=='thrust' and side==0)
    tool=register(tool_key['tool'],tp[5],tp[7],hand,tip,False)
    vec=tip-hand; axis=vec/max(1,np.linalg.norm(vec))
    # A shaft has a constant width. A broad drawn head travels rigidly with the outer end.
    if np.linalg.norm(vec)>12:
        head=register(tool_key['tool'],tp[7],tp[5],tip,hand,False)
        distance=(np.indices(base.shape).transpose(1,2,0)[:,:,::-1]-hand)@axis
        tool[:]=np.where(distance>np.linalg.norm(vec)*.62,head,tool)
        shaft=np.zeros_like(tool)
        end=tip-axis*(9 if clip=='cut' else 5)
        start=hand-axis*(46 if clip=='thrust' else 8)
        cv2.line(shaft,pixels(start),pixels(end),3,4 if clip=='thrust' else 6)
        tool[(tool==0)&(shaft!=0)]=3
    else:
        tool.fill(0)
    body=base.copy()
    body[back!=0]=back[back!=0]
    body[near!=0]=near[near!=0]
    body[fingers!=0]=fingers[fingers!=0]
    mid.update(body=body,sleeve=near,fingers=fingers,tool=tool)
    # The hand and sleeve pass in front of the hair as the tool clears the crown.
    front=near.copy()
    front[(mid['head']==0)&(mid['shield']==0)]=0
    if not raised and clip not in ('cut','thrust'):
        front[mid['head']!=0]=0
    return front
