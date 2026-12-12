// Unsaved UI state is local to this window; nothing here writes settings or flags.
export function installConfigDraft(panel,{fr=false,onPreview=()=>{},onReset=()=>{}}={}){
 const dirty=new Set(),revisions=new Map();let pending=null,disposed=false;
 const selectors={profile:'[data-action="saveProfile"]',appearance:'[data-action="saveAppearance"]',sensitivity:'[data-action="saveSensitivity"]',integrations:'[data-ms-action="save"]'};
 const paint=()=>{for(const [scope,selector] of Object.entries(selectors))for(const b of panel.querySelectorAll(selector)){b.classList.toggle('rp-unsaved',dirty.has(scope));if(dirty.has(scope))b.setAttribute('data-unsaved','true');else b.removeAttribute('data-unsaved');}};
 // Compare persisted controls only. Layer editors have their own normalized model.
 const baseline=new Map(), saving=new Map();
 function scopeOf(n){
  if(n.closest('.rp-background-animation-menu,.rp-background-editor,.rp-category-section,[data-expression-name]'))return;
  if(n.dataset.ms)return 'integrations';
  if(!n.name || ['id','profileHaloPicker','glowPulsePicker'].includes(n.name))return;
  if(n.closest('.rp-profile-editor'))return 'profile';
  if(n.name==='sensitivity')return 'sensitivity';
  if(!n.closest('[data-category-manager]'))return 'appearance';
 }
 function snapshot(scope){
  const values=[];
  for(const n of panel.querySelectorAll('input[name],select[name],textarea[name],[data-ms]')){
   if(scopeOf(n)!==scope)continue;
   const key=n.dataset.ms||n.name;
   let value=n.type==='checkbox'?n.checked:n.value;
   if(n.type==='number' && value!=='')value=n.valueAsNumber;
   if(/Color$/.test(key))value=value.trim().toLowerCase();
   values.push([key,value]);
  }
  const categories=scope==='profile' ? [...panel.querySelectorAll('[data-remove-category]')].map(n=>n.dataset.removeCategory).sort() : [];
  return {fields:JSON.stringify(values),categories:JSON.stringify(categories)};
 }
 function reconcile(scope){
  const saved=baseline.get(scope), current=snapshot(scope);
  const changed=saved.fields!==current.fields || saved.categories!==current.categories ||
    (scope==='profile' && panel.maskymaLayersDirty);
  if(changed)dirty.add(scope);else dirty.delete(scope);
  paint();
  if(scope==='profile'){if(changed)onPreview();else onReset();}
 }
 function mark(scope='profile'){
  revisions.set(scope,(revisions.get(scope)||0)+1);
  reconcile(scope);
 }
 function clean(scope){
  baseline.set(scope,snapshot(scope));
  dirty.delete(scope);paint();if(scope==='profile')onReset();
 }
 for(const scope of Object.keys(selectors))baseline.set(scope,snapshot(scope));
 // Global category renames/deletions are persisted independently of other profile edits.
 panel.maskymaSavedCategories=categories=>{
  baseline.get('profile').categories=JSON.stringify([...categories].sort());
  reconcile('profile');
 };
 panel.maskymaRefreshIntegrations=()=>clean('integrations');
 panel.addEventListener('maskyma:draft-changed',()=>mark());
 panel.maskymaDraftRevision=scope=>revisions.get(scope)||0;
 panel.maskymaBeginSave=scope=>{
  const revision=panel.maskymaDraftRevision(scope);
  saving.set(scope,{revision,values:snapshot(scope)});
  return revision;
 };
 panel.addEventListener('maskyma:settings-saved',e=>{
  const scope=e.detail?.scope||'profile', revision=e.detail?.revision;
  if(revision===undefined||revision===panel.maskymaDraftRevision(scope))clean(scope);
  else if(saving.get(scope)?.revision===revision){
   baseline.set(scope,saving.get(scope).values);
   reconcile(scope);
  }
  if(saving.get(scope)?.revision===revision)saving.delete(scope);
 });
 panel.addEventListener('maskyma:profile-editor-selected',e=>{
  if(!e.detail?.preserveDraft){panel.maskymaLayersDirty=false;clean('profile');}
  for(const card of panel.querySelectorAll('[data-edit-id]'))card.setAttribute('aria-current',String(card.dataset.editId===e.detail?.profileId));
 },true);
 function edited(e){
  const n=e.target;if(!n.matches?.('input,select,textarea'))return;
  const scope=scopeOf(n);
  if(scope)mark(scope);
  else if(n.name==='profileHaloPicker'||n.name==='glowPulsePicker')mark();
 }
 panel.querySelector('.rp-profile-editor')?.addEventListener('input',e=>{if(e.target===e.currentTarget)mark();});
 panel.addEventListener('input',edited);panel.addEventListener('change',edited);
 // Cancel the native step/select action, then scroll the nearest scrollable panel.
 panel.addEventListener('wheel',e=>{
  const control=e.target.closest?.('input,select,textarea');if(!control)return;
  e.preventDefault();e.stopImmediatePropagation();
  let n=control.parentElement;
  while(n){const css=getComputedStyle(n);if(/auto|scroll/.test(css.overflowY)&&n.scrollHeight>n.clientHeight){const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?n.clientHeight:1);const before=n.scrollTop;n.scrollTop+=dy;if(n.scrollTop!==before)break;}n=n.parentElement;}
 },{capture:true,passive:false});
 function confirmAction(message){
  if(pending)return Promise.resolve(false);
  pending=new Promise(resolve=>{
   const dialog=document.createElement('dialog');dialog.className='rp-unsaved-dialog';
   const text=document.createElement('p');text.textContent=message ?? (fr?'Des paramètres n’ont pas été enregistrés. Voulez-vous vraiment fermer le menu et abandonner ces modifications ?':'Some settings have not been saved. Do you really want to close the menu and discard these changes?');
   const yes=document.createElement('button'),cancel=document.createElement('button');yes.textContent=fr?'Oui':'Yes';cancel.textContent=fr?'Annuler':'Cancel';yes.type=cancel.type='button';
   const finish=value=>{dialog.close();dialog.remove();pending=null;resolve(value);};yes.onclick=()=>finish(true);cancel.onclick=()=>finish(false);dialog.addEventListener('cancel',e=>{e.preventDefault();finish(false);});dialog.append(text,yes,cancel);document.body.append(dialog);dialog.showModal();cancel.focus();
  });return pending;
 };
 panel.maskymaConfirmDiscard=()=>dirty.size ? confirmAction() : Promise.resolve(true);
 panel.maskymaConfirmDelete=(name,children)=>confirmAction(fr
   ? `Voulez-vous vraiment supprimer le profil « ${name} »${children?' et ses expressions':''} ? Cette action est irréversible.`
   : `Delete the profile “${name}”${children?' and its expressions':''}? This cannot be undone.`);
 // A profile switch also discards its draft, so give the same protection.
 let bypass=false;
 panel.addEventListener('click',async e=>{
  const button=e.target.closest?.('[data-edit-id],[data-action="new"],[data-action="deleteProfile"],[data-action="duplicateProfile"],[data-action="toggleMicro"]');
  if(!button||bypass||!dirty.size)return;
  if(button.matches('[data-edit-id],[data-action="new"]')&&!dirty.has('profile'))return;
  e.preventDefault();e.stopImmediatePropagation();if(await panel.maskymaConfirmDiscard()){bypass=true;button.click();bypass=false;}
 },true);
 const beforeUnload=e=>{if(dirty.size){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',beforeUnload);
 const observer=new MutationObserver(()=>{if(!panel.isConnected&&!disposed){disposed=true;panel.dispatchEvent(new Event("maskyma:draft-disposed"));onReset();window.removeEventListener('beforeunload',beforeUnload);observer.disconnect();}});observer.observe(document.body,{childList:true,subtree:true});
 return {mark,clean,hasChanges:()=>dirty.size>0};
}
