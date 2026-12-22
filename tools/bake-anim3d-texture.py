#!/usr/bin/env python3
"""Hornea la superficie de la figura 3D: assets/anim3d/body_marble.jpg.

Una sola textura con lo que hace que parezca tallada y no de plástico:
  · mármol en 3D (vetas y nubes calculadas en la posición del cuerpo, no en el
    mapa de UV): la veta cruza las costuras sin cortarse;
  · oclusión ambiental de la malla (lanzada en C): axilas, ingles, cuello;
  · cavidades sacadas del mapa de normales: los surcos entre músculos se
    oscurecen con pátina ocre y las aristas quedan pulidas.

Uso: python3 tools/bake-anim3d-texture.py   (numpy, scipy, opencv y gcc)
"""
import ctypes, json, os, subprocess, tempfile
import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'anim3d')
N = 1024

AO_C = r'''
#include <math.h>
/* Fracción de cielo libre de cada vértice: rayos en su hemisferio hasta `far`. */
void ao(int nv,const float*P,const float*Nn,int nt,const int*T,int nr,const float*R,float far,float*out){
 #pragma omp parallel for schedule(dynamic,32)
 for(int v=0;v<nv;v++){const float*p=P+3*v,*n=Nn+3*v;float o[3]={p[0]+n[0]*.003f,p[1]+n[1]*.003f,p[2]+n[2]*.003f};
  int near[20000],k=0;for(int t=0;t<nt&&k<20000;t++){const float*a=P+3*T[3*t];float dx=a[0]-o[0],dy=a[1]-o[1],dz=a[2]-o[2],r=far+.08f;if(dx*dx+dy*dy+dz*dz<r*r)near[k++]=t;}
  float free=0,tot=0;for(int i=0;i<nr;i++){const float*d=R+3*i;float w=d[0]*n[0]+d[1]*n[1]+d[2]*n[2];if(w<=.05f)continue;tot+=w;float best=far;
   for(int j=0;j<k;j++){int t=near[j];const float*a=P+3*T[3*t],*b=P+3*T[3*t+1],*c=P+3*T[3*t+2];
    float e1x=b[0]-a[0],e1y=b[1]-a[1],e1z=b[2]-a[2],e2x=c[0]-a[0],e2y=c[1]-a[1],e2z=c[2]-a[2];
    float px=d[1]*e2z-d[2]*e2y,py=d[2]*e2x-d[0]*e2z,pz=d[0]*e2y-d[1]*e2x,det=e1x*px+e1y*py+e1z*pz;if(fabsf(det)<1e-12f)continue;
    float q=1/det,sx=o[0]-a[0],sy=o[1]-a[1],sz=o[2]-a[2],u=(sx*px+sy*py+sz*pz)*q;if(u<0||u>1)continue;
    float qx=sy*e1z-sz*e1y,qy=sz*e1x-sx*e1z,qz=sx*e1y-sy*e1x,vv=(d[0]*qx+d[1]*qy+d[2]*qz)*q;if(vv<0||u+vv>1)continue;
    float s=(e2x*qx+e2y*qy+e2z*qz)*q;if(s>1e-4f&&s<best)best=s;}
   free+=w*best/far;}
  out[v]=tot>0?free/tot:1;}}
'''


def mesh():
    g = json.load(open(f'{D}/hero.gltf')); b = open(f'{D}/hero.bin', 'rb').read()
    prim = next(m for m in g['meshes'] if 'Sphere' in m['name'] or 'Superhero' in m['name'])['primitives'][0]
    def acc(i):
        a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]
        t = {5126: 'f4', 5123: 'u2', 5125: 'u4'}[a['componentType']]; n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
        return np.frombuffer(b, t, a['count'] * n, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, n)
    at = prim['attributes']
    return acc(at['POSITION']), acc(at['NORMAL']), acc(at['TEXCOORD_0']), acc(prim['indices']).reshape(-1, 3).astype('i4')


def occlusion(P, Nn, T):
    d = tempfile.mkdtemp(); open(f'{d}/ao.c', 'w').write(AO_C)
    subprocess.check_call(['gcc', '-O3', '-march=native', '-ffast-math', '-fopenmp', '-shared', '-fPIC', f'{d}/ao.c', '-o', f'{d}/ao.so', '-lm'])
    k = np.arange(256) + 0.5; th = np.arccos(1 - 2 * k / 256); ph = np.pi * (1 + 5 ** 0.5) * k
    R = np.stack([np.cos(ph) * np.sin(th), np.sin(ph) * np.sin(th), np.cos(th)], 1).astype('f4')
    out = np.zeros(len(P), 'f4'); p = lambda a: a.ctypes.data_as(ctypes.c_void_p)
    P, Nn, T = (np.ascontiguousarray(x) for x in (P, Nn, T))
    ctypes.CDLL(f'{d}/ao.so').ao(len(P), p(P), p(Nn), len(T), p(T), len(R), p(R), ctypes.c_float(0.3), p(out))
    return out


