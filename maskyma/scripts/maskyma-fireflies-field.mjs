import {portraitBoundary} from './maskyma-spectral-mask.mjs';
import {smoothstep} from './maskyma-spectral-noise.mjs';
import {prepareFragmentBins} from './maskyma-fragment-field.mjs';
const random=n=>{let x=(n|0)+0x6d2b79f5;x=Math.imul(x^(x>>>15),x|1);x^=x+Math.imul(x^(x>>>7),x|61);return ((x^(x>>>14))>>>0)/4294967296;};
export function buildFireflies(mask,m,p,withBins=true){
 const points=portraitBoundary(mask),data=new Float32Array(1024),styles=new Float32Array(512);
 const count=points.length?Math.min(192,Math.round(10+Math.sqrt(p.density)*12)):0;
 for(let i=0;i<count;i++){
  const seed=i*7919+(p.fragmentSeed??0)*4099,period=8+random(seed+3)*6;
  const cycle=p.time/period+random(seed+5),epoch=Math.floor(cycle),age=cycle-epoch,event=seed+epoch*104729;
  const point=points[Math.floor(random(event+7)*points.length)];
  let nx=m.inverse[0]*point.nx+m.inverse[1]*point.ny,ny=m.inverse[3]*point.nx+m.inverse[4]*point.ny;
  const norm=Math.hypot(nx,ny)||1;nx/=norm;ny/=norm;
  // The derivative stays positive but slows nearly to a stop, then accelerates.
  const phase=age*Math.PI*4,travelPhase=phase-.86*Math.sin(phase),offset=random(event+11)*Math.PI*2;
  const reach=p.height*(.08+random(event+13)*.32);
  const distance=3+reach*(.65+.35*Math.sin(travelPhase+offset));
  const tangent=reach*(.65+p.wind*.08)*Math.cos(travelPhase*.73+offset)+Math.sin(p.time*.6+offset)*p.wind*2;
  const x=m.a*point.x+m.c*point.y+m.e+nx*distance-ny*tangent;
  const y=m.b*point.x+m.d*point.y+m.f+ny*distance+nx*tangent;
  const pulse=.3+.7*Math.pow(.5+.5*Math.sin(p.time*(1.2+random(seed+17)*1.7)+offset),2);
  const alpha=pulse*smoothstep(0,.1,age)*(1-smoothstep(.85,1,age));
  const size=(1.4+random(event+19)*1.6)*(p.fireflySize??1);
  data.set([x,y,size,alpha],i*4);styles.set([Math.atan2(ny,nx)+travelPhase,.75+random(event+23)*.25],i*2);
 }
 const result={data,styles,count};if(withBins)prepareFragmentBins(result,p.glow);return result;
}
