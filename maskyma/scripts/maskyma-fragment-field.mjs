import {portraitBoundary} from './maskyma-spectral-mask.mjs';
import {smoothstep} from './maskyma-spectral-noise.mjs';
const random=n=>{let x=(n|0)+0x6d2b79f5;x=Math.imul(x^(x>>>15),x|1);x^=x+Math.imul(x^(x>>>7),x|61);return ((x^(x>>>14))>>>0)/4294967296;};
export function buildFragments(mask,m,p,withBins=true){
 const points=portraitBoundary(mask),data=new Float32Array(256*4),styles=new Float32Array(256*2),roots=[];
 const intensity=p.fragmentIntensity??.65,depth=p.fragmentDepth??.25,sizeScale=p.fragmentSize??1;
 if(!points.length||intensity===0)return {data,styles,roots,count:0};
 const count=Math.min(256,Math.max(8,Math.round((24+232*Math.sqrt(Math.min(100,p.density)/100))*(.55+intensity*.45))));
 for(let i=0;i<count;i++){
  const particle=i+(p.fragmentSeed??0)*4099;
  const duration=2.8+random(particle+19)*2,t=p.time/duration+random(particle+31),epoch=Math.floor(t),age=t-epoch,chipSeed=particle*7919+epoch*104729;
  const point=points[Math.floor(random(chipSeed+7)*points.length)];
  let nx=m.inverse[0]*point.nx+m.inverse[1]*point.ny,ny=m.inverse[3]*point.nx+m.inverse[4]*point.ny;
  const norm=Math.hypot(nx,ny)||1;nx/=norm;ny/=norm;
  const bite=smoothstep(0,.07,age)*(1-smoothstep(.22,.55,age));
  const radius=(.65+random(chipSeed+17)*1.1)*(depth*5); // Fine overlapping bites instead of block-sized notches.
  roots.push({x:point.x-point.nx*radius*.35,y:point.y-point.ny*radius*.35,radius,strength:bite*intensity,seed:chipSeed});
  const travel=p.height*(.45+random(chipSeed+11)*.65)*Math.pow(age,1.35);
  const sway=(Math.sin(age*9+random(chipSeed+13)*6)+.35*Math.sin(age*21+random(chipSeed+41)*6))*travel*(.12+p.wind*.065);
  const x=m.a*point.x+m.c*point.y+m.e+nx*travel-ny*sway;
  const y=m.b*point.x+m.d*point.y+m.f+ny*travel+nx*sway-travel*age*.38;
  const size=sizeScale*((1.05+Math.pow(random(chipSeed+17),2)*3.95))*(.6+.4*Math.min(2,m.scale))*Math.pow(1-age,.68);
  const alpha=Math.min(1,.38+intensity*.78)*smoothstep(0,.08,age)*(1-smoothstep(.55,1,age));
  data.set([x,y,size,alpha],i*4);styles.set([random(chipSeed+23)*6.28+p.time*(random(chipSeed+29)-.5)*1.6,.55+random(chipSeed+37)*.6],i*2);
 }
 const result={data,styles,roots,count};
 if(withBins)prepareFragmentBins(result,p.glow??.4);
 return result;
}
export function prepareFragmentBins(fragments,glow){
 const {data,count}=fragments,bins=new Map(),cell=24;
 for(let i=0;i<count;i++){
  const size=data[i*4+2];if(size<=0)continue;
  const reach=size*(1+2*glow)*3+2,x=data[i*4],y=data[i*4+1];
  for(let by=Math.floor((y-reach)/cell);by<=Math.floor((y+reach)/cell);by++)for(let bx=Math.floor((x-reach)/cell);bx<=Math.floor((x+reach)/cell);bx++){
   const key=bx+','+by;if(!bins.has(key))bins.set(key,[]);bins.get(key).push(i);
  }
 }
 fragments.bins=bins;
}
export function fragmentField(x,y,p,pixelSize){
 let energy=0,core=0;
 for(const i of p.fragments.bins?.get(Math.floor(x/24)+','+Math.floor(y/24))||[]){
  const at=i*4,f=p.fragments.data,cx=f[at],cy=f[at+1],size=f[at+2],alpha=f[at+3],angle=p.fragments.styles[i*2],aspect=p.fragments.styles[i*2+1];
  if(size<=0)continue;
  const dx=x-cx,dy=y-cy,halo=size*(1+2*p.glow);
  if(Math.abs(dx)>halo*3||Math.abs(dy)>halo*3)continue;
  const c=Math.cos(angle),s=Math.sin(angle),u=dx*c+dy*s,v=(-dx*s+dy*c)/aspect;
  const rr=(u*u+v*v)/(size*size+pixelSize*pixelSize*.15);
  let body=Math.exp(-rr*1.8)*Math.min(1,size*size/(pixelSize*pixelSize*.25));
  if(p.effect==='fragment'){
   const shard=Math.abs(u)+Math.abs(v)*.84;
   body=(1-smoothstep(size*.72,size+pixelSize*.46,shard))*Math.min(1,size/pixelSize);
  }
  if(p.effect==='frost'){
   const ray=Math.min(Math.abs(v),Math.abs(v*.5-u*.8660254),Math.abs(v*.5+u*.8660254));
   body=aspect<0?Math.exp(-rr*1.8):(1-smoothstep(.32,.32+pixelSize*.7,ray))*(1-smoothstep(size*.7,size,Math.hypot(u,v)));
  }
  const glow=Math.exp(-(dx*dx+dy*dy)/(halo*halo))*(['firefly','genie'].includes(p.effect)?1.2:.62)*p.glow;
  core+=body*alpha;energy+=(body+glow)*alpha;
 }
 return [Math.min(1,energy),Math.min(1,core)];
}
export const fragmentGLSL=`
uniform int uFragmentCount;
uniform highp sampler2D uFragments;
vec4 disintegration(vec2 screen,float occlusion){
 float energy=0.0,core=0.0,pixel=max(uOutput.x/uRaster.x,uOutput.y/uRaster.y);
 {
  int i=vParticleIndex;
  vec4 f=texelFetch(uFragments,ivec2(i,0),0);if(f.z<=0.0)return vec4(0);
  vec2 style=texelFetch(uFragments,ivec2(i,1),0).xy,delta=screen-f.xy;
  float halo=f.z*(1.0+2.0*uGlow);
  if(abs(delta.x)>halo*3.0||abs(delta.y)>halo*3.0)return vec4(0);
  float c=cos(style.x),s=sin(style.x);
  vec2 q=vec2(delta.x*c+delta.y*s,(-delta.x*s+delta.y*c)/style.y);
  float rr=dot(q,q)/(f.z*f.z+pixel*pixel*.15);
  float body=exp(-rr*1.8)*min(1.0,f.z*f.z/(pixel*pixel*.25));
  if(uEffect<4.5){
   float shard=abs(q.x)+abs(q.y)*.84;
   body=(1.0-smoothstep(f.z*.72,f.z+pixel*.46,shard))*min(1.0,f.z/pixel);
  }
  if(uEffect>4.5&&uEffect<5.5){
   float ray=min(abs(q.y),min(abs(q.y*.5-q.x*.8660254),abs(q.y*.5+q.x*.8660254)));
   body=style.y<0.0?exp(-rr*1.8):(1.0-smoothstep(.32,.32+pixel*.7,ray))*(1.0-smoothstep(f.z*.7,f.z,length(q)));
  }
  float glow=exp(-dot(delta,delta)/(halo*halo))*(uEffect>6.5?1.2:.62)*uGlow;
  core+=body*f.w;energy+=(body+glow)*f.w;
 }
 core=min(1.0,core);energy=min(1.0,energy);
 float alpha=min(.95,energy*uOpacity)*(1.0-occlusion);
 return vec4(mix(uColor,vec3(1,.97,.85),core*(uEffect>4.5?.6:.52))*alpha,alpha);
}`;
