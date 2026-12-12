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
   const speaking=card.classList.contains('rp-speaking'),idle=card.querySelector('.rp-image-idle'),voice=card.querySelector('.rp-image-speaking'),glow=card.querySelector('.rp-glow');
   lastCard=card;lastSpeaking=speaking;
   const amount=n=>number(n+'Intensity',50)/100,speed=n=>number(n+'Speed',100,10,1000)/100;
   const animations={bounce:[.65,'ease-in-out infinite alternate'],shake:[.18,'linear infinite'],pop:[.42,'cubic-bezier(.2,.9,.3,1.35) both'],tilt:[.7,'ease-in-out infinite alternate'],slide:[.65,'ease-in-out infinite alternate']};
   let speech='none';for(const [name,[duration,timing]] of Object.entries(animations))if(on(name)){const suffix=!on('zoom')&&['bounce','shake'].includes(name)?'-nozoom':'';speech=`rp-${name}${suffix} ${duration/speed(name)}s ${timing}`;}
   put(voice,'animation',speaking?speech:'none');put(voice,'transform',`scale(${on('zoom')?1.08:1})`);
   put(idle,'animation',on('breathing')&&!speaking?`rp-breathing ${3.6/speed('breathing')}s ease-in-out infinite`:'none');
   put(card,'animation',on('float')?`rp-float ${3/speed('float')}s ease-in-out infinite`:'none');
   for(const [key,value] of Object.entries({'--rp-shake-x':`${8*amount('shake')}px`,'--rp-slide-x':`${10*amount('slide')}px`,'--rp-tilt-deg':`${5*amount('tilt')}deg`,'--rp-pop-min':String(1.08-.18*amount('pop')),'--rp-pop-max':String(1.08+.12*amount('pop')),'--rp-breathing-max':String(.96+.045*amount('breathing')),'--rp-float-y':`${-12*amount('float')}px`,'--rp-glow-pulse-low':String(.12+.30*amount('glowPulse'))}))put(card,key,value);
   const color=field('profileHaloColor')?.value;if(/^#[0-9a-f]{6}$/i.test(color||''))put(card,'--rp-halo',color);
   const pulse=field('glowPulseColor')?.value;if(/^#[0-9a-f]{6}$/i.test(pulse||''))put(card,'--rp-glow-pulse-color',pulse);
   put(card,'--rp-halo-opacity',String(number('profileHaloIntensity',60)/100));put(card,'--rp-halo-mix',number('profileHaloIntensity',60)+'%');
   put(card,'--rp-halo-scale-idle',String(.8*number('profileHaloSize',100,50,200)/100));put(card,'--rp-halo-scale-active',String(1.16*number('profileHaloSize',100,50,200)/100));
   put(glow,'background',`radial-gradient(circle,color-mix(in srgb,var(${on('glowPulse')?'--rp-glow-pulse-color':'--rp-halo'}) var(--rp-halo-mix,60%),transparent),transparent 68%)`);
   put(glow,'display',on('glow')?'block':'none');put(glow,'animation',on('glowPulse')?`rp-glow-pulse ${2.2/speed('glowPulse')}s ease-in-out infinite`:'none');
   for(const node of [idle,voice,glow])put(node,'transition',on('transition')?'opacity 150ms ease, transform 150ms ease, filter 150ms ease':'none');
  }
  raf=requestAnimationFrame(frame);
 }
 function reset(){enabled=false;cancelAnimationFrame(raf);restore();}
 return {update(){changed=true;if(!enabled){enabled=true;frame();}},reset};
}
