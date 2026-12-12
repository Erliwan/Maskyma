import {portraitBoundary} from './maskyma-spectral-mask.mjs';
const cache=new WeakMap(),TAU=Math.PI*2;
const random=n=>{const v=Math.sin(n*127.1+78.233)*43758.5453;return v-Math.floor(v);};
// Stratify around the outer alpha contour instead of independently drawing
// random pixels (which overweights detailed hair, holes and long edges).
export function mirrorAnchors(mask,count,seed=0){
 let contour=cache.get(mask);
 if(!contour){
  const boundary=portraitBoundary(mask);if(!boundary.length)return [];
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const p of boundary){minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);}
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2,rx=Math.max(1,(maxX-minX)/2),ry=Math.max(1,(maxY-minY)/2);
  const bins=new Array(64);
  for(const p of boundary){
   const x=(p.x-cx)/rx,y=(p.y-cy)/ry,angle=(Math.atan2(y,x)+TAU)%TAU,radius=Math.hypot(x,y);
   const bin=Math.floor(angle/TAU*bins.length)%bins.length;
   if(!bins[bin]||radius>bins[bin].radius)bins[bin]={...p,angle,radius,nx:p.x-cx,ny:p.y-cy};
  }
  contour=bins.filter(Boolean);cache.set(mask,contour);
 }
 const anchors=[],phase=random(seed+341)*TAU;
 for(let i=0;i<count;i++){
  const angle=(phase+(i+(random(seed+i*97+342)-.5)*.35)*TAU/count+TAU)%TAU;
  let best=contour[0],distance=Infinity;
  for(const p of contour){const d=Math.abs(Math.atan2(Math.sin(p.angle-angle),Math.cos(p.angle-angle)));if(d<distance){distance=d;best=p;}}
  anchors.push(best);
 }
 return anchors;
}
