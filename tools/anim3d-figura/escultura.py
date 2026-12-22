"""Anatomía esculpida: cada músculo es un contorno sobre un mapa plano del cuerpo que se infla."""
import numpy as np, pickle, cv2, sys
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from subd import *
import os
HERE=os.path.dirname(os.path.abspath(__file__))+'/'
WORK=os.environ.get('WORK','/tmp/arete-figura')+'/'
os.makedirs(WORK,exist_ok=True)
R=.0008                                        # m por píxel de los mapas

def spline(p,n=24):
    p=np.array(p,float); m=len(p); out=[]
    for i in range(m):
        a,b,c,d=p[(i-1)%m],p[i],p[(i+1)%m],p[(i+2)%m]
        t=np.linspace(0,1,n,endpoint=False)[:,None]
        out.append(.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t**3))
    return np.concatenate(out)

class Chart:
    def __init__(s,uv,ok): s.uv,s.ok=uv,ok      # uv en metros, ok: peso 0..1 (a quién afecta)
    def shape(s,poly,H,bevel,power=.66,soft=.0019,fib=None,fade=None):
        """Altura inflada de un contorno: borde redondo, cima plana."""
        P=spline(poly); lo=P.min(0)-.012; hi=P.max(0)+.012; wh=np.ceil((hi-lo)/R).astype(int)
        m=np.zeros((wh[1],wh[0]),np.uint8); cv2.fillPoly(m,[np.round((P-lo)/R*16).astype(np.int32)],1,shift=4)
        d=distance_transform_edt(m)*R; bv=min(bevel,d.max()*.98); q=np.clip(d/bv,0,1); h=H*(1-(1-q)**2)**power
        if fib: # estrías a lo largo de las fibras (ángulo en grados, paso, amplitud)
            ang,step,amp=fib; yy,xx=np.mgrid[:wh[1],:wh[0]]*R; c=np.cos(np.radians(ang)); si=np.sin(np.radians(ang))
            h+=amp*q*np.sin(2*np.pi*(-xx*si+yy*c)/step+1.1*np.sin((xx*c+yy*si)/step*.7))
        h=gaussian_filter(h,soft/R)
        if fade: # los extremos se funden con el hueso: nacen de un tendón, no de un borde
            v=np.arange(wh[1])*R+lo[1]; a0,a1=P[:,1].min(),P[:,1].max(); h=h*(smoothstep(a0,a0+fade[0],v)*smoothstep(a1,a1-fade[1],v))[:,None]
        c=(s.uv-lo)/R; o=map_coordinates(h,[c[:,1],c[:,0]],order=1,cval=0); return o*s.ok
def smoothstep(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)

def stroke(P,path,width,H,taper=True,ok=None):
    """Cordón (o surco, con H<0) por un camino 3D pegado a la superficie."""
    path=np.array(path,float); n=60; t=np.linspace(0,len(path)-1,n); from scipy.interpolate import CubicSpline
    c=CubicSpline(np.arange(len(path)),path)(t) if len(path)>2 else path[0]+(path[1]-path[0])*np.linspace(0,1,n)[:,None]
    from scipy.spatial import cKDTree
    c=P[cKDTree(P).query(c)[1]]; c=np.stack([gaussian_filter(c[:,i],1.5,mode='nearest') for i in range(3)],1)
    near=np.where(cKDTree(c).query(P,distance_upper_bound=.06)[0]<.06)[0]; X=P[near]; best=np.full(len(near),9.); bt=np.zeros(len(near))
    for i in range(n-1):
        a,b=c[i],c[i+1]; d=b-a; s=np.clip(((X-a)@d)/max(d@d,1e-12),0,1); r=np.linalg.norm(X-a-s[:,None]*d,axis=1); m=r<best; best[m]=r[m]; bt[m]=(i+s[m])/(n-1)
    w=np.interp(bt,np.linspace(0,1,len(np.atleast_1d(width))),np.atleast_1d(width)); q=np.clip(1-(best/w)**2,0,1)**1.5
    if taper: q*=smoothstep(0,.2,bt)*smoothstep(1,.8,bt)
    h=np.zeros(len(P)); h[near]=H*q; return h if ok is None else h*ok

