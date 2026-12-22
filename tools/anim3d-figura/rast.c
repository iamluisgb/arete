// gcc -O3 -march=native -shared -fPIC: triángulos en espacio UV con atributos interpolados
#include <math.h>
void rast(int nt,const float*uv,const float*at,int na,int W,float*out,unsigned char*cov){
 for(int t=0;t<nt;t++){const float*u=uv+t*6;const float*a=at+t*3*na;
  float x0=u[0]*W-.5f,y0=u[1]*W-.5f,x1=u[2]*W-.5f,y1=u[3]*W-.5f,x2=u[4]*W-.5f,y2=u[5]*W-.5f;
  float d=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0); if(fabsf(d)<1e-9f)continue;
  int xa=floorf(fminf(x0,fminf(x1,x2))),xb=ceilf(fmaxf(x0,fmaxf(x1,x2))),ya=floorf(fminf(y0,fminf(y1,y2))),yb=ceilf(fmaxf(y0,fmaxf(y1,y2)));
  if(xa<0)xa=0;if(ya<0)ya=0;if(xb>=W)xb=W-1;if(yb>=W)yb=W-1; float e=-.02f;
  for(int y=ya;y<=yb;y++)for(int x=xa;x<=xb;x++){float b=((x-x0)*(y2-y0)-(x2-x0)*(y-y0))/d,c=((x1-x0)*(y-y0)-(x-x0)*(y1-y0))/d,g=1-b-c;
   if(b<e||c<e||g<e)continue; long i=(long)y*W+x; cov[i]=1; for(int k=0;k<na;k++)out[i*na+k]=g*a[k]+b*a[na+k]+c*a[2*na+k];}}}
