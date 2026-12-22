"""Pantalón, ojos, pelo, esqueleto y gltf."""
import numpy as np, pickle, json, sys, struct
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation as Ro
from subd import *; from escultura import smooth, smoothstep
import os
HERE=os.path.dirname(os.path.abspath(__file__))+'/'
WORK=os.environ.get('WORK','/tmp/arete-figura')+'/'
os.makedirs(WORK,exist_ok=True)
OUT=HERE+'../../assets/anim3d/'
s=pickle.load(open(WORK+'s2.pkl','rb')); names,B,eye=s['names'],s['B'],s['eye']; ix={n:i for i,n in enumerate(names)}; hB=B['Head']
WAIST,HEM=1.045,.70
rng=np.random.default_rng(11)
def tris(q): return q[:,[0,1,2,0,2,3]].reshape(-1,3)
def vnorm(P,T):
    n=np.cross(P[T[:,1]]-P[T[:,0]],P[T[:,2]]-P[T[:,0]]); N=np.zeros_like(P)
    for i in range(3): np.add.at(N,T[:,i],n)
    return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-12)
# ── Pantalón ──
P1,N1,Q1,W1=s['D1'],s['N1'],s['Q1'],s['W1']; armn=[i for n,i in ix.items() if n.replace('mid_','').split('_')[0] in('hand','lowerarm','lotwist','upperarm','uptwist','index','middle','ring','pinky','thumb')]
yq=P1[Q1][:,:,1]; f=(yq.max(1)<WAIST+.06)&(yq.min(1)>HEM-.05)&(W1[Q1][:,:,armn].sum((1,2))<.5); q=Q1[f]; u,inv=np.unique(q,return_inverse=True); q=inv.reshape(-1,4)
Pb,Nb,Wb=P1[u],N1[u],W1[u]; C=Pb+Nb*.005; side=np.sign(Pb[:,0]); drop=smoothstep(.96,HEM,Pb[:,1]); y0=C[:,1].copy(); need=.0042+.0085*drop
free=(Pb[:,1]<WAIST+.045)&(Pb[:,1]>HEM-.035)
for it in range(70):
    S=smooth(q,len(C),C,1,.6); C=np.where(free[:,None],S,Pb+Nb*need[:,None]); C[:,1]=y0*.5+C[:,1]*.5; gap=((C-Pb)*Nb).sum(1); C+=Nb*np.maximum(need-gap,0)[:,None]*.8
    hi=Pb[:,1]>WAIST-.045; gap=((C-Pb)*Nb).sum(1); C-=Nb*(np.maximum(gap-.0045,0)*hi)[:,None]      # la cinturilla ciñe
M_,q=catmull(q,len(C)); C=M_@C; Pb=M_@Pb; Wb=M_@Wb; Nb=normals(Pb,q); side=np.sign(Pb[:,0])
for g,k in((1,'l'),(-1,'r')):
    a,b=B['thigh_'+k],B['calf_'+k]; t=(C[:,1]-a[1])/(b[1]-a[1]); ax=a+(b-a)*t[:,None]; r=C-ax; r[:,1]=0; rl=np.linalg.norm(r,axis=1); m=(side==g)*smoothstep(.88,HEM,C[:,1]); C+=r/np.maximum(rl,1e-6)[:,None]*(m*.007)[:,None]
    th=np.arctan2(r[:,0]*g,r[:,2]); s_=(.90-C[:,1])/.20
    fold=.0030*np.sin(th*5+s_*3.2+.6)*smoothstep(-.1,.6,s_)+.0022*np.sin(th*9-s_*5+1.7)*smoothstep(.2,1,s_)
    d_=np.abs(C[:,0])-.02; w_=np.exp(-((C[:,1]-.895-d_*.55)/.03)**2)*np.exp(-(np.maximum(d_,0)/.07)**2); fold=fold+.0040*w_*np.sin((C[:,1]-d_*.55)*230+.5)
    n=normals(C,q); C+=n*(fold*(side==g))[:,None]
