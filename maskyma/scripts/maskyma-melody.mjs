// Compatibility anchor for the background editor. Wandering melody is now
// rendered only by the shared portrait preview and HUD renderer.
const attached=new WeakSet();
function attach(panel){
 if(attached.has(panel))return;
 const tab=panel.querySelector('[data-editor-tab-panel="animations"]');
 if(!tab)return;
 attached.add(panel);
 const anchor=document.createElement('section');
 anchor.className='rp-melody-demo';anchor.hidden=true;tab.append(anchor);
}
const observer=new MutationObserver(()=>{for(const panel of document.querySelectorAll('#rp-config'))attach(panel);});
observer.observe(document.body,{childList:true,subtree:true});
for(const panel of document.querySelectorAll('#rp-config'))attach(panel);
