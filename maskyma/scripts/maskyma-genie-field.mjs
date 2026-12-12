import {fbm,smoothstep} from './maskyma-spectral-noise.mjs';
import {portraitBoundary} from './maskyma-spectral-mask.mjs';
import {prepareFragmentBins} from './maskyma-fragment-field.mjs';
const random=n=>{const v=Math.sin(n*127.1+78.233)*43758.5453;return v-Math.floor(v);};
export function genieField(x,y,p,sample){
 const unit=Math.max(20,p.height*.65),mx=x/unit,my=(y+p.time*23)/unit;
 const cloud=fbm(mx*1.5,my*1.3);let smoke=0,ghost=0;
 for(let i=0;i<5;i++){
  const age=i/4,twist=Math.sin(y/unit*2-p.time*1.5+age*5)*p.height*(.035+p.curl*.12)*( .3+age)*(1+p.wind*.12);
  const d=sample(x+twist,y+age*p.height*.85);
  const width=(2+p.height*.055*p.smokeWidth)*(1+age*.5);
  smoke+=Math.exp(-d*d/(width*width))*(.3+.7*cloud)*(1-age*.8)*.95;
 }
 for(const side of [-1,1]){
  const shift=side*p.height*(.09+.025*Math.sin(p.time*.8))+Math.sin(y/unit*3+p.time*1.1+side)*p.height*.035*p.curl;
  const d=sample(x+shift,y+Math.sin(p.time*.6+side)*p.height*.035);
  ghost+=(sample(x+shift,y+Math.sin(p.time*.6+side)*p.height*.035,true)*.24+Math.exp(-d*d/12)*.6)*p.mirage;
 }
 return [Math.min(.85,(smoke*(.7+Math.min(p.density,100)*.012)+ghost)*p.opacity),cloud];
}
export function buildGenieSparks(mask,m,p,withBins=true){
 const points=portraitBoundary(mask),data=new Float32Array(1024),styles=new Float32Array(512),count=points.length?Math.min(80,Math.round(8+Math.sqrt(p.density)*6)):0;
 for(let i=0;i<count;i++){
  const seed=i*97+(p.fragmentSeed??0),t=p.time/(3+random(seed+3)*2)+random(seed+5),epoch=Math.floor(t),age=t-epoch;
  const point=points[Math.floor(random(seed+epoch*7919+7)*points.length)];
  const x=m.a*point.x+m.c*point.y+m.e+Math.sin(age*7+seed)*p.height*.12*p.curl*(1+p.wind*.1);
  const y=m.b*point.x+m.d*point.y+m.f-age*p.height;
  const alpha=smoothstep(.25,.5,age)*(1-smoothstep(.65,1,age))*(.65+.35*Math.sin(p.time*5+seed)**2);
  data.set([x,y,1+random(seed+11)*1.3,alpha],i*4);styles.set([0,1],i*2);
 }
 const result={data,styles,count};if(withBins)prepareFragmentBins(result,p.glow);return result;
}
export const genieGLSL=`
uniform float uSmokeWidth,uCurl,uMirage;
vec4 genieMagic(vec2 screen,float occlusion){
 float unit=max(20.0,uHeight*.65);vec2 motion=vec2(screen.x,screen.y+uTime*23.0)/unit;
 float cloud=fbm(motion*vec2(1.5,1.3)),smoke=0.0,ghost=0.0;
 for(int i=0;i<5;i++){
  float age=float(i)/4.0,twist=sin(screen.y/unit*2.0-uTime*1.5+age*5.0)*uHeight*(.035+uCurl*.12)*(.3+age)*(1.0+uWind*.12);
  float d=maskAt((uInverse*vec3(screen+vec2(twist,age*uHeight*.85),1)).xy).y*uScale;
  float width=(2.0+uHeight*.055*uSmokeWidth)*(1.0+age*.5);
  smoke+=exp(-d*d/(width*width))*(.3+.7*cloud)*(1.0-age*.8)*.95;
 }
 for(int i=0;i<2;i++){
  float side=float(i)*2.0-1.0;
  float shift=side*uHeight*(.09+.025*sin(uTime*.8))+sin(screen.y/unit*3.0+uTime*1.1+side)*uHeight*.035*uCurl;
  vec2 v=maskAt((uInverse*vec3(screen+vec2(shift,sin(uTime*.6+side)*uHeight*.035),1)).xy);
  float d=v.y*uScale;ghost+=(v.x*.24+exp(-d*d/12.0)*.6)*uMirage;
 }
 float alpha=min(.85,(smoke*(.7+min(uDensity,100.0)*.012)+ghost)*uOpacity)*(1.0-occlusion);
 return vec4(uColor*(.65+.35*cloud)*alpha,alpha);
}`;
