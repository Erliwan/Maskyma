import {motionVariables} from './maskyma-motion.mjs';
// Shared in-memory layers for the local HUD. Never sent to other clients or persisted.
const backgrounds=new Map();
export const draftLayers=id=>backgrounds.get(id);
export function setDraftLayers(id,layers){if(id)backgrounds.set(id,structuredClone(layers));}
export function clearDraftLayers(id){backgrounds.delete(id);}

export function createLivePortraitDraft(panel,{userId,activeId}){
 let enabled=false,raf=0,changed=true,lastCard,lastSpeaking;const originals=new Map();
 const field=n=>panel.querySelector(`.rp-profile-editor [name="${n}"]`);
 const number=(n,f,min=0,max=100)=>Math.max(min,Math.min(max,Number(field(n)?.value??f)));
 const on=n=>!!field(n+'Enabled')?.checked;
 function put(node,key,value){
  if(!node)return;if(!originals.has(node))originals.set(node,new Map());const props=originals.get(node);
  if(!props.has(key))props.set(key,[node.style.getPropertyValue(key),node.style.getPropertyPriority(key)]);
  if(node.style.getPropertyValue(key)!==value)node.style.setProperty(key,value);
 }
 function restore(){for(const [node,props] of originals)for(const [key,[value,priority]] of props){if(value)node.style.setProperty(key,value,priority);else node.style.removeProperty(key);}originals.clear();lastCard=null;}
 const profileId=field('id');
 function frame(){
  if(!enabled||!panel.isConnected){reset();return;}
  const id=profileId?.value;
  if(!id||id!==activeId()){restore();raf=requestAnimationFrame(frame);return;}
  if(!changed&&lastCard?.isConnected&&lastCard.classList.contains('rp-speaking')===lastSpeaking){raf=requestAnimationFrame(frame);return;}
  if(!lastCard?.isConnected)restore();
  changed=false;
  for(const card of document.querySelectorAll('.rp-card[data-user-id]')){
   if(card.dataset.userId!==userId)continue;
   const speaking=card.classList.contains('rp-speaking');
   lastCard=card;lastSpeaking=speaking;
   const settings={glowEnabled:on('glow'),transitionEnabled:on('transition')};
   for(const name of ['zoom','bounce','shake','pop','tilt','slide','breathing','float','glowPulse']){
    settings[name+'Enabled']=on(name);
    settings[name+'Speed']=number(name+'Speed',100,5,1500);
    settings[name+'Intensity']=number(name+'Intensity',50,0,150);
   }
   for(const [key,value] of Object.entries(motionVariables(settings)))put(card,key,String(value));
   const color=field('profileHaloColor')?.value;if(/^#[0-9a-f]{6}$/i.test(color||''))put(card,'--rp-halo',color);
   const pulse=field('glowPulseColor')?.value;if(/^#[0-9a-f]{6}$/i.test(pulse||''))put(card,'--rp-glow-pulse-color',pulse);
   put(card,'--rp-halo-opacity',String(number('profileHaloIntensity',60)/100));put(card,'--rp-halo-mix',number('profileHaloIntensity',60)+'%');
   put(card,'--rp-halo-scale-idle',String(.8*number('profileHaloSize',100,50,200)/100));put(card,'--rp-halo-scale-active',String(1.16*number('profileHaloSize',100,50,200)/100));
  }
  raf=requestAnimationFrame(frame);
 }
 function reset(){enabled=false;cancelAnimationFrame(raf);restore();}
 return {update(){changed=true;if(!enabled){enabled=true;frame();}},reset};
}
