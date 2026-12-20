import {portraitBoundary} from './maskyma-spectral-mask.mjs';
import {smoothstep} from './maskyma-spectral-noise.mjs';
import {prepareFragmentBins} from './maskyma-fragment-field.mjs';
const random=n=>{let x=(n|0)+0x6d2b79f5;x=Math.imul(x^(x>>>15),x|1);x^=x+Math.imul(x^(x>>>7),x|61);return ((x^(x>>>14))>>>0)/4294967296;};
export function buildFrost(mask,m,p,withBins=true){
 const points=portraitBoundary(mask),data=new Float32Array(1024),styles=new Float32Array(512);let count=0;
 const add=(x,y,r,alpha,angle,aspect)=>{data.set([x,y,r,alpha],count*4);styles.set([angle,aspect],count*2);count++;};
 if(points.length){
 const slots=Math.min(192,Math.round(22+Math.sqrt(p.density)*14));
 for(let i=0;i<slots;i++){
  const seed=i*7919+(p.fragmentSeed??0)*4099,period=5+random(seed+3)*4;
  const cycle=p.time/period+random(seed+5),epoch=Math.floor(cycle),age=cycle-epoch,event=seed+epoch*104729;
  const point=points[Math.floor(random(event+7)*points.length)];
  let nx=m.inverse[0]*point.nx+m.inverse[1]*point.ny,ny=m.inverse[3]*point.nx+m.inverse[4]*point.ny;
  const norm=Math.hypot(nx,ny)||1;nx/=norm;ny/=norm;
  // Continuous distribution from the alpha edge; near-edge grains stay near the aura.
  const spread=Math.pow(random(event+11),2),drift=.08+.92*spread;
  const distance=1+p.height*spread*(.4+age*.15);
  const sway=Math.sin(age*5+random(event+13)*6)*p.height*(.04+p.wind*.025)*drift;
  const x=m.a*point.x+m.c*point.y+m.e+nx*distance-ny*sway;
  const y=m.b*point.x+m.d*point.y+m.f+ny*distance+nx*sway-age*p.height*.24*drift;
  const flake=i%3===0,size=flake?2.53+random(event+17)*2.4:.65+random(event+17)*1.1;
  const alpha=smoothstep(0,.15,age)*(1-smoothstep(.7,1,age))*(.82+.16*Math.sin(p.time*2+seed));
  add(x,y,size*(p.frostSize??1),alpha,random(event+19)*6+p.time*(random(event+23)-.5)*.6,flake?1:-1);
 }
 }
 const result={data,styles,count};if(withBins)prepareFragmentBins(result,p.glow);return result;
}

export function frostAura(x,y,d,p){
 const width=3+p.height*.035,spread=12+p.height*.16;
 const curl=Math.sin(x*.033+p.time*.7)+Math.sin(y*.041-p.time*.55)+.5*Math.sin((x+y)*.06+p.time);
 const edge=Math.exp(-Math.pow((d-2)/width,2))*(.35+.42*p.glow);
 const mist=Math.exp(-Math.pow((d-4-curl*(2+p.wind))/spread,2))*(.045+.035*(curl+2.5)/5);
 const facets=Math.abs(Math.sin(x*.19+y*.12+curl)*Math.sin(y*.16-x*.21+p.time*.28));
 return edge+mist*(1.25+3*smoothstep(.55,.95,facets));
}
export const frostAuraGLSL=`
vec4 coldAura(vec2 screen,float occlusion){
 float d=maskAt((uInverse*vec3(screen,1)).xy).y*uScale;
 float width=3.0+uHeight*.035,spread=12.0+uHeight*.16;
 float curl=sin(screen.x*.033+uTime*.7)+sin(screen.y*.041-uTime*.55)+.5*sin((screen.x+screen.y)*.06+uTime);
 float edge=exp(-pow((d-2.0)/width,2.0))*(.35+.42*uGlow);
 float mist=exp(-pow((d-4.0-curl*(2.0+uWind))/spread,2.0))*(.045+.035*(curl+2.5)/5.0);
 float facets=abs(sin(screen.x*.19+screen.y*.12+curl)*sin(screen.y*.16-screen.x*.21+uTime*.28));
 float alpha=min(.95,(edge+mist*(1.25+3.0*smoothstep(.55,.95,facets)))*uOpacity)*(1.0-occlusion);
 return vec4(uColor*alpha,alpha);
}`;
