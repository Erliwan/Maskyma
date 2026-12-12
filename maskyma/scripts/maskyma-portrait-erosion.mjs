// Reversible CSS alpha mask: only the displayed image is eroded, never its source.
const states=new WeakMap(),owners=new WeakMap(),batches=new WeakMap();
export function clearPortraitErosion(img){
 const state=states.get(img);if(!state)return;
 for(const [key,value,priority] of state.saved)if(value)img.style.setProperty(key,value,priority);else img.style.removeProperty(key);
 states.delete(img);
}
// Collect all layers first; only the frame commit may replace the image mask.
export function queuePortraitErosion(active,img,mask,fragments,opacity,id,signature){
 if(!img?.style||!fragments.roots?.length||opacity<.01)return;
 if(!batches.has(active))batches.set(active,new Map());
 const batch=batches.get(active);
 if(!batch.has(img))batch.set(img,{mask,layers:[]});
 batch.get(img).layers.push({id:String(id??0),signature,roots:fragments.roots.map(root=>({...root,strength:root.strength*opacity}))});
 active.add(img);
}
export function finishPortraitErosionFrame(owner,active){
 for(const [img,batch] of batches.get(active)||[]){
  batch.layers.sort((a,b)=>a.id.localeCompare(b.id));
  const signature=JSON.stringify(batch.layers.map(layer=>[layer.id,layer.signature]));
  applyPortraitErosion(img,batch.mask,{roots:batch.layers.flatMap(layer=>layer.roots)},1,signature);
 }
 batches.delete(active);
 for(const img of owners.get(owner)||[])if(!active.has(img))clearPortraitErosion(img);
 owners.set(owner,active);
}
export function applyPortraitErosion(img,mask,fragments,opacity,signature=''){
 if(!img?.style||!fragments.roots?.length||opacity<.01){clearPortraitErosion(img);return;}
 const now=performance.now(),previous=states.get(img),key=img.currentSrc+'|'+signature;
 if(previous&&previous.key===key&&now-previous.updated<1000/30)return;
 const cs=getComputedStyle(img),iw=img.clientWidth,ih=img.clientHeight;
 if(!iw||!ih)return;
 let dw=iw,dh=ih;
 if(['contain','cover','scale-down','none'].includes(cs.objectFit)){
  let scale=cs.objectFit==='cover'?Math.max(iw/img.naturalWidth,ih/img.naturalHeight):Math.min(iw/img.naturalWidth,ih/img.naturalHeight);
  if(cs.objectFit==='scale-down')scale=Math.min(1,scale);if(cs.objectFit==='none')scale=1;
  dw=img.naturalWidth*scale;dh=img.naturalHeight*scale;
 }
 const position=(s,space)=>s?.endsWith('%')?parseFloat(s)*space/100:s?.endsWith('px')?parseFloat(s):s==='left'||s==='top'?0:s==='right'||s==='bottom'?space:space/2;
 const pos=cs.objectPosition.split(/\s+/),ox=position(pos[0],iw-dw),oy=position(pos[1],ih-dh),pad=mask.padding??2;
 const sx=dw/(mask.width-pad*2),sy=dh/(mask.height-pad*2);
 const holes=fragments.roots.filter(root=>root.radius>0&&root.strength*opacity>.005).map(root=>{
  const x=ox+(root.x-pad)*sx,y=oy+(root.y-pad)*sy,r=root.radius*Math.sqrt(sx*sy);
  const vertices=Array.from({length:9},(_,i)=>{
   const a=i*Math.PI*2/9,noise=.65+.35*Math.abs(Math.sin((root.seed??0)*.17+i*4.73));
   return `${i?'L':'M'} ${(x+Math.cos(a)*r*noise).toFixed(2)} ${(y+Math.sin(a)*r*noise).toFixed(2)}`;
  }).join(' ');
  return `<path d="${vertices} Z" fill="black" opacity="${root.strength*opacity}"/>`;
 }).join('');
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${iw}" height="${ih}" viewBox="0 0 ${iw} ${ih}"><defs><mask id="erosion" maskUnits="userSpaceOnUse" x="0" y="0" width="${iw}" height="${ih}"><rect width="100%" height="100%" fill="white"/>${holes}</mask></defs><rect width="100%" height="100%" fill="white" mask="url(#erosion)"/></svg>`;
 const keys=['mask-image','mask-size','mask-position','mask-repeat','mask-mode'];
 if(!states.has(img))states.set(img,{saved:keys.map(key=>[key,img.style.getPropertyValue(key),img.style.getPropertyPriority(key)])});
 const state=states.get(img);state.updated=now;state.key=key;
 img.style.setProperty('mask-image',`url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
 img.style.setProperty('mask-size','100% 100%');img.style.setProperty('mask-position','0 0');img.style.setProperty('mask-repeat','no-repeat');img.style.setProperty('mask-mode','alpha');
}