def rasterize(U, T, A):
    """Atributos de vértice a píxeles del mapa de UV, con los bordes extendidos para que no asome la costura."""
    img = np.zeros((N, N, A.shape[1]), 'f4'); hit = np.zeros((N, N), bool); uv = U * N - 0.5
    for t in T:
        a, b, c = uv[t]; x0, y0 = np.floor(np.min(uv[t], 0)).astype(int); x1, y1 = np.ceil(np.max(uv[t], 0)).astype(int)
        xs, ys = np.meshgrid(np.arange(max(x0, 0), min(x1, N - 1) + 1), np.arange(max(y0, 0), min(y1, N - 1) + 1))
        det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(det) < 1e-9 or not xs.size: continue
        l0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / det
        l1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / det; l2 = 1 - l0 - l1
        m = (l0 > -0.02) & (l1 > -0.02) & (l2 > -0.02)
        img[ys[m], xs[m]] = l0[m][:, None] * A[t[0]] + l1[m][:, None] * A[t[1]] + l2[m][:, None] * A[t[2]]; hit[ys[m], xs[m]] = True
    iy, ix = distance_transform_edt(~hit, return_distances=False, return_indices=True)
    return img[iy, ix], hit


def noise3(p, seed):
    """Ruido de valor en 3D, suave, en [-1, 1]."""
    g = np.random.default_rng(seed).uniform(-1, 1, (32, 32, 32)).astype('f4')
    i = np.floor(p).astype(int); f = p - i; f = f * f * f * (f * (f * 6 - 15) + 10); r = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                r = r + w * g[(i[..., 0] + dx) % 32, (i[..., 1] + dy) % 32, (i[..., 2] + dz) % 32]
    return r


def fbm(p, seed, octaves=5):
    return sum(noise3(p * 2.03 ** o + 7.7 * o, seed + o) * 0.5 ** o for o in range(octaves)) / 1.6


def cavity():
    """Curvatura del mapa de normales: negativo en los surcos, positivo en las aristas."""
    n = cv2.cvtColor(cv2.imread(f'{D}/body_normal.jpg'), cv2.COLOR_BGR2RGB).astype('f4') / 127.5 - 1
    out = 0
    for sig, w in ((1.0, 0.8), (2.4, 1.0), (6, 0.7)):
        b = cv2.GaussianBlur(n, (0, 0), sig)
        div = cv2.Sobel(b[..., 0], cv2.CV_32F, 1, 0, ksize=3) - cv2.Sobel(b[..., 1], cv2.CV_32F, 0, 1, ksize=3)
        out = out + w * sig * div
    return np.clip(out / 2.4, -1, 1)


def main():
    P, Nn, U, T = mesh()
    ao = occlusion(P, Nn, T)
    px, _ = rasterize(U, T, np.concatenate([P, ao[:, None]], 1))
    p, occ, cav = px[..., :3], px[..., 3], cavity()
    # Mármol: nubes anchas y vetas finas, que son los ceros de un ruido deformado.
    warp = np.stack([fbm(p * 3 + 11 * k, 40 + 10 * k) for k in range(3)], -1)
    cloud = fbm(p * 2.2 + warp * 0.8, 1); grain = fbm(p * 60, 5, 3)
    vein = np.exp(-np.abs(fbm(p * np.array([3.2, 1.9, 3.2]) + warp * 1.5, 80)) * 26) * np.clip(0.5 + 1.4 * fbm(p * 2.5, 90, 3), 0, 1)
    fine = np.exp(-np.abs(fbm(p * 7 + warp * 2, 120)) * 34) * np.clip(0.2 + 1.4 * fbm(p * 3, 95, 3), 0, 1)
    col = np.array([224, 212, 194], 'f4') * (1 + 0.045 * cloud + 0.02 * grain)[..., None]
    v = np.clip(0.6 * vein + 0.3 * fine, 0, 1)[..., None]
    col = col * (1 - v) + np.array([150, 134, 116], 'f4') * v
    # Pátina en lo hundido; las aristas, un punto más claras.
    dirt = np.clip(0.34 * np.clip(-cav - 0.05, 0, 1) + 0.8 * np.clip(0.8 - occ, 0, 1), 0, 0.62)[..., None]
    col = col * (1 - dirt) + col * np.array([0.44, 0.36, 0.29], 'f4') * dirt
    col = np.clip(col * (1 + 0.09 * np.clip(cav, 0, 1))[..., None], 0, 255)
    cv2.imwrite(f'{D}/body_marble.jpg', cv2.cvtColor(col.astype('u1'), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 86])
    print('ao', ao.min(), np.median(ao), os.path.getsize(f'{D}/body_marble.jpg') // 1024, 'KB')


if __name__ == '__main__':
    main()
