// Shared logical drawing bounds for the HUD and portrait preview.
export function ambientLayout(layers){
  const electricLength=Math.max(0,...layers.filter(x=>x.enabled!==false&&['broken-mirror','lightning','magic-wave','disintegration','living-frost','fireflies','genie-mirage'].includes(x.type)).map(x=>x.type==='broken-mirror'?(x.mirrorRange??160):x.type==='genie-mirage'?(x.genieHeight??160):x.type==='fireflies'?(x.fireflyRange??160):x.type==='living-frost'?(x.frostHeight??160):x.type==='disintegration'?(x.fragmentTravel??160):x.type==='magic-wave'?(x.waveLength??160):(x.arcLength??160)));
  // Stable reserve in logical HUD pixels: outward discharges need room on every side.
  const electricReserve=electricLength?Math.min(800,Math.ceil(Math.hypot(360,280)*.18*electricLength/100*1.7/32)*32):0;
  const shadowHeight=Math.max(0,...layers.filter(x=>x.enabled!==false&&x.type==='shadows').map(x=>x.shadowHeight??160));
  const shadowReserve=shadowHeight?Math.ceil(Math.hypot(360,280)*.18*shadowHeight/100/32)*32:0;
  const emoteReserve=Math.max(0,...layers.filter(x=>x.enabled!==false&&x.type==='expression-emotes').map(x=>Math.ceil(460*.15*(x.emoteSize??100)/100*(1.3+.7*((x.emoteCount??1)-1)+(x.emoteAnimation==='jump'?Math.max(0,Math.min(300,x.emoteJumpSize??150)/100-1):.3)))));
  const top=Math.max(emoteReserve,electricReserve,shadowReserve,...layers.filter(x=>x.enabled!==false).map(x=>x.extensionTop??200));
  const side=Math.max(emoteReserve,electricReserve,Math.ceil(shadowReserve*.4),...layers.filter(x=>x.enabled!==false).map(x=>x.extensionSide??60));
  const bottom=layers.some(x=>x.enabled!==false&&['broken-mirror','lightning','shadows','magic-wave','disintegration','living-frost','fireflies','genie-mirage'].includes(x.type))?Math.max(40,side):0;
  const w=360+2*side,h=280+top+bottom;
  return {top,side,bottom,w,h};
}