gap=((C-Pb)*Nb).sum(1); C+=Nb*np.maximum(.0036-gap,0)[:,None]
yw=WAIST+.010*smoothstep(.02,-.10,C[:,2]); lev=yw-C[:,1]                     # distancia a la cintura, un poco más alta detrás
band=smoothstep(.030,.027,lev); C+=normals(C,q)*(.0016*band)[:,None]
kk=smoothstep(.02,.09,lev)[:,None]; Wc=smooth(q,len(C),Wb,16,.6)*kk+Wb*(1-kk)
T_=tris(q)
def clip(C,Wc,T_,h):
    """Recorta lo que tenga h<0; devuelve también las aristas del corte."""
    at=np.concatenate([C,Wc],1); new=[]; m={}; out=[]; edge=[]
    def cut(a,b):
        k=(min(a,b),max(a,b))
        if k not in m: t=h[a]/(h[a]-h[b]); m[k]=len(at)+len(new); new.append(at[a]+(at[b]-at[a])*t)
        return m[k]
    s_=h[T_]>=0; n=s_.sum(1); out=T_[n==3].tolist()
    for tr_,k in zip(T_[(n>0)&(n<3)],s_[(n>0)&(n<3)]):
        if k.sum()==1: i=int(np.argmax(k)); a,b,c=np.roll(tr_,-i); p,q_=cut(a,b),cut(a,c); out.append([a,p,q_]); edge.append((p,q_))
        else: i=int(np.argmin(k)); a,b,c=np.roll(tr_,-i); p,q_=cut(a,b),cut(a,c); out+= [[p,b,c],[p,c,q_]]; edge.append((q_,p))
    at=np.concatenate([at,np.array(new)]); T2=np.array(out); u,iv=np.unique(T2,return_inverse=True); mp={a:i for i,a in enumerate(u)}
    return at[u][:,:3],at[u][:,3:],iv.reshape(-1,3),[(mp[a],mp[b]) for a,b in edge]
C,Wc,T_,e1=clip(C,Wc,T_,WAIST+.010*smoothstep(.02,-.10,C[:,2])-C[:,1]); C,Wc,T_,e2=clip(C,Wc,T_,C[:,1]-HEM)
e1=[(int(a),int(b)) for a,b in e1]
# los índices de la cintura cambian al recortar el bajo: se vuelven a localizar por altura
yw=WAIST+.010*smoothstep(.02,-.10,C[:,2]); ed=np.sort(np.concatenate([T_[:,[0,1]],T_[:,[1,2]],T_[:,[2,0]]]),1); ue,cn=np.unique(ed,axis=0,return_counts=True); hs={}
for a,b in np.concatenate([T_[:,[0,1]],T_[:,[1,2]],T_[:,[2,0]]]): hs[(a,b)]=1
yr=np.r_[C[:,1]-np.where(C[:,1]>.95,yw-WAIST,0)]
def rim(ids,steps):
    """Dobla el borde hacia dentro: la tela tiene canto y revés."""
    global C,Wc,T_,yr
    n=vnorm(C,T_); es=[(a,b) if (a,b) in hs else (b,a) for a,b in ue[cn==1] if ids[a] and ids[b]]; vs=np.unique(es); prev={v:v for v in vs}
    for inn,dy in steps:
        cur={v:len(C)+i for i,v in enumerate(vs)}; C=np.concatenate([C,C[vs]-n[vs]*inn+[0,dy,0]]); Wc=np.concatenate([Wc,Wc[vs]]); yr=np.r_[yr,yr[vs]]
        T_=np.concatenate([T_,[[prev[b],prev[a],cur[a]] for a,b in es],[[prev[b],cur[a],cur[b]] for a,b in es]]); prev=cur
