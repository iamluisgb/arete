"""Cuerpo base sobre el esqueleto de la app: malla L0 deformada, pesos y articulaciones en A."""
from mh import *; import json, sys
import scipy.sparse as sp
import os
HERE=os.path.dirname(os.path.abspath(__file__))+'/'
WORK=os.environ.get('WORK','/tmp/arete-figura')+'/'
os.makedirs(WORK,exist_ok=True)
M='macrodetails/'
SPEC=[(M+'caucasian-male-young',1),(M+'universal-male-young-maxmuscle-averageweight',.75),(M+'universal-male-young-maxmuscle-minweight',.25),
 (M+'proportions/male-young-maxmuscle-averageweight-idealproportions',.8)]
for s in 'lr':
    for n,w in (('upperarm-shoulder-muscle-incr',.55),('upperarm-muscle-incr',.45),('lowerarm-muscle-incr',.35),('upperleg-muscle-incr',.35),('lowerleg-muscle-incr',.45),('hand-scale-decr',.12)):
        SPEC.append((f'armslegs/{s}-{n}',w))
import os
for n,w in (('torso/torso-vshape-incr',.35),('torso/torso-muscle-pectoral-incr',.5),('torso/torso-muscle-dorsi-incr',.5),('stomach/stomach-tone-incr',.6),('neck/neck-scale-horiz-incr',.25),('neck/neck-scale-depth-incr',.2),('buttocks/buttocks-volume-incr',.15),('torso/torso-scale-depth-incr',.1)):
    if os.path.exists(D+'targets/'+n+'.target'): SPEC.append((n,w))
    else: print('falta',n)
V,VT,F,FT,G=load()
for n,w in SPEC: target(V,n,w)
V=(V-[0,V[:13380,1].min(),0])*.1
J=joints(V,F,G)
# pesos MH -> nuestros huesos (con torsión de antebrazo y brazo aparte)
W=json.load(open(D+'rigs/default_weights.mhw'))['weights']
def ours(b):
    s=b[-1].lower() if b[-2:] in('.L','.R') else ''; n=b[:-2] if s else b
    import re
    if n in('root','spine05') or n.startswith('pelvis'): return 'pelvis'
    if n=='spine04': return 'spine_01'
    if n=='spine03': return 'spine_02'
    if n in('spine02','spine01','breast'): return 'spine_03'
    if n.startswith('neck'): return 'neck_01' if n!='neck03' else 'neck_01'
    if n in('clavicle','shoulder01'): return 'clavicle_'+s
    if n=='upperarm01': return 'uptwist_'+s
    if n=='upperarm02': return 'upperarm_'+s
    if n=='lowerarm01': return 'lowerarm_'+s
    if n=='lowerarm02': return 'lotwist_'+s
    if n.startswith('metacarpal') or n=='wrist': return 'hand_'+s
    m=re.match(r'finger(\d)-(\d)',n)
    if m: return ['thumb','index','middle','ring','pinky'][int(m[1])-1]+'_0'+m[2]+'_'+s
    if n.startswith('upperleg'): return 'thigh_'+s
    if n.startswith('lowerleg'): return 'calf_'+s
    if n=='foot': return 'foot_'+s
    if n.startswith('toe'): return 'ball_'+s
    return 'Head'
names=sorted({ours(b) for b in W}); ix={n:i for i,n in enumerate(names)}
WM=np.zeros((len(V),len(names)))
for b,l in W.items():
    for v,w in l: WM[v,ix[ours(b)]]+=w
WM/=np.maximum(WM.sum(1,keepdims=True),1e-9)
# articulaciones de destino: direcciones de MH, longitudes de poses.js
L=dict(thigh=.429,shank=.459,upper=.251,fore=.243)
T={}; u=lambda a,b:(J[b]-J[a])/np.linalg.norm(J[b]-J[a])
T['ankle']=np.array([J['l-ankle'][0],.086,J['l-ankle'][2]])
hip=np.array([.114,0,J['l-upper-leg'][2]])
k=T['ankle']-u('l-knee','l-ankle')*L['shank']; h=k-u('l-upper-leg','l-knee')*L['thigh']; dx=hip[0]-h[0]
for p in (T['ankle'],k,h): p[0]+=dx
dz=J['l-upper-leg'][2]-h[2]; 
for p in (T['ankle'],k,h): p[2]+=dz
T['knee'],T['hip']=k,h; T['sh']=np.array([.212,h[1]+.484,h[2]-.029]); T['elbow']=T['sh']+u('l-shoulder','l-elbow')*L['upper']; T['wrist']=T['elbow']+u('l-elbow','l-hand')*L['fore']
sy=(T['sh'][1]-T['hip'][1])/(J['l-shoulder'][1]-J['l-upper-leg'][1]); print('estira tronco',sy)
def seg(a,b,a2,b2,rad=1.0):
    """transformación afín que lleva el segmento a→b al a2→b2"""
    d=b-a; l=np.linalg.norm(d); d=d/l; d2=b2-a2; l2=np.linalg.norm(d2); d2=d2/l2
    v=np.cross(d,d2); c=d@d2; K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]); R=np.eye(3)+K+K@K/(1+c)
    S=rad*np.eye(3)+(l2/l-rad)*np.outer(d,d); A=R@S; return A,a2-A@a
