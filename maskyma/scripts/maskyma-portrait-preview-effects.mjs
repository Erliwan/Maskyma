// One portrait transform for all preview effects: the shared alpha/SDF renderer
// reads this same image and its matrix, including rotation, on every frame.
export function createPortraitPreviewEffects(panel,image){
 const stage=image.parentElement,halo=document.createElement('div');
 halo.className='rp-portrait-preview-halo';stage.insertBefore(halo,image);
 const speech=['zoom','bounce','shake','pop','tilt','slide'];
 let selected='',lastSpeaking=false,initialized=false,transitionStart=-Infinity,popStart=-Infinity,focusStart=null;
 let oldScale=.96,oldBrightness=.72,oldSaturation=.85;
 const field=name=>panel.querySelector(`.rp-profile-editor [name="${name}"]`);
 const number=(name,fallback,min,max)=>Math.max(min,Math.min(max,Number(field(name)?.value??fallback)));
 const color=(name,fallback)=>/^#[0-9a-f]{6}$/i.test(field(name)?.value||'')?field(name).value:fallback;
 function focus(name){selected=selected===name?'':name;focusStart=null;popStart=-Infinity;}
 function effectiveSpeaking(time,held){if(focusStart===null)focusStart=time;return held||(selected==='transition'&&Math.floor((time-focusStart)/1.2)%2===1);}
 panel.addEventListener('maskyma:stop-preview-test',()=>{selected='';});
 panel.addEventListener('click',event=>{if(event.target.closest('[data-edit-id],[data-editor-tab]'))selected='';});
 panel.querySelector('.rp-profile-editor')?.addEventListener('rp-profile-animation-values-loaded',()=>{selected='';});
 function update(time,speaking,displayScale=1){
  const enabled=name=>selected===name||Boolean(field(name+'Enabled')?.checked)&&(!speech.includes(name)||speaking);
  const transition=enabled('transition');
  const zoom=enabled('zoom')?1+.0016*number('zoomIntensity',50,0,150):1;
  const targetScale=selected==='zoom'||speaking?zoom:.96;
  const targetBrightness=speaking?1.08:.72,targetSaturation=speaking?1.1:.85;
  if(speaking!==lastSpeaking){
   if(speaking)popStart=time;
   transitionStart=initialized&&transition?time:-Infinity;
  }
  if(selected==='pop'&&popStart===-Infinity)popStart=time;
  if(!transition)transitionStart=-Infinity;
  const progress=Math.min(1,Math.max(0,(time-transitionStart)*number("zoomSpeed",100,5,1500)/15)),ease=progress*progress*(3-2*progress);
  let x=0,y=0,scale=oldScale+(targetScale-oldScale)*ease,angle=0;
  const brightness=oldBrightness+(targetBrightness-oldBrightness)*ease,saturation=oldSaturation+(targetSaturation-oldSaturation)*ease;
  const opacity=transition?Math.min(1,Math.max(0,(time-transitionStart)/.12)):1;
  if(progress===1){oldScale=targetScale;oldBrightness=targetBrightness;oldSaturation=targetSaturation;}
  initialized=true;
  const filters=[`brightness(${brightness}) saturate(${saturation})`];
  for(const name of [...speech,'breathing','float','glowPulse']){
   if(!enabled(name))continue;
   const amount=number(name+'Intensity',50,0,150)/100,speed=number(name+'Speed',100,5,1500)/100;
   const phase=time*Math.PI*speed,wave=(1-Math.cos(phase))/2;
   if(name==='breathing'&&!speaking)scale=.96+.045*amount*(1-Math.cos(time*2*Math.PI*speed/3.6))/2;
   if(name==='pop'){
    const phase=Math.min(1,Math.max(0,(time-popStart)/(.42/speed)));
    const min=zoom*(1-.18*amount),max=zoom*(1+.12*amount);
    const t=phase<.7?phase/.7:(phase-.7)/.3,e=t*t*(3-2*t);
    scale=phase<.7?min+(max-min)*e:max+(zoom-max)*e;
   }
   if(['bounce','float'].includes(name))y-=amount*12*wave;
   if(name==='tilt')angle+=amount*10*Math.sin(phase);
   if(name==='slide')x+=amount*12*Math.sin(phase);
   if(name==='shake'){x+=amount*8*Math.sin(phase*17);y+=amount*3*Math.sin(phase*23);angle+=amount*2*Math.sin(phase*13);}
   if(name==='glowPulse')filters.push(`drop-shadow(0 0 ${amount*14*wave}px ${color('glowPulseColor','#50beff')})`);
  }
  lastSpeaking=speaking;
  image.style.transform=`translateX(-50%) translate(${x*displayScale}px,${y*displayScale}px) rotate(${angle}deg) scale(${scale})`;
  image.style.filter=filters.join(' ');image.style.opacity=String(opacity);
  const haloTab=panel.querySelector('[data-editor-tab-panel="halo"]');
  const inspectHalo=selected==='halo'||Boolean(haloTab&&!haloTab.hidden);
  const show=(field('glowEnabled')?.checked||selected==='halo')&&(speaking||inspectHalo);
  const intensity=number('profileHaloIntensity',60,0,100)/100,size=number('profileHaloSize',100,50,200)/100;
  halo.style.transition=transition?'opacity 160ms ease,transform 160ms ease':'none';
  halo.style.opacity=String(show?intensity:0);
  halo.style.background=`radial-gradient(ellipse,${color('profileHaloColor','#50beff')},transparent 68%)`;
  halo.style.transform=`scale(${size*(speaking?1.16:.8)})`;
  for(const button of panel.querySelectorAll('[data-preview-animation]')){const value=String(button.dataset.previewAnimation===selected);if(button.getAttribute('aria-pressed')!==value)button.setAttribute('aria-pressed',value);}
 }
 return {update,focus,effectiveSpeaking};
}
