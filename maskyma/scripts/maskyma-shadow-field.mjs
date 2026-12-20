import {fbm,smoothstep} from './maskyma-spectral-noise.mjs';
// Advect copies of the shared silhouette upward into a dark, breathing volume.
export function shadowField(x,y,p,sample,source=sample(x,y,true)){
 if(source>=.999)return [0,0];
 const unit=Math.max(24,p.height*.8),mx=x/unit,my=(y+p.time*14)/unit;
 const cloud=fbm(mx*1.4,my*1.4),curl=fbm(mx*.8+7,my*.9-p.time*.07);
 let volume=0;
 for(let i=0;i<7;i++){
  const age=i/6,drift=(curl-.5)*p.height*(.34+p.wind*.14)*age;
  const sx=x+drift+Math.sin(p.time*.7+age*5+cloud*6)*p.height*.13*age;
  const sy=y+age*p.height*(.65+.30*cloud);
  const alpha=sample(sx,sy,true),dist=Math.max(0,sample(sx,sy));
  const width=2+p.height*(.025+.09*p.glow)*(1+age*.7);
  const body=alpha+(1-alpha)*Math.exp(-dist*dist/(width*width))*.65;
  const detail=fbm(mx*(1.4+Math.min(p.density,100)*.025)+age*1.7,my*1.3+curl);
  const wisps=smoothstep(.38,.72,detail+cloud*.14);
  volume+=body*wisps*Math.pow(1-age*.85,1.3)*.37;
 }
 const strength=1.1+Math.min(1,p.density/20)*.65;
 // A second, faster flow breaks the smoke column into curling ribbons.
 const veil=fbm(mx*3.8+curl*2,my*1.5+cloud-p.time*.24);
 const opacity=Math.min(.92,(1-Math.exp(-volume*strength*3))*p.opacity*(.42+.94*smoothstep(.22,.62,veil)))*(1-source);
 return [opacity,cloud];
}
export const shadowGLSL=`
vec2 shadowSample(vec2 screen){return maskAt((uInverse*vec3(screen,1)).xy);}
vec4 livingShadow(vec2 screen,vec2 mask){
 if(mask.x>=.999)return vec4(0);
 float unit=max(24.0,uHeight*.8);vec2 motion=vec2(screen.x,screen.y+uTime*14.0)/unit;
 float cloud=fbm(motion*1.4),curl=fbm(motion*vec2(.8,.9)+vec2(7,-uTime*.07));
 float volume=0.0;
 for(int i=0;i<7;i++){
  float age=float(i)/6.0,drift=(curl-.5)*uHeight*(.34+uWind*.14)*age;
  vec2 q=screen+vec2(drift+sin(uTime*.7+age*5.0+cloud*6.0)*uHeight*.13*age,age*uHeight*(.65+.30*cloud));
  vec2 sourceMask=shadowSample(q);float dist=max(0.0,sourceMask.y*uScale);
  float width=2.0+uHeight*(.025+.09*uGlow)*(1.0+age*.7);
  float body=sourceMask.x+(1.0-sourceMask.x)*exp(-dist*dist/(width*width))*.65;
  float detail=fbm(motion*vec2(1.4+min(uDensity,100.0)*.025,1.3)+vec2(age*1.7,curl));
  float wisps=smoothstep(.38,.72,detail+cloud*.14);
  volume+=body*wisps*pow(1.0-age*.85,1.3)*.37;
 }
 float strength=1.1+min(1.0,uDensity/20.0)*.65;
 float veil=fbm(motion*vec2(3.8,1.5)+vec2(curl*2.0,cloud-uTime*.24));
 float alpha=min(.92,(1.0-exp(-volume*strength*3.0))*uOpacity*(.42+.94*smoothstep(.22,.62,veil)))*(1.0-mask.x);
 vec3 rgb=uColor*(.38+.86*cloud);
 return vec4(rgb*alpha,alpha);
}
`;