b1=np.abs(C[:,1]-HEM)<1e-4; b2=np.abs(C[:,1]-yw)<1e-3
pad=lambda b:np.r_[b,np.zeros(len(C)-len(b),bool)]
rim(b1,[(.0016,-.0010),(.0034,.0006),(.0040,.030)]); rim(pad(b2),[(.0012,.0010),(.0026,.0002),(.0030,-.014)])
sT=T_; sN=vnorm(C,sT); sUV=np.stack([np.arctan2(C[:,0],C[:,2])/6.2832*.9+.5,yr],1)
print('pantalón',len(C),len(sT))
# ── Ojos: globo con el iris tallado ──
EP=[];ET=[];EC=[]
for k in 'lr':
    fq=np.array(s['eyeq'][k][0]); uu,iv=np.unique(fq,return_inverse=True); v=s['Pall'][uu]; v=v+(v-hB)*.05; qq=iv.reshape(-1,4)
    M,qq=catmull(qq,len(v)); v=M@v; M,qq=catmull(qq,len(v)); v=M@v
    c=v.mean(0); r=np.linalg.norm(v-c,axis=1); R=np.median(r); fw=np.array([(.02 if k=='l' else -.02),-.03,1]); fw/=np.linalg.norm(fw); v=c+(v-c)/r[:,None]*R
    a=np.degrees(np.arccos(np.clip(((v-c)/R)@fw,-1,1))); depth=np.interp(a,[0,9,11,24,27,30],[.0030,.0030,.0012,.0008,.0011,0]); v=v-fw*depth[:,None]; col=np.interp(a,[0,9,12,23,26,31,60,90],[.10,.12,.42,.55,.38,.92,.80,.35])
    ET.append(tris(qq)+sum(map(len,EP))); EP.append(v); EC.append(col)
EP=np.concatenate(EP);ET=np.concatenate(ET);EC=np.concatenate(EC); print('ojos',len(EP))
# ── Pelo: mechones tallados que nacen de la coronilla ──
D2,N2,Q2=s['D'],s['NH'],s['Q2']; hw=cKDTree(P1).query(D2)[1]; hd=W1[hw][:,ix['Head']]>.6
def scalp(p):
    qq=p-np.array([0,eye[1],hB[2]+.035]); az=np.degrees(np.arctan2(np.abs(qq[:,0]),qq[:,2]))
    return qq[:,1]-np.interp(az,[0,22,40,55,68,76,84,90,104,118,130,150,180],[.069,.070,.066,.052,.034,.012,.004,.022,.036,.010,-.030,-.052,-.058])
sc=scalp(D2); idx=np.where(hd&(sc>.001))[0]; SP,SN=D2[idx],N2[idx]; 
# superficie alisada para que los mechones no copien el relieve
tr=cKDTree(SP); crown=np.array([.008,eye[1]+.128,hB[2]-.035]); top_y=SP[:,1].max(); print('cuero',len(SP),'alto',top_y-eye[1])
perm=rng.permutation(len(SP)); pick=[]; cell={}
md=.0074
for i in perm:
    k=tuple((SP[i]/md).astype(int)); ok=True
    for a in(-1,0,1):
        for b in(-1,0,1):
            for c in(-1,0,1):
                for j in cell.get((k[0]+a,k[1]+b,k[2]+c),[]):
                    if np.linalg.norm(SP[i]-SP[j])<md: ok=False
    if ok: cell.setdefault(k,[]).append(i); pick.append(i)
def flow(p,n):
    r=p-crown; r=r-n*(r@n); L=np.linalg.norm(r); r/=max(L,1e-6); sw=np.cross(n,r); front=smoothstep(.0,.10,p[2]-(hB[2]+.02))*smoothstep(eye[1]+.03,eye[1]+.09,p[1])
    a=.55*np.exp(-(L/.04)**2)+front*(.75 if p[0]>-.018 else -.75)*1.0; f=r*np.cos(a)+sw*np.sin(a); return f/np.linalg.norm(f)