A={}
trunk=lambda: (np.diag([.212/J['l-shoulder'][0],sy,1.0]),None)
At=np.diag([1.0,sy,1.03]); At[2,1]=-.035; bt=np.array([0,T['hip'][1]-sy*J['l-upper-leg'][1],T['hip'][2]-1.03*J['l-upper-leg'][2]+.035*J['l-upper-leg'][1]]); print('hombro natural z',(At@J['l-shoulder']+bt).round(3),T['sh'].round(3))
for n in ('pelvis','spine_01','spine_02','spine_03'): A[n]=(At,bt)
neck=At@J['neck']+bt; HS=1.0
A['neck_01']=(np.eye(3)*HS,neck-J['neck']*HS); A['Head']=A['neck_01']
for s,g in (('l',1),('r',-1)):
    m=np.array([g,1,1]); q=lambda n:J['l-'+n]*m
    t={k:v*m for k,v in T.items()}
    A['clavicle_'+s]=(At,bt+np.array([g*(.212-J['l-shoulder'][0]),0,0]))
    A['uptwist_'+s]=A['upperarm_'+s]=seg(q('shoulder'),q('elbow'),t['sh'],t['elbow'],1.02)
    A['lowerarm_'+s]=A['lotwist_'+s]=seg(q('elbow'),q('hand'),t['elbow'],t['wrist'],1.0)
    Ah=A['lowerarm_'+s][0]; 
    for n in names:
        if n.endswith('_'+s) and n.split('_')[0] in('hand','thumb','index','middle','ring','pinky'): A[n]=(np.eye(3)*.97,t['wrist']-.97*q('hand'))
    A['thigh_'+s]=seg(q('upper-leg'),q('knee'),t['hip'],t['knee'],1.0); A['calf_'+s]=seg(q('knee'),q('ankle'),t['knee'],t['ankle'],1.0)
    fs=np.diag([1.04,.086/J['l-ankle'][1],1.08]); A['foot_'+s]=A['ball_'+s]=(fs,t['ankle']-fs@q('ankle'))
# trapecio: el paso de la clavícula al cuello, muy repartido, o al encoger los hombros aparece un escalón
from escultura import smooth as _sm, smoothstep as _ss
_q=np.array([F[i] for i in range(len(F)) if G[i]=='body']); _n=13380; _v=V[:_n]; _x=np.abs(_v[:,0]); _r=(_ss(1.34,1.39,_v[:,1])*_ss(.23,.17,_x)*_ss(.0,.03,_x)*_ss(1.60,1.50,_v[:,1]))[:,None]
_r2=(_ss(1.14,1.24,_v[:,1])*_ss(.30,.24,_x)*_ss(.05,.10,_x)*_ss(1.50,1.44,_v[:,1]))[:,None]
_w=WM[:_n]; print('zona trapecio',(_r>.5).sum(),'hombro',(_r2>.5).sum())
for _ in range(24): _w=_w*(1-_r)+_sm(_q,_n,_w,1,.8)*_r
for _ in range(9): _w=_w*(1-_r2)+_sm(_q,_n,_w,1,.8)*_r2
for _s in 'lr':   # el brazo no tira del trapecio: ahí manda la clavícula
    a_,c_=ix['uptwist_'+_s],ix['clavicle_'+_s]; k_=_ss(.19,.12,_x)*_ss(1.38,1.41,_v[:,1]); m_=_w[:,a_]*k_; _w[:,a_]-=m_; _w[:,c_]+=m_
WM[:_n]=_w/np.maximum(_w.sum(1,keepdims=True),1e-9)
P=np.zeros_like(V)
for n in names: a,b=A[n]; P+=WM[:,[ix[n]]]*(V@a.T+b)
def ap(n,p): a,b=A[n]; return a@p+b
B={}   # articulaciones en la pose A
for s in 'lr':
    m=np.array([1 if s=='l' else -1,1,1]); j=lambda n:J[s+'-'+n]
    B['thigh_'+s],B['calf_'+s],B['foot_'+s]=T['hip']*m,T['knee']*m,T['ankle']*m
    B['ball_'+s]=ap('foot_'+s,j('foot-1')); B['toe_'+s]=ap('foot_'+s,j('foot-2'))
    B['clavicle_'+s]=ap('spine_03',j('clavicle')); B['upperarm_'+s],B['lowerarm_'+s],B['hand_'+s]=T['sh']*m,T['elbow']*m,T['wrist']*m
    for i,f in enumerate(['thumb','index','middle','ring','pinky']):
        for k in range(1,5): B[f'{f}_0{k}'+('_leaf' if k==4 else '')+'_'+s]=ap('hand_'+s,j(f'finger-{i+1}-{k}'))
B['pelvis']=ap('pelvis',J['pelvis']); B['spine_01'],B['spine_02'],B['spine_03']=[ap('pelvis',J[x]) for x in('spine-4','spine-3','spine-2')]
B['neck_01']=neck; B['Head']=ap('Head',J['head']); B['eye_l']=ap('Head',J['l-eye']); B['eye_r']=ap('Head',J['r-eye'])
body=[i for i in range(len(F)) if G[i]=='body']
Q=np.array([F[i] for i in body]); QT=np.array([FT[i] for i in body])
if __name__=='__main__':
    import pickle
    eye={s:([F[i] for i in np.where(G==f'helper-{s}-eye')[0]],[FT[i] for i in np.where(G==f'helper-{s}-eye')[0]]) for s in 'lr'}
    tights=[F[i] for i in range(len(F)) if G[i]=='helper-tights']; skirt=[F[i] for i in range(len(F)) if G[i]=='helper-skirt']; hair=[F[i] for i in range(len(F)) if G[i]=='helper-hair']
    pickle.dump(dict(P=P,VT=VT,Q=Q,QT=QT,W=WM,names=names,B=B,eye=eye,tights=tights,skirt=skirt,hair=hair),open(WORK+'s1.pkl','wb'))
    for k in ('thigh_l','calf_l','foot_l','ball_l','upperarm_l','lowerarm_l','hand_l','neck_01','Head','clavicle_l'): print(k,B[k].round(3))
    print('altura',P[:13380,1].min(),P[:13380,1].max())
