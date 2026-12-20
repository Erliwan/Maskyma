import {portraitBoundary} from './maskyma-spectral-mask.mjs';
import {smoothstep} from './maskyma-spectral-noise.mjs';
export const MAX_ARC_SEGMENTS=64;
const random=n=>{let x=(n|0)+0x6d2b79f5;x=Math.imul(x^(x>>>15),x|1);x^=x+Math.imul(x^(x>>>7),x|61);return ((x^(x>>>14))>>>0)/4294967296;};
// Continuous random motion: independent seeds per node, smoothly joined in time.
// The event seed selects an arc; time keeps deforming it throughout that event.
function motion(seed,time){
 const tick=Math.floor(time),f=time-tick,blend=f*f*f*(f*(f*6-15)+10);
 const a=random(seed+tick*8191),b=random(seed+(tick+1)*8191);
 return (a+(b-a)*blend)*2-1;
}
export function buildElectricArcs(mask,m,p){
 const points=portraitBoundary(mask),segments=new Float32Array(MAX_ARC_SEGMENTS*4),styles=new Float32Array(MAX_ARC_SEGMENTS*2);
 let count=0;
 if(!points.length)return {segments,styles,count};
 const slots=Math.min(8,2+Math.ceil(Math.sqrt(p.density)*1.5));
 const add=(a,b,strength,width)=>{if(count>=MAX_ARC_SEGMENTS)return;segments.set([a.x,a.y,b.x,b.y],count*4);styles.set([strength,width],count*2);count++;};
 for(let slot=0;slot<slots;slot++){
  const period=.45+random(slot*37+13)*.8,t=p.time/period+random(slot*11)*5,epoch=Math.floor(t),phase=t-epoch;
  const seed=slot*7919+epoch*104729;
  const pulse=smoothstep(.01,.10,phase)*(1-smoothstep(.28+random(seed+3)*.3,.92,phase));
  if(pulse<.015)continue;
  const point=points[Math.floor(random(seed+5)*points.length)];
  let nx=m.inverse[0]*point.nx+m.inverse[1]*point.ny,ny=m.inverse[3]*point.nx+m.inverse[4]*point.ny;
  const norm=Math.hypot(nx,ny);nx/=norm;ny/=norm;
  const root={x:m.a*point.x+m.c*point.y+m.e+nx,y:m.b*point.x+m.d*point.y+m.f+ny};
  const angle=Math.atan2(ny,nx)+(random(seed+7)-.5)*2.5+Math.sin(p.time*.8+slot)*p.wind*.08;
  const dx=Math.cos(angle),dy=Math.sin(angle);
  const length=p.height*(.45+random(seed+9)*1.05)*(1+.045*motion(seed+21,p.time*8));
  const width=.95+random(seed+10)*.85,path=[root];
  for(let k=1;k<=6;k++){
   const u=k/6,envelope=Math.sqrt(u)*(.35+.65*Math.sin(Math.PI*u));
   const travel=Math.sin(u*13-p.time*55+random(seed+22)*Math.PI*2);
   const turbulence=.65*motion(seed+k*43,p.time*22-u*3)+.30*motion(seed+k*97,p.time*37)+.35*travel;
   const jitter=length*.22*envelope*turbulence*(.85+p.wind*.15);
   const along=length*(u+.035*u*motion(seed+k*71,p.time*14));
   const point={x:root.x+dx*along-dy*jitter,y:root.y+dy*along+dx*jitter};
   add(path[k-1],point,pulse*(1.55-u*.55),width*(1.25-u*.65));path.push(point);
  }
  const fork=path[2+Math.floor(random(seed+14)*3)],branchAngle=angle+(random(seed+15)>.5?1:-1)*(.6+random(seed+16))+.38*motion(seed+111,p.time*19);
  const branchLength=length*(.22+random(seed+17)*.3)*(1+.10*motion(seed+112,p.time*13)),bx=Math.cos(branchAngle),by=Math.sin(branchAngle);
  const sway=branchLength*(.17+.22*motion(seed+113,p.time*29));
  const mid={x:fork.x+bx*branchLength*.5-by*sway,y:fork.y+by*branchLength*.5+bx*sway};
  const tip={x:fork.x+bx*branchLength,y:fork.y+by*branchLength};
  add(fork,mid,pulse*.94,width*.75);add(mid,tip,pulse*.56,width*.42);
 }
 return {segments,styles,count};
}
