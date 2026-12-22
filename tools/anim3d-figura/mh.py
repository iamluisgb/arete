"""Lee la malla base y los objetivos de MakeHuman (datos CC0). MAKEHUMAN apunta al repositorio clonado."""
import numpy as np, os
D=os.environ['MAKEHUMAN']+'/makehuman/data/'
def load():
    V=[];VT=[];F=[];FT=[];G=[];g=''
    for l in open(D+'3dobjs/base.obj'):
        p=l.split()
        if not p: continue
        if p[0]=='v': V.append([float(x) for x in p[1:4]])
        elif p[0]=='vt': VT.append([float(x) for x in p[1:3]])
        elif p[0]=='g': g=p[1]
        elif p[0]=='f':
            q=[x.split('/') for x in p[1:]]; F.append([int(x[0])-1 for x in q]); FT.append([int(x[1])-1 for x in q]); G.append(g)
    return np.array(V),np.array(VT),F,FT,np.array(G)
def target(V,name,w):
    f=D+'targets/'+name+'.target'
    d=np.loadtxt(f,comments='#',ndmin=2)
    V[d[:,0].astype(int)]+=w*d[:,1:4]
def joints(V,F,G):
    """Centros de las articulaciones: los cubos `joint-*` de la malla base."""
    return {g[6:]:V[sorted({v for i in np.where(G==g)[0] for v in F[i]})].mean(0) for g in sorted(set(G)) if g.startswith('joint-')}
