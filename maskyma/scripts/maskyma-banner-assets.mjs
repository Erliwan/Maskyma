// Start before panels are opened. Resolved promises retain decoded images for reuse.
const names=['expression-emotes','melody','embers','flames-border','fire-aura','broken-mirror','magic-wave','genie-mirage','fireflies','living-frost','disintegration','shadows','lightning'];
const pending=new Map();
function preload(name){
 if(pending.has(name))return pending.get(name);
 const image=new Image();image.decoding='async';
 const promise=new Promise(resolve=>{
  image.onload=async()=>{try{await image.decode();}catch{}resolve(image);};
  image.onerror=()=>{pending.delete(name);resolve(null);};
 });
 pending.set(name,promise);
 image.src=new URL(`../assets/${name}`,import.meta.url).href;
 return promise;
}
export function warmAnimationBanners(){return Promise.all(names.map(name=>preload(`animation-banners/${name}.webp`)));}

const menuAssets = [
 'themes/opera-frame.svg', 'themes/opera-velvet.webp', 'maskyma-official.webp',
 'community/univers.webp', 'community/rideau.png', 'community/bourse.png', 'community/discord.svg', 'community/tipeee.svg',
 'emotes/joy.webp', 'emotes/laughter.webp', 'emotes/shock.webp'
];
export function warmMenuAssets() {
 return Promise.all([...menuAssets.map(preload), warmAnimationBanners()]);
}
