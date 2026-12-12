export const isFlame=type=>['flames-border','fire-aura'].includes(type);
export const isPortraitEffect=type=>isFlame(type)||type==='expression-emotes'||type==='broken-mirror'||type==='lightning'||type==='shadows'||type==='magic-wave'||type==='disintegration'||type==='living-frost'||type==='fireflies'||type==='genie-mirage';
export const ELECTRIC_KEYS=Object.freeze({flameHeight:'arcLength',flameOpacity:'arcOpacity',flameGlow:'arcGlow'});
export const SHADOW_KEYS=Object.freeze({flameHeight:'shadowHeight',flameOpacity:'shadowOpacity',flameGlow:'shadowSoftness'});
export const WAVE_KEYS=Object.freeze({flameHeight:'waveLength',flameOpacity:'waveOpacity',flameGlow:'waveGlow'});
export const FRAGMENT_KEYS=Object.freeze({flameHeight:'fragmentTravel',flameOpacity:'fragmentOpacity',flameGlow:'fragmentGlow'});
export const FROST_KEYS=Object.freeze({flameHeight:'frostHeight',flameOpacity:'frostOpacity',flameGlow:'frostGlow'});
export const FIREFLY_KEYS=Object.freeze({flameHeight:'fireflyRange',flameOpacity:'fireflyOpacity',flameGlow:'fireflyGlow'});
export const MIRROR_KEYS=Object.freeze({flameHeight:'mirrorRange',flameOpacity:'mirrorOpacity',flameGlow:'mirrorGlow'});
export const GENIE_KEYS=Object.freeze({flameHeight:'genieHeight',flameOpacity:'genieOpacity',flameGlow:'genieGlow'});
export const portraitSettingKey=(type,key)=>(type==='broken-mirror'?MIRROR_KEYS[key]:type==='genie-mirage'?GENIE_KEYS[key]:type==='fireflies'?FIREFLY_KEYS[key]:type==='living-frost'?FROST_KEYS[key]:type==='disintegration'?FRAGMENT_KEYS[key]:type==='magic-wave'?WAVE_KEYS[key]:type==='lightning'?ELECTRIC_KEYS[key]:type==='shadows'?SHADOW_KEYS[key]:key)||key;
export const FLAME_LIMITS=Object.freeze({densityPercent:1000,speedPercent:600,height:600});
// Linear envelope measured in milliseconds: independent of refresh rate.
export function flameSpeechOpacity(previous,speaking,elapsedMs){
 const step=Math.max(0,elapsedMs)/(speaking?160:1800);
 return speaking?Math.min(1,previous+step):Math.max(0,previous-step);
}
