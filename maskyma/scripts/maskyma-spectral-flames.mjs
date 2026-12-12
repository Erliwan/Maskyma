import {FLAME_LIMITS} from './maskyma-flame-settings.mjs';
/** Maskyma spectral flames HD — deterministic, allocation-light Canvas 2D animation.
 * Coordinates are local to the 360x280 portrait area; the HUD handles extension and offsets.
 * No timers or per-card state: every frame is derived from elapsed time and layer settings.
 */
const clamp=(v,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(v))?Number(v):min));
const color=v=>/^#[\da-f]{6}$/i.test(v||'')?v:'#56dce8';
const rgb=v=>{const h=color(v);return [parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];};
const rgba=(c,a)=>`rgba(${c[0]},${c[1]},${c[2]},${clamp(a,0,1).toFixed(3)})`;

// Source-alpha outline is independent of layout. Project it into the actual DOM
// image rectangle each frame so CSS sizing, preview, zoom and speech transforms agree.
// Source-alpha contours are loaded in CORS mode, independently from the
// image element Foundry uses to display the portrait.
const silhouettes=new Map();
const diagnosticStates=new Map();
const MAX_CACHE=64;
function silhouetteSource(src,nw,nh){
 const key=src;
 let entry=silhouettes.get(key);
 if(entry)return entry;
 entry={state:'loading',detail:'Chargement CORS en cours',points:null};
 silhouettes.set(key,entry);
 if(silhouettes.size>MAX_CACHE)silhouettes.delete(silhouettes.keys().next().value);
 const probe=new Image();
 probe.crossOrigin='anonymous'; // MUST precede src assignment.
 probe.onload=()=>{
  try{
   const sw=240,sh=Math.max(1,Math.round(sw*probe.naturalHeight/probe.naturalWidth));
   const cv=document.createElement('canvas');cv.width=sw;cv.height=sh;
   const cx=cv.getContext('2d',{willReadFrequently:true});
   if(!cx)throw Error('Contexte Canvas 2D indisponible');
   cx.drawImage(probe,0,0,sw,sh);
   const data=cx.getImageData(0,0,sw,sh).data;
   const alpha=(x,y)=>x>=0&&y>=0&&x<sw&&y<sh?data[(y*sw+x)*4+3]:0;
   const edges=[];
   for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){
    if(alpha(x,y)<48)continue;
    if(alpha(x-1,y)>=48&&alpha(x+1,y)>=48&&alpha(x,y-1)>=48&&alpha(x,y+1)>=48)continue;
    edges.push({x:(x+.5)/sw,y:(y+.5)/sh});
   }
   if(edges.length<12)throw Error('Aucun contour alpha exploitable');
   const mx=edges.reduce((v,p)=>v+p.x,0)/edges.length;
   const my=edges.reduce((v,p)=>v+p.y,0)/edges.length;
   const bins=Array(240).fill(null);
   for(const pt of edges){
    const ang=(Math.atan2((pt.y-my)*probe.naturalHeight,(pt.x-mx)*probe.naturalWidth)+Math.PI*2)%(Math.PI*2);
    const bin=Math.floor(ang/(Math.PI*2)*bins.length)%bins.length;
    const dist=((pt.x-mx)*probe.naturalWidth)**2+((pt.y-my)*probe.naturalHeight)**2;
    if(!bins[bin]||dist>bins[bin].dist)bins[bin]={...pt,dist};
   }
   const points=bins.filter(Boolean).map(({x,y})=>({x,y}));
   if(points.length<12)throw Error('Contour insuffisant');
   entry.points=points;entry.state='ready';entry.detail=points.length+' points alpha';
   console.info('[Maskyma] Spectral flames: contour CORS pret',entry.detail);
  }catch(error){
   entry.state='failed';entry.detail=String(error?.message||error);
   console.warn('[Maskyma] Spectral flames: extraction alpha impossible',src,error);
  }
 };
 probe.onerror=()=>{
  entry.state='failed';
  entry.detail='Chargement CORS refuse par le serveur ou le navigateur';
  console.warn('[Maskyma] Spectral flames: chargement CORS refuse',src);
 };
 probe.src=src;
 return entry;
}
export function spectralContourReport(img,canvas,points,context='preview'){
 const ir=img?.getBoundingClientRect(),cr=canvas?.getBoundingClientRect();
 const src=img?.currentSrc||img?.src||'';
 const entry=src?silhouettes.get(src):null;
 const state=!img?'image-missing':!img.complete||!img.naturalWidth?'image-loading':!canvas?'canvas-missing':!ir?.width||!cr?.width?'layout-zero':entry?.state==='loading'?'cors-loading':entry?.state==='failed'?'cors-failed':points?.length>=12?'outline-ok':'outline-failed';
 const detail=`PNG ${img?.naturalWidth||0}x${img?.naturalHeight||0}, image ${Math.round(ir?.width||0)}x${Math.round(ir?.height||0)}, canvas ${Math.round(cr?.width||0)}x${Math.round(cr?.height||0)}${entry?.detail?' — '+entry.detail:''}`;
 const key=context+':'+state+':'+(points?.length||0);
 if(diagnosticStates.get(src+context)!==key){diagnosticStates.set(src+context,key);console.info('[Maskyma] Spectral flames',context,state,detail,'points:',points?.length||0);}
 return {state,detail,points:points?.length||0};
}
export function drawSpectralContourDebug(ctx,points){
 if(!points?.length)return;
 ctx.save();ctx.globalAlpha=1;ctx.strokeStyle='#ff3dcb';ctx.lineWidth=2;ctx.setLineDash([6,4]);
 ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.stroke();
 ctx.setLineDash([]);ctx.fillStyle='#f8ed49';
 for(let i=0;i<points.length;i+=Math.max(1,Math.floor(points.length/24))){const p=points[i];ctx.fillRect(p.x-2,p.y-2,4,4);}
 ctx.restore();
}
export function portraitSilhouette(img, canvas, translateX=0, translateY=0){
 if(!img || !canvas || !img.complete || !img.naturalWidth || !img.naturalHeight)return null;
 const src=img.currentSrc||img.src;
 const entry=silhouetteSource(src,img.naturalWidth,img.naturalHeight);
 if(entry.state!=='ready'||!entry.points)return null;
 const cr=canvas.getBoundingClientRect(),ir=img.getBoundingClientRect();
 if(cr.width<1||cr.height<1||ir.width<1||ir.height<1)return null;
 const cs=getComputedStyle(img);
 const fit=cs.objectFit;
 let dw=ir.width,dh=ir.height,ox=0,oy=0;
 if(fit==='contain'||fit==='scale-down'){
  const factor=Math.min(ir.width/img.naturalWidth,ir.height/img.naturalHeight);
  dw=img.naturalWidth*factor;dh=img.naturalHeight*factor;
  ox=(ir.width-dw)*.5;
  oy=cs.objectPosition.includes('bottom')?ir.height-dh:(ir.height-dh)*.5;
 }
 const sx=canvas.width/cr.width,sy=canvas.height/cr.height;
 const left=(ir.left+ox-cr.left)*sx-translateX;
 const top=(ir.top+oy-cr.top)*sy-translateY;
 return entry.points.map(p=>({x:left+p.x*dw*sx,y:top+p.y*dh*sy}));
}

