import {ambientLayout} from './maskyma-ambient-layout.mjs';
// Reproduce the HUD's square portrait card and CSS canvas bounds first, then
// fit the entire result into the preview. Resizing cannot widen the emitters.
export function layoutPortraitPreview(panel,image,back,front,layers){
 const bounds=ambientLayout(layers),{side,top,bottom,w,h}=bounds;
 const setting=name=>{try{return Number(globalThis.game?.settings?.get('reactive-portraits',name));}catch{return 0;}};
 const key=globalThis.game?.user?.isGM?'gmPortraitSize':'portraitSize';
 const size=Math.max(80,Math.min(400,Number(panel.querySelector(`[name="${key}"]`)?.value)||setting(key)||setting('portraitSize')||190));
 const stage=image.parentElement,sw=stage.clientWidth,sh=stage.clientHeight;
 const width=size+2*side,height=size+top+bottom;
 const scale=Math.min(sw/width,sh/height),left=(sw-width*scale)/2,y=(sh-height*scale)/2;
 for(const canvas of [back,front]){
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
  Object.assign(canvas.style,{left:`${left}px`,top:`${y}px`,right:'auto',bottom:'auto',width:`${width*scale}px`,height:`${height*scale}px`});
 }
 Object.assign(image.style,{width:`${size*scale}px`,height:`${size*scale}px`,maxWidth:'none',left:`${left+(side+size/2)*scale}px`,bottom:`${sh-y-(top+size)*scale}px`,objectPosition:'center bottom'});
 const halo=stage.querySelector('.rp-portrait-preview-halo');
 if(halo)Object.assign(halo.style,{left:`${left+(side+size*.14)*scale}px`,top:`${y+(top+size*.14)*scale}px`,right:'auto',bottom:'auto',width:`${size*.72*scale}px`,height:`${size*.72*scale}px`});
 return {...bounds,scale,size};
}
