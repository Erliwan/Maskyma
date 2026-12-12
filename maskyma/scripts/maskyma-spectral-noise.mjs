/** Identical deterministic noise for the GLSL texture and Canvas repli. */
export const spectralNoise=new Uint8Array(64*64);
let seed=0x6d2b79f5;
for(let i=0;i<spectralNoise.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;spectralNoise[i]=seed&255;}
export function noise(x,y){
 const ix=Math.floor(x),iy=Math.floor(y);let fx=x-ix,fy=y-iy;
 fx=fx*fx*(3-2*fx);fy=fy*fy*(3-2*fy);
 const a=spectralNoise[(iy&63)*64+(ix&63)],b=spectralNoise[(iy&63)*64+((ix+1)&63)];
 const c=spectralNoise[((iy+1)&63)*64+(ix&63)],d=spectralNoise[((iy+1)&63)*64+((ix+1)&63)];
 return ((a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy)/255;
}
export function fbm(x,y){return .57*noise(x,y)+.28*noise(x*2.03+17.1,y*2.03+17.1)+.15*noise(x*4.07+8.7,y*4.07+8.7);}
export function smoothstep(a,b,x){const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);}
