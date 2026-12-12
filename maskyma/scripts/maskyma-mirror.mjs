import {getPortraitEffectSource,preparePortraitMask} from './maskyma-spectral-hd.mjs';
import {mirrorAnchors} from './maskyma-mirror-placement.mjs';
const buffers=new WeakMap(),samples=new WeakMap();
const clamp=(v,a,b)=>Math.max(a,Math.min(b,Number(v)));
const rand=n=>{const v=Math.sin(n*127.1+78.233)*43758.5453;return v-Math.floor(v);};
// Stable fracture geometry: unequal angles, edge lengths and aspect ratios.
// Cache only a bounded number of shapes, independent of animation frames.
const shardShapes=new Map();
function shardShape(seed){
 if(shardShapes.has(seed))return shardShapes.get(seed);
 const count=3+Math.floor(rand(seed+201)*4),slender=rand(seed+202)<.45;
 const aspect=slender?.22+rand(seed+203)*.3:.55+rand(seed+203)*.4;
 const phase=rand(seed+204)*Math.PI*2,points=[];
 for(let j=0;j<count;j++){
  const angle=phase+(j+.18+(rand(seed+j*19+205)-.5)*.55)*Math.PI*2/count;
  const radius=j===0?1:.58+rand(seed+j*23+206)*.4;
  points.push({x:Math.cos(angle)*radius*aspect,y:Math.sin(angle)*radius});
 }
 // An occasional tiny edge chip, rather than regular teeth around the shard.
 if(count>3&&rand(seed+207)>.55){
  const index=Math.floor(rand(seed+208)*count),a=points[index],b=points[(index+1)%count];
  points.splice(index+1,0,{x:(a.x*.55+b.x*.45)*.88,y:(a.y*.55+b.y*.45)*.88});
 }
 let edge=0,longest=0;
 for(let j=0;j<points.length;j++){const a=points[j],b=points[(j+1)%points.length],length=Math.hypot(b.x-a.x,b.y-a.y);if(length>longest){edge=j;longest=length;}}
 const shape={points,edge};if(shardShapes.size>=256)shardShapes.delete(shardShapes.keys().next().value);shardShapes.set(seed,shape);return shape;
}
export function drawBrokenMirror(ctx,time,layer,img,speaking=false){
 preparePortraitMask(img);
 const source=getPortraitEffectSource(ctx,img,layer);if(source.state!=='ready')return source;
 const {mask,placement:m,occlusionPlacement:o}=source;
 if(ctx.globalAlpha<.001||Number(layer.mirrorSize??100)===0)return {state:'ready',backend:'canvas2d'};
 let solid=samples.get(mask);if(!solid){solid=[];for(let y=2;y<mask.height-2;y+=3)for(let x=2;x<mask.width-2;x+=3)if(mask.alpha[y*mask.width+x]>220)solid.push({x,y});samples.set(mask,solid);}
 if(!solid.length)return {state:'ready',backend:'canvas2d'};
 let buffer=buffers.get(ctx.canvas);if(!buffer){const canvas=document.createElement('canvas');buffer={canvas,ctx:canvas.getContext('2d')};buffers.set(ctx.canvas,buffer);}
 const c=buffer.ctx,w=ctx.canvas.width,h=ctx.canvas.height;
 if(buffer.canvas.width!==w)buffer.canvas.width=w;if(buffer.canvas.height!==h)buffer.canvas.height=h;
 c.clearRect(0,0,w,h);c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
 const count=Math.min(64,Math.max(3,Math.round(4+clamp(layer.density??5,1,10)*clamp(layer.densityPercent??100,25,1000)/100*2)));
 const anchors=mirrorAnchors(mask,count,Number(layer.syncSeed??layer.id??0));if(!anchors.length)return {state:'ready',backend:'canvas2d'};
 const t=time*(.18+clamp(layer.speed??5,1,10)*.07)*clamp(layer.speedPercent??100,25,600)/100;
 const diagonal=Math.hypot(mask.width-4,mask.height-4)*m.scale;
 const reach=diagonal*.18*clamp(layer.mirrorRange??160,50,600)/100;
 const size=diagonal*.055*clamp(layer.mirrorSize??100,0,400)/100;
 const opacity=clamp(layer.mirrorOpacity??65,10,100)/100,reflection=clamp(layer.mirrorReflection??75,0,100)/100,glow=clamp(layer.mirrorGlow??40,0,100)/100;
 const rotation=clamp(layer.mirrorRotation??100,0,300)/100,wind=clamp(layer.wind??25,0,100)/100;
 const color=/^#[0-9a-f]{6}$/i.test(layer.color||'')?layer.color:'#b9dfff';
 for(let i=0;i<count;i++){
  const seed=i*97+Number(layer.syncSeed??layer.id??0)*31,point=anchors[i];
  let nx=m.a*point.nx+m.c*point.ny,ny=m.b*point.nx+m.d*point.ny;const length=Math.hypot(nx,ny)||1;nx/=length;ny/=length;
  const drift=reach*(.12+rand(seed+2)*.7+.08*Math.sin(t+seed));
  const x=m.a*point.x+m.c*point.y+m.e+nx*drift+Math.sin(t*.7+seed)*reach*.12*wind;
  const y=m.b*point.x+m.d*point.y+m.f+ny*drift+Math.cos(t*.9+seed)*reach*.05;
  const angle=seed+t*(rand(seed+4)-.5)*rotation,turn=Math.cos(t*rotation+seed),r=size*(.65+rand(seed+5)*.85);
  const flash=Math.pow(Math.abs(turn),6),visibility=.3+.7*Math.abs(turn);
  c.save();c.translate(x,y);c.rotate(angle);c.scale(Math.max(.08,Math.abs(turn)),1);
  c.globalAlpha=opacity*visibility*(speaking?1:.9);
  const shape=shardShape(seed),vertices=shape.points;
  c.beginPath();for(let j=0;j<vertices.length;j++){const p=vertices[j];if(j===0)c.moveTo(p.x*r,p.y*r);else c.lineTo(p.x*r,p.y*r);}c.closePath();
  c.fillStyle=color;c.save();c.globalAlpha*=.15;c.fill();c.restore();
  c.save();c.clip();
  // Both sides reflect light, but select different pieces of the live portrait.
  const backFace=turn<0,faceSeed=seed+(backFace?4099:0);
  const frontIndex=Math.floor(rand(seed+9)*solid.length);
  const sample=solid[(frontIndex+(backFace?Math.max(1,Math.floor(solid.length*.5)):0))%solid.length],pad=mask.padding??2;
  const iw=mask.width-2*pad,ih=mask.height-2*pad,crop=Math.min(img.naturalWidth,img.naturalHeight)*(.22+rand(faceSeed+10)*.18);
  const sx=Math.max(0,Math.min(img.naturalWidth-crop,(sample.x-pad)/iw*img.naturalWidth-crop/2));
  const sy=Math.max(0,Math.min(img.naturalHeight-crop,(sample.y-pad)/ih*img.naturalHeight-crop/2));
  c.globalAlpha*=reflection*(.45+.55*Math.abs(turn));c.scale(backFace?1:-1,1);c.drawImage(img,sx,sy,crop,crop,-r,-r,r*2,r*2);c.restore();
  c.lineWidth=Math.max(.7,r*.04);c.strokeStyle=color;c.shadowColor=color;c.shadowBlur=glow*(1+flash*5);c.stroke();c.shadowBlur=0;
  const a=vertices[shape.edge],b=vertices[(shape.edge+1)%vertices.length];
  c.beginPath();c.moveTo(a.x*r,a.y*r);c.lineTo(b.x*r,b.y*r);c.globalAlpha*=flash*glow;c.strokeStyle='#ffffff';c.stroke();c.restore();
 }
 if(layer.plane!=='front'){
  // Erase only the real avatar, never an offset copy of its silhouette.
  c.save();c.globalCompositeOperation='destination-out';c.setTransform(o.a,o.b,o.c,o.d,o.e,o.f);
  const pad=mask.padding??2;c.drawImage(img,pad,pad,mask.width-2*pad,mask.height-2*pad);c.restore();
 }
 ctx.save();ctx.resetTransform();ctx.drawImage(buffer.canvas,0,0);ctx.restore();
 return {state:'ready',backend:'canvas2d',count};
}