SEG,CR=6,5; HP=[];HT=[];HC=[]
for i in pick:
    p=SP[i].copy(); n=SN[i].copy(); f=flow(p,n); hgt=p[1]-eye[1]; up=smoothstep(.02,.10,hgt); L=(.021+.024*up)*rng.uniform(.75,1.25); W_=(.0034+.0018*up)*rng.uniform(.8,1.25); th=.0022+.0022*up; bend=(1 if np.sin(p@np.array([70,90,110]))>0 else -1)*rng.uniform(.3,1.5); lift=(.0010+.0060*up)*rng.uniform(.3,1.1); base=len(HP)*SEG*CR
    pts=[]; col=[]; q_=p.copy(); d_=f.copy()
    for a in range(SEG):
        t=a/(SEG-1); j=tr.query(q_)[1]; n=SN[j]; surf=SP[j]+(q_-SP[j])-n*((q_-SP[j])@n)
        ff=flow(surf,n); d_=d_*.55+ff*.45; d_-=n*(d_@n); d_/=np.linalg.norm(d_); sd=np.cross(n,d_); an=bend*np.sin(t*4.2-.8)*.8; dd=d_*np.cos(an)+sd*np.sin(an); sdd=np.cross(n,dd)
        w=W_*(.55+.75*np.sin(np.pi*min(1,t*.8+.22)))*(1-t**5*.86); h=lift*np.sin(np.pi*(.12+.80*t))+th*.35
        for b in range(CR):
            v=(b/(CR-1))*2-1; prof=np.sqrt(max(0,1-v*v))*th*(1-.55*t)*(1-.16*(b==2)); pts.append(surf+n*(h+prof-.0022*(abs(v)>.9))+sdd*w*v); col.append((.62 if abs(v)>.9 else .98 if b!=2 else .88)*(.70+.30*smoothstep(0,.35,t)))
        q_=surf+dd*L/(SEG-1)
    HP.append(pts); HC.append(col)
    for a in range(SEG-1):
        for b in range(CR-1): o=base+a*CR+b; HT+= [[o,o+1,o+CR+1],[o,o+CR+1,o+CR]]
HP=np.concatenate(HP);HC=np.concatenate(HC);HT=np.array(HT); hn=vnorm(HP,HT); c0=np.array([0,eye[1]+.03,hB[2]])
if np.mean(((HP-c0)*hn).sum(1))<0: HT=HT[:,::-1]; hn=-hn
print('pelo',len(pick),'mechones',len(HP),len(HT))
# ── Esqueleto: los nodos de siempre; la malla nueva se ata en su pose A ──
nodes=json.load(open(HERE+'esqueleto.json')); idn={n['name']:i for i,n in enumerate(nodes)}; par={c:i for i,n in enumerate(nodes) for c in n.get('children',[])}
def mat(n): m=np.eye(4); m[:3,:3]=Ro.from_quat(n.get('rotation',[0,0,0,1])).as_matrix(); m[:3,3]=n.get('translation',[0,0,0]); return m
wm={}
def world(i):
    if i not in wm: wm[i]=(world(par[i]) if i in par else np.eye(4))@mat(nodes[i])
    return wm[i]
R0={n:world(i)[:3,:3] for n,i in idn.items()}; X0={n:world(i)[:3,3] for n,i in idn.items()}
off=(X0['thigh_l']+X0['thigh_r'])/2-(B['thigh_l']+B['thigh_r'])/2; print('reposo',{k:(X0[k]-off).round(3).tolist() for k in('thigh_l','calf_l','foot_l','ball_l','upperarm_l','hand_l','neck_01','Head')}); 
def rot(a,b):
    a=a/np.linalg.norm(a);b=b/np.linalg.norm(b);v=np.cross(a,b);K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]);return np.eye(3)+K+K@K/(1+a@b)
