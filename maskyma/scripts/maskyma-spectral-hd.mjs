import {buildGenieSparks,genieField} from './maskyma-genie-field.mjs';
import {buildFireflies} from './maskyma-fireflies-field.mjs';
import {buildFrost,frostAura} from './maskyma-frost-field.mjs';
import {applyPortraitErosion,clearPortraitErosion,queuePortraitErosion} from './maskyma-portrait-erosion.mjs';
import {buildFragments,fragmentField,prepareFragmentBins} from './maskyma-fragment-field.mjs';
import {buildMagicWaves,magicWaveField} from './maskyma-wave-field.mjs';
import {shadowField} from './maskyma-shadow-field.mjs';
import {buildElectricArcs} from './maskyma-electric-arcs.mjs';
import {electricField} from './maskyma-electric-field.mjs';
import {drawEmberGPU,releaseEmberGPU} from './maskyma-embers-hd.mjs';
import {FLAME_LIMITS} from './maskyma-flame-settings.mjs';
import {spectralNoise,noise,fbm,smoothstep} from './maskyma-spectral-noise.mjs';
import {MASK_LIMIT,MASK_PADDING,buildDistanceField,packMask,maskPlacement} from './maskyma-spectral-mask.mjs';
import {vertexSource,fragmentSource} from './maskyma-spectral-shader.mjs';
import {drawSpectralContour,portraitSilhouette} from './maskyma-spectral-flames.mjs';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,Number.isFinite(+v)?+v:a));
const MAX_MASKS=16,MAX_RASTER=1536,IDLE_MS=30000;
const masks=new Map();
let renderer=null,unavailable=false,mode='auto',idleTimer=0,lastUse=0;
let frameTime=-1,framePixels=0,previousPixels=0;
const FRAME_PIXEL_BUDGET=600000;
function rasterScale(time,w,h,limit=640,budget=FRAME_PIXEL_BUDGET){
 if(time!==frameTime){previousPixels=framePixels;framePixels=0;frameTime=time;}
 framePixels+=w*h;
 return Math.min(1,limit/Math.max(w,h),Math.max(.12,Math.sqrt(budget/Math.max(1,previousPixels))));
}
const stats={emberWebglDraws:0,emberCanvasDraws:0,lastEmberBackend:'none',draws:0,webglDraws:0,canvasDraws:0,renderSubmitMs:0,copySubmitMs:0,webglRenderSubmitMs:0,webglCopySubmitMs:0,canvasRenderMs:0,lastBackend:'none',lastError:''};
function release(entry){if(entry.texture&&renderer)renderer.gl.deleteTexture(entry.texture);entry.texture=null;entry.probe.onload=entry.probe.onerror=null;}
function dispose(){
 clearTimeout(idleTimer);idleTimer=0;
 for(const entry of masks.values())release(entry);masks.clear();
 if(renderer){releaseEmberGPU(renderer);const {gl,program,canvas}=renderer;gl.deleteProgram(program);gl.deleteTexture(renderer.noise);if(renderer.fragments)gl.deleteTexture(renderer.fragments);gl.deleteTexture(renderer.target);gl.deleteFramebuffer(renderer.framebuffer);canvas.removeEventListener('webglcontextlost',lost);canvas.removeEventListener('webglcontextrestored',restored);gl.getExtension('WEBGL_lose_context')?.loseContext();renderer=null;}
 unavailable=false;frameTime=-1;framePixels=previousPixels=0;
}
function touch(){
 lastUse=performance.now();
 if(!idleTimer)idleTimer=setTimeout(function check(){
  const remaining=IDLE_MS-(performance.now()-lastUse);
  if(remaining>0)idleTimer=setTimeout(check,remaining);else dispose();
 },IDLE_MS);
}
function getMask(img){
 const src=img.currentSrc||img.src;
 let entry=masks.get(src);
 if(entry){masks.delete(src);masks.set(src,entry);return entry;}
 entry={state:'loading',probe:new Image(),texture:null};masks.set(src,entry);
 if(masks.size>MAX_MASKS){const key=masks.keys().next().value;release(masks.get(key));masks.delete(key);}
 const probe=entry.probe;probe.crossOrigin='anonymous';
 probe.onload=()=>{
  try{
   const s=Math.min(1,MASK_LIMIT/Math.max(probe.naturalWidth,probe.naturalHeight));
   const w=Math.max(1,Math.round(probe.naturalWidth*s)),h=Math.max(1,Math.round(probe.naturalHeight*s));
   const pad=MASK_PADDING,mw=w+2*pad,mh=h+2*pad;
   const cv=document.createElement('canvas');cv.width=mw;cv.height=mh;
   const cx=cv.getContext('2d',{willReadFrequently:true});
   if(!cx)throw Error('Canvas 2D indisponible');
   cx.drawImage(probe,pad,pad,w,h);
   const pixels=cx.getImageData(0,0,mw,mh).data;
   const alpha=Uint8Array.from({length:mw*mh},(_,i)=>pixels[i*4+3]);
   entry.width=mw;entry.height=mh;entry.padding=pad;entry.alpha=alpha;
   entry.distance=buildDistanceField(alpha,entry.width,entry.height);
   entry.packed=packMask(alpha,entry.distance);entry.state='ready';
  }catch(error){entry.state='failed';entry.error=String(error);stats.lastError=entry.error;}
  probe.onload=probe.onerror=null;
 };
 probe.onerror=()=>{entry.state='failed';entry.error='PNG inaccessible en CORS';stats.lastError=entry.error;probe.onload=probe.onerror=null;};
 probe.src=src;return entry;
}
function lost(event){event.preventDefault();unavailable=true;stats.lastError='Contexte WebGL2 perdu';for(const m of masks.values())m.texture=null;}
function restored(){
 // Rebuild shaders/textures lazily on the next draw, retaining CPU masks.
 renderer?.canvas.removeEventListener('webglcontextlost',lost);
 renderer?.canvas.removeEventListener('webglcontextrestored',restored);
 renderer=null;unavailable=false;
}
function getRenderer(){
 if(unavailable)return null;
 if(renderer)return renderer;
 const canvas=document.createElement('canvas');canvas.width=MAX_RASTER;canvas.height=MAX_RASTER;
 const gl=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:true});
 if(!gl){unavailable=true;stats.lastError='WebGL2 indisponible';return null;}
 let program;const shaders=[];
 try{
  if(!gl.getContextAttributes()?.alpha)throw Error('WebGL2 sans canal alpha');
  program=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]]){
   const shader=gl.createShader(type);shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));gl.attachShader(program,shader);
  }
  gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  for(const shader of shaders){gl.detachShader(program,shader);gl.deleteShader(shader);}
  const uniforms={};for(const name of ['uMask','uNoise','uMaskSize','uOutput','uRaster','uInverse','uOcclusionInverse','uFront','uTime','uHeight','uDensity','uOpacity','uGlow','uScale','uWind','uEffect','uColor','uArcCount','uArcs[0]','uArcStyles[0]','uWaveCount','uWaves[0]','uAura','uSmokeWidth','uCurl','uMirage','uFragmentCount','uFragments'])uniforms[name]=gl.getUniformLocation(program,name);
  const noise=gl.createTexture(),target=gl.createTexture(),framebuffer=gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D,target);
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,MAX_RASTER,MAX_RASTER);
  gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Framebuffer C HD incomplet');
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,noise);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,64,64,0,gl.RED,gl.UNSIGNED_BYTE,spectralNoise);
  renderer={gl,canvas,program,uniforms,noise,target,framebuffer};
  validateRenderer(renderer);
  stats.lastError='';canvas.addEventListener('webglcontextlost',lost);canvas.addEventListener('webglcontextrestored',restored);
  return renderer;
 }catch(error){for(const shader of shaders)gl.deleteShader(shader);if(program)gl.deleteProgram(program);gl.getExtension('WEBGL_lose_context')?.loseContext();renderer=null;unavailable=true;stats.lastError=String(error);return null;}
}
function parameters(layer,time,speaking,mask,placement,effect){
 const hex=/^#[0-9a-f]{6}$/i.test(layer.color||'')?layer.color:effect==='fire'?'#ff6b16':effect==='genie'?'#62d6d0':effect==='firefly'?'#d7f580':effect==='frost'?'#b5e9ff':effect==='wave'?'#e9b95b':effect==='shadow'?'#211a2c':'#74c9ee';
 const sparkHex=/^#[0-9a-f]{6}$/i.test(layer.genieSparkColor||'')?layer.genieSparkColor:'#ffd578';
 return {effect,smokeWidth:clamp(layer.genieWidth??100,25,300)/100,curl:clamp(layer.genieCurl??100,0,300)/100,mirage:clamp(layer.genieMirage??65,0,100)/100,sparkColor:[1,3,5].map(i=>parseInt(sparkHex.slice(i,i+2),16)/255),fireflySize:clamp(layer.fireflySize??100,0,400)/100,frostSize:clamp(layer.frostSize??100,0,400)/100,fragmentSeed:Array.from(String(layer.syncSeed??layer.id??0)).reduce((hash,c)=>(Math.imul(hash,31)+c.charCodeAt(0))|0,0),fragmentSize:clamp(layer.fragmentSize??100,0,400)/100,fragmentIntensity:clamp(layer.fragmentIntensity??65,0,100)/100,fragmentDepth:clamp(layer.fragmentDepth??25,0,100)/100,aura:clamp(layer.waveAura??65,0,100)/100,time:time*(.24+clamp(layer.speed??5,1,10)*clamp(layer.speedPercent??100,25,FLAME_LIMITS.speedPercent)/100*.12),
  height:Math.max(12,Math.hypot(mask.width-2*(mask.padding??2),mask.height-2*(mask.padding??2))*placement.scale*.18*clamp((effect==='genie'?layer.genieHeight:effect==='firefly'?layer.fireflyRange:effect==='frost'?layer.frostHeight:effect==='fragment'?layer.fragmentTravel:effect==='wave'?layer.waveLength:effect==='shadow'?layer.shadowHeight:effect==='electric'?layer.arcLength:layer.flameHeight)??160,50,FLAME_LIMITS.height)/100)*(speaking?1.12:1),
  wind:clamp(layer.wind??25,0,100)/25,
  density:clamp(layer.density??5,1,10)*clamp(layer.densityPercent??100,25,FLAME_LIMITS.densityPercent)/100,
  opacity:clamp((effect==='genie'?layer.genieOpacity:effect==='firefly'?layer.fireflyOpacity:effect==='frost'?layer.frostOpacity:effect==='fragment'?layer.fragmentOpacity:effect==='wave'?layer.waveOpacity:effect==='shadow'?layer.shadowOpacity:effect==='electric'?layer.arcOpacity:layer.flameOpacity)??65,10,100)/100,glow:clamp((effect==='genie'?layer.genieGlow:effect==='firefly'?layer.fireflyGlow:effect==='frost'?layer.frostGlow:effect==='fragment'?layer.fragmentGlow:effect==='wave'?layer.waveGlow:effect==='shadow'?layer.shadowSoftness:effect==='electric'?layer.arcGlow:layer.flameGlow)??40,0,100)/100,
  color:[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)};
}
function drawGPU(ctx,mask,placement,p,r,time){
 const {gl,canvas,program,uniforms:u}=r,w=ctx.canvas.width,h=ctx.canvas.height;
 const ratio=p.effect==='fire'?rasterScale(time,w,h,384,220000):['wave','fragment','frost','firefly'].includes(p.effect)?rasterScale(time,w,h,MAX_RASTER,2400000):rasterScale(time,w,h);
 const rw=Math.max(1,Math.round(w*ratio)),rh=Math.max(1,Math.round(h*ratio));
 gl.bindFramebuffer(gl.FRAMEBUFFER,r.framebuffer);
 gl.viewport(0,0,rw,rh);gl.useProgram(program);gl.disable(gl.BLEND);
 // Explicit transparent clear + preserved backing store for cross-context copies.
 gl.enable(gl.SCISSOR_TEST);gl.scissor(0,0,rw,rh);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
 gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,r.noise);
 gl.activeTexture(gl.TEXTURE0);
 if(!mask.texture){
  mask.texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,mask.texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RG32F,mask.width,mask.height,0,gl.RG,gl.FLOAT,mask.packed);
 }else gl.bindTexture(gl.TEXTURE_2D,mask.texture);
 gl.uniform1i(u.uNoise,1);gl.uniform1i(u.uMask,0);gl.uniform2f(u.uMaskSize,mask.width,mask.height);gl.uniform2f(u.uOutput,w,h);gl.uniform2f(u.uRaster,rw,rh);
 gl.uniformMatrix3fv(u.uInverse,false,placement.inverse);
 gl.uniform1i(u.uFront,p.front?1:0);
 gl.uniformMatrix3fv(u.uOcclusionInverse,false,p.occlusionInverse||placement.inverse);
 gl.uniform1f(u.uSmokeWidth,p.smokeWidth??1);gl.uniform1f(u.uCurl,p.curl??1);gl.uniform1f(u.uMirage,p.mirage??.65);
 gl.uniform1f(u.uTime,p.time);gl.uniform1f(u.uHeight,p.height);gl.uniform1f(u.uDensity,p.density);
 gl.uniform1i(u.uFragmentCount,p.fragments?.count||0);
 gl.activeTexture(gl.TEXTURE2);
 if(!r.fragments){r.fragments=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,r.fragments);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32F,256,2);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);r.fragmentUpload=new Float32Array(256*8);}
 gl.bindTexture(gl.TEXTURE_2D,r.fragments);gl.uniform1i(u.uFragments,2);
 if(p.fragments?.count){r.fragmentUpload.set(p.fragments.data);for(let i=0;i<p.fragments.count;i++){r.fragmentUpload[1024+i*4]=p.fragments.styles[i*2];r.fragmentUpload[1025+i*4]=p.fragments.styles[i*2+1];}gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,256,2,gl.RGBA,gl.FLOAT,r.fragmentUpload);}
 gl.activeTexture(gl.TEXTURE0);
 gl.uniform1f(u.uAura,p.aura??.65);
 gl.uniform1i(u.uWaveCount,p.waves?.count||0);
 if(p.waves?.count)gl.uniform4fv(u['uWaves[0]'],p.waves.data);
 gl.uniform1i(u.uArcCount,p.arcs?.count||0);
 if(p.arcs?.count){gl.uniform4fv(u['uArcs[0]'],p.arcs.segments);gl.uniform2fv(u['uArcStyles[0]'],p.arcs.styles);}
 gl.uniform1f(u.uEffect,p.effect==='fire'?-1:p.effect==='genie'?8:p.effect==='firefly'?7:p.effect==='frost'?5:p.effect==='fragment'?4:p.effect==='wave'?3:p.effect==='shadow'?2:p.effect==='electric'?1:0);gl.uniform1f(u.uWind,p.wind);gl.uniform1f(u.uOpacity,p.opacity);gl.uniform1f(u.uGlow,p.glow);gl.uniform1f(u.uScale,placement.scale);gl.uniform3fv(u.uColor,p.color);
 if(p.effect==='frost'&&p.fragments.count){gl.uniform1f(u.uEffect,6);gl.drawArrays(gl.TRIANGLES,0,3);gl.uniform1f(u.uEffect,5);}
 if(['genie','fire'].includes(p.effect)){gl.drawArrays(gl.TRIANGLES,0,3);gl.uniform1f(u.uEffect,9);gl.uniform3fv(u.uColor,p.sparkColor);}
 if(['fragment','frost','firefly','genie','fire'].includes(p.effect)){gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.drawArraysInstanced(gl.TRIANGLES,0,6,p.fragments.count);gl.disable(gl.BLEND);}
 else gl.drawArrays(gl.TRIANGLES,0,3);
 // Render into an explicit RGBA8 attachment, then copy only the completed tile.
 gl.bindFramebuffer(gl.READ_FRAMEBUFFER,r.framebuffer);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
 gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
 const outW=p.effect==='fire'?Math.min(MAX_RASTER,w):rw,outH=p.effect==='fire'?Math.min(MAX_RASTER,h):rh;
 gl.disable(gl.SCISSOR_TEST);
 gl.blitFramebuffer(0,0,rw,rh,0,0,outW,outH,gl.COLOR_BUFFER_BIT,p.effect==='fire'?gl.LINEAR:gl.NEAREST);
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.disable(gl.SCISSOR_TEST);
 return {canvas,x:0,y:canvas.height-outH,width:outW,height:outH};
}
// Startup compatibility probe: small GPU and Canvas readbacks per context creation ONLY.
// Check transparency AND uniform responsiveness before exposing this renderer to the HUD.
// A driver can compile/link successfully yet produce an opaque/constant surface.
function validateRenderer(r){
 const width=12,height=12,alpha=new Uint8Array(width*height);
 for(let y=4;y<8;y++)for(let x=4;x<8;x++)alpha[y*width+x]=255;
 const mask={width,height,texture:null,packed:packMask(alpha,buildDistanceField(alpha,width,height))};
 const placement={inverse:new Float32Array([.5,0,0,0,.5,0,-10,-14,1]),scale:2};
 const p={time:1,height:18,wind:1,density:5,opacity:.65,glow:.4,color:[.3,.85,.9]};
 const gl=r.gl,copy=document.createElement('canvas');
 const copyCtx=copy.getContext('2d');
 if(!copyCtx)throw Error('Autotest: Canvas 2D indisponible');
 try{
  const sample=(width)=>{
   const surface=drawGPU({canvas:{width,height:64}},mask,placement,p,r,-2);
   const pixels=new Uint8Array(surface.width*surface.height*4);
   gl.readPixels(0,0,surface.width,surface.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
   copy.width=surface.width;copy.height=surface.height;
   copyCtx.drawImage(surface.canvas,surface.x,surface.y,surface.width,surface.height,0,0,copy.width,copy.height);
   const copied=copyCtx.getImageData(0,0,copy.width,copy.height).data;
   let sum=0,max=0,copySum=0;for(let i=3;i<pixels.length;i+=4){sum+=pixels[i];copySum+=copied[i];max=Math.max(max,pixels[i]);}
   if(Math.abs(sum-copySum)>Math.max(32,sum*.03))throw Error('Autotest WebGL2: copie Canvas incorrecte — repli Canvas 2D');
   const corners=[3,(surface.width-1)*4+3,(surface.height-1)*surface.width*4+3,pixels.length-1];
   return {sum,max,transparent:corners.every(i=>pixels[i]===0&&copied[i]===0)};
  };
  for(const width of [64,96]){
  p.opacity=.65;const high=sample(width);p.opacity=.1;const low=sample(width);
  if(gl.getError()!==gl.NO_ERROR||!high.transparent||!low.transparent||high.max>200||low.sum<1||high.sum<low.sum*4)
   throw Error('Autotest WebGL2: transparence ou réglages incorrects — repli Canvas 2D');
  }
 }finally{gl.deleteTexture(mask.texture);}
}
// CPU-only repli: density traced against the SAME full mask, with a smaller raster.
// No WebGL readback, no contour polygon. Buffers are reused per destination canvas.
const fallbackBuffers=new WeakMap();
function drawCPU(ctx,mask,m,p,time){
 if(p.fragments&&!p.fragments.bins)prepareFragmentBins(p.fragments,p.glow);
 let buffer=fallbackBuffers.get(ctx.canvas);
 if(!buffer){const canvas=document.createElement('canvas');buffer={canvas,ctx:canvas.getContext('2d')};fallbackBuffers.set(ctx.canvas,buffer);}
 const w=ctx.canvas.width,h=ctx.canvas.height,ratio=p.effect==='fire'?rasterScale(time,w,h,192,65000):['wave','fragment','frost','firefly'].includes(p.effect)?rasterScale(time,w,h,512,300000):rasterScale(time,w,h,p.effect==='electric'?256:192,80000);
 const rw=Math.max(1,Math.round(w*ratio)),rh=Math.max(1,Math.round(h*ratio));
 if(buffer.canvas.width!==rw||buffer.canvas.height!==rh){buffer.canvas.width=rw;buffer.canvas.height=rh;buffer.pixels=buffer.ctx.createImageData(rw,rh);}
 if(!buffer.pixels)buffer.pixels=buffer.ctx.createImageData(rw,rh);
 const data=buffer.pixels.data,inv=m.inverse;
 const sample=(x,y,alpha=false,inverse=inv)=>{
  const qx=inverse[0]*x+inverse[3]*y+inverse[6],qy=inverse[1]*x+inverse[4]*y+inverse[7];
  if(alpha&&(qx<0||qy<0||qx>=mask.width||qy>=mask.height))return 0;
  const px=Math.max(.5,Math.min(mask.width-.5,qx)),py=Math.max(.5,Math.min(mask.height-.5,qy));
  const extra=Math.hypot(qx-px,qy-py);
  const ix=Math.floor(px-.5),iy=Math.floor(py-.5),fx=px-.5-ix,fy=py-.5-iy;
  const x0=Math.max(0,ix),x1=Math.min(mask.width-1,ix+1),y0=Math.max(0,iy),y1=Math.min(mask.height-1,iy+1);
  const field=alpha?mask.alpha:mask.distance;
  const a=field[y0*mask.width+x0],b=field[y0*mask.width+x1],c=field[y1*mask.width+x0],d=field[y1*mask.width+x1];
  const value=(a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy;
  return alpha?value/255:(value+extra)*m.scale;
 };
 const coreColor=[.69,.95,.92],unit=Math.max(12,p.height*.65),teal=p.color.map((v,c)=>v*.82+[.10,.90,.67][c]*.18);
 for(let y=0;y<rh;y++)for(let x=0;x<rw;x++){
  const sx=(x+.5)*w/rw,sy=(y+.5)*h/rh,mx=sx/unit,my=(sy+p.time*34)/unit;
  const occlusion=p.front?0:sample(sx,sy,true,p.occlusionInverse||inv);
  if(p.effect==='genie'){
   const [smoke,cloud]=genieField(sx,sy,p,sample),[energy,core]=fragmentField(sx,sy,p,Math.max(w/rw,h/rh));
   const spark=Math.min(.95,energy*p.opacity),a=spark+smoke*(1-spark),idx=(y*rw+x)*4;
   for(let c=0;c<3;c++)data[idx+c]=a?255*((p.sparkColor[c]*(1-core*.6)+[1,.97,.85][c]*core*.6)*spark+p.color[c]*(.65+.35*cloud)*smoke*(1-spark))/a:0;
   data[idx+3]=255*a*(1-occlusion);continue;
  }
  if(['wave','fragment','frost','firefly'].includes(p.effect)){
   let [energy,core]=['fragment','frost','firefly'].includes(p.effect)?fragmentField(sx,sy,p,Math.max(w/rw,h/rh)):magicWaveField(sx,sy,p,Math.max(w/rw,h/rh),sample(sx,sy)),idx=(y*rw+x)*4,white=[1,.97,.85];
   if(p.effect==='frost'&&p.fragments.count)energy+=frostAura(sx,sy,sample(sx,sy),p);
   for(let c=0;c<3;c++)data[idx+c]=255*(p.color[c]*(1-core*(p.effect==='fragment'?.52:.6))+white[c]*core*(p.effect==='fragment'?.52:.6));
   data[idx+3]=255*Math.min(.95,energy*p.opacity)*(1-occlusion);continue;
  }
  if(p.effect==='shadow'){
   const [alpha,cloud]=shadowField(sx,sy,p,sample,occlusion),idx=(y*rw+x)*4;
   for(let c=0;c<3;c++)data[idx+c]=255*p.color[c]*(.38+.86*cloud);
   data[idx+3]=255*alpha;continue;
  }
  if(p.effect==='electric'){
   let [energy,core]=electricField(sx,sy,sample(sx,sy),p,Math.max(w/rw,h/rh));
   const idx=(y*rw+x)*4,white=[.92,.97,1];
   if(p.effect==='frost'&&p.fragments.count)energy+=frostAura(sx,sy,sample(sx,sy),p);
   for(let c=0;c<3;c++)data[idx+c]=255*(p.color[c]*(1-core*.85)+white[c]*core*.85);
   data[idx+3]=255*Math.min(.95,energy*p.opacity)*(1-occlusion);continue;
  }
  if(p.effect==='fire'){
   if(occlusion>.995){data[(y*rw+x)*4+3]=0;continue;}
   let fuel=0;const turbulence=fbm(mx*2.7,my*1.5),curl=fbm(mx+7,my-p.time*.3);
   for(let i=0;i<12;i++){
    const age=i/11,drift=(Math.sin(my*2+curl*6+age*7)*.14+(turbulence-.5)*.42)*p.height*age*(.35+p.wind*.65);
    const dist=sample(sx+drift,sy+age*p.height),width=2+p.height*(.065*(1-age*.6)+.025);
    const detail=noise(mx*(3+p.density*.25)+age*1.7+curl,my*1.3+age*3);
    fuel+=Math.exp(-dist*dist/(width*width))*smoothstep(.18+age*.48,.75,detail+turbulence*.24)*Math.pow(1-age,.8)*.6;
   }
   const streak=fbm(mx*4.6+curl*1.8,my*1.45+turbulence);
   fuel*=.22+1.12*smoothstep(.25,.68,streak);
   const heat=smoothstep(.04,1.55,fuel),body=smoothstep(.06,.68,fuel),core=heat*heat*smoothstep(.22,.76,streak);
   const [sparkEnergy]=fragmentField(sx,sy,p,Math.max(w/rw,h/rh));
   const a=Math.min(.98,(body*(.78+.55*heat)+sparkEnergy*.95)*p.opacity)*(1-occlusion);
   const idx=(y*rw+x)*4;
   for(let c=0;c<3;c++)data[idx+c]=255*(p.color[c]*(.85+.35*heat)*(1-core*.8)+[1,.95,.65][c]*core*.8);
   data[idx+3]=255*a*(.8+.2*p.glow);continue;
  }
  const large=fbm(mx*1.8,my),curl=fbm(mx*1.17+4.2,my*1.17-p.time*.12);
  let density=0;
  for(let i=0;i<8;i++){
   const age=i/7,lateral=((large-.5)*p.height*.42*age+Math.sin(age*5+curl*5+p.time*.3)*p.height*.11*age)*p.wind;
   const dist=sample(sx+lateral,sy+age*p.height);
   const width=1.3+p.height/7*.46+age*p.height*.018;
   const detail=noise(mx*(2.5+p.density*.3)+curl*1.7+age*2.3,my*.85+age*1.4);
   density+=Math.exp(-dist*dist/(width*width))*smoothstep(.36+age*.27,.74,detail+large*.12)*Math.pow(1-age,1.1)*.60;
  }
  density*=1.6*smoothstep(.18,.59,fbm(mx*3.4+curl*1.4,my*1.6+large));
  const body=smoothstep(.045,.40,density),heat=smoothstep(.10,1.05,density);
  const flicker=.55+.45*fbm(mx*5.5+large*2,my*2.6+curl*2);
  const a=Math.min(.78,body*Math.min(1,.56+.72*heat)*p.opacity*(1-occlusion*.96))*(.88+.12*p.glow)*flicker;
  const idx=(y*rw+x)*4,blend=smoothstep(0,.65,heat),core=heat*heat*p.glow*.88;
  for(let c=0;c<3;c++){const color=p.color[c]*.36*(1-blend)+teal[c]*blend;data[idx+c]=255*(color*(1-core)+coreColor[c]*core);}
  data[idx+3]=255*a;
 }
 buffer.ctx.putImageData(buffer.pixels,0,0);return {canvas:buffer.canvas,x:0,y:0,width:rw,height:rh};
}

// Warm both portrait states before a speech transition; never freeze their placement.
export function preparePortraitMask(img,onReady){
 if(!img?.complete||!img.naturalWidth)return;
 const src=img.currentSrc||img.src;
 if(!masks.has(src))touch();
 const entry=masks.get(src)||getMask(img);
 if(!onReady)return;
 const ready=()=>{
  if(entry.state==='ready'&&(img.currentSrc||img.src)===src)onReady(entry);
 };
 if(entry.state==='loading')entry.probe.addEventListener('load',ready,{once:true});
 else ready();
}

/** Read-only shared source for future effects; never cache its screen placement. */
export function getPortraitEffectSource(ctx,img,layer={}){
 if(!img?.complete||!img.naturalWidth)return {state:'image-loading',backend:'none'};
 touch();
 const mask=getMask(img);
 if(mask.state!=='ready')return {state:mask.state,backend:'none',detail:mask.error||'Chargement du masque alpha'};
 const placement=maskPlacement(img,ctx.canvas,mask,Number(layer.offsetX)||0,Number(layer.offsetY)||0);
 if(!placement)return {state:'layout-zero',backend:'none'};
 const occlusionPlacement=maskPlacement(img,ctx.canvas,mask);
 if(!occlusionPlacement)return {state:'layout-zero',backend:'none'};
 return {state:'ready',mask,placement,occlusionPlacement};
}

// Compatibility alias; new portrait effects use the shared API below.
export const prepareSpectralMask=preparePortraitMask;
export function drawFireAuraHD(ctx,time,layer,img,speaking=false){if(ctx.globalAlpha<.001)return {state:'ready',backend:'skipped'};return drawPortraitEffectHD(ctx,time,layer,img,speaking,'fire');}
export function drawSpectralBorderHD(ctx,time,layer,img,speaking=false){
 return drawPortraitEffectHD(ctx,time,layer,img,speaking,'flames');
}
export function drawGenieMirageHD(ctx,time,layer,img,speaking=false){return drawPortraitEffectHD(ctx,time,layer,img,speaking,'genie');}
export function drawFirefliesHD(ctx,time,layer,img,speaking=false){return drawPortraitEffectHD(ctx,time,layer,img,speaking,'firefly');}
export function drawLivingFrostHD(ctx,time,layer,img,speaking=false){return drawPortraitEffectHD(ctx,time,layer,img,speaking,'frost');}
export function drawDisintegrationHD(ctx,time,layer,img,speaking=false){
 return drawPortraitEffectHD(ctx,time,layer,img,speaking,'fragment');
}
export function drawMagicWaveHD(ctx,time,layer,img,speaking=false){
 return drawPortraitEffectHD(ctx,time,layer,img,speaking,'wave');
}
export function drawLivingShadowHD(ctx,time,layer,img,speaking=false){
 return drawPortraitEffectHD(ctx,time,layer,img,speaking,'shadow');
}
export function drawElectricAuraHD(ctx,time,layer,img,speaking=false){
 return drawPortraitEffectHD(ctx,time,layer,img,speaking,'electric');
}
/** Shared alpha loading, SDF, placement, rendering and lifecycle for portrait effects. */
function drawPortraitEffectHD(ctx,time,layer,img,speaking,effect){
 if(!img?.complete||!img.naturalWidth)return {state:'image-loading',backend:'none'};
 touch();
 if(mode==='legacy'&&effect==='flames'){
  const t=ctx.getTransform(),points=portraitSilhouette(img,ctx.canvas,t.e,t.f);
  drawSpectralContour(ctx,time,layer,speaking,points);stats.lastBackend='legacy';
  return {state:points?'ready':'loading',backend:'legacy'};
 }
 const prepared=getPortraitEffectSource(ctx,img,layer);
 if(prepared.state!=='ready'){if(effect==='fragment')clearPortraitErosion(img);return prepared;}
 const {mask,placement,occlusionPlacement}=prepared;
 const p=parameters(layer,time,speaking,mask,placement,effect);
 if(effect==='fire')p.time*=2.4;
 // Both planes emit from the silhouette. Only the back plane is hidden by it.
 p.front=layer.plane==='front';
 p.occlusionInverse=occlusionPlacement.inverse;
 if(effect==='electric')p.arcs=buildElectricArcs(mask,placement,p);
 if(effect==='fragment'){
  p.fragments=buildFragments(mask,placement,p,mode!=='auto');
  const erosionSignature=`${p.fragmentDepth}|${p.fragmentIntensity}|${p.density}`;
  if(layer._erosionImages)queuePortraitErosion(layer._erosionImages,img,mask,p.fragments,ctx.globalAlpha*p.opacity,layer.id,erosionSignature);
  else applyPortraitErosion(img,mask,p.fragments,ctx.globalAlpha*p.opacity,erosionSignature);
 }
 if(effect==='fire'){p.sparkColor=p.color.map((v,i)=>v*.65+[1,.95,.65][i]*.35);p.curl=.6;}
 if(['genie','fire'].includes(effect))p.fragments=buildGenieSparks(mask,placement,p,mode!=='auto');
 if(effect==='firefly')p.fragments=buildFireflies(mask,placement,p,mode!=='auto');
 if(effect==='frost')p.fragments=buildFrost(mask,placement,p,mode!=='auto');
 if(effect==='wave')p.waves=buildMagicWaves(mask,placement,p);
 let r=mode==='auto'?getRenderer():null,source;
 const start=performance.now();
 try{source=r?drawGPU(ctx,mask,placement,p,r,time):drawCPU(ctx,mask,placement,p,time);}
 catch(error){stats.lastError=String(error);unavailable=true;r=null;source=drawCPU(ctx,mask,placement,p,time);}
 const submitted=performance.now();
 ctx.save();ctx.resetTransform();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(source.canvas,source.x,source.y,source.width,source.height,0,0,ctx.canvas.width,ctx.canvas.height);ctx.restore();
 const copyMs=performance.now()-submitted;
 stats.renderSubmitMs+=submitted-start;stats.copySubmitMs+=copyMs;
 if(r){stats.webglRenderSubmitMs+=submitted-start;stats.webglCopySubmitMs+=copyMs;}else stats.canvasRenderMs+=submitted-start;
 stats.draws++;stats[r?'webglDraws':'canvasDraws']++;stats.lastBackend=r?'webgl2':'canvas2d';
 return {state:'ready',backend:stats.lastBackend};
}
/** Shared GPU submission. False requests the caller's Canvas fallback. */
export function drawEmberBatchHD(ctx,time,data,count){
 if(!count)return true;
 touch();
 const r=mode==='auto'?getRenderer():null;
 if(r&&!r.embersFailed){
  try{
   const source=drawEmberGPU(r,ctx,data,count,rasterScale(time,ctx.canvas.width,ctx.canvas.height));
   ctx.save();
   try{ctx.resetTransform();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    ctx.drawImage(source.canvas,source.x,source.y,source.width,source.height,0,0,ctx.canvas.width,ctx.canvas.height);
   }finally{ctx.restore();}
   stats.emberWebglDraws++;stats.lastEmberBackend='webgl2';return true;
  }catch(error){r.embersFailed=true;stats.lastError=String(error);}
 }
 stats.emberCanvasDraws++;stats.lastEmberBackend='canvas2d';return false;
}

export const spectralHDControl={
 setMode(value){if(!['auto','canvas','legacy'].includes(value))throw Error('Mode: auto, canvas ou legacy');dispose();mode=value;stats.lastBackend='none';stats.lastError='';},
 dispose,
 resetMetrics(){for(const key of ['emberWebglDraws','emberCanvasDraws','draws','webglDraws','canvasDraws','renderSubmitMs','copySubmitMs','webglRenderSubmitMs','webglCopySubmitMs','canvasRenderMs'])stats[key]=0;},
 metrics(){return {...stats,mode,masks:masks.size,contexts:renderer?1:0,meanRenderSubmitMs:stats.renderSubmitMs/(stats.draws||1),meanCopySubmitMs:stats.copySubmitMs/(stats.draws||1)};}
};
// Explicit prototype diagnostic/rollback switch; no profile/schema/UI migration.
if(typeof window!=='undefined'){
 window.MaskymaSpectralHD=spectralHDControl;
 window.addEventListener('pagehide',dispose);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)dispose();});
}
