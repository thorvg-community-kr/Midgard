"""Paint optional clothes into the silhouette of the posed garment.

A robe extends the *drawn* hem. The apron, shoulder wrap and mail follow horizontal
cross sections of the same garment through the key. Codes are palette slots.
"""
import cv2
import numpy as np

def garments(body,pts,clip,cloth,xx,yy):
    neck,_,hip=pts[:3]
    gap=max(18,hip[1]-neck[1])
    v=(yy-neck[1])/gap
    cx=neck[0]+np.clip(v,0,1)*(hip[0]-neck[0])
    outline=body!=0
    # The original sleeve and cuffs stay continuous. Warm hands, belt, legs and leather
    # are outside the printed garment, including a load strap passing in front of it.
    cloth_inks=set(cloth(clip))|{5,6,7,9,10,11,48,49}
    fabric=np.isin(body,list(cloth_inks)) & (abs(xx-cx)<46) & (yy>neck[1]-10)
    shade=np.isin(body,[6,8,10,12,49,cloth(clip)[1]])
    collar=neck[1]-3
    # Sample actual cloth width down the inclined trunk. The waist and the upper arms
    # decide the width, so the print stays inside the figure in every exposure.
    width=np.full((body.shape[0],1),30.,np.float32)
    center=cx[:,0:1].copy()
    for y in range(max(0,round(collar)),min(body.shape[0],int(hip[1]+52))):
        xs=np.flatnonzero(fabric[y] & (abs(xx[y]-center[y,0])<43))
        if len(xs)>8:
            width[y,0]=np.clip((xs[-1]-xs[0])*.5,18,38)
            center[y,0]=.65*(xs[0]+xs[-1])*.5+.35*center[y,0]
    center=cv2.GaussianBlur(center,(1,9),2).reshape(-1,1)
    width=cv2.GaussianBlur(width,(1,9),2).reshape(-1,1)
    u=(xx-center)/width
    robe=np.zeros_like(body)
    # Continue the native skirt over the tops of the leggings. The two sides end
    # separately at the original split. A kneeling or raised thigh shortens the cloth.
    for x in range(max(0,int(hip[0]-48)), min(body.shape[1],int(hip[0]+48))):
        ys=np.flatnonzero(fabric[:,x] & (yy[:,x]>hip[1]+1)&(yy[:,x]<hip[1]+48))
        if len(ys)<4:continue
        low=ys[-1]
        upper=ys[0]
        extra=min(13,max(0,(min(pts[3,1],pts[4,1])-low-11)*.47))
        if extra<=1:continue
        end=min(body.shape[0],round(low+extra))
        robe[upper:end,x]=np.where(shade[upper:end,x],2,1)
        robe[low:end,x]=2 if (x-hip[0])>10 or (x-hip[0])<-20 else 1
    # Ink the hem as fabric. A belt crossing the paper mask can leave a single narrow
    # column lower than either neighbour. Smooth that hem across the grain of the cloth.
    raw_robe=robe.copy()
    robe_mask=cv2.morphologyEx((robe>0).astype(np.uint8),cv2.MORPH_CLOSE,np.ones((3,7),np.uint8))
    robe_mask=cv2.morphologyEx(robe_mask,cv2.MORPH_OPEN,np.ones((2,4),np.uint8))
    robe=np.where(robe_mask,np.where(raw_robe==2,2,1),0).astype(np.uint8)
    wrap=np.zeros_like(body)
    neckwrap=fabric & (v>=-.1)&(v<.44-.22*u)&(u<1)
    sweep=fabric & (v>=.1)&(v<.89-.27*u)&(u<.87-1.65*v)
    wrap[neckwrap|sweep]=np.where(shade[neckwrap|sweep],2,1)
    apron=np.zeros_like(body)
    bib=fabric & (v>.04)&(v<1.02)&(u>-.35+.08*v)&(u<.63-.13*v)
    apron[bib]=np.where(shade[bib],2,1)
    apron[(robe!=0)&(u>-.52)&(u<.55)]=1
    sash=np.zeros_like(body)
    band=fabric & (v>.11) & (v<1.32) & (abs(u-(.91-v*1.30))<.19)
    sash[band]=np.where(shade[band],2,1)
    mail=np.zeros_like(body)
    chest=outline & (v>.08) & (yy<hip[1]+np.clip(.22*gap,6,15)) & (abs(u)<1.04)
    chest &= ~np.isin(body,[1,2,50,51])
    # The shirt is one woven area. Its shaded side follows the turned chest; rows of
    # scallops run along its surface, without individual stripes crossing the sleeves.
    mail[chest]=np.where((u<-.49+.15*v)|(v>1.12),2,1)[chest]
    dy=yy-neck[1]
    row=np.floor(dy/10)
    repeat=(xx-center+4*(row%2))%13-6.5
    arc=6.7-.105*repeat*repeat
    scales=chest&(v>.27)&(v<1.05)&(abs(u)<.79)&(abs(dy%10-arc)<1.05)
    mail[scales]=3
    return {'robe':robe,'wrap':wrap,'apron':apron,'sash':sash,'mail':mail}