def limb(P,N,a,b,front,rad):
    """Mapa cilíndrico de un miembro: (ángulo·radio, distancia desde a). front = ángulo 0."""
    d=b-a; L=np.linalg.norm(d); d=d/L; f=front-(front@d)*d; f/=np.linalg.norm(f); s=np.cross(d,f)
    q=P-a; t=q@d; return np.degrees(np.arctan2(q@s,q@f)),t,L

def sculpt(P,Q,W,names,B,detail=True):
    N=normals(P,Q); ix={n:i for i,n in enumerate(names)}; w=lambda *n:sum(W[:,ix[k]] for k in n)
    x,y,z=P.T; X=np.abs(x); H=[]; ID=[]
    def add(name,h): H.append(h); ID.append(name)
    trunk=w('pelvis','spine_01','spine_02','spine_03','neck_01')+w('clavicle_l','clavicle_r')
    notarm=1-smoothstep(.55,.95,w('upperarm_l','upperarm_r','uptwist_l','uptwist_r'))
    fr=smoothstep(-.1,.35,N[:,2]); bk=smoothstep(-.1,.35,-N[:,2])
    nothead=1-smoothstep(.4,.9,w('Head'))
    F=Chart(np.stack([X,y],1),fr*nothead*(y>.85)); K=Chart(np.stack([X,y],1),bk*nothead*(y>.85))
    th=np.degrees(np.arctan2(X,z-.03)); RT=.0024                          # m por grado, en el costado
    S=Chart(np.stack([th*RT,y],1),smoothstep(.3,.7,trunk)*(y>.9)*notarm); sd=lambda p:[(a*RT,b) for a,b in p]
    ft=lambda a,st=.0075,am=.00022:(a,st,am) if detail else None
    # ── Pecho ──
    add('pecho',F.shape([(.011,1.462),(.05,1.474),(.10,1.476),(.15,1.462),(.19,1.436),(.205,1.41),(.17,1.402),(.12,1.413),(.06,1.422),(.012,1.424)],.0060,.017,fib=ft(-14)))
    add('pecho',F.shape([(.010,1.431),(.06,1.429),(.12,1.419),(.17,1.407),(.206,1.402),(.20,1.372),(.183,1.342),(.155,1.316),(.12,1.302),(.075,1.299),(.035,1.307),(.012,1.328),(.009,1.38)],.0092,.03,fib=ft(12)))
    # ── Abdomen ──
    for i,(y0,y1,x1) in enumerate([(1.232,1.29,.058),(1.172,1.227,.064),(1.114,1.167,.064)]):
        tilt=.008 if i==0 else .003
        add('recto',F.shape([(.0065,y0+.002),(.035,y0-.001),(x1-.004,y0+.004),(x1,(y0+y1)/2),(x1-.006,y1-.004-tilt),(.03,y1),(.0065,y1-.002)],.0078,.013))
    add('recto',F.shape([(.0055,.95),(.02,.945),(.04,.99),(.057,1.05),(.063,1.095),(.055,1.106),(.03,1.108),(.0065,1.105)],.0056,.02))
    # ── Costado: serrato y oblicuos ──
    for i,(yy,a0) in enumerate([(1.302,52),(1.266,47),(1.230,43)]):
        add('serrato',S.shape(sd([(a0+1,yy-.013),(a0+7,yy+.006),(a0+16,yy+.018),(a0+30,yy+.036),(a0+38,yy+.03),(a0+27,yy+.004),(a0+13,yy-.016)]),.0062,.014,fade=(.02,.01)))
    add('oblicuo',S.shape(sd([(37,1.182),(52,1.184),(70,1.196),(88,1.205),(103,1.17),(110,1.11),(108,1.05),(92,1.028),(70,1.012),(52,.985),(40,.965),(34,1.0),(33,1.06),(33,1.12)]),.0062,.022,fib=ft(-52,.014,.0002),fade=(0.04, 0.03)))
    # ── Espalda ──
    add('trapecio',K.shape([(.004,1.60),(.035,1.585),(.052,1.545),(.09,1.512),(.135,1.494),(.172,1.478),(.15,1.462),(.10,1.449),(.064,1.418),(.04,1.35),(.018,1.265),(.005,1.235),(.004,1.40)],.0064,.02,fib=ft(35),fade=(0.04, 0.06)))
    add('infraespinoso',K.shape([(.082,1.43),(.115,1.443),(.158,1.446),(.192,1.422),(.176,1.392),(.14,1.372),(.098,1.352),(.078,1.362),(.074,1.398)],0.0052,.022,fib=ft(18)))
    add('redondo',K.shape([(.10,1.342),(.135,1.361),(.178,1.382),(.196,1.372),(.182,1.348),(.15,1.33),(.118,1.322)],.005,.014))
    add('dorsal',S.shape(sd([(97,1.385),(92,1.33),(96,1.27),(108,1.21),(126,1.15),(148,1.098),(161,1.07),(166,1.11),(167,1.20),(166,1.26),(158,1.31),(143,1.322),(126,1.33),(110,1.356)]),.0078,.026,fib=ft(58),fade=(0.05, 0.03)))
    add('romboides',K.shape([(.026,1.292),(.05,1.352),(.068,1.386),(.071,1.35),(.07,1.312),(.05,1.285)],.004,.012,fade=(0.03, 0.02)))
    add('lumbar',K.shape([(.008,1.225),(.018,1.255),(.034,1.262),(.05,1.225),(.056,1.15),(.05,1.08),(.036,1.035),(.014,1.01),(.008,1.06)],.0074,.018,fade=(0.05, 0.05)))
    # ── Brazos y piernas, los dos lados con el mismo mapa ──
    for s,g in (('l',1),('r',-1)):
        side=x*g>0
        up=smoothstep(.12,.5,w('upperarm_'+s,'uptwist_'+s))+smoothstep(.25,.6,w('clavicle_'+s)); up=np.clip(up,0,1)*side
        a,t,L=limb(P,N,B['upperarm_'+s],B['lowerarm_'+s],np.array([g*1.,1.,0]),.05); a=a*g*-1 # 0 = fuera, + = delante
        if (z[(np.abs(a-90)<10)&(up>.9)].mean() if ((np.abs(a-90)<10)&(up>.9)).any() else 0)<B['upperarm_'+s][2]: a=-a
        RA=.00092
        A=Chart(np.stack([a*RA,t],1),up); A2=Chart(np.stack([(a%360)*RA,t],1),up); ap=lambda p:[(u*RA,v) for u,v in p]
        add('deltoides',A.shape(ap([(-26,-.035),(0,-.045),(30,-.035),(34,.02),(24,.075),(8,.128),(0,.138),(-8,.128),(-24,.075),(-32,.02)]),.0072,.022,fib=ft(90),fade=(0.03, 0.03)))
        add('deltoides',A.shape(ap([(37,-.032),(62,-.028),(88,-.012),(84,.035),(60,.085),(32,.125),(14,.137),(28,.075),(37,.02)]),.0068,.02,fib=ft(100),fade=(0.03, 0.03)))
        add('deltoides',A.shape(ap([(-35,-.03),(-62,-.025),(-92,-.008),(-86,.035),(-60,.085),(-32,.125),(-14,.137),(-28,.075),(-36,.02)]),.0068,.02,fib=ft(80),fade=(0.03, 0.03)))
        add('biceps',A.shape(ap([(74,.062),(92,.052),(118,.062),(134,.10),(136,.15),(120,.195),(98,.222),(84,.222),(68,.195),(58,.15),(60,.10)]),.0088,.028,fib=ft(90),fade=(0.03, 0.03)))
        add('braquial',A.shape(ap([(36,.135),(46,.128),(54,.16),(60,.20),(66,.232),(50,.238),(38,.205),(32,.165)]),.0056,.012,fade=(0.03, 0.03)))
        add('triceps',A.shape(ap([(-18,.142),(-34,.10),(-58,.066),(-80,.062),(-92,.10),(-88,.15),(-72,.182),(-48,.188),(-28,.17)]),.0082,.021,fib=ft(80),fade=(0.03, 0.03)))
        add('triceps',A2.shape(ap([(262,.052),(238,.052),(216,.075),(206,.12),(212,.17),(232,.196),(254,.19),(264,.15),(266,.10)]),.0084,.022,fib=ft(95),fade=(0.03, 0.03)))
        # antebrazo
        fo=smoothstep(.2,.6,w('lowerarm_'+s,'lotwist_'+s))*side+smoothstep(.75,1,w('upperarm_'+s,'uptwist_'+s))*side*0
        wr=B['hand_'+s]; el=B['lowerarm_'+s]; th1=B['thumb_01_'+s]-wr          # 0 = lado del pulgar
        a,t,L=limb(P,N,el,wr,th1,.04); 
        kn=B['middle_01_'+s]-wr; dorsal=np.cross(kn,B['index_01_'+s]-B['pinky_01_'+s])*g     # dorso de la mano
        if (dorsal@(P[(np.abs(a-90)<15)&(fo>.9)].mean(0)-(el+wr)/2))<0: a=-a                # + = dorso (extensores)
        RF=.00072; A=Chart(np.stack([a*RF,t],1),fo); A2=Chart(np.stack([(a%360)*RF,t],1),fo); fp=lambda p:[(u*RF,v) for u,v in p]
        add('braquiorradial',A.shape(fp([(-22,-.03),(8,-.045),(28,-.02),(26,.05),(16,.11),(6,.16),(-6,.16),(-16,.10),(-26,.04)]),.0062,.016,fade=(0.03, 0.05)))
        add('extensores',A.shape(fp([(34,-.012),(58,-.02),(74,.02),(70,.08),(56,.14),(40,.17),(30,.13),(30,.05)]),.006,.014,fib=ft(90,.006,.0003),fade=(0.03, 0.05)))
        add('extensores',A.shape(fp([(80,.0),(104,.0),(118,.04),(112,.10),(96,.15),(80,.15),(76,.08)]),.0056,.013,fib=ft(90,.006,.0003),fade=(0.03, 0.05)))
        add('flexores',A2.shape(fp([(326,.012),(300,.0),(282,.03),(284,.09),(300,.15),(318,.165),(328,.10),(330,.05)]),.0062,.014,fib=ft(90,.006,.0003),fade=(0.03, 0.05)))
        add('flexores',A2.shape(fp([(274,-.01),(236,-.02),(200,-.005),(160,.01),(140,.04),(150,.10),(190,.14),(236,.16),(268,.15),(276,.07)]),.0062,.018,fib=ft(90,.007,.0003),fade=(0.03, 0.05)))
        # muslo
        thg=smoothstep(.15,.55,w('thigh_'+s))*side*(y<.95); a,t,L=limb(P,N,B['thigh_'+s],B['calf_'+s],np.array([0,0,1.]),.08)
        if (x[(np.abs(a-90)<10)&(thg>.9)]*g).mean()<B['thigh_'+s][0]*g: a=-a                 # + = fuera
        RM=.00142; tk=np.clip(thg+smoothstep(.3,.8,w('calf_'+s))*side*(y>.5),0,1); A=Chart(np.stack([a*RM,t],1),tk); A2=Chart(np.stack([(a%360)*RM,t],1),tk); mp=lambda p:[(u*RM,v) for u,v in p]
        add('cuadriceps',A.shape(mp([(4,.035),(18,.06),(25,.14),(22,.22),(14,.30),(6,.345),(-4,.345),(-12,.30),(-19,.22),(-17,.12),(-8,.06)]),.0082,.026,fib=ft(90),fade=(0.07, 0.05)))
        add('cuadriceps',A.shape(mp([(30,.05),(52,.05),(78,.09),(86,.18),(80,.28),(62,.345),(38,.383),(24,.382),(20,.34),(26,.27),(30,.18)]),.0088,.03,fib=ft(80),fade=(0.07, 0.05)))
        add('cuadriceps',A.shape(mp([(-20,.255),(-32,.225),(-52,.24),(-70,.29),(-76,.345),(-66,.392),(-44,.408),(-26,.392),(-16,.345),(-15,.30)]),.0104,.026,fib=ft(115),fade=(0.07, 0.05)))
        add('aductores',A.shape(mp([(-26,.06),(-50,.03),(-90,.02),(-118,.05),(-112,.14),(-90,.21),(-66,.225),(-42,.205),(-26,.14)]),.005,.03,fade=(0.05, 0.05)))
        add('isquios',A2.shape(mp([(118,.13),(146,.10),(174,.12),(176,.22),(168,.31),(150,.375),(130,.415),(118,.40),(122,.32),(112,.22)]),.0082,.026,fib=ft(90),fade=(0.1, 0.08)))
        add('isquios',A2.shape(mp([(184,.12),(212,.10),(240,.14),(248,.24),(240,.33),(232,.405),(218,.405),(206,.34),(186,.29),(182,.20)]),.0082,.026,fib=ft(90),fade=(0.1, 0.08)))
        # pantorrilla
        a,t,L=limb(P,N,B['calf_'+s],B['foot_'+s],np.array([0,0,1.]),.05); ca=smoothstep(.25,.6,w('calf_'+s))*side
        if (x[(np.abs(a-90)<10)&(ca>.9)]*g).mean()<B['calf_'+s][0]*g: a=-a
        RC=.00098; ca2=np.clip(ca+smoothstep(.5,1,w('thigh_'+s))*side*(y<.62),0,1); A=Chart(np.stack([a*RC,t],1),ca2); A2=Chart(np.stack([(a%360)*RC,t],1),ca2); cp=lambda p:[(u*RC,v) for u,v in p]
        add('tibial',A.shape(cp([(10,.055),(26,.045),(42,.08),(46,.15),(38,.23),(22,.30),(10,.31),(6,.22),(4,.13)]),.0068,.016,fib=ft(88),fade=(0.04, 0.07)))
        add('peroneos',A.shape(cp([(54,.05),(76,.045),(90,.09),(92,.17),(84,.25),(74,.32),(62,.31),(54,.23),(50,.14)]),.0054,.015,fade=(0.03, 0.06)))
        add('gemelos',A2.shape(cp([(104,.045),(132,.01),(168,.012),(177,.05),(177,.13),(170,.185),(150,.212),(124,.198),(106,.15),(98,.09)]),.0094,.03,fib=ft(88),fade=(0.035, 0.03)))
        add('gemelos',A2.shape(cp([(184,.05),(192,.012),(226,.01),(256,.05),(266,.11),(258,.18),(234,.232),(206,.232),(188,.19),(183,.13)]),.0104,.032,fib=ft(92),fade=(0.035, 0.03)))
        add('soleo',A2.shape(cp([(98,.17),(112,.205),(140,.222),(160,.225),(162,.27),(140,.315),(118,.32),(102,.27)]),.0048,.015,fade=(0.03, 0.05)))
        add('soleo',A2.shape(cp([(204,.246),(236,.246),(262,.20),(268,.24),(256,.30),(230,.33),(208,.30)]),.0052,.015,fade=(0.03, 0.05)))
    H=np.array(H); act={}
    for n in dict.fromkeys(ID): act[n]=np.max([h for h,i in zip(H,ID) if i==n],0)
    h=H.max(0)
    # ── Hueso, tendones y surcos ──
    e=np.zeros(len(P)); m=lambda p,g:[(a*g,b,c) for a,b,c in p]
    for g in (1,-1):
        e+=stroke(P,m([(.016,1.482,.12),(.06,1.487,.11),(.11,1.497,.09),(.150,1.505,.055)],g),[.012,.011,.011,.016],.0042)      # clavícula
        e+=stroke(P,m([(.068,1.655,.02),(.055,1.60,.06),(.034,1.545,.08),(.013,1.497,.095)],g),[.014,.016,.014,.013],.0042)     # esternocleidomastoideo
        e+=stroke(P,m([(.135,1.03,.10),(.105,.99,.115),(.07,.95,.12),(.035,.915,.12)],g),[.012,.016,.016,.012],-.0062)            # surco inguinal
        e+=stroke(P,m([(.066,1.29,.13),(.067,1.2,.12),(.066,1.1,.11),(.05,1.02,.11)],g),[.006,.009,.009,.008],-.0032)             # línea semilunar
        s='l' if g>0 else 'r'; k=B['calf_'+s]; f=k+np.array([0,.012,.06]); dd=np.linalg.norm((P-f)*[1,.82,1],axis=1); e+=.0062*np.clip(1-(dd/.03)**2,0,1)**.8*(z>k[2]) # rótula
        an=B['foot_'+s]; e+=stroke(P,[k+[0,-.03,.06],k+[0,-.075,.055]],[.011,.012],.0045)                                        # tendón rotuliano
        e+=stroke(P,[an+[.0,.16,-.06],an+[0,.08,-.055],an+[0,.0,-.055]],[.014,.0085,.010],.0055)                                   # Aquiles
        ank=np.linalg.norm(P-(an+[g*.034,.004,-.002]),axis=1); e+=.0028*np.clip(1-(ank/.02)**2,0,1); ank=np.linalg.norm(P-(an+[-g*.034,.012,.006]),axis=1); e+=.0028*np.clip(1-(ank/.02)**2,0,1)
        el=B['lowerarm_'+s]; ol=el+np.array([0,0,-.045]); e+=.004*np.clip(1-(np.linalg.norm(P-ol,axis=1)/.022)**2,0,1)                   # olécranon
    e+=stroke(P,[(0,1.60,-.05),(0,1.45,-.09),(0,1.3,-.1),(0,1.15,-.08),(0,1.02,-.08)],[.008,.009,.011,.013,.012],-.0048)           # columna
    e+=stroke(P,[(0,1.475,.12),(0,1.38,.13),(0,1.30,.13)],[.007,.009,.011],-.0006)                                                # esternón
    e+=stroke(P,[(0,1.29,.13),(0,1.2,.13),(0,1.12,.13),(0,1.0,.12)],[.007,.006,.005,.005],-.0022)                                  # línea alba
    return h,e,act,N
def smooth(Q,n,h,it,lam=.5):
    import scipy.sparse as sp
    e=np.concatenate([Q[:,[0,1]],Q[:,[1,2]],Q[:,[2,3]],Q[:,[3,0]]]); A=sp.csr_matrix((np.ones(len(e)*2),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(n,n)); A.data[:]=1; D=1/np.asarray(A.sum(1)).ravel()
    for _ in range(it): h=(1-lam)*h+lam*((A@h).T*D).T
    return h
def build(levels):
    d=pickle.load(open(WORK+'s1.pkl','rb')); P,W,Q=d['P'][:13380].copy(),d['W'][:13380],d['Q']
    # cabeza un 5 % mayor alrededor del cuello
    c=d['B']['Head']; wh=W[:,d['names'].index('Head')][:,None]; P=P+(P-c)*.05*wh
    for _ in range(levels): M,Q=catmull(Q,len(P)); P,W=M@P,M@W
    return d,P,Q,W
