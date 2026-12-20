import {drawEmberBatchHD} from './maskyma-spectral-hd.mjs';
import {fbm} from './maskyma-spectral-noise.mjs';
// Shared particle lifetimes and trajectories for HD WebGL and Canvas fallback.
export const EMBER_COLORS=['#ffb347','#ff633e','#b77cff','#53baff','#58e7b0','#45413f'];
export const NATURAL_EMBER_COLORS=['#ffd56c','#ff963a','#e84b24','#45413f'];
const fract=x=>x-Math.floor(x);
const rnd=x=>fract(Math.sin(x*127.1+78.233)*43758.5453);
const valid=x=>typeof x==='string'&&/^#[\da-f]{6}$/i.test(x);
const clamp=(v,a,b)=>Math.min(b,Math.max(a,Number.isFinite(Number(v))?Number(v):a));
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const rgba=(c,a)=>`rgba(${c[0]},${c[1]},${c[2]},${a})`;
function params(layer){
 const natural=layer.emberPalette==='natural';
 return {density:clamp(layer.density??5,1,10),speed:clamp(layer.speed??4,1,10),densityMultiplier:clamp(layer.densityPercent??100,25,500)/100,speedMultiplier:clamp(layer.speedPercent??100,25,300)/100,wind:clamp(layer.wind??25,0,100),glow:clamp(layer.glow??55,0,100),size:clamp(layer.emberSize??100,25,300)/100,fadeStart:clamp(layer.fadeStart??70,10,90)/100,palette:natural?NATURAL_EMBER_COLORS:(Array.isArray(layer.colors)&&layer.colors.some(valid)?layer.colors.filter(valid):EMBER_COLORS)};
}
function duration(p,seed){return (7.8-p.speed*.43)*(.7+rnd(seed+15)*.6)/p.speedMultiplier;}
function countFor(p){return Math.min(650,Math.round((9+p.density*p.density*1.55)*p.densityMultiplier));}
function particle(batch,phase,seed,color,p,layer){
 if(phase<0||phase>=.95)return;
 const ending=Math.max(0,Math.min(1,(phase-p.fadeStart)/(.95-p.fadeStart)));
 const fade=1-ending;
 const start=Math.min(1,phase*15);
 const life=1-phase*.38;
 const flutter=.89+.11*Math.sin(phase*(23+rnd(seed+12)*17)+seed*2);
 const alpha=start*fade*life*flutter;
 if(alpha<.008)return;
 const rise=260+clamp(layer.extensionTop??200,0,400)*.65;
 const wind=p.wind/100;
 const swirl=Math.sin(phase*(11+rnd(seed+22)*7)+seed*2.3)*13+Math.sin(phase*21+seed*1.7)*4;
 const x=20+rnd(seed+11)*320+Math.sin(phase*8+seed)*7+wind*(swirl+phase*65*(rnd(seed+14)-.5)*2+(fbm(seed*.13,phase*3)-.5)*28*phase);
 const y=260-phase*rise+Math.sin(phase*9+seed)*3;
 const fragment=rnd(seed+8)>.75;
 const r=(fragment?2.1+rnd(seed+32)*2.6:.65+rnd(seed+32)*1.15)*p.size;
 const cinder=color.toLowerCase()==='#45413f';
 const core=rgb(color);
 const cooled=core.map(v=>Math.round(v*(1-phase*phase*.62)));
 const angle=fragment?phase*(rnd(seed+19)-.5)*5+seed:.45*Math.sin(phase*14+seed)*Math.min(1,wind+.3);
 const w=r*(fragment?.68:.65),h=r*(fragment?1.45:1.3+rnd(seed+41)*1.3);
 const i=batch.count++*12,data=batch.data;
 data.set([x,y,w,h,Math.cos(angle),Math.sin(angle),...cooled.map(v=>v/255),alpha,cinder?0:p.glow/100,cinder?0:Math.max(0,.95-phase*.9)],i);
}
const batches=new WeakMap();
function begin(ctx){
 let batch=batches.get(ctx.canvas);
 if(!batch){batch={data:new Float32Array(1300*12),count:0};batches.set(ctx.canvas,batch);}
 batch.count=0;return batch;
}
function flush(ctx,time,batch){
 if(drawEmberBatchHD(ctx,time,batch.data,batch.count))return;
 // Same particle geometry/lifetime in the software fallback; respect caller opacity.
 const d=batch.data;
 for(let n=0;n<batch.count;n++){
  const i=n*12,c=[d[i+6]*255,d[i+7]*255,d[i+8]*255],glow=d[i+10],heat=d[i+11];
  ctx.save();ctx.globalAlpha*=d[i+9];ctx.translate(d[i],d[i+1]);ctx.rotate(Math.atan2(d[i+5],d[i+4]));ctx.scale(d[i+2],d[i+3]);
  if(glow>0){const halo=ctx.createRadialGradient(0,0,0,0,0,4.4);halo.addColorStop(0,rgba(c,.52*glow));halo.addColorStop(.4,rgba(c,.18*glow));halo.addColorStop(1,rgba(c,0));ctx.fillStyle=halo;ctx.beginPath();ctx.arc(0,0,4.4,0,Math.PI*2);ctx.fill();}
  const hot=c.map((v,k)=>v+([255,245,212][k]-v)*heat*.85);
  const core=ctx.createRadialGradient(0,0,0,0,0,1);core.addColorStop(0,rgba(hot,.9));core.addColorStop(1,rgba(c,.9));ctx.fillStyle=core;ctx.beginPath();
  for(let k=0;k<32;k++){const a=k*Math.PI/16,r=1/(1+.08*Math.sin(a*3)+.045*Math.cos(a*5));if(k===0)ctx.moveTo(Math.cos(a)*r,Math.sin(a)*r);else ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r);}
  ctx.closePath();ctx.fill();ctx.restore();
 }
}

export function drawEmbers(ctx,time,layer={},speaking=false){
 const p=params(layer),count=countFor(p),batch=begin(ctx);
 for(let i=0;i<count;i++){
  const seed=i+1;const dur=duration(p,seed);const phase=fract(time/dur+(i+rnd(i+2)*.45)/count);
  particle(batch,phase,seed,p.palette[Math.floor(rnd(seed+61)*p.palette.length)],p,layer);
 }
 flush(ctx,time,batch);
}
export function drawSpeechEmbers(ctx,time,layer={},state,speaking){
 const p=params(layer),count=countFor(p),batch=begin(ctx);
 if(!Array.isArray(state.notes))state.notes=[];
 if(!Number.isFinite(state.nextSpawn))state.nextSpawn=time;
 const interval=(7.8-p.speed*.43)/p.speedMultiplier/count;
 if(speaking){if(!state.wasSpeaking)state.nextSpawn=time;let n=0;
  while(time>=state.nextSpawn&&n++<count){const seed=state.sequence=(state.sequence||0)+1;state.notes.push({born:state.nextSpawn,seed,color:p.palette[Math.floor(rnd(seed+61)*p.palette.length)]});state.nextSpawn+=interval;}
  if(n>count)state.nextSpawn=time+interval;
  if(state.notes.length>1300)state.notes.splice(0,state.notes.length-1300);
 }else state.nextSpawn=time;
 state.wasSpeaking=speaking;
 state.notes=state.notes.filter(n=>time-n.born<duration(p,n.seed)*.95);
 for(const n of state.notes)particle(batch,(time-n.born)/duration(p,n.seed),n.seed,n.color,p,layer);
 flush(ctx,time,batch);
 return state.notes.length>0;
}