def frame(a,u): a=a/np.linalg.norm(a);u=u-a*(a@u);u/=np.linalg.norm(u);return np.stack([a,u,np.cross(a,u)],1)
Rb={};Xb={}; J=dict(B)
for n in idn: Rb[n]=R0[n]; Xb[n]=X0[n]-off
for k in 'lr':
    for a,b in (('upperarm','lowerarm'),('lowerarm','hand'),('thigh','calf'),('calf','foot')):
        a+='_'+k;b+='_'+k; Rb[a]=rot(X0[b]-X0[a],B[b]-B[a])@R0[a]; Xb[a]=B[a]
    # brazo: la torsión de la pose A se elige para que el pliegue del codo mire como en la T (palma abajo, bíceps delante)
    for a,b,u0,u1 in (('upperarm','lowerarm',np.array([0,0,1.]),None),):
        pass
    h='hand_'+k; Xb[h]=B[h]; F0=frame(X0['middle_01_'+k]-X0[h],X0['index_01_'+k]-X0['pinky_01_'+k]); F1=frame(B['middle_01_'+k]-B[h],B['index_01_'+k]-B['pinky_01_'+k]); Rh=F1@F0.T; Rb[h]=Rh@R0[h]
    for f_ in ('thumb','index','middle','ring','pinky'):
        for a in range(1,5):
            nm=f'{f_}_0{a}'+('_leaf' if a==4 else '')+'_'+k; Xb[nm]=B[nm]
            if a<4: nx=f'{f_}_0{a+1}'+('_leaf' if a==3 else '')+'_'+k; Rb[nm]=rot(Rh@(X0[nx]-X0[nm]),B[nx]-B[nm])@Rh@R0[nm]
            else: Rb[nm]=Rb[f'{f_}_03_'+k]
    ft='foot_'+k; Xb[ft]=B[ft]; bl='ball_'+k; a0=X0[bl]-X0[ft]; a1=B[bl]-B[ft]; yaw=np.arctan2(a1[0],a1[2])-np.arctan2(a0[0],a0[2]); Y=Ro.from_euler('y',yaw).as_matrix(); Rb[ft]=Y@R0[ft]; Rb[bl]=Y@R0[bl]; Xb[bl]=B[ft]+Y@a0; Rb['ball_leaf_'+k]=Y@R0['ball_leaf_'+k]; Xb['ball_leaf_'+k]=Xb[bl]+Y@(X0['ball_leaf_'+k]-X0[bl])
    print(k,'pie yaw',np.degrees(yaw).round(1),'bola',Xb[bl].round(3),B[bl].round(3))
# manos: los nodos de reposo toman las medidas de la mano nueva
def setlocal(n,R,X,Rp,Xp): m=nodes[idn[n]]; m['rotation']=Ro.from_matrix(Rp.T@R).as_quat().tolist(); m['translation']=(Rp.T@(X-Xp)).tolist()
for k in 'lr':
    for f_ in ('thumb','index','middle','ring','pinky'):
        p='hand_'+k
        for a in range(1,5): nm=f'{f_}_0{a}'+('_leaf' if a==4 else '')+'_'+k; setlocal(nm,Rb[nm],Xb[nm],Rb[p],Xb[p]); p=nm
    for tw,pa in (('uptwist_','upperarm_'),('lotwist_','lowerarm_')):
        nodes.append(dict(name=tw+k,rotation=[0,0,0,1],translation=[0,0,0])); idn[tw+k]=len(nodes)-1; nodes[idn[pa+k]].setdefault('children',[]).append(idn[tw+k]); Rb[tw+k]=Rb[pa+k]; Xb[tw+k]=Xb[pa+k]
