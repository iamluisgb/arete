"""Superficie: esculpe la malla fina, saca la ligera y hornea normales, oclusión y mármol."""
import numpy as np, pickle, json, cv2, ctypes, sys, time
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter
from subd import *; from escultura import sculpt, smooth, smoothstep, build
import os
HERE=os.path.dirname(os.path.abspath(__file__))+'/'
WORK=os.environ.get('WORK','/tmp/arete-figura')+'/'
os.makedirs(WORK,exist_ok=True)
OUT=HERE+'../../assets/anim3d/'
t0=time.time(); log=lambda *a:print(f'{time.time()-t0:5.1f}s',*a,flush=True)
WAIST,HEM=1.045,.70
# ── Niveles ──
d=pickle.load(open(WORK+'s1.pkl','rb')); names,B=d['names'],d['B']; ix={n:i for i,n in enumerate(names)}
_,P0,Q0,W0=build(0); UV0=d['VT'][d['QT']]; UV0=np.stack([UV0[...,0],1-UV0[...,1]],-1)
P,Q,W,UV=[P0],[Q0],[W0],[UV0]
for l in range(3):
    M,q=catmull(Q[-1],len(P[-1])); P.append(M@P[-1]); Q.append(q); W.append(M@W[-1]); UV.append(uvsub(UV[-1]))
hB=B['Head']; hw=lambda W:W[:,ix['Head']]
h,e,act,N=sculpt(P[3],Q[3],W[3],names,B); t=smooth(Q[3],len(P[3]),h*.9+e,7)
x,y,z=P[3].T; eye=B['eye_l']+(B['eye_l']-hB)*.05
# ── Pelo: zona del cuero cabelludo y casquete ──
def scalp(p):
    q=p-np.array([0,eye[1],hB[2]+.035]); az=np.degrees(np.arctan2(np.abs(q[:,0]),q[:,2]))
    hl=np.interp(az,[0,22,40,55,68,76,84,90,104,118,130,150,180],[.069,.070,.066,.052,.034,.012,.004,.022,.036,.010,-.030,-.052,-.058])
    return q[:,1]-hl
sc=scalp(P[3])*1.0; hd=hw(W[3])>.5; ear=np.zeros(len(P[3]),bool)
capm=smoothstep(-.003,.006,sc)*hd; t=t+capm*.0035
D=P[3]+N*t[:,None]
# sin ojeras: la piel bajo el ojo se alisa
for g in (1,-1):
    r=((D[:,0]-g*(eye[0]+.001))/.021)**2+((D[:,1]-eye[1]+.0185)/.0085)**2; w=(smoothstep(1.3,.3,r)*(D[:,2]>eye[2]-.02))[:,None]; j=np.where(r<4)[0]
    if g==1: from subd import normals as _n
    D=D*(1-w)+smooth(Q[3],len(D),D,160,.7)*w
for g in (1,-1):                                          # pezón: apenas un botón
    k=np.argmin(np.hypot(D[:,0]-g*.097,D[:,1]-1.327)-(D[:,2]>0)*9); c_=D[k]; r=np.linalg.norm(D-c_,axis=1); w=smoothstep(.026,.012,r)[:,None]; D=D*(1-w)+smooth(Q[3],len(D),D,220,.7)*w; D+=N*(.0012*np.exp(-(r/.0055)**2))[:,None]; print('pezón',c_)
# cejas talladas
for g in (1,-1):
    c=np.array([[g*(eye[0]-.017),eye[1]+.0185],[g*(eye[0]-.004),eye[1]+.0235],[g*(eye[0]+.010),eye[1]+.0245],[g*(eye[0]+.024),eye[1]+.017]])
    s=np.interp(D[:,0]*g,c[:,0]*g,c[:,1],left=9,right=9); u=(D[:,0]*g-c[0,0]*g)/(c[-1,0]*g-c[0,0]*g); wd=.0048*(1-.55*np.clip(u,0,1))
    m=np.clip(1-((D[:,1]-s)/wd)**2,0,1)**.7*(D[:,2]>eye[2]-.03)*smoothstep(0,.08,u)*smoothstep(1,.8,u); hatch=.75+.25*np.sin(D[:,0]*g*2600+D[:,1]*1500)
    D+=N*(m*.0016*hatch)[:,None]
