/** CPU preparation only on image load. Preserve alpha topology, including holes/islands. */
export const MASK_LIMIT=256;
// Keep the distance field valid beyond the image rectangle, including rotated edges.
export const MASK_PADDING=64;
const INF=1e12;
// Exact separable squared Euclidean distance transform (lower envelope of parabolas).
function distanceTo(binary,w,h,value){
 const out=new Float32Array(w*h),tmp=new Float32Array(w*h);
 const n=Math.max(w,h),f=new Float64Array(n),d=new Float64Array(n);
 const v=new Int32Array(n),z=new Float64Array(n+1);
 function line(len){
  let k=0;v[0]=0;z[0]=-Infinity;z[1]=Infinity;
  for(let q=1;q<len;q++){
   let s=((f[q]+q*q)-(f[v[k]]+v[k]*v[k]))/(2*q-2*v[k]);
   while(s<=z[k]){k--;s=((f[q]+q*q)-(f[v[k]]+v[k]*v[k]))/(2*q-2*v[k]);}
   k++;v[k]=q;z[k]=s;z[k+1]=Infinity;
  }
  k=0;for(let q=0;q<len;q++){while(z[k+1]<q)k++;d[q]=(q-v[k])**2+f[v[k]];}
 }
 for(let y=0;y<h;y++){for(let x=0;x<w;x++)f[x]=binary[y*w+x]===value?0:INF;line(w);for(let x=0;x<w;x++)tmp[y*w+x]=d[x];}
 for(let x=0;x<w;x++){for(let y=0;y<h;y++)f[y]=tmp[y*w+x];line(h);for(let y=0;y<h;y++)out[y*w+x]=d[y];}
 return out;
}
export function buildDistanceField(alpha,w,h){
 const binary=Uint8Array.from(alpha,a=>a>=16?1:0);
 const inside=distanceTo(binary,w,h,1),outside=distanceTo(binary,w,h,0);
 const distance=new Float32Array(w*h);
 for(let i=0;i<distance.length;i++)distance[i]=binary[i]?-Math.sqrt(outside[i]):Math.sqrt(inside[i]);
 return distance;
}
export function packMask(alpha,distance){
 // RG32F, sampled with explicit bilinear interpolation: no 16-bit distance
 // reconstructed from normalized colour channels or float-filter extension needed.
 const data=new Float32Array(alpha.length*2);
 for(let i=0;i<alpha.length;i++){data[i*2]=alpha[i]/255;data[i*2+1]=distance[i];}
 return data;
}

/** Affine mapping of source-mask pixels to target canvas pixels.
 * CSS transforms on the image (including rotation) are reconstructed before object-fit.
 * Current HUD ancestors use translation only; perspective/skewed ancestors are unsupported.
 */
export function maskPlacement(img,canvas,mask,offsetX=0,offsetY=0){
 const ir=img.getBoundingClientRect(),cr=canvas.getBoundingClientRect();
 if(!ir.width||!ir.height||!cr.width||!cr.height)return null;
 const cs=getComputedStyle(img),iw=img.clientWidth,ih=img.clientHeight;
 if(!iw||!ih)return null;
 const m=new DOMMatrix(cs.transform==='none'?undefined:cs.transform);
 const corners=[[0,0],[iw,0],[0,ih],[iw,ih]].map(([x,y])=>({x:m.a*x+m.c*y,y:m.b*x+m.d*y}));
 const left=ir.left-Math.min(...corners.map(p=>p.x)),top=ir.top-Math.min(...corners.map(p=>p.y));
 let dw=iw,dh=ih;
 if(['contain','cover','scale-down','none'].includes(cs.objectFit)){
  let s=cs.objectFit==='cover'?Math.max(iw/img.naturalWidth,ih/img.naturalHeight):Math.min(iw/img.naturalWidth,ih/img.naturalHeight);
  if(cs.objectFit==='scale-down')s=Math.min(1,s);
  if(cs.objectFit==='none')s=1;
  dw=img.naturalWidth*s;dh=img.naturalHeight*s;
 }
 const pos=cs.objectPosition.split(/\s+/);
 const position=(s,space)=>s?.endsWith('%')?parseFloat(s)*space/100:s?.endsWith('px')?parseFloat(s):s==='left'||s==='top'?0:s==='right'||s==='bottom'?space:space/2;
 const ox=position(pos[0],iw-dw),oy=position(pos[1],ih-dh);
 const sx=canvas.width/cr.width,sy=canvas.height/cr.height;
 const pad=mask.padding??2;
 const px=dw/(mask.width-2*pad),py=dh/(mask.height-2*pad);
 const a=m.a*px*sx,b=m.b*px*sy,c=m.c*py*sx,d=m.d*py*sy;
 const e=(left+m.a*ox+m.c*oy-cr.left)*sx+offsetX-pad*a-pad*c;
 const f=(top+m.b*ox+m.d*oy-cr.top)*sy+offsetY-pad*b-pad*d;
 const det=a*d-b*c;if(Math.abs(det)<1e-8)return null;
 return {a,b,c,d,e,f,inverse:new Float32Array([d/det,-b/det,0,-c/det,a/det,0,(c*f-d*e)/det,(b*e-a*f)/det,1]),scale:Math.sqrt(Math.abs(det))};
}

const boundaries=new WeakMap();
// Derived only from the shared alpha/SDF, including transparent holes and islands.
export function portraitBoundary(mask){
 let points=boundaries.get(mask);if(points)return points;
 points=[];const {width:w,height:h,alpha,distance}=mask;
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
  const i=y*w+x;if(alpha[i]<16||[i-1,i+1,i-w,i+w].every(j=>alpha[j]>=16))continue;
  let nx=distance[i+1]-distance[i-1],ny=distance[i+w]-distance[i-w];
  const length=Math.hypot(nx,ny);if(length<.001)continue;
  points.push({x:x+.5,y:y+.5,nx:nx/length,ny:ny/length});
 }
 boundaries.set(mask,points);return points;
}
