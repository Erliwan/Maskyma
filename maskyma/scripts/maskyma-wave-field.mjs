import {smoothstep} from './maskyma-spectral-noise.mjs';
const centers=new WeakMap();
// The center of the visible alpha bounds, excluding transparent image padding.
function portraitCenter(mask){
 if(centers.has(mask))return centers.get(mask);
 let left=mask.width,top=mask.height,right=-1,bottom=-1;
 for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++)if(mask.alpha[y*mask.width+x]>=16){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 const center=right<0?null:{x:(left+right+1)/2,y:(top+bottom+1)/2};centers.set(mask,center);return center;
}
export function buildMagicWaves(mask,m,p){
 const point=portraitCenter(mask),data=new Float32Array(32);let count=0;
 if(!point)return {data,count};
 const slots=Math.min(8,2+Math.ceil(Math.sqrt(p.density)));
 const x=m.a*point.x+m.c*point.y+m.e,y=m.b*point.x+m.d*point.y+m.f;
 for(let i=0;i<slots;i++){
  const t=p.time/3.2+i/slots,phase=t-Math.floor(t);
  const radius=p.height*phase*1.5,alpha=smoothstep(0,.12,phase)*(1-smoothstep(.55,1,phase));
  data.set([x,y,radius,alpha],count++*4);
 }
 return {data,count};
}
export function magicWaveField(x,y,p,pixelSize,distance=1e6){
 const vibration=(Math.sin(x*.06+p.time*14)+Math.sin(y*.07-p.time*11))*(.7+p.wind*.25);
 const d=distance-(2.5+vibration),auraWidth=2.5+p.height*.012;
 const aura=Math.exp(-d*d/(auraWidth*auraWidth))*(.55+.12*Math.sin(p.time*9));
 const auraStrength=(p.aura??.65)/.65;
 let core=aura*auraStrength,energy=(aura+Math.exp(-d*d/(auraWidth*auraWidth*6))*.22)*auraStrength;
 const width=.9+.35*pixelSize;
 const radiusFromCenter=p.waves.count?Math.hypot(x-p.waves.data[0],y-p.waves.data[1]):0;
 for(let i=0;i<p.waves.count;i++){
  const at=i*4,radius=p.waves.data[at+2],fade=p.waves.data[at+3];
  const band=radiusFromCenter-radius,echo=radiusFromCenter-radius*.90;
  const haloWidth=width*(2+5*p.glow);
  if(Math.min(Math.abs(band),Math.abs(echo))>haloWidth*3)continue;
  const main=Math.exp(-band*band/(width*width)),inner=Math.exp(-echo*echo/(width*width))*.28;
  const halo=Math.exp(-band*band/(haloWidth*haloWidth))*.25*p.glow;
  core+=(main+inner)*fade;energy+=(main+inner+halo)*fade;
 }
 return [Math.min(1,energy),Math.min(1,core)];
}
export const waveGLSL=`
uniform float uAura;
uniform int uWaveCount;
uniform vec4 uWaves[8];
vec4 magicWave(vec2 screen,float occlusion){
 float distance=maskAt((uInverse*vec3(screen,1)).xy).y*uScale;
 float vibration=(sin(screen.x*.06+uTime*14.0)+sin(screen.y*.07-uTime*11.0))*(.7+uWind*.25);
 float d=distance-(2.5+vibration),auraWidth=2.5+uHeight*.012;
 float aura=exp(-d*d/(auraWidth*auraWidth))*(.55+.12*sin(uTime*9.0));
 float core=aura*uAura/.65,energy=(aura+exp(-d*d/(auraWidth*auraWidth*6.0))*.22)*uAura/.65;
 float width=.9+.35*max(uOutput.x/uRaster.x,uOutput.y/uRaster.y);
 float radiusFromCenter=uWaveCount>0?length(screen-uWaves[0].xy):0.0;
 for(int j=0;j<8;j++){
  if(j>=uWaveCount)break;
  float radius=uWaves[j].z,fade=uWaves[j].w,band=radiusFromCenter-radius,echo=radiusFromCenter-radius*.90;
  float haloWidth=width*(2.0+5.0*uGlow);
  if(min(abs(band),abs(echo))>haloWidth*3.0)continue;
  float main=exp(-band*band/(width*width)),inner=exp(-echo*echo/(width*width))*.28;
  float halo=exp(-band*band/(haloWidth*haloWidth))*.25*uGlow;
  core+=(main+inner)*fade;energy+=(main+inner+halo)*fade;
 }
 core=min(1.0,core);energy=min(1.0,energy);
 float alpha=min(.95,energy*uOpacity)*(1.0-occlusion);
 vec3 rgb=mix(uColor,vec3(1.0,.97,.85),core*.6);
 return vec4(rgb*alpha,alpha);
}
`;