log('escultura',D.shape)
# ── Malla baja: la jaula L1 sin lo que nunca se ve ──
n1=len(P[1]); L=D[:n1]; NL=normals(D,Q[3])[:n1]
uvc=UV[1].mean(1); mouth=(uvc[:,0]>.755)&(uvc[:,1]>.855)      # interior de la boca
yf=L[Q[1]][:,:,1]; arm=W[1][:,[i for n,i in ix.items() if n.split('_')[0] in('hand','lowerarm','lotwist','upperarm','uptwist','index','middle','ring','pinky','thumb')]].sum(1)
hidden=(yf.max(1)<WAIST-.012)&(yf.min(1)>HEM+.055)&(arm[Q[1]].max(1)<.3)
deepscalp=(scalp(L)[Q[1]].min(1)>9)
keep=~hidden; ql=Q[1][keep]; uvl=UV[1][keep]
import bpy
def decimate(V,Qd,UVq,ratio):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    me=bpy.data.meshes.new('m'); me.from_pydata(V.tolist(),[],Qd.tolist()); me.uv_layers.new(name='uv'); me.uv_layers['uv'].data.foreach_set('uv',UVq.reshape(-1).astype(np.float32))
    ob=bpy.data.objects.new('o',me); bpy.context.collection.objects.link(ob); bpy.context.view_layer.objects.active=ob
    vg=ob.vertex_groups.new(name='k')                          # cara y manos conservan más detalle
    pr=np.ones(len(V))*.5
    m=ob.modifiers.new('d','DECIMATE'); m.ratio=ratio; m.use_collapse_triangulate=True
    dg=bpy.context.evaluated_depsgraph_get(); r=ob.evaluated_get(dg).to_mesh()
    v=np.empty(len(r.vertices)*3); r.vertices.foreach_get('co',v); r.calc_loop_triangles(); nt=len(r.loop_triangles)
    vi=np.empty(nt*3,int); r.loop_triangles.foreach_get('vertices',vi); li=np.empty(nt*3,int); r.loop_triangles.foreach_get('loops',li)
    uv=np.empty(len(r.loops)*2); r.uv_layers['uv'].data.foreach_get('uv',uv); return v.reshape(-1,3),vi.reshape(-1,3),uv.reshape(-1,2)[li].reshape(-1,3,2)
V,T,TU=decimate(L,ql,uvl,.52); log('malla baja',V.shape,T.shape)
tree=cKDTree(D[:len(P[2])]); dd,ii=tree.query(V,k=4); w=1/(dd+1e-5); w/=w.sum(1,keepdims=True)
def lift(A): return (A[ii]*w.reshape(w.shape+(1,)*(A.ndim-1))).sum(1)
NH=normals(D,Q[3]); VN=lift(NH); VN/=np.linalg.norm(VN,axis=1,keepdims=True); VW=lift(W[2]); 
MUS=list(act); sideL=(x>0); A3=np.stack([act[m] for m in MUS],1); VA=lift(A3)
# ── Horneado ──
lib=ctypes.CDLL(WORK+'rast.so'); f32=np.float32
def rast(uv,at,S):
    uv=np.ascontiguousarray(uv.reshape(-1,6),f32); na=at.shape[-1]; at=np.ascontiguousarray(at,f32); o=np.zeros((S,S,na),f32); c=np.zeros((S,S),np.uint8)
    lib.rast(len(uv),uv.ctypes.data_as(ctypes.c_void_p),at.ctypes.data_as(ctypes.c_void_p),na,S,o.ctypes.data_as(ctypes.c_void_p),c.ctypes.data_as(ctypes.c_void_p)); return o,c
def tri(q): return q[:,[0,1,2,0,2,3]].reshape(-1,3) if q.ndim==2 else q[:,[0,1,2,0,2,3]].reshape(-1,3,q.shape[-1])
def pull(im,c):
    """Rellena fuera de las islas para que los mipmaps no sangren."""
    a=im*c[...,None].astype(f32); w=c.astype(f32); st=[(a,w)]
    while a.shape[0]>4: a=cv2.resize(a,None,fx=.5,fy=.5,interpolation=cv2.INTER_AREA); w=cv2.resize(w,None,fx=.5,fy=.5,interpolation=cv2.INTER_AREA); a=a.reshape(w.shape+(-1,)); st.append((a,w))
    up=None
    for a,w in st[::-1]:
        v=a/np.maximum(w,1e-6)[...,None]; k=np.clip(w*4,0,1)[...,None]
        up=v if up is None else v*k+cv2.resize(up,(a.shape[1],a.shape[0]),interpolation=cv2.INTER_LINEAR).reshape(a.shape)*(1-k)
    return np.where(c[...,None]>0,im,up)