JM=[('upperarm_','clavicle_'),('lowerarm_','upperarm_'),('calf_','thigh_'),('thigh_','pelvis')]+[(f'{f}_0{a}_',f'{f}_0{a-1}_' if a>1 else 'hand_') for f in ('thumb','index','middle','ring','pinky') for a in (1,2,3)]
for k in 'lr':
    for c_,p in JM:
        n='mid_'+c_+k; pp=p if p=='pelvis' else p+k; c_=c_+k; nodes.append(dict(name=n,rotation=nodes[idn[c_]]['rotation'],translation=nodes[idn[c_]]['translation'])); idn[n]=len(nodes)-1; nodes[idn[pp]]['children'].append(idn[n]); Rb[n]=Rb[c_]; Xb[n]=Xb[c_]
# comprobación de quiralidad: dedos de reposo hacia fuera y palma abajo
order=[n for n in names]+[n for n in idn if n not in names]; ibm=[]
for n in order: m=np.eye(4); m[:3,:3]=Rb[n]; m[:3,3]=Xb[n]; ibm.append(np.linalg.inv(m).T)
# hacia dónde se dobla el codo y hacia dónde mira la rótula, en el marco de cada hueso
FR={}
for k in 'lr':
    a=B['lowerarm_'+k]-B['upperarm_'+k]; a/=np.linalg.norm(a); f_=B['hand_'+k]-B['lowerarm_'+k]; f_=f_-a*(a@f_); f_/=np.linalg.norm(f_); FR['upperarm_'+k]=(Rb['upperarm_'+k].T@f_).round(4).tolist()
    FR['thigh_'+k]=(Rb['thigh_'+k].T@np.array([0,0,1.])).round(4).tolist()
    q_=Ro.from_matrix(Rb['lowerarm_'+k].T@Rb['hand_'+k]).as_quat(); FR['hand_'+k]=q_.round(5).tolist()
MD={}
for k in 'lr':
    for c_,p in JM: pp=p if p=='pelvis' else p+k; MD[c_+k]=Ro.from_matrix(Rb[pp].T@Rb[c_+k]).as_quat().round(5).tolist()
