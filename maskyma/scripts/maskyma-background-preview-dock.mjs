// Local UI preference, independent of profile animation settings.
export function createBackgroundPreviewDock(panel,wrapper,stage,T,editor){
 const key=`maskyma.backgroundPreview.${globalThis.game?.world?.id||'world'}.${globalThis.game?.user?.id||'user'}`;
 let widthPreference=380;try{const saved=Number(localStorage.getItem(key+'.width'));if(Number.isFinite(saved)&&saved>=260)widthPreference=saved;}catch{}
 let open=false;try{open=localStorage.getItem(key)==='open';}catch{}
 const toggle=document.createElement('button');toggle.type='button';toggle.className='rp-background-preview-toggle';
 const animationTab=panel.querySelector('[data-editor-tab-panel="animations"]');
 const haloTab=panel.querySelector('[data-editor-tab-panel="halo"]');
 if(animationTab)(animationTab.querySelector(".rp-motion-heading")||animationTab).append(toggle);else wrapper.querySelector('.rp-background-heading').after(toggle);
 const haloToggle=haloTab?toggle.cloneNode(true):null;
 const haloHeading=document.createElement('div');
 haloHeading.className='rp-motion-heading';
 if(haloToggle){haloHeading.append(haloToggle);haloTab.prepend(haloHeading);haloTab.querySelector('[data-preview-animation="halo"]')?.remove();}
 const dock=document.createElement('aside');dock.className='rp-background-preview-dock';dock.setAttribute('aria-label',T('Aperçu du portrait','Portrait preview'));
 const header=document.createElement('header'),title=document.createElement('strong'),minimize=document.createElement('button');
 title.textContent=T('Aperçu du portrait','Portrait preview');minimize.type='button';minimize.textContent='−';minimize.setAttribute('aria-label',T('Réduire l’aperçu','Minimize preview'));
 const footer=document.createElement('footer');
 const testButton=panel.querySelector('[data-action="testAnimations"]');
 if(testButton){const hint=document.createElement('small');hint.textContent=T('maintenir pour activer','hold to activate');testButton.append(hint);footer.append(testButton);}
 const resize=document.createElement('button');resize.type='button';resize.className='rp-background-preview-resize';resize.textContent='◢';resize.setAttribute('aria-label',T('Redimensionner l’aperçu','Resize preview'));resize.title=T('Glisser pour redimensionner','Drag to resize');
 header.append(title,minimize);dock.append(header,stage,footer,resize);document.body.append(dock);
 // A manual popover escapes the main window's clipping while retaining theme
 // inheritance, form ownership and the existing live-edit listeners.
 editor.setAttribute('popover','manual');editor.classList.add('rp-background-settings-dock');
 editor.setAttribute('role','dialog');editor.setAttribute('aria-label',T('Réglages de l’animation','Animation settings'));
 // Keep the grip outside the scrolling content of the manual popover.
 const scroll=document.createElement('div');
 scroll.className='rp-background-settings-scroll';
 scroll.append(...editor.childNodes);
 const grip=resize.cloneNode(true);
 grip.className='rp-background-settings-resize';
 grip.title=T('Glisser pour régler la hauteur','Drag to adjust height');
 grip.setAttribute('aria-label',T('Régler la hauteur des réglages','Resize settings vertically'));
 editor.append(scroll,grip);
 const heightKey=key+'.settingsHeight';
 let heightPreference=0,heightDrag=null;
 try{
  const saved=Number(localStorage.getItem(heightKey));
  if(Number.isFinite(saved)&&saved>0)heightPreference=saved;
 }catch{}
 const saveHeight=()=>{try{localStorage.setItem(heightKey,String(heightPreference));}catch{}};
 function adjustHeight(height){
  const limit=innerHeight-editor.getBoundingClientRect().top-8;
  heightPreference=Math.min(Math.max(80,limit),Math.max(160,Math.round(height)));
  update();
 }
 grip.addEventListener('pointerdown',event=>{
  if(event.button!==0||heightDrag)return;
  event.preventDefault();event.stopPropagation();
  heightDrag={id:event.pointerId,y:event.clientY,height:editor.offsetHeight};
  grip.setPointerCapture(event.pointerId);
 });
 grip.addEventListener('pointermove',event=>{
  if(heightDrag?.id===event.pointerId)adjustHeight(heightDrag.height+event.clientY-heightDrag.y);
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(type,event=>{
  if(heightDrag?.id!==event.pointerId)return;
  heightDrag=null;
  if(heightPreference)saveHeight();
 });
 grip.addEventListener('keydown',event=>{
  if(!['ArrowDown','ArrowUp'].includes(event.key))return;
  event.preventDefault();event.stopPropagation();
  adjustHeight(editor.offsetHeight+(event.key==='ArrowDown'?20:-20));saveHeight();
 });
 const hideSettings=()=>{if(editor.matches(':popover-open'))editor.hidePopover();};
 let drag=null;
 const saveSize=()=>{try{localStorage.setItem(key+'.width',String(widthPreference));}catch{}};
 resize.addEventListener('pointerdown',event=>{if(event.button!==0)return;event.preventDefault();drag={x:event.clientX,y:event.clientY,width:dock.offsetWidth};resize.setPointerCapture(event.pointerId);});
 resize.addEventListener('pointermove',event=>{if(!drag)return;const dx=event.clientX-drag.x,dy=(event.clientY-drag.y)*9/5;widthPreference=Math.max(260,Math.min(innerWidth-16,drag.width+(Math.abs(dx)>Math.abs(dy)?dx:dy)));update();});
 for(const type of ['pointerup','pointercancel','lostpointercapture'])resize.addEventListener(type,()=>{if(drag){drag=null;saveSize();}});
 resize.addEventListener('keydown',event=>{const delta={ArrowRight:20,ArrowDown:20,ArrowLeft:-20,ArrowUp:-20}[event.key];if(!delta)return;event.preventDefault();widthPreference=Math.max(260,Math.min(innerWidth-16,widthPreference+delta));saveSize();update();});
 function update(){
  const host=getComputedStyle(panel).position==='fixed'?panel:panel.closest('.window-app,.application')||panel;
  const anchors=animationTab?[animationTab,haloTab].filter(Boolean):[wrapper];
  const visible=anchors.some(el=>el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden')&&getComputedStyle(host).visibility!=='hidden';
  const wasVisible=!dock.hidden;dock.hidden=!open||!visible;
  if(dock.hidden&&wasVisible)panel.dispatchEvent(new Event('maskyma:stop-preview-test'));
  const label=open?T('Réduire l’aperçu','Minimize preview'):T('Ouvrir l’aperçu','Open preview');
  for(const button of [toggle,haloToggle].filter(Boolean)){
   if(button.textContent!==label)button.textContent=label;
   if(button.getAttribute('aria-expanded')!==String(open))button.setAttribute('aria-expanded',String(open));
  }
  const settingsVisible=!editor.hidden&&!wrapper.closest("[hidden]")&&visible&&open&&(!animationTab||animationTab.getClientRects().length>0);
  if(!settingsVisible)hideSettings();
  if(dock.hidden)return;
  dock.style.maxHeight=settingsVisible?'42vh':'calc(100vh - 16px)';
  const rect=host.getBoundingClientRect(),width=Math.min(widthPreference,Math.max(180,innerWidth-16),Math.max(260,(innerHeight-130)*9/5));
  dock.style.width=`${width}px`;dock.style.left=`${Math.max(8,Math.min(rect.right+8,innerWidth-width-8))}px`;
  dock.style.top=`${Math.max(8,Math.min(rect.top,innerHeight-dock.offsetHeight-(settingsVisible?Math.min(280,innerHeight*.4):0)-16))}px`;
  if(settingsVisible){
   editor.style.width=`${width}px`;editor.style.left=dock.style.left;
   const top=dock.getBoundingClientRect().bottom+8;
   editor.style.top=`${top}px`;editor.style.maxHeight=`${Math.max(80,innerHeight-top-8)}px`;
   editor.style.height=heightPreference?heightPreference+'px':'auto';
   if(!editor.matches(':popover-open'))editor.showPopover();
  }
  dock.style.zIndex=String(Math.max(100,parseInt(getComputedStyle(host).zIndex)||100,parseInt(getComputedStyle(panel).zIndex)||100)+1);
 }
 function setOpen(value){open=value;try{localStorage.setItem(key,open?'open':'closed');}catch{}update();}
 toggle.addEventListener('click',()=>setOpen(!open));haloToggle?.addEventListener('click',()=>setOpen(!open));minimize.addEventListener('click',()=>setOpen(false));
 update();
 return {update,setOpen,isVisible:()=>!dock.hidden,setExpandedEffects:value=>dock.classList.toggle('rp-electric-preview',value),dispose(){hideSettings();dock.remove();toggle.remove();haloHeading.remove();}};
}
