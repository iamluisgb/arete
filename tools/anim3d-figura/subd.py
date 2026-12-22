import numpy as np, scipy.sparse as sp
def catmull(Q,n):
    """Matriz (n'×n) de una subdivisión de Catmull–Clark y las caras nuevas."""
    nf=len(Q); e=np.stack([Q,np.roll(Q,-1,1)],2).reshape(-1,2); es=np.sort(e,1); ue,inv,cnt=np.unique(es,axis=0,return_inverse=True,return_counts=True); inv=inv.ravel(); ne=len(ue)
    Fm=sp.csr_matrix((np.full(nf*4,.25),(np.repeat(np.arange(nf),4),Q.ravel())),(nf,n))
    Em=sp.csr_matrix((np.full(ne*2,.5),(np.repeat(np.arange(ne),2),ue.ravel())),(ne,n))
    fe=sp.csr_matrix((np.ones(nf*4),(inv,np.repeat(np.arange(nf),4))),(ne,nf)); bd=cnt==1
    Esm=sp.diags(np.where(bd,1,.5))@Em+sp.diags(np.where(bd,0,.25))@(fe@Fm)
    val=np.bincount(ue.ravel(),minlength=n).astype(float); vf=sp.csr_matrix((np.ones(nf*4),(Q.ravel(),np.repeat(np.arange(nf),4))),(n,nf)); nfv=np.asarray(vf.sum(1)).ravel()
    ve=sp.csr_matrix((np.ones(ne*2),(ue.ravel(),np.repeat(np.arange(ne),2))),(n,ne)); isb=np.zeros(n,bool); isb[ue[bd].ravel()]=1
    v=np.maximum(val,1); inn=sp.diags(np.where(isb,0,1.0))
    Vm=inn@(sp.diags(1/(v*np.maximum(nfv,1)))@(vf@Fm)+sp.diags(2/(v*v))@(ve@Em)+sp.diags((v-3)/v))
    veb=ve@sp.diags(bd.astype(float)); Vb=sp.diags(np.where(isb,1.0,0))@(sp.diags(np.full(n,.5))+.25*(veb@Em)); 
    M=sp.vstack([Vm+Vb,Esm,Fm]).tocsr()
    ei=inv.reshape(nf,4)+n; fi=np.arange(nf)+n+ne
    NQ=np.stack([np.stack([Q[:,i],ei[:,i],fi,ei[:,(i-1)%4]],1) for i in range(4)],1).reshape(-1,4)
    return M,NQ
def uvsub(UQ):
    """UV por esquina (nf,4,2): subdivisión lineal en el mismo orden de caras."""
    c=UQ.mean(1); m=(UQ+np.roll(UQ,-1,1))/2
    return np.stack([np.stack([UQ[:,i],m[:,i],c,m[:,(i-1)%4]],1) for i in range(4)],1).reshape(-1,4,2)
def normals(P,Q):
    n=np.cross(P[Q[:,2]]-P[Q[:,0]],P[Q[:,3]]-P[Q[:,1]]); N=np.zeros_like(P)
    for i in range(4): np.add.at(N,Q[:,i],n)
    return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-12)
