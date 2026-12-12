import { isMaskymaFrench } from "./maskyma-language.mjs";

// Maskyma: visual prototypes of 13 ambient effects, local only.
// Canvas is clipped to its preview. Never writes profiles or emits socket events.
const FX=[
 ['flames','Flammes spectrales','Spectral flames'],
 ['runes','Cercles arcaniques','Arcane circles'],
 ['nature','Souffle de la nature','Nature breeze'],
 ['shadows','Ombres vivantes','Living shadows'],
 ['crystals','Fragments en lévitation','Floating crystals'],
 ['wings','Ailes éthérées','Ethereal wings'],
 ['eclipse','Éclipse','Eclipse'],
 ['rift','Faille dimensionnelle','Dimensional rift'],
 ['stars','Constellation vivante','Living constellation'],
 ['gears','Engrenages animés','Animated gears'],
 ['lightning','Aura électrique','Electric aura'],
 ['water','Portail liquide','Liquid portal'],
 ['feathers','Plumes célestes','Celestial feathers']
];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function drawEffect(ctx,type,t,activity,density,color,options={}){
 const W=360,H=200,cx=180,cy=105;
 if(options.clear!==false)ctx.clearRect(0,0,W,H);
 const gradient=ctx.createRadialGradient(cx,cy,8,cx,cy,190);
 gradient.addColorStop(0,'#17283b');gradient.addColorStop(1,'#080c17');
 if(options.background!==false){ctx.fillStyle=gradient;ctx.fillRect(0,0,W,H);}
 const pulse=1+Math.sin(t*2)*.06+activity*.13;
 const col=color, TAU=Math.PI*2;
 const line=(pts,width=2,alpha=1)=>{
  ctx.globalAlpha=alpha;ctx.lineWidth=width;ctx.beginPath();
  pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke();
  ctx.globalAlpha=1;
 };
 const circle=(x,y,r,fill=false)=>{
  ctx.beginPath();ctx.arc(x,y,r,0,TAU);fill?ctx.fill():ctx.stroke();
 };
 const rand=n=>{let a=Math.sin(n*127.1+type.length*71.7)*43758.5453;return a-Math.floor(a)};
 ctx.strokeStyle=col;ctx.fillStyle=col;ctx.lineCap='round';
 if(type==='flames'){
  for(let i=0;i<density*3;i++){
   let x=45+rand(i)*270,y=195-((t*(20+rand(i+10)*30)+rand(i+20)*200)%220);
   const h=16+rand(i+40)*34;
   ctx.globalAlpha=.18+.55*(1-y/220);
   ctx.beginPath();ctx.moveTo(x-6,y+12);ctx.quadraticCurveTo(x-14,y-h*.3,x+Math.sin(t*3+i)*9,y-h);
   ctx.quadraticCurveTo(x+12,y-h*.35,x+7,y+12);ctx.closePath();ctx.fill();
  }ctx.globalAlpha=1;
 }else if(type==='runes'){
  for(let j=0;j<3;j++){
   const r=(36+j*25)*pulse,dir=j%2?-1:1;
   ctx.lineWidth=1.4;circle(cx,cy,r);
   for(let k=0;k<12;k++){
    const a=k*TAU/12+t*dir*(.1+j*.07);
    const x=cx+Math.cos(a)*r,y=cy+Math.sin(a)*r;
    ctx.save();ctx.translate(x,y);ctx.rotate(a);ctx.font='15px serif';ctx.fillText(['ᚨ','ᚷ','ᚹ','✧'][k%4],-6,5);ctx.restore();
   }
  }
 }else if(type==='nature'||type==='feathers'){
  const chars=type==='nature'?['❧','✿','❀','🍃']:['❧','♧','✧'];
  for(let i=0;i<density*3;i++){
   const x=(rand(i)*W+t*(12+rand(i+3)*10)+Math.sin(t+i)*15)%W;
   const y=(rand(i+5)*H+t*(8+rand(i+7)*15))%H;
   ctx.globalAlpha=.3+rand(i+9)*.6;ctx.font=`${14+rand(i+4)*15}px serif`;
   ctx.save();ctx.translate(x,y);ctx.rotate(Math.sin(t+i)*.8);ctx.fillText(chars[i%chars.length],0,0);ctx.restore();
  }ctx.globalAlpha=1;
 }else if(type==='shadows'){
  for(let j=0;j<density;j++){
   const x=rand(j)*W;
   ctx.lineWidth=5+rand(j+5)*10;ctx.globalAlpha=.18+rand(j+9)*.3;
   ctx.beginPath();ctx.moveTo(x,215);
   ctx.bezierCurveTo(x+Math.sin(t+j)*45,155,x+Math.cos(t*.6+j)*70,85,x+Math.sin(t*.9+j)*40,10);
   ctx.stroke();
  }ctx.globalAlpha=1;
 }else if(type==='crystals'){
  for(let i=0;i<density*2;i++){
   const x=25+rand(i)*310,y=20+rand(i+7)*165+Math.sin(t+i)*9,s=5+rand(i+12)*13;
   ctx.save();ctx.translate(x,y);ctx.rotate(t*(rand(i+4)-.5)*.4);
   ctx.beginPath();ctx.moveTo(0,-s);ctx.lineTo(s*.7,0);ctx.lineTo(0,s*1.5);ctx.lineTo(-s*.7,0);ctx.closePath();
   ctx.globalAlpha=.3+rand(i+20)*.5;ctx.fill();ctx.globalAlpha=1;ctx.stroke();ctx.restore();
  }
 }else if(type==='wings'){
  for(const side of [-1,1]){
   for(let j=0;j<6;j++){
    const a=-.85+j*.29+Math.sin(t*1.2)*.07;
    ctx.globalAlpha=.28+j*.065;ctx.lineWidth=3+j*.45;
    ctx.beginPath();ctx.moveTo(cx+side*12,cy+30);
    ctx.quadraticCurveTo(cx+side*(55+j*12),cy-80+Math.sin(t+j)*7,cx+side*(65+j*13),cy-58+j*15);
    ctx.quadraticCurveTo(cx+side*(90+j*10),cy+15,cx+side*12,cy+30);ctx.stroke();
   }
  }ctx.globalAlpha=1;
 }else if(type==='eclipse'){
  const g=ctx.createRadialGradient(cx,cy,32,cx,cy,90);
  g.addColorStop(0,'#060b16');g.addColorStop(.57,'#070d17');g.addColorStop(.61,col);g.addColorStop(.7,'#263148');g.addColorStop(1,'#10152500');
  ctx.fillStyle=g;circle(cx,cy,90*pulse,true);ctx.fillStyle=col;
 }else if(type==='rift'){
  ctx.lineWidth=5;ctx.shadowBlur=15;ctx.shadowColor=col;
  const pts=Array.from({length:12},(_,i)=>[cx+Math.sin(i*2.4+t*.8)*15,12+i*16]);
  line(pts,5,.85);ctx.shadowBlur=0;line(pts,1.5,1);
  for(let i=0;i<density*2;i++){const y=(rand(i)*H+t*15)%H;ctx.globalAlpha=rand(i+7)*.8;circle(cx+(rand(i+2)-.5)*85,y,1+rand(i+8)*2,true)}ctx.globalAlpha=1;
 }else if(type==='stars'){
  const stars=Array.from({length:24},(_,i)=>[15+rand(i)*330,10+rand(i+50)*180]);
  ctx.lineWidth=.7;
  for(let i=0;i<stars.length;i++){
   for(let j=i+1;j<stars.length;j++){
    const d=Math.hypot(stars[i][0]-stars[j][0],stars[i][1]-stars[j][1]);
    if(d<75 && (i+j)%3===0)line([stars[i],stars[j]],.8,(1+Math.sin(t+i+j))*.18);
   }
   ctx.globalAlpha=.3+.6*Math.abs(Math.sin(t*.8+i));
   circle(...stars[i],1.3+rand(i+3)*1.5,true);
  }ctx.globalAlpha=1;
 }else if(type==='gears'){
  for(let j=0;j<5;j++){
   const x=60+(j%3)*112,y=60+Math.floor(j/3)*82,r=18+j*3;
   ctx.save();ctx.translate(x,y);ctx.rotate(t*(j%2?-.5:.5));
   ctx.beginPath();
   for(let k=0;k<32;k++){
    const a=k*TAU/32,rr=k%4<2?r+6:r;
    k?ctx.lineTo(Math.cos(a)*rr,Math.sin(a)*rr):ctx.moveTo(Math.cos(a)*rr,Math.sin(a)*rr);
   }ctx.closePath();ctx.stroke();circle(0,0,r*.4);ctx.restore();
  }
 }else if(type==='lightning'){
  for(let j=0;j<density;j++){
   const a=j*TAU/density+t*.2;
   const pts=Array.from({length:8},(_,i)=>{
    const r=38+i*12,angle=a+Math.sin(i*2.7+t*5+j)*.11;
    return[cx+Math.cos(angle)*r,cy+Math.sin(angle)*r];
   });
   ctx.shadowBlur=8;ctx.shadowColor=col;line(pts,1.2,rand(j+Math.floor(t*6))*.8);
  }ctx.shadowBlur=0;
 }else if(type==='water'){
  for(let j=0;j<8;j++){
   ctx.lineWidth=1.3;ctx.globalAlpha=.2+(8-j)*.07;
   ctx.beginPath();ctx.ellipse(cx,cy,35+j*8,22+j*6,t*.06,0,TAU);ctx.stroke();
  }ctx.globalAlpha=1;
  for(let j=0;j<density*2;j++){
   const a=rand(j)*TAU+t*.2,r=20+rand(j+8)*85;
   circle(cx+Math.cos(a)*r,cy+Math.sin(a)*r*.75,1.5,true);
  }
 }
 if(options.portrait===false)return;
 // Portrait silhouette overlays the effects: preview depth separation.
 ctx.globalAlpha=.93;ctx.fillStyle='#131827';ctx.strokeStyle='#d1b781';ctx.lineWidth=2;
 ctx.beginPath();ctx.ellipse(cx,cy+18,34,40,0,0,TAU);ctx.fill();ctx.stroke();
 ctx.beginPath();ctx.arc(cx,cy-35,26,0,TAU);ctx.fill();ctx.stroke();
 ctx.globalAlpha=1;
}
function mount(panel){
 if(panel.querySelector('.rp-ambient-lab'))return;
 const tab=panel.querySelector('[data-editor-tab-panel="animations"]');
 if(!tab)return;
 const fr=isMaskymaFrench();
 const box=document.createElement('section');
 box.className='rp-ambient-lab rp-compact-card';
 box.innerHTML=`<h4>${fr?'Laboratoire — animations d’ambiance':'Laboratory — ambient animations'}</h4>
 <label>${fr?'Effet à prévisualiser':'Preview effect'}<select class="rp-ambient-choice">${FX.map(e=>`<option value="${e[0]}">${fr?e[1]:e[2]}</option>`).join('')}</select></label>
 <canvas width="360" height="200" class="rp-ambient-canvas" role="img" aria-label="${fr?'Aperçu animé de l’effet':'Animated effect preview'}"></canvas>
 <div class="rp-ambient-controls">
 <label>${fr?'Densité':'Density'}<input type="range" class="rp-ambient-density" min="1" max="10" value="5"></label>
 <label>${fr?'Couleur':'Color'}<input type="color" class="rp-ambient-color" value="#74c9ee"></label>
 </div>
 <button type="button" class="rp-ambient-speech">${fr?'Maintenir : intensifier':'Hold: intensify'}</button>
 <small>${fr?'13 effets visuels expérimentaux. Aucun enregistrement ni synchronisation.':'13 experimental visual effects. No saving or synchronization.'}</small>`;
 tab.append(box);
 const canvas=box.querySelector('canvas'),ctx=canvas.getContext('2d');
 if(!ctx)return;
 const sel=box.querySelector('.rp-ambient-choice');
 const density=box.querySelector('.rp-ambient-density');
 const color=box.querySelector('.rp-ambient-color');
 const button=box.querySelector('.rp-ambient-speech');
 let speech=false,frame=0,last=0,raf=0,disposed=false;
 const stop=()=>{speech=false;button.classList.remove('active')};
 const start=e=>{if(e.type==='pointerdown'&&e.button!==0)return;speech=true;button.classList.add('active');if(e.pointerId!=null)button.setPointerCapture?.(e.pointerId)};
 button.addEventListener('pointerdown',start);button.addEventListener('pointerup',stop);
 button.addEventListener('pointercancel',stop);button.addEventListener('lostpointercapture',stop);
 button.addEventListener('keydown',e=>{if(e.code==='Space'||e.code==='Enter'){e.preventDefault();start(e)}});
 button.addEventListener('keyup',stop);window.addEventListener('blur',stop);
 const tick=now=>{
  if(disposed)return;
  if(!panel.isConnected){disposed=true;window.removeEventListener('blur',stop);return}
  if(!document.hidden&&!tab.hidden&&now-last>=33){
   last=now;frame++;
   drawEffect(ctx,sel.value,now/1000,speech?1:0,Number(density.value),color.value);
  }
  raf=requestAnimationFrame(tick);
 };
 raf=requestAnimationFrame(tick);
 const obs=new MutationObserver(()=>{
  if(!panel.isConnected){disposed=true;cancelAnimationFrame(raf);window.removeEventListener('blur',stop);obs.disconnect()}
 });
 obs.observe(document.body,{childList:true});
}
const watcher=new MutationObserver(()=>{
 for(const panel of document.querySelectorAll('#rp-config'))mount(panel);
});
watcher.observe(document.body,{childList:true,subtree:true});
for(const panel of document.querySelectorAll('#rp-config'))mount(panel);