# ── Escritura ──
bin_=b''; views=[]; accs=[]
def acc(a,ct,ty,norm=False,target=None,mm=False):
    global bin_
    a=np.ascontiguousarray(a); st=a.dtype.itemsize*(a.shape[1] if a.ndim>1 else 1)
    if a.ndim>1 and st%4: a=np.concatenate([a,np.zeros((len(a),(4-st%4)//a.dtype.itemsize),a.dtype)],1)
    while len(bin_)%4: bin_+=b'\0'
    v=dict(buffer=0,byteOffset=len(bin_),byteLength=a.nbytes); 
    if target: v['target']=target
    if target==34962: v['byteStride']=a.nbytes//len(a)
    views.append(v); bin_+=a.tobytes(); A=dict(bufferView=len(views)-1,componentType=ct,count=len(a),type=ty)
    if norm: A['normalized']=True
    if mm: A['min'],A['max']=mm
    accs.append(A); return len(accs)-1
QS=1.9
def prim(P,N,T,W=None,UV=None,C=None,X=None,mat=0,uvs=True):
    pq=np.round((P-[0,.95,0])/QS*2*32767).astype(np.int16); at=dict(POSITION=acc(pq,5122,'VEC3',True,34962,(pq.min(0)[:3].tolist(),pq.max(0)[:3].tolist())),NORMAL=acc(np.round(N*127).astype(np.int8),5120,'VEC3',True,34962))
    if UV is not None: at['TEXCOORD_0']=acc(np.round(np.clip(UV,0,1)*65535 if not uvs else np.clip(UV,0,1)*65535).astype(np.uint16),5123,'VEC2',True,34962)
    if C is not None: at['COLOR_0']=acc(np.repeat(np.round(np.clip(C,0,1)*255).astype(np.uint8)[:,None],3,1),5121,'VEC3',True,34962)
    if W is not None: o=np.argsort(-W,1)[:,:4]; w=np.take_along_axis(W,o,1); w/=w.sum(1,keepdims=True); wi=np.round(w*255).astype(int); wi[:,0]+=255-wi.sum(1)
    if W is not None: at['JOINTS_0']=acc(o.astype(np.uint8),5121,'VEC4',False,34962); at['WEIGHTS_0']=acc(wi.astype(np.uint8),5121,'VEC4',True,34962)
    if X is not None: at['_FLEX']=acc(X.astype(np.uint8),5121,'VEC4',False,34962)
    big=len(P)>65535; return dict(attributes=at,indices=acc(T.reshape(-1).astype(np.uint32 if big else np.uint16),5125 if big else 5123,'SCALAR',False,34963),material=mat)
# cuerpo: un vértice por esquina de UV distinta
V,T,TU,VN,VW,VA=[s[k] for k in('V','T','TU','VN','VW','VA')]
key=np.concatenate([T.reshape(-1,1),np.round(TU.reshape(-1,2)*20000).astype(int)],1); uk,fi,iv=np.unique(key,axis=0,return_index=True,return_inverse=True); vi=uk[:,0]; BT=iv.reshape(-1,3); BUV=TU.reshape(-1,2)[fi]
m1=VA.argmax(1); a1=VA.max(1); 
X=np.stack([m1+1,np.clip(a1/.011*255,0,255),(V[:,0]>0)*1,np.zeros(len(V))],1).round()
meshes=[dict(name='cuerpo',primitives=[prim(V[vi],VN[vi],BT,VW[vi],BUV,None,X[vi],0)]),
 dict(name='pantalon',primitives=[prim(C,sN,sT,Wc,sUV*.5,None,None,1,False)]),
 dict(name='ojos',primitives=[prim(EP,vnorm(EP,ET),ET,None,None,EC,None,2)]),
 dict(name='pelo',primitives=[prim(HP,hn,HT,None,None,HC,None,3)])]
# las posiciones van cuantizadas: se deshace en las matrices de enlace
S4=np.diag([QS/2,QS/2,QS/2,1.]); S4[:3,3]=[0,.95,0]
ibq=np.array([(m.T@S4).T for m in ibm]).astype(np.float32); ia=acc(ibq.reshape(-1,16),5126,'MAT4')
base=len(nodes)
rig=[]
for i,m in enumerate(meshes):
    nodes.append(dict(name=m['name'],mesh=i))
    if m['name'] in('ojos','pelo'):                              # rígidos: cuelgan de la cabeza sin pesos
        mt=np.eye(4); mt[:3,:3]=Rb['Head']; mt[:3,3]=Xb['Head']; nodes[-1]['matrix']=(np.linalg.inv(mt)@S4).T.reshape(-1).tolist(); nodes[idn['Head']].setdefault('children',[]).append(len(nodes)-1)
    else: nodes[-1]['skin']=0; rig.append(len(nodes)-1)
nodes.append(dict(name='Armature',children=[idn['root']]+rig))
out=dict(asset=dict(version='2.0',generator='tools/anim3d-figura',copyright='Malla base y pesos: MakeHuman, CC0. Escultura: Areté.'),extensionsUsed=['KHR_mesh_quantization'],extensionsRequired=['KHR_mesh_quantization'],scene=0,scenes=[dict(nodes=[len(nodes)-1])],nodes=nodes,materials=[dict(name=n) for n in('piel','tela','ojos','pelo')],meshes=meshes,skins=[dict(joints=[idn[n] for n in order],inverseBindMatrices=ia)],accessors=accs,bufferViews=views,buffers=[dict(uri='hero.bin',byteLength=len(bin_))],extras=dict(musculos=s['MUS'],frente=FR,medio=MD))
json.dump(out,open(OUT+'hero.gltf','w'),separators=(',',':')); open(OUT+'hero.bin','wb').write(bin_); print('bin',len(bin_)//1024,'KB cuerpo',len(vi),len(BT),s['MUS'])
