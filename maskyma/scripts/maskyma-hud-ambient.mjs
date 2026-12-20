import {createTriggers,triggerSettings,styleTrigger} from './maskyma-triggers.mjs';
import {draftLayers} from './maskyma-live-draft.mjs';
import {createAnimationSync,normalizeSyncGroup} from './maskyma-animation-sync.mjs';
import {drawExpressionEmotes,normalizeEmote} from './maskyma-emotes.mjs';
import {drawBrokenMirror} from './maskyma-mirror.mjs';
import {ambientLayout} from './maskyma-ambient-layout.mjs';
import {finishPortraitErosionFrame} from './maskyma-portrait-erosion.mjs';
import {isPortraitEffect,FLAME_LIMITS,flameSpeechOpacity} from './maskyma-flame-settings.mjs';
import {drawFireAuraHD,drawGenieMirageHD,drawFirefliesHD,drawLivingFrostHD,drawDisintegrationHD,drawMagicWaveHD,drawLivingShadowHD,drawElectricAuraHD,drawSpectralBorderHD,preparePortraitMask} from './maskyma-spectral-hd.mjs';
import {drawEmbers,drawSpeechEmbers} from './maskyma-embers.mjs';
import {drawSimpleMelody,drawSpeechMelody} from './maskyma-simple-melody.mjs';

