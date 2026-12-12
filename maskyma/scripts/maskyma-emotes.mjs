import {getPortraitEffectSource,preparePortraitMask} from './maskyma-spectral-hd.mjs';
export const EMOTES=[['anger','Colère','Anger'],['laughter','Rire','Laughter'],['joy','Joie','Joy'],['shock','Choc','Shock'],['sweat','Goutte de sueur','Sweat drop'],['sick','Malade','Sickness'],['love','Amour','Love'],['surprise','Surprise','Surprise'],['confusion','Confusion','Confusion'],['sadness','Tristesse','Sadness'],['sleep','Sommeil','Sleep'],['dizzy','Étourdissement','Dizziness']];
const limit=(n,min,max,fallback)=>Math.max(min,Math.min(max,Number.isFinite(Number(n))?Number(n):fallback));
export function normalizeEmote(x={}){return {
 emoteColor:/^#[0-9a-f]{6}$/i.test(x.emoteColor||'')?x.emoteColor.toLowerCase():'',emoteMirror:x.emoteMirror===true,
 emote:EMOTES.some(e=>e[0]===x.emote)?x.emote:'anger',
 emotePosition:['left','right','top'].includes(x.emotePosition)?x.emotePosition:'right',
 emoteAnimation:['fixed','breathing','jump','float'].includes(x.emoteAnimation)?x.emoteAnimation:'fixed',
 emoteJumpSize:limit(x.emoteJumpSize??150,100,300,150),
 emoteRotation:limit(x.emoteRotation??0,-180,180,0),
 emoteSize:limit(x.emoteSize??100,0,300,100),emoteCount:Math.round(limit(x.emoteCount??1,1,3,1)),
 emoteOpacity:limit(x.emoteOpacity??100,0,100,100),emoteMotion:limit(x.emoteMotion??100,0,200,100)
};}
// Supplied transparent artwork and vector fallbacks, independent of OS emoji fonts.
// Load once, trim transparent margins and fit without distorting the source aspect ratio.
const suppliedColors={laughter:'#ffe277',joy:'#ffe277',shock:'#d4edff'};
function fallbackSprite(type){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=384;const c=canvas.getContext('2d');c.strokeStyle='#000';c.fillStyle='#000';c.lineWidth=19;c.lineCap='round';c.lineJoin='round';
 const paths={laughter:'M40 305 Q170 115 344 145 M110 125 L190 285 M205 65 L235 240 M300 95 L285 215',joy:'M85 235 L50 150 Q45 140 60 133 L83 124 Q94 120 98 133 L132 221Z M157 204 L168 60 Q169 48 183 53 L220 65 Q232 69 225 83 L185 210Z M225 229 L286 132 Q293 120 304 129 L331 151 Q343 160 332 171 L252 249Z',shock:'M49 222 L121 111 L133 189 L264 50 L225 226 L333 231 L222 292 L292 334 L194 334'};
 c.stroke(new Path2D(paths[type]));sprites.set(type,canvas);
}
const suppliedTypes=new Set(['laughter','joy','shock']),artworkLoads=new Map();
function suppliedSprite(type){
 if(!artworkLoads.has(type)){
  const entry={state:'loading'};artworkLoads.set(type,entry);
  const img=new Image();
  img.onload=()=>{
   try{
    const source=document.createElement('canvas');source.width=img.naturalWidth;source.height=img.naturalHeight;
    const sc=source.getContext('2d');sc.drawImage(img,0,0);
    const pixels=sc.getImageData(0,0,source.width,source.height).data;
    let x0=source.width,y0=source.height,x1=-1,y1=-1;
    for(let y=0;y<source.height;y++)for(let x=0;x<source.width;x++)if(pixels[(y*source.width+x)*4+3]>8){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
    if(x1<0)throw new Error('Empty expression artwork');
    const w=x1-x0+1,h=y1-y0+1,scale=340/Math.max(w,h);
    const canvas=document.createElement('canvas');canvas.width=canvas.height=384;const c=canvas.getContext('2d');
    c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
    c.drawImage(source,x0,y0,w,h,(384-w*scale)/2,(384-h*scale)/2,w*scale,h*scale);
    sprites.set(type,canvas);entry.state='ready';
   }catch(error){fallbackSprite(type);entry.state='ready';console.warn('Maskyma expression artwork fallback:',type,error);}
  };
  img.onerror=()=>{fallbackSprite(type);entry.state='ready';console.warn('Maskyma expression artwork fallback:',type);};
  img.src=new URL('../assets/emotes/'+type+'.webp',import.meta.url).href;
 }
 return sprites.get(type)||null;
}
const tintedSprites=new Map();
const sprites=new Map(),anchors=new WeakMap();
function sprite(type){
 if(sprites.has(type))return sprites.get(type);
 if(suppliedTypes.has(type))return suppliedSprite(type);
 const canvas=document.createElement('canvas');canvas.width=canvas.height=384;const c=canvas.getContext('2d');
 c.translate(192,192);c.scale(150,150);c.lineCap='round';c.lineJoin='round';c.lineWidth=.065;
 const path=(d,fill,stroke='#522e39')=>{const p=new Path2D(d);if(fill){c.fillStyle=fill;c.fill(p);}if(stroke){c.strokeStyle=stroke;c.stroke(p);}};
 const line=(d,color='#522e39',width=.08)=>{c.lineWidth=width;path(d,null,color);};
 const drop=(x,y,s,color='#55cfff')=>{c.save();c.translate(x,y);c.scale(s,s);path('M0 -.9 C-.2 -.4 -.65 .03 -.65 .38 C-.65 1.12 .65 1.12 .65 .38 C.65 .03 .2 -.4 0 -.9Z',color,'#216eaa');line('M-.34 .27 Q-.43 .58 -.2 .65','#dcfaff',.1);c.restore();};
 const star=(x,y,s)=>{c.save();c.translate(x,y);c.scale(s,s);path('M0 -1 Q.12 -.15 .7 0 Q.12 .15 0 1 Q-.12 .15 -.7 0 Q-.12 -.15 0 -1Z','#ffe777','#b77929');c.restore();};
 if(type==='anger'){
  const g=c.createLinearGradient(-1,-1,1,1);g.addColorStop(0,'#ff616b');g.addColorStop(.55,'#ef172d');g.addColorStop(1,'#b60925');
  for(let i=0;i<4;i++){c.save();c.rotate(i*Math.PI/2);path('M-.18 -.98 L-.43 -.9 C-.22 -.35 -.42 -.23 -.98 -.3 L-1 -.04 C-.24 .08 .02 -.17 -.18 -.98Z',g,'#94132c');line('M-.37 -.73 Q-.2 -.23 -.77 -.19','#ffadb3',.045);c.restore();}
 }else if(type==='sweat'||type==='sadness'){
  drop(type==='sadness'?-.48:0,0,type==='sadness'?.65:1);if(type==='sadness')drop(.48,.15,.65);
 }else if(type==='love'){
  path('M0 .92 C-.22 .66 -1 .08 -.9 -.47 C-.8 -1.05 -.22 -1.08 0 -.58 C.22 -1.08 .8 -1.05 .9 -.47 C1 .08 .22 .66 0 .92Z','#ff638b','#99234c');line('M-.64 -.48 Q-.56 -.76 -.34 -.61','#ffe0ec',.1);
 }else if(type==='surprise'){
  path('M-.24 -.95 L.24 -.95 L.12 .35 L-.12 .35Z','#ffdb62','#845222');path('M.18 .7 A.18 .18 0 1 1 -.18 .7 A.18 .18 0 1 1 .18 .7Z','#ffdb62','#845222');
 }else if(type==='confusion'){
  line('M-.53 -.53 C-.53 -1 .55 -1 .55 -.43 C.55 .03 0 .01 0 .36','#7042ac',.26);line('M-.53 -.53 C-.53 -1 .55 -1 .55 -.43 C.55 .03 0 .01 0 .36','#d1a3ff',.15);path('M.13 .8 A.13 .13 0 1 1 -.13 .8 A.13 .13 0 1 1 .13 .8Z','#d1a3ff','#7042ac');
 }else if(type==='sleep'){
  for(let i=0;i<3;i++){c.save();c.translate(-.55+i*.52,.55-i*.55);c.scale(.35+i*.08,.35+i*.08);line('M-.45 -.4 L.45 -.4 L-.45 .4 L.45 .4','#bfd2ff',.2);c.restore();}
 }else if(type==='dizzy'){
  c.beginPath();for(let i=0;i<=100;i++){const a=i*.19,r=.05+i*.008;xline(c,Math.cos(a)*r,Math.sin(a)*r,i);}c.strokeStyle='#c69eff';c.lineWidth=.11;c.stroke();star(.8,-.75,.18);
 }else if(type==='sick'){
  // Gloom / nausea hatching familiar from manga, with uneven ink strokes.
  path('M-.87 -.35 Q-.92 -.63 -.68 -.58 Q-.52 -.79 -.33 -.59 Q-.13 -.78 .05 -.59 Q.29 -.79 .47 -.55 Q.8 -.69 .85 -.37 L.83 .46 Q.76 .72 .5 .55 Q.27 .78 .04 .55 Q-.19 .77 -.41 .57 Q-.77 .74 -.86 .42Z','#a699d9',null);
  for(const [x,top,bottom] of [[-.7,-.64,.42],[-.43,-.83,.64],[-.15,-.59,.48],[.13,-.76,.7],[.4,-.61,.39],[.68,-.79,.58]]){
   line(`M${x} ${top} Q${x-.03} -.12 ${x+.01} ${bottom}`,'#282638',.067);
  }

 }
 sprites.set(type,canvas);return canvas;
}
// A bounded color cache avoids per-frame compositing and preserves transparent edges.
function coloredSprite(type,color){
 const original=sprite(type);color=color||suppliedColors[type]||'';if(!original||!color)return original;
 const key=type+color;if(tintedSprites.has(key))return tintedSprites.get(key);
 const canvas=document.createElement('canvas');canvas.width=canvas.height=384;const c=canvas.getContext('2d');
 c.drawImage(original,0,0);c.globalCompositeOperation='source-in';c.fillStyle=color;c.fillRect(0,0,384,384);
 // Only the three supplied symbols get an outline. Composite it behind the
 // recolored interior so custom colors never tint the black border.
 if(suppliedTypes.has(type)){
  const outline=document.createElement('canvas');outline.width=outline.height=384;const o=outline.getContext('2d');
  for(let i=0;i<24;i++){const angle=i*Math.PI/12;o.drawImage(original,Math.cos(angle)*4,Math.sin(angle)*4);}
  o.globalCompositeOperation='source-in';o.fillStyle='#000000';o.fillRect(0,0,384,384);
  c.globalCompositeOperation='destination-over';c.drawImage(outline,0,0);
 }
 if(tintedSprites.size>=64)tintedSprites.delete(tintedSprites.keys().next().value);tintedSprites.set(key,canvas);return canvas;
}
function xline(c,x,y,i){if(i)c.lineTo(x,y);else c.moveTo(x,y);}
// Cache alpha-derived anchor pixels only; screen transforms are read again every frame.
function anchorPoints(mask){
 if(anchors.has(mask))return anchors.get(mask);
 let minX=Infinity,minY=Infinity,maxX=-1,maxY=-1;
 for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++)if(mask.alpha[y*mask.width+x]>128){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
 if(maxX<0){anchors.set(mask,null);return null;}
 const result={};for(const side of ['left','right','top']){
  const tx=side==='left'?minX:side==='right'?maxX:(minX+maxX)/2,ty=side==='top'?minY:minY+(maxY-minY)*.18;
  let best=Infinity,point;for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++)if(mask.alpha[y*mask.width+x]>128){const d=(x-tx)**2+(y-ty)**2;if(d<best){best=d;point={x,y};}}
  result[side]=point;
 }
 anchors.set(mask,result);return result;
}
// One selected motion, driven by the shared layer clock (also used by sync groups).
export function expressionMotion(time,layer){
 const s=normalizeEmote(layer),speed=limit(layer.speed??5,0,100,5);
 const phase=time*(.3+speed*.16)*Math.PI/3,amplitude=s.emoteMotion/100;
 if(s.emoteAnimation==='breathing')return {scale:1+.15*amplitude*Math.sin(phase),dy:0};
 if(s.emoteAnimation==='float')return {scale:1,dy:.12*amplitude*Math.sin(phase)};
 if(s.emoteAnimation==='jump'){
  const cycle=((phase/(2*Math.PI))%1+1)%1;
  // Equal half-cycles: instant A -> B -> A, with no interpolation or extra hold.
  return {scale:cycle<.5?1:s.emoteJumpSize/100,dy:0};
 }
 return {scale:1,dy:0};
}
export function drawExpressionEmotes(ctx,time,layer,img,speaking=false){
 preparePortraitMask(img);const source=getPortraitEffectSource(ctx,img,layer);if(source.state!=='ready')return source;
 const settings=normalizeEmote(layer),points=anchorPoints(source.mask);if(!points||!settings.emoteSize||!settings.emoteOpacity)return {state:'ready',count:0};
 const artwork=coloredSprite(settings.emote,settings.emoteColor);if(!artwork)return {state:artworkLoads.get(settings.emote)?.state||'loading',count:0};
 const m=source.placement,point=points[settings.emotePosition],scale=Math.hypot(source.mask.width-4,source.mask.height-4)*m.scale;
 const size=scale*.15*settings.emoteSize/100,movement=expressionMotion(time,layer);
 const dir=settings.emotePosition==='left'?-1:settings.emotePosition==='right'?1:0;
 const x=m.a*point.x+m.c*point.y+m.e+dir*size*.48,y=m.b*point.x+m.d*point.y+m.f-size*.35;
 ctx.save();ctx.resetTransform();ctx.globalAlpha*=settings.emoteOpacity/100;ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 for(let i=0;i<settings.emoteCount;i++){
  const r=size*(i? .7:1)*movement.scale;ctx.save();ctx.translate(x+(dir||1)*i*size*.7,y-i*size*.55+size*movement.dy);ctx.rotate(settings.emoteRotation*Math.PI/180);ctx.scale(settings.emoteMirror?-1:1,1);ctx.drawImage(artwork,-r/2,-r/2,r,r);ctx.restore();
 }
 ctx.restore();return {state:'ready',backend:'canvas2d',count:settings.emoteCount};
}
