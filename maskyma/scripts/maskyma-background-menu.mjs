import {createTriggers,triggerSettings,styleTrigger,triggerEditor} from './maskyma-triggers.mjs';
import {setDraftLayers,clearDraftLayers} from './maskyma-live-draft.mjs';
import {warmAnimationBanners} from './maskyma-banner-assets.mjs';
import {createAnimationSync,normalizeSyncGroup} from './maskyma-animation-sync.mjs';
import {drawExpressionEmotes,normalizeEmote,EMOTES} from './maskyma-emotes.mjs';
import { isMaskymaFrench } from "./maskyma-language.mjs";
import {drawBrokenMirror} from './maskyma-mirror.mjs';
import {layoutPortraitPreview} from './maskyma-preview-layout.mjs';
import {createPortraitPreviewEffects} from './maskyma-portrait-preview-effects.mjs';
import {createBackgroundPreviewDock} from './maskyma-background-preview-dock.mjs';
import {finishPortraitErosionFrame} from './maskyma-portrait-erosion.mjs';
import {isPortraitEffect,portraitSettingKey,FLAME_LIMITS,flameSpeechOpacity} from './maskyma-flame-settings.mjs';
import {drawFireAuraHD,drawGenieMirageHD,drawFirefliesHD,drawLivingFrostHD,drawDisintegrationHD,drawMagicWaveHD,drawLivingShadowHD,drawElectricAuraHD,drawSpectralBorderHD} from './maskyma-spectral-hd.mjs';
import {drawEmbers,EMBER_COLORS} from './maskyma-embers.mjs';
import {drawSimpleMelody,MELODY_COLORS} from './maskyma-simple-melody.mjs';
import {drawEffect} from './maskyma-ambient-lab.mjs';
// Multi-layer background animation organizer with personal per-profile storage.
// Layer order: first row is highest. No HUD or socket changes.
const STORAGE_KEY='ambientBackgroundAnimations';
const ALLOWED_TYPES=new Set(['expression-emotes','melody','embers','flames-border','fire-aura','broken-mirror','magic-wave','genie-mirage','fireflies','living-frost','disintegration','runes','nature','shadows','crystals','wings','eclipse','rift','stars','gears','lightning','water','feathers']);
const MAX_LAYERS=20;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,Number(v)||min));
function normalizeLayers(raw){
 if(!Array.isArray(raw))return [];
 return raw.slice(0,MAX_LAYERS).filter(x=>x&&ALLOWED_TYPES.has(x.type)).map((x,i)=>({
  ...normalizeEmote(x),syncGroup:normalizeSyncGroup(x.syncGroup),id:i+1,type:x.type,plane:x.plane==='front'?'front':'back',enabled:x.enabled!==false,
  density:clamp(x.density,1,10),speed:clamp(x.speed,1,x.type==='expression-emotes'?100:10),
  densityPercent:clamp(x.densityPercent??100,25,isPortraitEffect(x.type)?FLAME_LIMITS.densityPercent:500),speedPercent:clamp(x.speedPercent??100,25,isPortraitEffect(x.type)?FLAME_LIMITS.speedPercent:300),
  noteSize:clamp(x.noteSize??100,50,200),
  trigger:triggerSettings(x.trigger),activation:['always','only','voice','entry'].includes(x.activation)?x.activation:'always',
  offsetX:Math.round(Math.max(-360,Math.min(360,Number(x.offsetX)||0))),
  offsetY:Math.round(Math.max(-200,Math.min(200,Number(x.offsetY)||0))),
  extensionTop:Math.round(Math.max(0,Math.min(isPortraitEffect(x.type)?800:400,Number(x.extensionTop??200)))),
  extensionSide:Math.round(Math.max(0,Math.min(isPortraitEffect(x.type)?400:200,Number(x.extensionSide??60)))),
  ending:['fade','pop','mixed'].includes(x.ending)?x.ending:'mixed',
  fadeStart:Math.max(10,Math.min(90,Number(x.fadeStart??70))),
  wind:Math.max(0,Math.min(100,Number(x.wind??25))),glow:Math.max(0,Math.min(100,Number(x.glow??55))),
  waveAura:Math.max(0,Math.min(100,Number(x.waveAura??65))),
  fragmentSize:Math.max(0,Math.min(400,Number(x.fragmentSize??100))),fragmentIntensity:Math.max(0,Math.min(100,Number(x.fragmentIntensity??65))),fragmentDepth:Math.max(0,Math.min(100,Number(x.fragmentDepth??25))),
  mirrorSize:Math.max(0,Math.min(400,Number(x.mirrorSize??100))),mirrorRotation:Math.max(0,Math.min(300,Number(x.mirrorRotation??100))),mirrorReflection:Math.max(0,Math.min(100,Number(x.mirrorReflection??75))),mirrorRange:clamp(x.mirrorRange??160,50,600),mirrorOpacity:clamp(x.mirrorOpacity??65,10,100),mirrorGlow:Math.max(0,Math.min(100,Number(x.mirrorGlow??40))),
  frostSize:Math.max(0,Math.min(400,Number(x.frostSize??100))),
  genieWidth:Math.max(25,Math.min(300,Number(x.genieWidth??100))),genieCurl:Math.max(0,Math.min(300,Number(x.genieCurl??100))),genieMirage:Math.max(0,Math.min(100,Number(x.genieMirage??65))),genieSparkColor:/^#[0-9a-f]{6}$/i.test(x.genieSparkColor||'')?x.genieSparkColor:'#ffd578',genieHeight:clamp(x.genieHeight??160,50,FLAME_LIMITS.height),genieOpacity:clamp(x.genieOpacity??65,10,100),genieGlow:Math.max(0,Math.min(100,Number(x.genieGlow??40))),
  fireflySize:Math.max(0,Math.min(400,Number(x.fireflySize??100))),fireflyRange:clamp(x.fireflyRange??160,50,FLAME_LIMITS.height),fireflyOpacity:clamp(x.fireflyOpacity??65,10,100),fireflyGlow:Math.max(0,Math.min(100,Number(x.fireflyGlow??40))),
  frostHeight:clamp(x.frostHeight??160,50,FLAME_LIMITS.height),frostOpacity:clamp(x.frostOpacity??65,10,100),frostGlow:Math.max(0,Math.min(100,Number(x.frostGlow??40))),
  fragmentTravel:clamp(x.fragmentTravel??160,50,FLAME_LIMITS.height),fragmentOpacity:clamp(x.fragmentOpacity??65,10,100),fragmentGlow:Math.max(0,Math.min(100,Number(x.fragmentGlow??40))),
  waveLength:clamp(x.waveLength??160,50,FLAME_LIMITS.height),waveOpacity:clamp(x.waveOpacity??65,10,100),waveGlow:Math.max(0,Math.min(100,Number(x.waveGlow??40))),
  shadowHeight:clamp(x.shadowHeight??x.flameHeight??160,50,FLAME_LIMITS.height),shadowOpacity:clamp(x.shadowOpacity??x.flameOpacity??65,10,100),shadowSoftness:Math.max(0,Math.min(100,Number(x.shadowSoftness??x.flameGlow??40))),
  arcLength:clamp(x.arcLength??x.flameHeight??160,50,FLAME_LIMITS.height),arcOpacity:clamp(x.arcOpacity??x.flameOpacity??65,10,100),arcGlow:Math.max(0,Math.min(100,Number(x.arcGlow??x.flameGlow??40))),
  emberSize:Math.max(25,Math.min(300,Number(x.emberSize??100))),emberPalette:x.emberPalette==='natural'?'natural':'custom',flameHeight:Math.max(50,Math.min(FLAME_LIMITS.height,Number(x.flameHeight??160))),flameOpacity:Math.max(10,Math.min(100,Number(x.flameOpacity??65))),flameGlow:Math.max(0,Math.min(100,Number(x.flameGlow??40))),
  color:/^#[0-9a-f]{6}$/i.test(x.color||'')?x.color:x.type==='broken-mirror'?'#b9dfff':x.type==='fire-aura'?'#ff6b16':x.type==='genie-mirage'?'#62d6d0':x.type==='fireflies'?'#d7f580':x.type==='living-frost'?'#b5e9ff':x.type==='magic-wave'?'#e9b95b':x.type==='shadows'?'#211a2c':'#74c9ee',
  colors:Array.isArray(x.colors)?x.colors.filter(c=>/^#[0-9a-f]{6}$/i.test(c)).slice(0,6):undefined
 }));
}
const OPTIONS=[['expression-emotes','Émoticônes d’expression','Expression emotes'],['melody','Mélodie vagabonde','Wandering melody'],['embers','Braises flottantes','Floating embers'],['flames-border','Flammes spectrales','Spectral flames'],['fire-aura','Aura de flammes','Flame aura'],['broken-mirror','Miroir brisé','Broken mirror'],['magic-wave','Ondes magiques','Magic waves'],['genie-mirage','Mirage du génie','Genie mirage'],['fireflies','Essaim de lucioles','Firefly swarm'],['living-frost','Aura de givre','Frost aura'],['disintegration','Désintégration spectrale','Spectral disintegration'],['shadows','Ombre vivante','Living shadow'],['lightning','Aura électrique','Electric aura']];
const managed=new WeakMap();
function organize(panel){
 const melody=panel.querySelector('.rp-melody-demo');
 const lab=panel.querySelector('.rp-ambient-lab');
 if(!melody||!lab||managed.has(panel))return;
 void warmAnimationBanners();
 const fr=isMaskymaFrench();
 const T=(f,e)=>fr?f:e;
 const wrapper=document.createElement('section');
 wrapper.className='rp-background-animation-menu';
 wrapper.innerHTML=`<h4 class="rp-background-heading">${T('Animations de fond','Background animations')}</h4><p class="rp-background-hint">${T('La première animation de chaque liste est au-dessus des suivantes.','The first animation in each list is above the others.')}</p>
 <div class="rp-background-preview-stage"><div class="rp-spectral-diagnostic" hidden></div><canvas class="rp-background-composite" width="360" height="200" aria-label="${T('Aperçu des effets superposés','Layered effects preview')}"></canvas><img class="rp-background-profile-image" alt="" hidden><canvas class="rp-background-preview-front" width="360" height="200" aria-hidden="true"></canvas></div>
 <div class="rp-background-plane" data-plane="back"><h5>${T('Animations derrière le portrait','Animations behind portrait')}</h5><button type="button" class="rp-background-add" data-plane="back">${T('＋ Ajouter derrière le portrait','＋ Add behind portrait')}</button><div class="rp-background-list" role="list"></div></div>
 <div class="rp-background-plane" data-plane="front"><h5>${T('Animations devant le portrait','Animations in front of portrait')}</h5><button type="button" class="rp-background-add" data-plane="front">${T('＋ Ajouter devant le portrait','＋ Add in front of portrait')}</button><div class="rp-background-list" role="list"></div></div>

 <div class="rp-background-picker" hidden><label>${T('Choisir une animation','Choose an animation')}<select class="rp-background-new-select">${OPTIONS.map(([id,f,e])=>`<option value="${id}">${T(f,e)}</option>`).join('')}</select></label><button type="button" class="rp-background-confirm">${T('Ajouter','Add')}</button><button type="button" class="rp-background-cancel">${T('Annuler','Cancel')}</button></div>
 <div class="rp-background-editor" hidden><div class="rp-background-top"><strong class="rp-background-edit-title"></strong><button type="button" class="rp-background-close">${T('Fermer les réglages','Close settings')}</button></div><div class="rp-background-layer-controls">
 <label>${T('Synchronisation','Synchronization')}<select class="rp-background-sync"><option value="0">${T('Indépendante','Independent')}</option>${Array.from({length:8},(_,i)=>`<option value="${i+1}">${T('Groupe','Group')} ${i+1}</option>`).join('')}</select><small>${T('Même groupe et mêmes réglages : cycles et fondus simultanés. La duplication conserve le groupe.','Same group and settings: simultaneous cycles and fades. Duplicates keep the group.')}</small></label>
 <label class="rp-emote-setting">${T('Couleur du symbole','Symbol color')}<input data-emote-key="emoteColor" type="color" value="#ffffff"><button type="button" class="rp-emote-original">${T('Couleurs d’origine','Original colors')}</button></label>
 <label class="rp-emote-setting"><input data-emote-key="emoteMirror" type="checkbox">${T('Inverser en miroir','Mirror horizontally')}</label>
 <label class="rp-emote-setting">${T('Expression','Expression')}<select data-emote-key="emote">${EMOTES.map(([id,f,e])=>`<option value="${id}">${T(f,e)}</option>`).join('')}</select></label>
 <label class="rp-emote-setting">${T('Position','Position')}<select data-emote-key="emotePosition"><option value="right">${T('En haut à droite','Upper right')}</option><option value="left">${T('En haut à gauche','Upper left')}</option><option value="top">${T('Au-dessus','Above')}</option></select></label>
 <label class="rp-emote-setting">${T('Taille du symbole','Symbol size')}<input data-emote-key="emoteSize" type="range" min="0" max="300" step="1"><output></output></label>
 <label class="rp-emote-setting">${T('Rotation du symbole','Symbol rotation')}<input data-emote-key="emoteRotation" type="range" min="-180" max="180" step="1"><output></output></label>
 <label class="rp-emote-setting">${T('Nombre de symboles','Symbol count')}<input data-emote-key="emoteCount" type="range" min="1" max="3" step="1"><output></output></label>
 <label class="rp-emote-setting">${T('Opacité','Opacity')}<input data-emote-key="emoteOpacity" type="range" min="0" max="100" step="1"><output></output></label>
 <label class="rp-emote-setting">${T('Animation du symbole','Symbol animation')}<select data-emote-key="emoteAnimation"><option value="fixed">${T('Fixe','Fixed')}</option><option value="breathing">${T('Respiration','Breathing')}</option><option value="jump">${T('Clignotement','Blinking')}</option><option value="float">${T('Flottement','Floating')}</option></select></label>
 <label class="rp-emote-setting">${T('Taille agrandie (% de la taille de base)','Enlarged size (% of base size)')}<input data-emote-key="emoteJumpSize" type="range" min="100" max="300" step="1"><output></output></label>
 <label class="rp-emote-setting">${T('Amplitude du mouvement','Motion amount')}<input data-emote-key="emoteMotion" type="range" min="0" max="200" step="1"><output></output></label>
 <label>${T('Densité','Density')} <input class="rp-background-layer-density" type="range" min="1" max="10" value="5"></label>
 <label class="rp-ember-setting">${T('Multiplicateur de densité','Density multiplier')} <input class="rp-background-layer-density-percent" type="range" min="25" max="500" step="1" value="100"><output class="rp-ember-density-percent-value">100 %</output></label>
 <label>${T('Vitesse','Speed')} <input class="rp-background-layer-speed" type="range" step="0.1" min="1" max="10" value="5"></label>
 <label class="rp-ember-setting">${T('Multiplicateur de vitesse','Speed multiplier')} <input class="rp-background-layer-speed-percent" type="range" min="25" max="300" step="1" value="100"><output class="rp-ember-speed-percent-value">100 %</output></label>
 <label>${T('Taille des notes','Note size')} <input class="rp-background-layer-note-size" type="range" min="50" max="200" step="1" value="100"><output class="rp-background-note-size-value">100 %</output></label>
 <label class="rp-ember-setting">${T('Taille des particules','Particle size')} <input class="rp-background-layer-ember-size" type="range" min="25" max="300" step="1" value="100"><output class="rp-ember-size-value">100 %</output></label>
 <label class="rp-ember-setting">${T('Palette des braises','Ember palette')} <select class="rp-background-layer-ember-palette"><option value="natural">${T('Feu naturel','Natural fire')}</option><option value="custom">${T('Personnalisée','Custom')}</option></select></label>
 <label class="rp-ember-setting">${T('Influence du vent','Wind influence')} <input class="rp-background-layer-wind" type="range" min="0" max="100" step="1" value="25"><output class="rp-ember-wind-value">25 %</output></label>
 <label class="rp-ember-setting">${T('Intensité lumineuse','Glow intensity')} <input class="rp-background-layer-glow" type="range" min="0" max="100" step="1" value="55"><output class="rp-ember-glow-value">55 %</output></label>
 <label class="rp-flame-setting"><span class="rp-effect-length-label">${T('Hauteur des flammes','Flame height')}</span> <input class="rp-background-layer-flame-height" type="range" min="50" max="${FLAME_LIMITS.height}" step="1" value="160"><output class="rp-flame-height-value">160 %</output></label>
 <label class="rp-flame-setting"><span class="rp-effect-opacity-label">${T('Opacité des flammes','Flame opacity')}</span> <input class="rp-background-layer-flame-opacity" type="range" min="10" max="100" step="1" value="65"><output class="rp-flame-opacity-value">65 %</output></label>
 <label class="rp-flame-setting"><span class="rp-effect-glow-label">${T('Lueur spectrale','Spectral glow')}</span> <input class="rp-background-layer-flame-glow" type="range" min="0" max="100" step="1" value="40"><output class="rp-flame-glow-value">40 %</output></label>
 <label class="rp-fragment-setting">${T('Taille des particules','Particle size')} <input class="rp-background-layer-fragment-size" type="range" min="0" max="400" step="1" value="100"><output class="rp-fragment-size-value">100 %</output></label>
 <label class="rp-fragment-setting">${T('Intensité de désintégration','Disintegration intensity')} <input class="rp-background-layer-fragment-intensity" type="range" min="0" max="100" step="1" value="65"><output class="rp-fragment-intensity-value">65 %</output></label>
 <label class="rp-fragment-setting">${T('Profondeur du grignotage','Erosion depth')} <input class="rp-background-layer-fragment-depth" type="range" min="0" max="100" step="1" value="25"><output class="rp-fragment-depth-value">25 %</output></label>
 <label class="rp-mirror-setting">${T('Taille des fragments','Shard size')} <input class="rp-background-layer-mirror-size" type="range" min="0" max="400" step="1" value="100"><output class="rp-mirror-size-value">100 %</output></label>
 <label class="rp-mirror-setting">${T('Rotation','Rotation')} <input class="rp-background-layer-mirror-rotation" type="range" min="0" max="300" step="1" value="100"><output class="rp-mirror-rotation-value">100 %</output></label>
 <label class="rp-mirror-setting">${T('Intensité des reflets','Reflection intensity')} <input class="rp-background-layer-mirror-reflection" type="range" min="0" max="100" step="1" value="75"><output class="rp-mirror-reflection-value">75 %</output></label>
 <label class="rp-genie-setting">${T('Largeur des volutes','Wisp width')} <input class="rp-background-layer-genie-width" type="range" min="25" max="300" step="1" value="100"><output class="rp-genie-width-value">100 %</output></label>
 <label class="rp-genie-setting">${T('Enroulement','Swirl')} <input class="rp-background-layer-genie-curl" type="range" min="0" max="300" step="1" value="100"><output class="rp-genie-curl-value">100 %</output></label>
 <label class="rp-genie-setting">${T('Intensité du mirage','Mirage intensity')} <input class="rp-background-layer-genie-mirage" type="range" min="0" max="100" step="1" value="65"><output class="rp-genie-mirage-value">65 %</output></label>
 <label class="rp-genie-setting">${T('Couleur des étincelles','Spark color')} <input class="rp-background-layer-genie-spark-color" type="color" value="#ffd578"></label>
 <label class="rp-firefly-setting">${T('Taille des lucioles','Firefly size')} <input class="rp-background-layer-firefly-size" type="range" min="0" max="400" step="1" value="100"><output class="rp-firefly-size-value">100 %</output></label>
 <label class="rp-frost-setting">${T('Taille des flocons','Snowflake size')} <input class="rp-background-layer-frost-size" type="range" min="0" max="400" step="1" value="100"><output class="rp-frost-size-value">100 %</output></label>
 <label class="rp-wave-setting">${T('Intensité de l’aura','Aura intensity')} <input class="rp-background-layer-wave-aura" type="range" min="0" max="100" step="1" value="65"><output class="rp-wave-aura-value">65 %</output></label>
 <label>${T('Activation','Activation')} <select class="rp-background-layer-activation"><option value="always">${T('Continue','Always')}</option><option value="only">${T('Parole uniquement','Speech only')}</option><option value="voice">${T('Booster pendant la parole','Boost during speech')}</option><option value="entry">${T('Apparition','Appearance')}</option></select></label>
 <label>${T('Décalage X','X offset')} <input class="rp-background-layer-offset-x" type="number" min="-360" max="360" step="1" value="0"></label>
 <label>${T('Décalage Y','Y offset')} <input class="rp-background-layer-offset-y" type="number" min="-200" max="200" step="1" value="0"></label>
 <label>${T('Couleur','Color')} <input class="rp-background-layer-color" type="color" value="#74c9ee"></label>
 <label>${T('Extension verticale','Vertical extension')} <input class="rp-background-layer-extension-top" type="range" min="0" max="400" step="1" value="200"><output class="rp-background-extension-top-value">200 px</output></label>
 <label><span class="rp-effect-side-label">${T('Extension latérale','Side extension')}</span> <input class="rp-background-layer-extension-side" type="range" min="0" max="200" step="1" value="60"><output class="rp-background-extension-side-value">60 px</output></label>
 <label class="rp-background-ending-control">${T('Disparition des notes','Note ending')} <select class="rp-background-layer-ending"><option value="fade">${T('Fondu','Fade')}</option><option value="pop">${T('Éclatement','Pop')}</option><option value="mixed">${T('Aléatoire (fondu / éclatement)','Random (fade / pop)')}</option></select></label>
 <label class="rp-background-fade-start-control">${T("Début de disparition","Fade start")} <input class="rp-background-layer-fade-start" type="range" min="10" max="90" step="1" value="70"><output class="rp-background-fade-start-value">70 %</output></label>
 <fieldset class="rp-background-melody-colors"><legend>${T('Couleurs des notes','Note colors')}</legend>
 ${MELODY_COLORS.map((c,i)=>`<label><input type="checkbox" value="${c}" checked> ${(fr?['Rouge','Bleu','Vert','Jaune','Violet']:['Red','Blue','Green','Yellow','Purple'])[i]}</label>`).join('')}
 </fieldset><fieldset class="rp-background-ember-colors"><legend>${T('Couleurs des braises','Ember colors')}</legend>
 ${EMBER_COLORS.map((c,i)=>`<label><input type="checkbox" value="${c}" checked> ${(fr?['Or','Corail','Violet','Azur','Menthe','Cendre']:['Gold','Coral','Purple','Azure','Mint','Cinder'])[i]}</label>`).join('')}
 </fieldset></div><div class="rp-background-preview"></div></div>
 <div class="rp-background-storage"><small class="rp-background-storage-status" role="status"></small></div>
 <small>${T('Les animations sont enregistrées pour chaque profil dans vos données personnelles Foundry. L’affichage dans le HUD est disponible en test.','Animations are saved per profile in your personal Foundry data. HUD rendering is available for testing.')}</small>`;
 const controls=wrapper.querySelector('.rp-background-layer-controls');
 const groups=[['appearance',T('Apparence','Appearance')],['motion',T('Mouvement et rythme','Motion and timing')],['placement',T('Placement','Placement')],['activation',T('Activation et synchronisation','Activation and synchronization')]];
 const fields=[...controls.children];
 const sections=new Map(groups.map(([id,title])=>{const box=document.createElement('fieldset');box.className='rp-background-control-group';box.innerHTML=`<legend>${title}</legend><div class="rp-background-control-grid"></div>`;controls.append(box);return [id,box];}));
 for(const field of fields){
  const input=field.querySelector('input,select');const key=(input?.className||'')+' '+(input?.dataset.emoteKey||'');
  let group='appearance';
  if(/activation|sync|ending|fade-start/.test(key))group='activation';
  else if(/offset|extension|emotePosition|emoteRotation|emoteMirror/.test(key))group='placement';
  else if(/speed|wind|curl|emoteAnimation|emoteJumpSize|emoteMotion/.test(key))group='motion';
  if(input?.type==='checkbox'&&field.tagName==='LABEL')field.classList.add('rp-background-check-field');
  if(field.tagName==='LABEL'&&input?.type!=='checkbox'){
   const title=document.createElement('span');title.className='rp-background-field-title';
   while(field.firstChild && field.firstChild!==input)title.append(field.firstChild);
   field.prepend(title);
  }

  if(field.querySelector('small')||field.tagName==='FIELDSET')field.classList.add('rp-background-wide-field');
  if(input?.type==='range'&&!field.querySelector('output')){const output=document.createElement('output');output.className='rp-background-basic-value';field.append(output);input.addEventListener('input',()=>output.textContent=input.value);}
  sections.get(group).querySelector('div').append(field);
 }
 const animationSection=panel.querySelector('[data-editor-tab-panel="animations"] .rp-profile-animation-section');
 if(animationSection)(animationSection.querySelector('[data-motion-panel="background"]')||animationSection).append(wrapper);else melody.before(wrapper);
 const preview=wrapper.querySelector('.rp-background-preview');
 preview.append(melody,lab);
 const lists=Object.fromEntries([...wrapper.querySelectorAll('.rp-background-plane')].map(el=>[el.dataset.plane,el.querySelector('.rp-background-list')]));
 const editor=wrapper.querySelector('.rp-background-editor');
 const picker=wrapper.querySelector('.rp-background-picker');
 const adds=[...wrapper.querySelectorAll('.rp-background-add')];
 let addPlane='back';
 const newSelect=wrapper.querySelector('.rp-background-new-select');
 const title=wrapper.querySelector('.rp-background-edit-title');
 let items=[],active=null,nextId=1;
 let previewSpeaking=false;
 panel.addEventListener("maskyma:preview-speaking",event=>{previewSpeaking=Boolean(event.detail?.speaking);updatePortrait();});
 panel.addEventListener("input",event=>{if(["idleImage","speakingImage"].includes(event.target.name))updatePortrait();});
 const profileImage=wrapper.querySelector('.rp-background-profile-image');
 const profileInput=panel.querySelector('.rp-profile-editor [name="id"]');
 const profileId=()=>String(profileInput?.value||'').trim();
 let loadedId=null, savedLayers='[]';
 let targetId=null, loadSerial=0;
 let saveQueue=Promise.resolve(), revision=0;
 const status=wrapper.querySelector('.rp-background-storage-status');
 const markDirty=()=>{
  revision++;
  panel.maskymaLayersDirty=JSON.stringify(normalizeLayers(items))!==savedLayers;
  if(panel.maskymaLayersDirty)setDraftLayers(profileId(),items);
  else clearDraftLayers(profileId());
  panel.dispatchEvent(new CustomEvent("maskyma:draft-changed"));
  status.textContent=panel.maskymaLayersDirty ? T('Modifications non enregistrées — utilisez Enregistrer.','Unsaved changes — use Save.') : '';
 };
 async function readStore(){
  const raw=game.user?.getFlag?.('reactive-portraits',STORAGE_KEY);
  return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
 }
 async function loadForProfile(id){
  id=String(id||'').trim();
  if(id===targetId&&id===loadedId&&JSON.stringify(normalizeLayers(items))===savedLayers)return;
  clearDraftLayers(loadedId);
  // A later profile selection can supersede this load during either await.
  const token=++loadSerial;
  targetId=id;
  await saveQueue;
  if(token!==loadSerial)return;
  const store=await readStore();
  if(token!==loadSerial)return;
  items=normalizeLayers(id?store[id]:[]);
  nextId=items.length+1;
  active=null;
  editor.hidden=true;
  picker.hidden=true;
  loadedId=id;
  panel.maskymaLayersDirty=false;
  savedLayers=JSON.stringify(items);
  updatePortrait();
  status.textContent=id?T('Animations du profil sélectionné chargées','Selected profile animations loaded'):T('Les animations seront enregistrées avec le profil.','Animations will be saved with the profile.');
  render();
 }
 async function saveForProfile(id,commit){
  id=String(id||'').trim();
  if(!id)throw new Error('Missing profile id');
  // Capture the complete edited state before any asynchronous operation or editor rerender.
  const snapshot=normalizeLayers(items);
  const currentRevision=revision;
  const job=async()=>{
   if(commit)await commit(snapshot);
   else {
    const store=await readStore();
    await game.user.setFlag('reactive-portraits',STORAGE_KEY,{...store,[id]:snapshot});
   }
   document.dispatchEvent(new CustomEvent('maskyma:ambient-saved',{detail:{profileId:id}}));
   if(targetId===loadedId){
    savedLayers=JSON.stringify(snapshot);
    panel.maskymaLayersDirty=revision!==currentRevision && JSON.stringify(normalizeLayers(items))!==savedLayers;
   }
   if(!panel.maskymaLayersDirty && targetId===loadedId){clearDraftLayers(id);status.textContent=T('Animations enregistrées','Animations saved');}
  };
  const pending=saveQueue.then(job);
  // Report failures to this caller without poisoning subsequent loads or retries.
  saveQueue=pending.catch(()=>{});
  return pending;
 }
 // The primary profile Save action waits for this promise before closing the editor.
 // This also supports brand-new profiles, whose id is assigned only when saving.
 panel.addEventListener('maskyma:save-background-animations',event=>{
  const id=String(event.detail?.profileId||'').trim();
  event.detail.promise=(async()=>{
   if(targetId!==loadedId||(loadedId&&loadedId!==profileId()))throw new Error('Profile background animations are still loading');
   await saveForProfile(id,event.detail.commit);
  })();
 });
 panel.querySelector('.rp-profile-editor')?.addEventListener('maskyma:profile-editor-selected',event=>{
  if(event.detail?.preserveDraft){loadedId=targetId=lastSeenId=String(event.detail.profileId);setDraftLayers(loadedId,items);return;}
  void loadForProfile(event.detail?.profileId);
 });
 panel.querySelector('.rp-profile-editor')?.addEventListener('rp-profile-animation-values-loaded',updatePortrait);
 let lastSeenId=profileId();
 const profileWatcher=setInterval(()=>{
  if(!panel.isConnected){clearDraftLayers(loadedId);clearInterval(profileWatcher);return;}
  const current=profileId();
  if(current!==lastSeenId){lastSeenId=current;void loadForProfile(current);}
 },350);
 panel.addEventListener("maskyma:draft-disposed",()=>{clearInterval(profileWatcher);clearDraftLayers(loadedId);},{once:true});
 void loadForProfile(lastSeenId);
 function updatePortrait(speaking=previewSpeaking){
  if(typeof speaking!=='boolean')speaking=previewSpeaking;
  const id=profileId();
  const button=[...panel.querySelectorAll('[data-edit-id]')].find(el=>el.dataset.editId===id);
  const idle=panel.querySelector('[name="idleImage"]')?.value.trim()||button?.querySelector('img')?.getAttribute('src')||'';
  const src=speaking?(panel.querySelector('[name="speakingImage"]')?.value.trim()||idle):idle;
  if(src){if(profileImage.getAttribute('src')!==src)profileImage.src=src;profileImage.hidden=false;}
  else {profileImage.removeAttribute('src');profileImage.hidden=true;}
 }
 const composite=wrapper.querySelector('.rp-background-composite');
 const ctx=composite.getContext('2d');
 const frontCtx=wrapper.querySelector('.rp-background-preview-front').getContext('2d');
 const contourStatus=wrapper.querySelector('.rp-spectral-diagnostic');
 const previewDock=createBackgroundPreviewDock(panel,wrapper,wrapper.querySelector('.rp-background-preview-stage'),T,editor);
 const portraitEffects=createPortraitPreviewEffects(panel,profileImage);
 panel.addEventListener('maskyma:preview-effect',event=>{portraitEffects.focus(event.detail.effect);previewDock.setOpen(true);});
 const timeline=createTriggers();
 let replayId=null;
 const replay=()=>{replayId=active;previewDock.setOpen(true);};
 const showTriggers=triggerEditor(editor,T,()=>items.find(x=>x.id===active),markDirty,replay);
 const animationSync=createAnimationSync();const speechFades=new Map();let previousTime=0;
 let raf=0,disposed=false;
 const loop=now=>{
  if(disposed)return;
  if(!panel.isConnected){finishPortraitErosionFrame(panel,new Set());previewDock.dispose();disposed=true;return;}
  previewDock.update();
  if(ctx&&!document.hidden&&previewDock.isVisible()){
   const t=now/1000,elapsed=Math.min(100,previousTime?now-previousTime:16);previousTime=now;
   const {w,h,side,top,scale}=layoutPortraitPreview(panel,profileImage,composite,frontCtx.canvas,items);
   const speaking=portraitEffects.effectiveSpeaking(t,previewSpeaking);
   updatePortrait(speaking);
   portraitEffects.update(t,speaking,scale);
   previewDock.setExpandedEffects(items.some(x=>x.enabled!==false&&['lightning','shadows','magic-wave','disintegration','living-frost','fireflies','genie-mirage'].includes(x.type)));
   ctx.clearRect(0,0,w,h);
   const bg=ctx.createLinearGradient(0,0,w,h);
   bg.addColorStop(0,'#111c31');bg.addColorStop(1,'#070b16');
   ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
   frontCtx.clearRect(0,0,w,h);
   contourStatus.hidden=true;
   animationSync.begin(items,t);
   timeline.begin(t,loadedId,loadedId,speaking);
   const erosionImages=new Set();
   for(const plane of ['back','front']){
    const target=plane==='front'?frontCtx:ctx;
    for(const originalLayer of [...items].reverse()){
     const synced=animationSync.sample(originalLayer,speaking),layer=synced.layer;
     if(layer.enabled===false||(layer.plane||'back')!==plane)continue;
     const effect=timeline.sample(layer,synced.time,replayId===layer.id);
     if(!effect || !effect.alpha)continue;
     synced.time=effect.time;
     const goal=layer.activation==='only'&&!speaking?0:1;
     const prior=speechFades.get(layer.id)??goal;
     const opacity=layer.type==='expression-emotes'&&layer.activation==='only'&&!speaking?0:synced.opacity??(isPortraitEffect(layer.type)&&layer.activation==='only'?flameSpeechOpacity(prior,speaking,elapsed):prior+(goal-prior)*(1-Math.exp(-elapsed/400)));speechFades.set(layer.id,opacity);
     target.save();target.globalAlpha=opacity;target.translate(side+(layer.offsetX||0),top+(layer.offsetY||0));
     styleTrigger(target,effect);
     if(layer.type==='embers')drawEmbers(target,synced.time,layer,false);
     else if(isPortraitEffect(layer.type)){
       const report=(layer.type==='expression-emotes'?drawExpressionEmotes:layer.type==='broken-mirror'?drawBrokenMirror:layer.type==='fire-aura'?drawFireAuraHD:layer.type==='genie-mirage'?drawGenieMirageHD:layer.type==='fireflies'?drawFirefliesHD:layer.type==='living-frost'?drawLivingFrostHD:layer.type==='disintegration'?drawDisintegrationHD:layer.type==='magic-wave'?drawMagicWaveHD:layer.type==='shadows'?drawLivingShadowHD:layer.type==='lightning'?drawElectricAuraHD:drawSpectralBorderHD)(target,synced.time,{...layer,_erosionImages:erosionImages},profileImage,false);
       if(report.state==='failed'){contourStatus.textContent=`${label(layer.type)}: ${T('Impossible de charger le contour du portrait. Vérifiez l’image et ses autorisations d’accès.','Could not load the portrait outline. Check the image and its access permissions.')}`;contourStatus.hidden=false;}
     }
     else if(layer.type==='melody')drawSimpleMelody(target,synced.time,layer,false);
     else drawEffect(target,layer.type,synced.time,0,layer.density,layer.color,{clear:false,background:false,portrait:false});
     target.restore();
    }
   }
   replayId=null;
   finishPortraitErosionFrame(panel,erosionImages);
   if(profileImage.hidden){
    ctx.fillStyle='#111725';ctx.strokeStyle='#d5b87d';ctx.lineWidth=2;
    ctx.beginPath();ctx.ellipse(side+180,top+170,32,39,0,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.beginPath();ctx.arc(side+180,top+110,25,0,Math.PI*2);ctx.fill();ctx.stroke();
   }
  }
  raf=requestAnimationFrame(loop);
 };
 raf=requestAnimationFrame(loop);
 const cleanup=new MutationObserver(()=>{
  if(!panel.isConnected){finishPortraitErosionFrame(panel,new Set());previewDock.dispose();disposed=true;cancelAnimationFrame(raf);cleanup.disconnect();}
 });
 cleanup.observe(document.body,{childList:true});

 const label=id=>{const opt=OPTIONS.find(x=>x[0]===id);return opt?T(opt[1],opt[2]):id;};
 function selectItem(id){
  const item=items.find(x=>x.id===id);
  if(!item){active=null;editor.hidden=true;render();return;}
  active=id;editor.hidden=false;title.textContent=label(item.type);
  const mirror=item.type==='broken-mirror',genie=item.type==='genie-mirage',firefly=item.type==='fireflies',frost=item.type==='living-frost',fragment=item.type==='disintegration',electric=item.type==='lightning',shadow=item.type==='shadows',wave=item.type==='magic-wave';
  editor.querySelectorAll('.rp-fragment-setting').forEach(el=>el.hidden=!fragment);
  editor.querySelector('.rp-background-layer-fragment-size').value=item.fragmentSize??100;editor.querySelector('.rp-fragment-size-value').textContent=`${item.fragmentSize??100} %`;
  editor.querySelector('.rp-background-layer-fragment-intensity').value=item.fragmentIntensity??65;editor.querySelector('.rp-fragment-intensity-value').textContent=`${item.fragmentIntensity??65} %`;
  editor.querySelector('.rp-background-layer-fragment-depth').value=item.fragmentDepth??25;editor.querySelector('.rp-fragment-depth-value').textContent=`${item.fragmentDepth??25} %`;
  editor.querySelectorAll('.rp-mirror-setting').forEach(el=>el.hidden=!mirror);
  editor.querySelector('.rp-background-layer-mirror-size').value=item.mirrorSize??100;editor.querySelector('.rp-mirror-size-value').textContent=`${item.mirrorSize??100} %`;
  editor.querySelector('.rp-background-layer-mirror-rotation').value=item.mirrorRotation??100;editor.querySelector('.rp-mirror-rotation-value').textContent=`${item.mirrorRotation??100} %`;
  editor.querySelector('.rp-background-layer-mirror-reflection').value=item.mirrorReflection??75;editor.querySelector('.rp-mirror-reflection-value').textContent=`${item.mirrorReflection??75} %`;
  editor.querySelectorAll('.rp-genie-setting').forEach(el=>el.hidden=!genie);
  editor.querySelector('.rp-background-layer-genie-spark-color').value=item.genieSparkColor||'#ffd578';
  editor.querySelector('.rp-background-layer-genie-width').value=item.genieWidth??100;editor.querySelector('.rp-genie-width-value').textContent=`${item.genieWidth??100} %`;
  editor.querySelector('.rp-background-layer-genie-curl').value=item.genieCurl??100;editor.querySelector('.rp-genie-curl-value').textContent=`${item.genieCurl??100} %`;
  editor.querySelector('.rp-background-layer-genie-mirage').value=item.genieMirage??65;editor.querySelector('.rp-genie-mirage-value').textContent=`${item.genieMirage??65} %`;
  editor.querySelector('.rp-firefly-setting').hidden=!firefly;
  editor.querySelector('.rp-background-layer-firefly-size').value=item.fireflySize??100;editor.querySelector('.rp-firefly-size-value').textContent=`${item.fireflySize??100} %`;
  editor.querySelector('.rp-frost-setting').hidden=!frost;
  editor.querySelector('.rp-background-layer-frost-size').value=item.frostSize??100;editor.querySelector('.rp-frost-size-value').textContent=`${item.frostSize??100} %`;
  editor.querySelector('.rp-wave-setting').hidden=!wave;
  editor.querySelector('.rp-background-layer-wave-aura').value=item.waveAura??65;editor.querySelector('.rp-wave-aura-value').textContent=`${item.waveAura??65} %`;
  editor.querySelector('.rp-effect-side-label').textContent=(mirror||genie||firefly||frost||fragment||electric||shadow||wave)?T('Extension latérale et inférieure','Side and bottom extension'):T('Extension latérale','Side extension');
  editor.querySelector('.rp-effect-length-label').textContent=mirror?T('Étendue des fragments','Shard range'):genie?T('Hauteur des volutes','Wisp height'):firefly?T('Étendue du vol','Flight range'):frost?T('Étendue de l’aura froide','Cold aura reach'):fragment?T('Distance de dispersion','Fragment travel'):wave?T('Portée de l’onde','Wave length'):shadow?T('Hauteur de l’ombre','Shadow height'):electric?T('Longueur des arcs électriques','Electric arc length'):T('Hauteur des flammes','Flame height');
  editor.querySelector('.rp-effect-opacity-label').textContent=mirror?T('Opacité des miroirs','Mirror opacity'):genie?T('Opacité magique','Magic opacity'):firefly?T('Opacité des lucioles','Firefly opacity'):frost?T('Opacité du givre','Frost opacity'):fragment?T('Opacité des fragments','Fragment opacity'):wave?T('Opacité de l’onde','Wave opacity'):shadow?T('Opacité de l’ombre','Shadow opacity'):electric?T('Opacité des arcs','Electric arc opacity'):T('Opacité des flammes','Flame opacity');
  editor.querySelector('.rp-effect-glow-label').textContent=mirror?T('Lueur des arêtes','Edge glow'):genie?T('Lueur des étincelles','Spark glow'):firefly?T('Lueur des lucioles','Firefly glow'):frost?T('Lueur du givre','Frost glow'):fragment?T('Lueur des fragments','Fragment glow'):wave?T('Halo des ondes','Wave halo'):shadow?T('Douceur des bords','Shadow softness'):electric?T('Lueur électrique','Electric glow'):T('Lueur spectrale','Spectral glow');
  editor.querySelector('.rp-background-layer-extension-top').max=isPortraitEffect(item.type)?800:400;
  editor.querySelector('.rp-background-layer-extension-side').max=isPortraitEffect(item.type)?400:200;
  editor.querySelector('.rp-background-layer-density-percent').max=isPortraitEffect(item.type)?FLAME_LIMITS.densityPercent:500;
  editor.querySelector('.rp-background-layer-speed-percent').max=isPortraitEffect(item.type)?FLAME_LIMITS.speedPercent:300;
  editor.querySelector('.rp-background-layer-extension-top').value=item.extensionTop??200;
  editor.querySelector('.rp-background-layer-extension-side').value=item.extensionSide??60;
  editor.querySelector('.rp-background-extension-top-value').textContent=`${item.extensionTop??200} px`;
  editor.querySelector('.rp-background-extension-side-value').textContent=`${item.extensionSide??60} px`;
  editor.querySelector('.rp-background-layer-ending').value=item.ending||'mixed';
  editor.querySelector('.rp-background-layer-fade-start').value=item.fadeStart??70;
  editor.querySelector('.rp-background-fade-start-value').textContent=`${item.fadeStart??70} %`;
  editor.querySelector('.rp-background-fade-start-control').hidden=!['melody','embers'].includes(item.type);
  editor.querySelector('.rp-background-ending-control').hidden=item.type!=='melody';
  editor.querySelector('.rp-background-layer-density').value=item.density;
  editor.querySelector('.rp-background-layer-density-percent').value=item.densityPercent??100;editor.querySelector('.rp-ember-density-percent-value').textContent=`${item.densityPercent??100} %`;
  editor.querySelector('.rp-background-layer-speed-percent').value=item.speedPercent??100;editor.querySelector('.rp-ember-speed-percent-value').textContent=`${item.speedPercent??100} %`;
  editor.querySelector('.rp-background-layer-wind').value=item.wind??25;editor.querySelector('.rp-ember-wind-value').textContent=`${item.wind??25} %`;
  editor.querySelector('.rp-background-layer-ember-size').value=item.emberSize??100;editor.querySelector('.rp-ember-size-value').textContent=`${item.emberSize??100} %`;
  editor.querySelector('.rp-background-layer-ember-palette').value=item.emberPalette||'custom';
  editor.querySelector('.rp-background-layer-glow').value=item.glow??55;editor.querySelector('.rp-ember-glow-value').textContent=`${item.glow??55} %`;
  editor.querySelectorAll('.rp-ember-setting').forEach(el=>el.hidden=item.type!=='embers');
  for(const field of ['density-percent','speed-percent','wind'])editor.querySelector('.rp-background-layer-'+field).closest('label').hidden=item.type!=='embers'&&!isPortraitEffect(item.type);
  editor.querySelectorAll('.rp-flame-setting').forEach(el=>el.hidden=!isPortraitEffect(item.type));
  for(const key of ['flameHeight','flameOpacity','flameGlow']){const kebab=key.replace(/[A-Z]/g,m=>'-'+m.toLowerCase());const field=editor.querySelector('.rp-background-layer-'+kebab);const actualKey=portraitSettingKey(item.type,key);const val=item[actualKey]??({flameHeight:160,flameOpacity:65,flameGlow:40}[key]);field.value=val;editor.querySelector('.rp-'+kebab+'-value')?.replaceChildren(document.createTextNode(`${val} %`));}
  editor.querySelector('.rp-background-layer-speed').max=item.type==='expression-emotes'?100:10;
  editor.querySelector('.rp-background-layer-speed').value=item.speed;
  editor.querySelector('.rp-background-layer-note-size').value=item.noteSize??100;
  editor.querySelector('.rp-background-note-size-value').textContent=`${item.noteSize??100} %`;
  showTriggers(item);
  editor.querySelector('.rp-background-layer-activation').value=item.activation||'always';
  editor.querySelector('.rp-background-layer-note-size').closest('label').hidden=item.type!=='melody';
  editor.querySelector('.rp-background-layer-color').value=item.color;
  editor.querySelector('.rp-background-layer-offset-x').value=item.offsetX||0;
  editor.querySelector('.rp-background-layer-offset-y').value=item.offsetY||0;
  editor.querySelector('.rp-background-layer-speed').closest('label').hidden=!['expression-emotes','melody','embers','flames-border','fire-aura','broken-mirror','lightning','shadows','magic-wave','disintegration','living-frost','fireflies','genie-mirage'].includes(item.type);
  editor.querySelector('.rp-background-layer-color').closest('label').hidden=['melody','embers'].includes(item.type);
  const palette=editor.querySelector('.rp-background-melody-colors');
  palette.hidden=item.type!=='melody';
  const chosen=Array.isArray(item.colors)&&item.colors.length?item.colors:MELODY_COLORS;
  palette.querySelectorAll('input').forEach(el=>{el.checked=chosen.includes(el.value);});
  const emberPalette=editor.querySelector('.rp-background-ember-colors');emberPalette.hidden=item.type!=='embers'||item.emberPalette==='natural';
  const emberChosen=Array.isArray(item.colors)&&item.colors.length?item.colors:EMBER_COLORS;
  emberPalette.querySelectorAll('input').forEach(el=>el.checked=emberChosen.includes(el.value));
  melody.hidden=true;lab.hidden=['expression-emotes','melody','embers','flames-border','fire-aura','broken-mirror','lightning','shadows','magic-wave','disintegration','living-frost','fireflies','genie-mirage'].includes(item.type);
  melody.maskymaSetConfig?.(item);
  if(!['expression-emotes','melody','embers','flames-border','fire-aura','broken-mirror','lightning','shadows','magic-wave','disintegration','living-frost','fireflies','genie-mirage'].includes(item.type)){
   const internal=lab.querySelector('.rp-ambient-choice');
   if(internal){internal.value=item.type;internal.dispatchEvent(new Event('change',{bubbles:true}));}
  }
  editor.querySelector('.rp-background-sync').value=normalizeSyncGroup(item.syncGroup);
  const emote=item.type==='expression-emotes';
  editor.querySelector('.rp-background-sync').closest('label').hidden=!emote;
  editor.querySelectorAll('.rp-emote-setting').forEach(el=>el.hidden=!emote);
  for(const input of editor.querySelectorAll('[data-emote-key]')){if(input.type==='checkbox')input.checked=normalizeEmote(item)[input.dataset.emoteKey];else input.value=normalizeEmote(item)[input.dataset.emoteKey]||(input.type==='color'?'#ffffff':0);const output=input.parentElement.querySelector('output');if(output)output.textContent=input.value+(input.dataset.emoteKey==='emoteCount'?'':input.dataset.emoteKey==='emoteRotation'?'°':' %');}
  editor.querySelector('[data-emote-key="emoteJumpSize"]').closest('label').hidden=!emote||normalizeEmote(item).emoteAnimation!=='jump';
  editor.querySelector('[data-emote-key="emoteMotion"]').closest('label').hidden=!emote||!['breathing','float'].includes(normalizeEmote(item).emoteAnimation);
  editor.querySelector('.rp-background-layer-density').closest('label').hidden=emote;
  if(emote){
   editor.querySelectorAll('.rp-flame-setting,.rp-ember-setting').forEach(el=>el.hidden=true);
   editor.querySelector('.rp-background-layer-color').closest('label').hidden=true;
  }
  editor.querySelectorAll('.rp-background-basic-value').forEach(out=>out.textContent=out.parentElement.querySelector('input').value);
  for(const box of sections.values())box.hidden=![...box.querySelector('.rp-background-control-grid').children].some(field=>!field.hidden);
  render();
  previewDock.setOpen(true);
 }
 function render(){
  // The shared settings stay in their themed DOM scope, displayed in the top layer.
  Object.values(lists).forEach(el=>el.replaceChildren());
  items.forEach((item,index)=>{
   const row=document.createElement('div');row.className='rp-background-row';row.dataset.effect=item.type;row.setAttribute('role','listitem');
   if(item.id===active)row.classList.add('is-selected');
   const plane=item.plane||'back';
   const siblings=items.filter(x=>(x.plane||'back')===plane);
   const planeIndex=siblings.indexOf(item);
   const position=siblings.length-planeIndex;
   row.innerHTML=`<span class="rp-background-rank" title="${T('Niveau de superposition','Layer level')}">${position}</span><span class="rp-background-name"></span><div class="rp-background-actions"><label class="rp-background-toggle"><input type="checkbox" data-action="toggle" ${item.enabled!==false?'checked':''} aria-label="${T('Activer l’animation','Enable animation')}"></label><button type="button" data-action="move" title="${T('Changer de plan','Change plane')}">${plane==='back'?T('Devant','Front'):T('Derrière','Behind')}</button><button type="button" data-action="up" title="${T('Monter devant','Move forward')}" aria-label="${T('Monter','Move up')}" ${planeIndex===0?'disabled':''}>↑</button><button type="button" data-action="down" title="${T('Descendre derrière','Move backward')}" aria-label="${T('Descendre','Move down')}" ${planeIndex===siblings.length-1?'disabled':''}>↓</button><button type="button" data-action="edit" aria-label="${T('Configurer','Configure')}">${T('Configurer','Configure')}</button><button type="button" data-action="duplicate">${T('Dupliquer','Duplicate')}</button><button type="button" data-action="remove" aria-label="${T('Supprimer','Remove')}">×</button></div>`;
   row.querySelector('.rp-background-name').textContent=label(item.type);
   row.addEventListener('click',event=>{
    const button=event.target.closest('[data-action]');if(!button)return;
    const action=button.dataset.action;
    if(action==='toggle'){item.enabled=button.checked;markDirty();return;}
    if(action==='edit'){selectItem(item.id);return;}
    if(action==='duplicate'){
     if(items.length>=MAX_LAYERS){ui.notifications?.warn?.(T('Maximum 20 animations de fond.','Maximum 20 background animations.'));return;}
     const copy=structuredClone(item);copy.id=nextId++;
     items.splice(items.indexOf(item),0,copy);markDirty();selectItem(copy.id);return;
    }
    if(action==='move'){item.plane=plane==='back'?'front':'back';markDirty();render();return;}
    if(action==='remove'){items=items.filter(x=>x.id!==item.id);if(active===item.id){active=null;editor.hidden=true;}markDirty();render();return;}
    const neighbor=siblings[planeIndex+(action==='up'?-1:1)];
    if(!neighbor)return;
    const swap=items.indexOf(neighbor);
    [items[index],items[swap]]=[items[swap],items[index]];markDirty();render();
   });
   lists[plane].append(row);

  });
 }
 editor.querySelector('.rp-emote-original').addEventListener('click',()=>{const item=items.find(x=>x.id===active);if(item){item.emoteColor='';markDirty();selectItem(item.id);}});
 editor.querySelector('.rp-background-sync').addEventListener('change',event=>{const item=items.find(x=>x.id===active);if(item){item.syncGroup=normalizeSyncGroup(event.target.value);markDirty();}});
 for(const input of editor.querySelectorAll('[data-emote-key]'))input.addEventListener('input',()=>{
  const item=items.find(x=>x.id===active);if(!item)return;
  const key=input.dataset.emoteKey;item[key]=input.type==='checkbox'?input.checked:(input.tagName==='SELECT'||input.type==='color')?input.value:Number(input.value);
  Object.assign(item,normalizeEmote(item));if(key==='emoteAnimation')selectItem(item.id);const output=input.parentElement.querySelector('output');if(output)output.textContent=item[key]+(key==='emoteCount'?'':key==='emoteRotation'?'°':' %');markDirty();
 });
 for(const name of ['size','rotation','reflection'])editor.querySelector('.rp-background-layer-mirror-'+name).addEventListener('input',event=>{const item=items.find(x=>x.id===active);if(!item)return;item['mirror'+name[0].toUpperCase()+name.slice(1)]=Number(event.target.value);editor.querySelector('.rp-mirror-'+name+'-value').textContent=event.target.value+' %';markDirty();});
 for(const [field,key] of [['.rp-background-layer-genie-width','genieWidth'],['.rp-background-layer-genie-curl','genieCurl'],['.rp-background-layer-genie-mirage','genieMirage'],['.rp-background-layer-genie-spark-color','genieSparkColor'],['.rp-background-layer-firefly-size','fireflySize'],['.rp-background-layer-frost-size','frostSize'],['.rp-background-layer-fragment-size','fragmentSize'],['.rp-background-layer-fragment-intensity','fragmentIntensity'],['.rp-background-layer-fragment-depth','fragmentDepth'],['.rp-background-layer-wave-aura','waveAura'],['.rp-background-layer-flame-height','flameHeight'],['.rp-background-layer-flame-opacity','flameOpacity'],['.rp-background-layer-flame-glow','flameGlow'],['.rp-background-layer-density','density'],['.rp-background-layer-density-percent','densityPercent'],['.rp-background-layer-speed-percent','speedPercent'],['.rp-background-layer-ember-size','emberSize'],['.rp-background-layer-wind','wind'],['.rp-background-layer-glow','glow'],['.rp-background-layer-speed','speed'],['.rp-background-layer-note-size','noteSize'],['.rp-background-layer-color','color'],['.rp-background-layer-offset-x','offsetX'],['.rp-background-layer-offset-y','offsetY'],['.rp-background-layer-extension-top','extensionTop'],['.rp-background-layer-extension-side','extensionSide']]){
  editor.querySelector(field).addEventListener('input',e=>{
   const item=items.find(x=>x.id===active);if(item){const actualKey=portraitSettingKey(item.type,key);item[actualKey]=['color','genieSparkColor'].includes(key)?e.target.value:Number(e.target.value);if(key==='genieWidth')editor.querySelector('.rp-genie-width-value').textContent=`${item.genieWidth} %`;if(key==='genieCurl')editor.querySelector('.rp-genie-curl-value').textContent=`${item.genieCurl} %`;if(key==='genieMirage')editor.querySelector('.rp-genie-mirage-value').textContent=`${item.genieMirage} %`;if(key==='fireflySize')editor.querySelector('.rp-firefly-size-value').textContent=`${item.fireflySize} %`;if(key==='frostSize')editor.querySelector('.rp-frost-size-value').textContent=`${item.frostSize} %`;if(key==='fragmentSize')editor.querySelector('.rp-fragment-size-value').textContent=`${item.fragmentSize} %`;if(key==='fragmentIntensity')editor.querySelector('.rp-fragment-intensity-value').textContent=`${item.fragmentIntensity} %`;if(key==='fragmentDepth')editor.querySelector('.rp-fragment-depth-value').textContent=`${item.fragmentDepth} %`;if(key==='waveAura')editor.querySelector('.rp-wave-aura-value').textContent=`${item.waveAura} %`;if(['flameHeight','flameOpacity','flameGlow'].includes(key)){const k=key.replace(/[A-Z]/g,m=>'-'+m.toLowerCase());const output=editor.querySelector('.rp-'+k+'-value');if(output)output.textContent=`${item[actualKey]} %`;}if(key==='wind'||key==='glow')editor.querySelector(key==='wind'?'.rp-ember-wind-value':'.rp-ember-glow-value').textContent=`${item[actualKey]} %`;if(key==='densityPercent'||key==='speedPercent')editor.querySelector(key==='densityPercent'?'.rp-ember-density-percent-value':'.rp-ember-speed-percent-value').textContent=`${item[actualKey]} %`;if(key==='emberSize')editor.querySelector('.rp-ember-size-value').textContent=`${item.emberSize} %`;if(key==='noteSize')editor.querySelector('.rp-background-note-size-value').textContent=`${item.noteSize} %`;if(key==='extensionTop'||key==='extensionSide')editor.querySelector(key==='extensionTop'?'.rp-background-extension-top-value':'.rp-background-extension-side-value').textContent=`${item[actualKey]} px`;melody.maskymaSetConfig?.(item);markDirty();}
  });
 }
 editor.querySelector('.rp-background-layer-ending').addEventListener('change',e=>{const item=items.find(x=>x.id===active);if(item){item.ending=e.target.value;melody.maskymaSetConfig?.(item);markDirty();}});
 editor.querySelector('.rp-background-layer-fade-start').addEventListener('input',e=>{const item=items.find(x=>x.id===active);if(item){item.fadeStart=Number(e.target.value);editor.querySelector('.rp-background-fade-start-value').textContent=`${item.fadeStart} %`;melody.maskymaSetConfig?.(item);markDirty();}});
 editor.querySelector('.rp-background-layer-activation').addEventListener('change',e=>{
  const item=items.find(x=>x.id===active);if(item){item.activation=e.target.value;showTriggers(item);if(item.activation==="entry")replay();melody.maskymaSetConfig?.(item);markDirty();}
 });
 editor.querySelector('.rp-background-layer-ember-palette').addEventListener('change',e=>{const item=items.find(x=>x.id===active);if(!item)return;item.emberPalette=e.target.value;editor.querySelector('.rp-background-ember-colors').hidden=item.emberPalette==='natural';markDirty();});
 editor.querySelector('.rp-background-ember-colors').addEventListener('change',event=>{const item=items.find(x=>x.id===active);if(!item)return;const checked=[...editor.querySelectorAll('.rp-background-ember-colors input:checked')].map(x=>x.value);if(!checked.length){event.target.checked=true;return;}item.colors=checked;markDirty();});
 editor.querySelector('.rp-background-melody-colors').addEventListener('change',event=>{
  const item=items.find(x=>x.id===active);if(!item)return;
  const checked=[...editor.querySelectorAll('.rp-background-melody-colors input:checked')].map(x=>x.value);
  if(!checked.length){event.target.checked=true;return;}
  item.colors=checked;melody.maskymaSetConfig?.(item);markDirty();
 });
 adds.forEach(add=>add.addEventListener('click',()=>{addPlane=add.dataset.plane;add.after(picker);picker.hidden=false;newSelect.focus();}));
 wrapper.querySelector('.rp-background-cancel').addEventListener('click',()=>{picker.hidden=true;});
 wrapper.querySelector('.rp-background-confirm').addEventListener('click',()=>{
  const item={...normalizeEmote(),id:nextId++,type:newSelect.value,plane:addPlane,enabled:true,density:5,densityPercent:100,speedPercent:100,speed:newSelect.value==='embers'?4:5,noteSize:100,activation:'always',offsetX:0,offsetY:0,mirrorSize:100,mirrorRotation:100,mirrorReflection:75,mirrorRange:160,mirrorOpacity:65,mirrorGlow:40,color:newSelect.value==='broken-mirror'?'#b9dfff':newSelect.value==='fire-aura'?'#ff6b16':newSelect.value==='genie-mirage'?'#62d6d0':newSelect.value==='fireflies'?'#d7f580':newSelect.value==='living-frost'?'#b5e9ff':newSelect.value==='magic-wave'?'#e9b95b':newSelect.value==='shadows'?'#211a2c':'#74c9ee',extensionTop:200,extensionSide:60,ending:'mixed',fadeStart:70,wind:25,glow:55,emberSize:100,emberPalette:'custom',flameHeight:160,flameOpacity:65,flameGlow:40,arcLength:160,arcOpacity:65,arcGlow:40,shadowHeight:160,shadowOpacity:65,shadowSoftness:40,fragmentSize:100,fragmentIntensity:65,fragmentDepth:25,genieWidth:100,genieCurl:100,genieMirage:65,genieSparkColor:'#ffd578',genieHeight:160,genieOpacity:65,genieGlow:40,fireflySize:100,fireflyRange:160,fireflyOpacity:65,fireflyGlow:40,frostSize:100,frostHeight:160,frostOpacity:65,frostGlow:40,fragmentTravel:160,fragmentOpacity:65,fragmentGlow:40,waveLength:160,waveOpacity:65,waveGlow:40,waveAura:65,colors:newSelect.value==='embers'?[...EMBER_COLORS]:[...MELODY_COLORS]};if(items.length>=MAX_LAYERS){ui.notifications?.warn?.(T('Maximum 20 animations de fond.','Maximum 20 background animations.'));return;}items.push(item);markDirty();picker.hidden=true;selectItem(item.id);
 });
 wrapper.querySelector('.rp-background-close').addEventListener('click',()=>{active=null;editor.hidden=true;render();});
 melody.hidden=true;lab.hidden=true;editor.hidden=true;render();
 managed.set(panel,wrapper);
}
const watcher=new MutationObserver(()=>{for(const panel of document.querySelectorAll('#rp-config'))organize(panel)});
watcher.observe(document.body,{childList:true,subtree:true});
for(const panel of document.querySelectorAll('#rp-config'))organize(panel);
