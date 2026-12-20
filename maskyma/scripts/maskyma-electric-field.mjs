import {spectralNoise,noise,smoothstep} from './maskyma-spectral-noise.mjs';
// Piecewise-linear noise gives the arcs angular bends instead of flame-like curls.
function jagged(x,y){
 const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
 const a=spectralNoise[(iy&63)*64+(ix&63)],b=spectralNoise[(iy&63)*64+((ix+1)&63)];
 const c=spectralNoise[((iy+1)&63)*64+(ix&63)],d=spectralNoise[((iy+1)&63)*64+((ix+1)&63)];
 return ((a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy)/255;
}
export function electricField(x,y,distance,p,pixelSize){
 const reach=Math.max(6,p.height*.55);
 if(distance>Math.max(reach*1.3+8,p.height*2.2+16))return [0,0];
 const unit=Math.max(14,reach*.7),width=Math.max(.7,Math.min(1.5,p.height*.005))+.35*pixelSize;
 let energy=0,core=0;
 for(let i=0;distance>=-.5&&i<2;i++){
  const t=p.time*(2+i*.13)+i*.37,epoch=Math.floor(t),phase=t-epoch;
  const qx=(x+p.wind*phase*reach*.08)/unit,qy=y/unit;
  const bend=jagged(qx*3.1+epoch*7.3+i*13,qy*3.1+i*5.7);
  const fine=jagged(qx*8.3+i*17,qy*8.3+epoch*3.7);
  const offset=reach*(.035+i*.19+.20*bend+.07*fine);
  const band=Math.abs(distance-offset),threshold=.61-Math.min(.42,p.density*.015);
  const gate=smoothstep(threshold,threshold+.12,noise(qx*.65+epoch*5.1+i*9,qy*.65+i*3.7));
  const pulse=Math.sin(Math.PI*phase)*gate;
  const line=Math.exp(-band*band/(width*width));
  const haloWidth=width*(2+6*p.glow),halo=Math.exp(-band*band/(haloWidth*haloWidth));
  core+=line*pulse*.65;energy+=(line+halo*p.glow*.3)*pulse*.65;
 }
 const arcs=p.arcs;
 for(let i=0;i<(arcs?.count||0);i++){
  const a=i*4,b=i*2,ax=arcs.segments[a],ay=arcs.segments[a+1],bx=arcs.segments[a+2],by=arcs.segments[a+3];
  const width=arcs.styles[b+1]+.35*pixelSize,haloWidth=width*(2+6*p.glow),margin=haloWidth*3;
  if(x<Math.min(ax,bx)-margin||x>Math.max(ax,bx)+margin||y<Math.min(ay,by)-margin||y>Math.max(ay,by)+margin)continue;
  const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/Math.max(.001,dx*dx+dy*dy)));
  const d2=(x-ax-t*dx)**2+(y-ay-t*dy)**2,pulse=arcs.styles[b];
  const line=Math.exp(-d2/(width*width)),halo=Math.exp(-d2/(haloWidth*haloWidth));
  core+=line*pulse;energy+=(line+halo*p.glow*.66)*pulse;
 }
 return [Math.min(1,energy),Math.min(1,core)];
}
// Uses the shared alpha/distance sampler and the same parameters as the Canvas fallback.
export const electricGLSL=`
uniform int uArcCount;
uniform vec4 uArcs[64];
uniform vec2 uArcStyles[64];
float jagged(vec2 p){return texture(uNoise,(p+.5)/64.0).r;}
vec4 electricAura(vec2 screen,vec2 mask){
 float distance=mask.y*uScale,reach=max(6.0,uHeight*.55);
 if(distance>max(reach*1.3+8.0,uHeight*2.2+16.0))return vec4(0);
 float unit=max(14.0,reach*.7),width=max(.7,min(1.5,uHeight*.005))+.35*max(uOutput.x/uRaster.x,uOutput.y/uRaster.y);
 float energy=0.0,core=0.0;
 for(int j=0;j<2;j++){
  if(distance<-.5)break;
  float i=float(j),t=uTime*(2.0+i*.13)+i*.37,epoch=floor(t),phase=fract(t);
  vec2 q=(screen+vec2(uWind*phase*reach*.08,0))/unit;
  float bend=jagged(q*3.1+vec2(epoch*7.3+i*13.0,i*5.7));
  float fine=jagged(q*8.3+vec2(i*17.0,epoch*3.7));
  float offset=reach*(.035+i*.19+.20*bend+.07*fine);
  float band=abs(distance-offset),threshold=.61-min(.42,uDensity*.015);
  float gate=smoothstep(threshold,threshold+.12,noise(q*.65+vec2(epoch*5.1+i*9.0,i*3.7)));
  float pulse=sin(3.14159265359*phase)*gate;
  float line=exp(-band*band/(width*width));
  float haloWidth=width*(2.0+6.0*uGlow),halo=exp(-band*band/(haloWidth*haloWidth));
  core+=line*pulse*.65;energy+=(line+halo*uGlow*.3)*pulse*.65;
 }
 for(int i=0;i<64;i++){
  if(i>=uArcCount)break;
  vec2 a=uArcs[i].xy,b=uArcs[i].zw;
  float width=uArcStyles[i].y+.35*max(uOutput.x/uRaster.x,uOutput.y/uRaster.y),haloWidth=width*(2.0+6.0*uGlow);
  vec2 lo=min(a,b)-haloWidth*3.0,hi=max(a,b)+haloWidth*3.0;
  if(any(lessThan(screen,lo))||any(greaterThan(screen,hi)))continue;
  vec2 delta=b-a;float t=clamp(dot(screen-a,delta)/max(.001,dot(delta,delta)),0.0,1.0);
  vec2 offset=screen-a-t*delta;float d2=dot(offset,offset),pulse=uArcStyles[i].x;
  float line=exp(-d2/(width*width)),halo=exp(-d2/(haloWidth*haloWidth));
  core+=line*pulse;energy+=(line+halo*uGlow*.66)*pulse;
 }
 core=min(1.0,core);energy=min(1.0,energy);
 float alpha=min(.95,energy*uOpacity)*(1.0-mask.x);
 vec3 rgb=mix(uColor,vec3(.92,.97,1),core*.85);
 return vec4(rgb*alpha,alpha);
}
`;
