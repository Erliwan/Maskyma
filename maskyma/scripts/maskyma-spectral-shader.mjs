import {genieGLSL} from './maskyma-genie-field.mjs';
import {frostAuraGLSL} from './maskyma-frost-field.mjs';
import {fragmentGLSL} from './maskyma-fragment-field.mjs';
import {waveGLSL} from './maskyma-wave-field.mjs';
import {shadowGLSL} from './maskyma-shadow-field.mjs';
import {electricGLSL} from './maskyma-electric-field.mjs';
export const vertexSource=`#version 300 es
precision highp float;
uniform highp sampler2D uFragments;
uniform float uEffect,uGlow;
uniform vec2 uOutput;
flat out int vParticleIndex;
void main(){
 vParticleIndex=gl_InstanceID;
 if(uEffect>3.5&&(uEffect<5.5||(uEffect>6.5&&uEffect<7.5)||uEffect>8.5)){
  vec4 f=texelFetch(uFragments,ivec2(gl_InstanceID,0),0);
  vec2 corners[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(-1,1),vec2(1,-1),vec2(1,1));
  float reach=f.z*(1.0+2.0*uGlow)*3.0;
  vec2 screen=f.xy+corners[gl_VertexID]*reach;
  gl_Position=vec4(screen/uOutput*vec2(2,-2)+vec2(-1,1),0,1);return;
 }

 vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
 gl_Position=vec4(p*2.0-1.0,0.0,1.0);
}`;
export const fragmentSource=`#version 300 es
precision highp float;
uniform highp sampler2D uMask,uNoise;
uniform vec2 uMaskSize,uOutput,uRaster;
uniform mat3 uInverse,uOcclusionInverse;
uniform bool uFront;
uniform float uTime,uHeight,uDensity,uOpacity,uGlow,uScale,uWind,uEffect;
uniform vec3 uColor;
out vec4 result;
flat in int vParticleIndex;
// Shared deterministic noise texture: no expensive per-fragment trigonometric hashes.
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return texture(uNoise,(i+f+.5)/64.0).r;}
float fbm(vec2 p){return .57*noise(p)+.28*noise(p*2.03+17.1)+.15*noise(p*4.07+8.7);}
vec2 maskAt(vec2 p){
 bool outside=any(lessThan(p,vec2(0)))||any(greaterThanEqual(p,uMaskSize));
 vec2 bounded=clamp(p,vec2(.5),uMaskSize-.5);
 float extra=length(p-bounded);
 vec2 at=bounded-.5,weight=fract(at);
 ivec2 lo=ivec2(floor(at)),last=ivec2(uMaskSize)-1;
 vec2 a=texelFetch(uMask,clamp(lo,ivec2(0),last),0).rg;
 vec2 b=texelFetch(uMask,clamp(lo+ivec2(1,0),ivec2(0),last),0).rg;
 vec2 c=texelFetch(uMask,clamp(lo+ivec2(0,1),ivec2(0),last),0).rg;
 vec2 d=texelFetch(uMask,clamp(lo+ivec2(1,1),ivec2(0),last),0).rg;
 vec2 value=mix(mix(a,b,weight.x),mix(c,d,weight.x),weight.y);
 // The padded edge is transparent; extend distance continuously instead of a hard cutoff.
 return vec2(outside?0.0:value.x,value.y+extra);
}
${electricGLSL}
${shadowGLSL}
${waveGLSL}
${fragmentGLSL}
${genieGLSL}
${frostAuraGLSL}
void main(){
 vec2 screen=vec2(gl_FragCoord.x,uRaster.y-gl_FragCoord.y)*uOutput/uRaster;
 vec2 p=(uInverse*vec3(screen,1)).xy;
 float occlusion=uFront?0.0:maskAt((uOcclusionInverse*vec3(screen,1)).xy).x;
 if(uEffect<-.5){
  if(occlusion>.995){result=vec4(0);return;}
  vec2 m=vec2(screen.x,screen.y+uTime*34.0)/max(12.0,uHeight*.65);
  float turbulence=fbm(m*vec2(2.7,1.5)),curl=fbm(m+vec2(7,-uTime*.3)),fuel=0.0;
  for(int i=0;i<12;i++){
   float age=float(i)/11.0;
   float drift=(sin(m.y*2.0+curl*6.0+age*7.0)*.14+(turbulence-.5)*.42)*uHeight*age*(.35+uWind*.65);
   float dist=maskAt((uInverse*vec3(screen+vec2(drift,age*uHeight),1)).xy).y*uScale;
   float width=2.0+uHeight*(.065*(1.0-age*.6)+.025);
   float detail=noise(m*vec2(3.0+uDensity*.25,1.3)+vec2(age*1.7+curl,age*3.0));
   fuel+=exp(-dist*dist/(width*width))*smoothstep(.18+age*.48,.75,detail+turbulence*.24)*pow(1.0-age,.8)*.6;
  }
  float streak=fbm(m*vec2(4.6,1.45)+vec2(curl*1.8,turbulence));
  fuel*=.22+1.12*smoothstep(.25,.68,streak);
  float heat=smoothstep(.04,1.55,fuel),body=smoothstep(.06,.68,fuel),core=heat*heat*smoothstep(.22,.76,streak);
  float a=min(.98,body*(.78+.55*heat)*uOpacity)*(1.0-occlusion)*(.8+.2*uGlow);
  vec3 rgb=mix(uColor*(.85+.35*heat),vec3(1,.95,.65),core*.8);
  result=vec4(rgb*a,a);return;
 }
 if(uEffect>7.5&&uEffect<8.5){result=genieMagic(screen,occlusion);return;}
 if(uEffect>5.5&&uEffect<6.5){result=coldAura(screen,occlusion);return;}
 if(uEffect>3.5){result=disintegration(screen,occlusion);return;}
 if(uEffect>2.5){result=magicWave(screen,occlusion);return;}
 if(uEffect>1.5){result=livingShadow(screen,vec2(occlusion,0));return;}
 if(uEffect>.5){result=electricAura(screen,vec2(occlusion,maskAt(p).y));return;}
 vec2 motion=vec2(screen.x,screen.y+uTime*34.0)/max(12.0,uHeight*.65);
 float large=fbm(motion*vec2(1.8,1.0));
 float curl=fbm(motion*1.17+vec2(4.2,-uTime*.12));
 float density=0.0;
 // Trace possible sources DOWN in screen coordinates: fire travels UP regardless of portrait rotation.
 for(int i=0;i<12;i++){
  float age=float(i)/11.0;
  float lateral=((large-.5)*uHeight*.42*age+sin(age*5.0+curl*5.0+uTime*.3)*uHeight*.11*age)*uWind;
  vec2 sourceScreen=screen+vec2(lateral,age*uHeight);
  vec2 q=(uInverse*vec3(sourceScreen,1)).xy;
  float dist=abs(maskAt(q).y)*uScale;
  float width=1.3+uHeight/11.0*.46+age*uHeight*.018;
  float band=exp(-dist*dist/(width*width));
  float detail=noise(motion*vec2(2.5+uDensity*.3,.85)+vec2(curl*1.7+age*2.3,age*1.4));
  float tongues=smoothstep(.36+age*.27,.74,detail+large*.12);
  density+=band*tongues*pow(1.0-age,1.1)*.48;
 }
 float sourceAlpha=occlusion;
 float pockets=smoothstep(.18,.59,fbm(motion*vec2(3.4,1.6)+vec2(curl*1.4,large)));
 density*=1.6*pockets;
 // Erode weak density instead of retaining a continuous Gaussian fog around the card.
 float body=smoothstep(.045,.40,density);
 float heat=smoothstep(.10,1.05,density);
 float flicker=.55+.45*fbm(motion*vec2(5.5,2.6)+vec2(large*2.0,curl*2.0));
 float alpha=min(.78,body*min(1.0,.56+.72*heat)*uOpacity*(1.0-sourceAlpha*.96));
 vec3 teal=mix(uColor,vec3(.10,.90,.67),.18);
 vec3 rgb=mix(uColor*.36,teal,smoothstep(0.0,.65,heat));
 rgb=mix(rgb,vec3(.69,.95,.92),heat*heat*uGlow*.88);
 alpha*=(.88+.12*uGlow)*flicker;
 result=vec4(rgb*alpha,alpha);
}`;