# oclusión: rayos contra la malla L2
from embreex import rtcore_scene as rtcs; from embreex.mesh_construction import TriangleMesh
D2=D[:len(P[2])]; N2=NH[:len(P[2])]; T2=tri(Q[2]); sc_=rtcs.EmbreeScene(); TriangleMesh(sc_,D2[T2].astype(f32))
rng=np.random.default_rng(3); ao=np.zeros(len(D2)); K=96
g=(np.arange(K)+.5)/K; ph=np.arange(K)*2.399963; r=np.sqrt(g); dirs=np.stack([r*np.cos(ph),r*np.sin(ph),np.sqrt(1-g)],1)
up=np.where(np.abs(N2[:,[1]])<.9,[[0,1,0]],[[1,0,0]]); Tn=np.cross(up,N2); Tn/=np.linalg.norm(Tn,axis=1,keepdims=True); Bn=np.cross(N2,Tn)
for k in range(K):
    dr=dirs[k,0]*Tn+dirs[k,1]*Bn+dirs[k,2]*N2; res=sc_.run((D2+N2*6e-4).astype(f32),dr.astype(f32),query='DISTANCE'); res=np.where(res>1e9,9,res); ao+=.55*smoothstep(0,.16,res)+.45*smoothstep(0,.022,res)
ao/=K; ao=smooth(Q[2],len(ao),ao,2); log('oclusión',ao.min(),ao.mean())
S=2048; uv3=tri(UV[3]); T3=tri(Q[3]); bodyuv=uv3.mean(1); 
A=np.concatenate([D,NH],1); hi,c=rast(uv3,A[T3].astype(f32),S); aoi,_=rast(tri(UV[2]),ao[T2][...,None],S)
# base tangente de la malla baja, igual que la calcula three por derivadas
p=V[T]; q0=p[:,1]-p[:,0]; q1=p[:,2]-p[:,0]; s0=TU[:,1]-TU[:,0]; s1=TU[:,2]-TU[:,0]
tile=lambda a:np.repeat(a[:,None],3,1)
lo,cl=rast(TU,np.concatenate([VN[T],tile(q0),tile(q1),tile(s0),tile(s1)],2),S)
n=lo[...,:3]; n=n/np.maximum(np.linalg.norm(n,axis=2,keepdims=True),1e-6); q0,q1,s0,s1=lo[...,3:6],lo[...,6:9],lo[...,9:11],lo[...,11:13]
det=s0[...,0]*s1[...,1]-s1[...,0]*s0[...,1]; sg=np.sign(det)[...,None]
Tt=np.cross(q1,n)*s0[...,[0]]+np.cross(n,q0)*s1[...,[0]]; Bt=np.cross(q1,n)*s0[...,[1]]+np.cross(n,q0)*s1[...,[1]]
sc2=1/np.sqrt(np.maximum(np.maximum((Tt**2).sum(2),(Bt**2).sum(2)),1e-30))[...,None]; Tt=Tt*sc2; Bt=Bt*sc2
H=hi[...,3:6]; H/=np.maximum(np.linalg.norm(H,axis=2,keepdims=True),1e-6)
a=(Tt*Tt).sum(2); b=(Tt*Bt).sum(2); cc=(Bt*Bt).sum(2); u=(H*Tt).sum(2); v=(H*Bt).sum(2); dt=np.maximum(a*cc-b*b,1e-6)
nm=np.stack([(cc*u-b*v)/dt,(a*v-b*u)/dt,(H*n).sum(2)],2); 
mk=cl>0; nm[~mk]=[0,0,1]; nm[...,2]=np.maximum(nm[...,2],.45); log('signo uv',np.nanmean(sg[mk]))
for uvp in ((390/1200,362/1200),(522/1200,362/1200)):          # el polo de la UV en el pezón: sin relieve ahí, solo ruido
    yy,xx=np.mgrid[:S,:S]; r=np.hypot(xx/S-uvp[0],yy/S-uvp[1]); w=smoothstep(.026,.013,r)[...,None]; nm=nm*(1-w)+np.array([0,0,1])*w
nm/=np.linalg.norm(nm,axis=2,keepdims=True); nm=pull(nm.astype(f32),cl); nm/=np.linalg.norm(nm,axis=2,keepdims=True)
# mármol: nubes suaves y dos o tres vetas grises, en 3D para que no haya costuras
X=hi[...,:3]
def noise(X,f,seed,oct=4):
    o=0;am=1;g=np.random.default_rng(seed)
    for k in range(oct):
        G=g.random((32,32,32)).astype(f32); q=X*f*2**k+100.5+seed; i=np.floor(q).astype(int); fr=q-i; fr=fr*fr*(3-2*fr); i&=31; j=(i+1)&31; r=0
        for a in (0,1):
            for b in (0,1):
                for c_ in (0,1):
                    r=r+G[(j if a else i)[...,0],(j if b else i)[...,1],(j if c_ else i)[...,2]]*np.abs(1-a-fr[...,0])*np.abs(1-b-fr[...,1])*np.abs(1-c_-fr[...,2])
        o=o+am*(r-.5); am*=.5
    return o