import {drawEffect} from './maskyma-ambient-lab.mjs';
const MODULE='reactive-portraits';
const FLAG='ambientBackgroundAnimations';
const VALID=new Set(['expression-emotes','melody','embers','flames-border','fire-aura','broken-mirror','magic-wave','genie-mirage','fireflies','living-frost','disintegration','runes','nature','shadows','crystals','wings','eclipse','rift','stars','gears','lightning','water','feathers']);
const hex=x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,Number(x)||a));
const instances=new Map();
const timeline=createTriggers();
let replay=false, pendingToken='';
document.addEventListener('maskyma:replay',()=>{replay=true;});
Hooks.on('controlToken',(token,controlled)=>{
 pendingToken=controlled ? game.actors.get(token.document?.actorId)?.getFlag(MODULE,'tokenPortraitProfiles')?.[game.user.id] || '' : '';
});
const speechOpacity=new WeakMap();
const synchronization=new WeakMap();
const speechParticles=new WeakMap();
let raf=0, last=0, lastProfile='', layers=[], lastSignature='', destroyed=false;
function activeProfile(){
  return String(game?.user?.getFlag?.(MODULE,'activeProfileId')||'');
}
let layout = null;
function readLayers(){
 const id=activeProfile();
 const saved=game?.user?.getFlag?.(MODULE,FLAG);
 const raw=draftLayers(id)??(Array.isArray(saved?.[id])?saved[id]:[]);
 const signature=JSON.stringify(raw);
 if(id===lastProfile&&signature===lastSignature)return;
 lastProfile=id;lastSignature=signature;
 // Dimensions depend only on the normalized layers, never on the speech clock.
 layout=null;
 layers=raw.slice(0,20).filter(x=>VALID.has(x?.type)).map(x=>({
  ...normalizeEmote(x),syncGroup:normalizeSyncGroup(x.syncGroup),id:x.id,type:x.type,plane:x.plane==='front'?'front':'back',enabled:x.enabled!==false,density:clamp(x.density,1,10),
  speed:clamp(x.speed,1,x.type==='expression-emotes'?100:10),densityPercent:clamp(x.densityPercent??100,25,isPortraitEffect(x.type)?FLAME_LIMITS.densityPercent:500),speedPercent:clamp(x.speedPercent??100,25,isPortraitEffect(x.type)?FLAME_LIMITS.speedPercent:300),noteSize:clamp(x.noteSize??100,50,200),
  trigger:triggerSettings(x.trigger),activation:['always','only','voice','entry'].includes(x.activation)?x.activation:'always',
  offsetX:Math.max(-360,Math.min(360,Number(x.offsetX)||0)),
  offsetY:Math.max(-200,Math.min(200,Number(x.offsetY)||0)),color:hex(x.color)?x.color:x.type==='broken-mirror'?'#b9dfff':x.type==='fire-aura'?'#ff6b16':x.type==='genie-mirage'?'#62d6d0':x.type==='fireflies'?'#d7f580':x.type==='living-frost'?'#b5e9ff':x.type==='magic-wave'?'#e9b95b':x.type==='shadows'?'#211a2c':'#74c9ee',
  colors:Array.isArray(x.colors)?x.colors.filter(hex).slice(0,6):null,
  extensionTop:Math.max(0,Math.min(isPortraitEffect(x.type)?800:400,Number(x.extensionTop??200))),
  extensionSide:Math.max(0,Math.min(isPortraitEffect(x.type)?400:200,Number(x.extensionSide??60))),
  ending:['fade','pop','mixed'].includes(x.ending)?x.ending:'mixed',
  fadeStart:Math.max(10,Math.min(90,Number(x.fadeStart??70))),
  wind:Math.max(0,Math.min(100,Number(x.wind??25))),glow:Math.max(0,Math.min(100,Number(x.glow??55))),
  waveAura:Math.max(0,Math.min(100,Number(x.waveAura??65))),
  fragmentSize:Math.max(0,Math.min(400,Number(x.fragmentSize??100))),fragmentIntensity:Math.max(0,Math.min(100,Number(x.fragmentIntensity??65))),fragmentDepth:Math.max(0,Math.min(100,Number(x.fragmentDepth??25))),
  mirrorSize:Math.max(0,Math.min(400,Number(x.mirrorSize??100))),mirrorRotation:Math.max(0,Math.min(300,Number(x.mirrorRotation??100))),mirrorReflection:Math.max(0,Math.min(100,Number(x.mirrorReflection??75))),mirrorRange:clamp(x.mirrorRange??160,50,600),mirrorOpacity:clamp(x.mirrorOpacity??65,10,100),mirrorGlow:Math.max(0,Math.min(100,Number(x.mirrorGlow??40))),
  frostSize:Math.max(0,Math.min(400,Number(x.frostSize??100))),
  genieWidth:Math.max(25,Math.min(300,Number(x.genieWidth??100))),genieCurl:Math.max(0,Math.min(300,Number(x.genieCurl??100))),genieMirage:Math.max(0,Math.min(100,Number(x.genieMirage??65))),genieSparkColor:/^#[0-9a-f]{6}$/i.test(x.genieSparkColor||'')?x.genieSparkColor:'#ffd578',genieHeight:clamp(x.genieHeight??160,50,FLAME_LIMITS.height),genieOpacity:clamp(x.genieOpacity??65,10,100),genieGlow:Math.max(0,Math.min(100,Number(x.genieGlow??40))),
  fireflySize:Math.max(0,Math.min(400,Number(x.fireflySize??100))),fireflyRange:clamp(x.fireflyRange??160,50,FLAME_LIMITS.height),fireflyOpacity:clamp(x.fireflyOpacity??65,10,100),fireflyGlow:Math.max(0,Math.min(100,Number(x.fireflyGlow??40))),
  frostHeight:clamp(x.frostHeight??160,50,FLAME_LIMITS.height),frostOpacity:clamp(x.frostOpacity??65,10,100),frostGlow:Math.max(0,Math.min(100,Number(x.frostGlow??40))),
  fragmentTravel:clamp(x.fragmentTravel??160,50,FLAME_LIMITS.height),fragmentOpacity:clamp(x.fragmentOpacity??65,10,100),fragmentGlow:Math.max(0,Math.min(100,Number(x.fragmentGlow??40))),
  waveLength:clamp(x.waveLength??160,50,FLAME_LIMITS.height),waveOpacity:clamp(x.waveOpacity??65,10,100),waveGlow:Math.max(0,Math.min(100,Number(x.waveGlow??40))),
  shadowHeight:clamp(x.shadowHeight??x.flameHeight??160,50,FLAME_LIMITS.height),shadowOpacity:clamp(x.shadowOpacity??x.flameOpacity??65,10,100),shadowSoftness:Math.max(0,Math.min(100,Number(x.shadowSoftness??x.flameGlow??40))),
  arcLength:clamp(x.arcLength??x.flameHeight??160,50,FLAME_LIMITS.height),arcOpacity:clamp(x.arcOpacity??x.flameOpacity??65,10,100),arcGlow:Math.max(0,Math.min(100,Number(x.arcGlow??x.flameGlow??40))),
  emberSize:Math.max(25,Math.min(300,Number(x.emberSize??100))),emberPalette:x.emberPalette==='natural'?'natural':'custom',flameHeight:clamp(x.flameHeight??160,50,FLAME_LIMITS.height),flameOpacity:clamp(x.flameOpacity??65,10,100),flameGlow:clamp(x.flameGlow??40,0,100)
 }));
}
function scan(){
 const localId=String(game?.user?.id||'');
 const visible=new Set();
 // Match both player and detached GM portrait containers, including rerendered cards.
 for(const card of document.querySelectorAll('.rp-card[data-user-id]')){
  if(card.dataset.userId!==localId)continue;
  if(!card.querySelector('.rp-image'))continue;
  visible.add(card);
  const previous=instances.get(card);
  if(previous?.canvas.isConnected)continue;
  if(previous){previous.canvas.remove();previous.front?.remove();instances.delete(card);}
  const canvas=document.createElement('canvas');
  canvas.width=360;canvas.height=280;canvas.className='rp-hud-ambient-canvas';
  canvas.setAttribute('aria-hidden','true');
  const front=document.createElement('canvas');
  front.width=360;front.height=280;front.className='rp-hud-ambient-canvas rp-hud-ambient-front';
  front.setAttribute('aria-hidden','true');
  card.insertBefore(canvas,card.querySelector('.rp-image'));
  card.append(front);
  instances.set(card,{canvas,ctx:canvas.getContext('2d'),front,frontCtx:front.getContext('2d')});
 }
 for(const [card,data] of instances){
  if(!card.isConnected||!visible.has(card)){finishPortraitErosionFrame(card,new Set());data.canvas.remove();data.front?.remove();instances.delete(card);}
 }
}
function setCanvasOffset(canvas,name,pixels){
 const value=pixels+'px';
 if(canvas.style.getPropertyValue(name)!==value)canvas.style.setProperty(name,value);
}
function canvasTokenMatches(root){
 const selected=globalThis.canvas?.tokens?.controlled;
 if(selected?.length!==1)return false;
 return game.actors.get(selected[0].document?.actorId)?.getFlag(MODULE,'tokenPortraitProfiles')?.[game.user.id]===root;
}
function frame(now){
 if(destroyed)return;
 raf=requestAnimationFrame(frame);
 const hasHD=layers.some(layer=>layer.enabled&&(isPortraitEffect(layer.type)||layer.type==='embers'));
 if(document.hidden){last=now;return;}
 if(!hasHD&&now-last<40)return;
 const elapsed=last?Math.max(0,now-last):0;
 last=now;
 readLayers();scan();
 for(const [card,{ctx,canvas,front,frontCtx}] of instances){
  if(!ctx || card.dataset.profile!==lastProfile)continue;
  const box=card.getBoundingClientRect();
  if(box.width<1||box.height<1)continue;
  const speaking=card.classList.contains('rp-speaking');
  const root=card.dataset.character || lastProfile;
  const linked=pendingToken===root && canvasTokenMatches(root);
  timeline.begin(now/1000,root,lastProfile,speaking,replay,linked);
  replay=false;
  if(linked)pendingToken='';
  if(layers.some(layer=>layer.enabled&&isPortraitEffect(layer.type))){
   preparePortraitMask(card.querySelector('.rp-image-idle'));
   preparePortraitMask(card.querySelector('.rp-image-speaking'));
  }
  layout ??= ambientLayout(layers);
  const {top,side,bottom,w,h}=layout;
  for(const c of [canvas,front]){
   if(c.width!==w)c.width=w;
   if(c.height!==h)c.height=h;
   setCanvasOffset(c,'--rp-ambient-top',top);
   setCanvasOffset(c,'--rp-ambient-side',side);
   setCanvasOffset(c,'--rp-ambient-bottom',bottom);
  }
  ctx.clearRect(0,0,w,h);
  frontCtx?.clearRect(0,0,w,h);
  let visible=false,frontVisible=false;
  let animationSync=synchronization.get(card);if(!animationSync){animationSync=createAnimationSync();synchronization.set(card,animationSync);}animationSync.begin(layers,now/1000);
  // Sample in list order to preserve group timing. Paint from the bottom layer up.
  const samples=[];
  const liveKeys=new Set();
  for(const layer of layers){
   if(!layer.enabled)continue;
   const sample=animationSync.sample(layer,speaking);
   samples.push(sample);
   liveKeys.add(sample.key);
  }
  for(const cache of [speechOpacity.get(card),speechParticles.get(card)])if(cache)for(const key of cache.keys())if(!liveKeys.has(key))cache.delete(key);
  const erosionImages=new Set();
  for(let i=samples.length-1;i>=0;i--){
   const synced=samples[i],layer=synced.layer;
   const mode=layer.activation||'always';
   const target=mode==='only'&&!speaking?0:1;
   const fades=speechOpacity.get(card)||new Map();
   speechOpacity.set(card,fades);
   const key=synced.key;
   const prior=fades.has(key)?fades.get(key):target;
   const alpha=layer.type==='expression-emotes'&&layer.activation==='only'&&!speaking?0:synced.opacity??(isPortraitEffect(layer.type)&&mode==='only'?flameSpeechOpacity(prior,speaking,elapsed):prior+(target-prior)*(1-Math.exp(-elapsed/180)));
   fades.set(key,alpha);
   const isSpeechMelody=['melody','embers'].includes(layer.type)&&mode==='only';
   // The speech-only emitter is not hidden on Idle: existing notes finish naturally.
   if(alpha<.01&&!isSpeechMelody)continue;
   const effect=timeline.sample(layer,synced.time);
   if(!effect || !effect.alpha)continue;
   synced.time=effect.time;
   const targetCtx=layer.plane==='front'?frontCtx:ctx;
   if(!targetCtx)continue;
   targetCtx.save();
   targetCtx.globalAlpha=isSpeechMelody?1:alpha;
   targetCtx.translate(side+(layer.offsetX||0),top+(layer.offsetY||0));
   styleTrigger(targetCtx,effect);
   let hasParticles=true;
   if(isSpeechMelody){
    let states=speechParticles.get(card);
    if(!states){states=new Map();speechParticles.set(card,states);}
    if(!states.has(key))states.set(key,{notes:[],nextSpawn:synced.time,wasSpeaking:false,sequence:0});
    hasParticles=layer.type==='embers'?drawSpeechEmbers(targetCtx,synced.time,layer,states.get(key),speaking):drawSpeechMelody(targetCtx,synced.time,layer,states.get(key),speaking);
   }else if(layer.type==='embers')drawEmbers(targetCtx,synced.time,layer);
   else if(isPortraitEffect(layer.type)){
    const img=card.querySelector(speaking?'.rp-image-speaking':'.rp-image-idle');
    if(layer.type==='expression-emotes')drawExpressionEmotes(targetCtx,synced.time,layer,img);
    else if(layer.type==='broken-mirror')drawBrokenMirror(targetCtx,synced.time,layer,img);
    else if(layer.type==='fire-aura')drawFireAuraHD(targetCtx,synced.time,layer,img);
    else if(layer.type==='genie-mirage')drawGenieMirageHD(targetCtx,synced.time,layer,img);
    else if(layer.type==='fireflies')drawFirefliesHD(targetCtx,synced.time,layer,img);
    else if(layer.type==='living-frost')drawLivingFrostHD(targetCtx,synced.time,layer,img);
    else if(layer.type==='disintegration')drawDisintegrationHD(targetCtx,synced.time,{...layer,_erosionImages:erosionImages},img);
    else if(layer.type==='magic-wave')drawMagicWaveHD(targetCtx,synced.time,layer,img);
    else if(layer.type==='shadows')drawLivingShadowHD(targetCtx,synced.time,layer,img);
    else if(layer.type==='lightning')drawElectricAuraHD(targetCtx,synced.time,layer,img);
    else drawSpectralBorderHD(targetCtx,synced.time,layer,img);
   }
   else if(layer.type==='melody')drawSimpleMelody(targetCtx,synced.time,layer);
   else drawEffect(targetCtx,layer.type,synced.time,0,layer.density,layer.color,
    {clear:false,background:false,portrait:false});
   targetCtx.restore();
   if(hasParticles){if(layer.plane==='front')frontVisible=true;else visible=true;}
  }
  finishPortraitErosionFrame(card,erosionImages);
  if(canvas.hidden!==!visible)canvas.hidden=!visible;
  if(front.hidden!==!frontVisible)front.hidden=!frontVisible;
 }
}
Hooks.once('ready',()=>{
 if(raf)return;
 document.addEventListener('maskyma:ambient-saved',()=>{
  lastProfile='';lastSignature='';readLayers();
 });
 raf=requestAnimationFrame(frame);
});