/** Procedural fire band attached to the alpha silhouette.
 * Coherent waves in contour arc-length and time shape several translucent
 * layers.  All flame displacement has an upward component (never radial spikes).
 * No random state, extra textures, external libraries or per-frame image reads.
 */
function proceduralContourFire(ctx,time,layer,silhouette,speaking){
 if(!silhouette||silhouette.length<12)return;
 const N=silhouette.length;
 const tint=rgb(layer.color),opacity=clamp(layer.flameOpacity??65,10,100)/100;
 const density=clamp(layer.density??5,1,10),speed=clamp(layer.speed??5,1,10)*clamp(layer.speedPercent??100,25,FLAME_LIMITS.speedPercent)/100;
 const heightSetting=clamp(layer.flameHeight??160,50,FLAME_LIMITS.height)/100;
 const glow=clamp(layer.flameGlow??40,0,100)/100;
 const densityFactor=clamp(layer.densityPercent??100,25,FLAME_LIMITS.densityPercent)/100;
 const xs=silhouette.map(p=>p.x),ys=silhouette.map(p=>p.y);
 const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
 const portrait=Math.max(100,Math.hypot(maxX-minX,maxY-minY));
 const baseHeight=clamp(portrait*.18*heightSetting,10,portrait*1.08)*(speaking?1.12:1);
 const tick=time*(.24+speed*.12);
 const count=Math.max(3,Math.round(3+density*.65*densityFactor));
 const centerX=(minX+maxX)/2,centerY=(minY+maxY)/2;
 // Smoothed, periodic field. Adjacent emitters share the same deformation.
 const field=(a,t,offset=0)=>{
  const x=a*Math.PI*2;
  const f1=Math.sin(x*count-t*1.1+offset);
  const f2=Math.sin(x*(count*2+1)+t*.71+offset*1.8);
  const f3=Math.sin(x*3-t*.42+offset*.7);
  return .52+.24*f1+.15*f2+.09*f3;
 };
 const normals=silhouette.map((pt,i)=>{
  const prev=silhouette[(i-2+N)%N],next=silhouette[(i+2)%N];
  const dx=next.x-prev.x,dy=next.y-prev.y,inv=1/(Math.hypot(dx,dy)||1);
  let nx=dy*inv,ny=-dx*inv;
  if(nx*(pt.x-centerX)+ny*(pt.y-centerY)<0){nx=-nx;ny=-ny;}
  return {nx,ny};
 });
 const origin=silhouette;
 // 7 translucent nested shells form one connected, gently billowing flame.
 // The outer shells are intentionally dim; light lives near the portrait.
 const shells=7;
 ctx.save();
 for(let shell=shells;shell>=1;shell--){
  const fraction=shell/shells;
  const outer=[],inner=[];
  for(let i=0;i<N;i++){
   const p=origin[i],n=normals[i],a=i/N;
   const wave=field(a,tick,.23);
   const fine=field(a,tick*1.35,2.8);
   const modulation=Math.max(.12,Math.pow(wave,1.3))*(.72+.28*fine);
   // Fire rises even from the left/right edges; slight outward adhesion at the base.
   const length=baseHeight*modulation;
   const radial=length*(.48+.16*fraction);
   const up=length*(.25+.57*fraction);
   const drift=Math.sin(tick*.83+a*19)*length*.11*fraction*clamp(layer.wind??25,0,100)/25;
   const offset=fraction*fraction;
   outer.push({x:p.x+n.nx*radial*offset+drift*offset,y:p.y+n.ny*radial*offset-up*offset});
   const inside=Math.max(0,fraction-1/shells);
   inner.push({x:p.x+n.nx*radial*inside*inside+drift*inside*inside,y:p.y+n.ny*radial*inside*inside-up*inside*inside});
  }
  // Per-contour segment fills avoid crossing the concave silhouette at corners.
  const intensity=opacity*(.04+.16*(1-fraction))*(.65+.35*glow);
  ctx.fillStyle=rgba(tint,intensity);
  ctx.beginPath();
  for(let i=0;i<N;i++){
   const j=(i+1)%N;
   ctx.moveTo(inner[i].x,inner[i].y);
   ctx.lineTo(inner[j].x,inner[j].y);
   ctx.lineTo(outer[j].x,outer[j].y);
   ctx.lineTo(outer[i].x,outer[i].y);
   ctx.closePath();
  }
  ctx.fill();
 }
 // Thin bright roots: no wide opaque aura and no triangle-shaped tips.
 ctx.strokeStyle=rgba(tint,opacity*(.13+.16*glow));
 ctx.lineWidth=Math.max(1,portrait*.008);
 ctx.shadowColor=rgba(tint,.35*glow);ctx.shadowBlur=glow*12;
 ctx.beginPath();
 for(let i=0;i<N;i++){const p=origin[i];if(i===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);}
 ctx.closePath();ctx.stroke();
 ctx.restore();
}

/** Diagnostic legacy contour renderer; production uses the HD renderer. */
export function drawSpectralContour(ctx,time,layer={},speaking=false,silhouette=null){
 proceduralContourFire(ctx,time,layer,silhouette,speaking);
}
