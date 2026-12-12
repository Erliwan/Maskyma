
// Minimal, deterministic, independent music notes. Transparent canvas; no staves or glow.
export const MELODY_COLORS=['#ed5353','#57a7ff','#52c980','#ffd450','#b17bff'];
const glyphs=['♪','♫','♩','♬'];
const fract=n=>n-Math.floor(n);
const rnd=n=>fract(Math.sin(n*127.1+78.233)*43758.5453);
const valid=c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c);
export function drawSimpleMelody(ctx,t,layer={},speaking=false){
 const density=Math.max(1,Math.min(10,Number(layer.density)||5));
 const speed=Math.max(1,Math.min(10,Number(layer.speed)||5));
 const sizeScale=Math.max(.5,Math.min(2,(Number(layer.noteSize??100)||100)/100));
 const palette=Array.isArray(layer.colors)&&layer.colors.some(valid)?layer.colors.filter(valid):MELODY_COLORS;
 const count=Math.max(2,Math.min(12,Math.round(1+density*.85)));
 const cycle=7.5-speed*.38;
 ctx.save();
 ctx.textAlign='center';ctx.textBaseline='middle';
 for(let i=0;i<count;i++){
  const phase=fract(t/cycle+(i+rnd(i+2)*.45)/count);
  const x=28+rnd(i+11)*304+Math.sin(phase*6.28+i*1.7)*13;
  // Finish the ending well before the top of the extended drawing area.
  const rise=270+Math.max(0,Math.min(400,Number(layer.extensionTop??200)))*.65;
  const y=256-phase*rise;
  const fadeIn=Math.min(1,phase*12);
  const fadeStart=Math.max(.1,Math.min(.9,Number(layer.fadeStart??70)/100));
  const endingProgress=Math.max(0,Math.min(1,(phase-fadeStart)/Math.max(.01,.95-fadeStart)));
  const ending=layer.ending==='fade'||layer.ending==='pop'?layer.ending:(rnd(i+103)>.5?'pop':'fade');
  const fadeOut=1-endingProgress;
  const alpha=Math.max(0,Math.min(fadeIn,fadeOut))*(speaking?.94:.77);
  if(alpha<.015)continue;
  const size=(16+Math.round(rnd(i+37)*9))*sizeScale;
  const color=palette[Math.floor(rnd(i+61)*palette.length)];
  ctx.save();
  ctx.translate(x,y);
  if(ending==='pop')ctx.scale(Math.max(.001,1-endingProgress),Math.max(.001,1-endingProgress));
  ctx.rotate(Math.sin(phase*5+i)*.13);
  ctx.font=`600 ${size}px "DejaVu Sans", "Segoe UI Symbol", sans-serif`;
  ctx.globalAlpha=alpha;
  ctx.lineJoin='round';ctx.lineWidth=1.6;ctx.strokeStyle='rgba(13,16,28,.8)';
  ctx.strokeText(glyphs[i%glyphs.length],0,0);
  ctx.fillStyle=color;ctx.fillText(glyphs[i%glyphs.length],0,0);
  ctx.restore();
 }
 ctx.restore();
}

// Stateful speech-only particles: stop spawning on silence, never delete live notes.
// The portrait can switch to Idle while these particles finish their own endings.
export function drawSpeechMelody(ctx, time, layer={}, state, speaking){
 const density=Math.max(1,Math.min(10,Number(layer.density)||5));
 const speed=Math.max(1,Math.min(10,Number(layer.speed)||5));
 const duration=7.5-speed*.38;
 const count=Math.max(2,Math.min(12,Math.round(1+density*.85)));
 const interval=duration/count;
 if(!Array.isArray(state.notes))state.notes=[];
 if(!Number.isFinite(state.nextSpawn))state.nextSpawn=time;
 // Never accumulate a backlog while muted; resume with a fresh emission.
 if(speaking){
  if(!state.wasSpeaking)state.nextSpawn=time;
  let n=0;
  while(time>=state.nextSpawn&&n++<count){
   const seed=state.sequence=(state.sequence||0)+1;
   const palette=Array.isArray(layer.colors)&&layer.colors.some(valid)?layer.colors.filter(valid):MELODY_COLORS;
   state.notes.push({born:state.nextSpawn,seed,color:palette[Math.floor(rnd(seed+61)*palette.length)],
    glyph:glyphs[seed%glyphs.length],pop:layer.ending==='pop'||(layer.ending!=='fade'&&rnd(seed+103)>.5)});
   state.nextSpawn+=interval;
  }
  if(n>count)state.nextSpawn=time+interval;
 }else state.nextSpawn=time;
 state.wasSpeaking=speaking;
 state.notes=state.notes.filter(note=>time-note.born<duration);
 const sizeScale=Math.max(.5,Math.min(2,(Number(layer.noteSize??100)||100)/100));
 const rise=270+Math.max(0,Math.min(400,Number(layer.extensionTop??200)))*.65;
 const fadeStart=Math.max(.1,Math.min(.9,Number(layer.fadeStart??70)/100));
 ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
 for(const note of state.notes){
  const phase=Math.max(0,(time-note.born)/duration);
  const endingProgress=Math.max(0,Math.min(1,(phase-fadeStart)/(.95-fadeStart)));
  const alpha=Math.min(1,phase*12)*(1-endingProgress)*.94;
  if(alpha<=.015)continue;
  const x=28+rnd(note.seed+11)*304+Math.sin(phase*6.28+note.seed*1.7)*13;
  const y=256-phase*rise;
  const size=(16+Math.round(rnd(note.seed+37)*9))*sizeScale;
  ctx.save();ctx.translate(x,y);
  if(note.pop)ctx.scale(Math.max(.001,1-endingProgress),Math.max(.001,1-endingProgress));
  ctx.rotate(Math.sin(phase*5+note.seed)*.13);
  ctx.font=`600 ${size}px "DejaVu Sans", "Segoe UI Symbol", sans-serif`;
  ctx.globalAlpha=alpha;ctx.lineJoin='round';ctx.lineWidth=1.6;
  ctx.strokeStyle='rgba(13,16,28,.8)';ctx.strokeText(note.glyph,0,0);
  ctx.fillStyle=note.color;ctx.fillText(note.glyph,0,0);
  ctx.restore();
 }
 ctx.restore();
 return state.notes.length>0;
}