n1_=noise(X,5,1); n2_=noise(X,16,2); wv=noise(X,4,5); 
vein=np.abs((X@np.array([2.1,3.4,1.3]))*1.1+wv*2.6); vein=np.abs((vein%1)-.5)*2; vein=np.exp(-(vein/.035)**2)*smoothstep(-.1,.35,noise(X,3,9))
aot=np.clip(pull(aoi,c)[...,0],0,1); cav=cv2.GaussianBlur(aot,(0,0),6); cav=np.clip((aot-cav)*2.2,-.25,.12)
tone=np.array([.925,.893,.845]); col=tone*(1+.15*n1_+.09*n2_)[...,None]; col=col*(1-vein[...,None]*np.array([.17,.155,.135]))
dirt=np.clip(1-aot,0,1)[...,None]; col=col*(1-dirt*np.array([.50,.60,.70])*1.7)*(1+cav*1.6[...,None])
alb=pull(np.clip(col,0,1).astype(f32),c)
srgb=lambda c:np.where(c<=.0031308,c*12.92,1.055*np.clip(c,1e-9,1)**(1/2.4)-.055)
cv2.imwrite(OUT+'body_normal.webp',np.round((nm*.5+.5)[...,::-1]*255).astype(np.uint8),[cv2.IMWRITE_WEBP_QUALITY,88])
cv2.imwrite(OUT+'body_marble.webp',cv2.resize(np.round(srgb(alb)[...,::-1]*255).astype(np.uint8),(1024,1024),interpolation=cv2.INTER_AREA),[cv2.IMWRITE_WEBP_QUALITY,94]); log('texturas')
# Articulaciones: la piel que comparten dos huesos va en buena parte con uno intermedio que gira la mitad. Sin él, un hombro arriba o un codo cerrado se hunden.
MID=[(p+k,c+k) for k in 'lr' for p,c in (('clavicle_','uptwist_'),('upperarm_','lowerarm_'),('thigh_','calf_'))]+[('pelvis','thigh_l'),('pelvis','thigh_r')]+[((f'{f}_0{a-1}_' if a>1 else 'hand_')+k,f'{f}_0{a}_'+k) for k in 'lr' for f in ('thumb','index','middle','ring','pinky') for a in (1,2,3)]
def mids(W):
    W=np.concatenate([W,np.zeros((len(W),len(MID)))],1)
    fi=[i for n,i in ix.items() if n.split('_')[0] in('thumb','index','middle','ring','pinky','hand')]; t=W[:,fi].sum(1,keepdims=True); z=W[:,fi]**2.2; W[:,fi]=z/np.maximum(z.sum(1,keepdims=True),1e-12)*t
    for j,(p,c_) in enumerate(MID):
        ps=[ix[p]]+([ix['spine_03']] if p.startswith('clav') else [ix['spine_01']] if p=='pelvis' else []); a=W[:,ps].sum(1); cs=[ix[c_]]+([ix['upperarm'+c_[-2:]]] if c_.startswith('uptw') else []); fing=c_[:4] in('thum','inde','midd','ring','pink'); b=W[:,cs].sum(1); m=np.minimum(a,b)*(.45 if p.startswith('clav') else .95 if fing else .85)
        for q,tot in ((ps,a),(cs,b)):
            for r_ in q: W[:,r_]-=m*W[:,r_]/np.maximum(tot,1e-9)
        W[:,len(names)+j]=2*m
    return W/np.maximum(W.sum(1,keepdims=True),1e-9)
VW=mids(VW); W=[mids(w_) for w_ in W[:3]]; names=names+['mid_'+c_.replace('uptwist','upperarm') for p,c_ in MID]
pickle.dump(dict(V=V,T=T,TU=TU,VN=VN,VW=VW,VA=VA,MUS=MUS,D1=L,N1=NL,Q1=Q[1],W1=W[1],D=D[:len(P[2])],NH=NH[:len(P[2])],Q2=Q[2],names=names,B=B,W2=W[2],eye=eye,ao=ao,P1=P[1],eyeq=d['eye'],Pall=d['P'],VT=d['VT']),open(WORK+'s2.pkl','wb'))
