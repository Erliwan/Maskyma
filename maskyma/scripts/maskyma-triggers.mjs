// One timeline per renderer. Keep character history across HUD DOM rebuilds.
const ranges = {
  boost:[150,0,300,5,'Puissance du boost (%)','Boost power (%)'],
  delay:[0,0,5,.1,'Délai (s)','Delay (s)'],
  duration:[2,.1,10,.1,'Durée par passage (s)','Duration per pass (s)'],
  repeats:[1,1,10,1,'Répétitions','Repeats'],
  cooldown:[0,0,120,.5,'Recharge (s)','Cooldown (s)'],
  intensity:[100,0,200,5,'Intensité (%)','Intensity (%)'],
  fade:[.4,0,10,.1,'Fondu final (s)','Fade out (s)'],
  silence:[10,1,120,1,'Silence minimum (s)','Minimum silence (s)'],
  absence:[30,0,300,1,'Absence minimum (s)','Minimum absence (s)']
};
const switches = {
  first:[true,'Première apparition','First appearance'],
  change:[true,'Changement de personnage','Character change'],
  token:[true,'Sélection du token associé','Linked token selected'],
  expression:[false,'Changement d’expression','Expression change'],
  speech:[false,'Début de parole','Speech starts'],
  resume:[false,'Reprise après silence','Return from silence'],
  manual:[true,'Déclenchement manuel','Manual trigger'],
  entrance:[false,'Entrées en scène uniquement','Scene entrances only']
};
export function triggerSettings(input) {
  const values = {};
  for (const [k,[fallback,min,max]] of Object.entries(ranges)) {
    const n = Number(input?.[k] ?? fallback);
    values[k] = Number.isFinite(n) ? Math.min(max,Math.max(min,n)) : fallback;
  }
  values.repeats = Math.round(values.repeats);
  for (const [k,[fallback]] of Object.entries(switches))
    values[k] = typeof input?.[k] === 'boolean' ? input[k] : fallback;
  return values;
}

export function createTriggers() {
  let previous, quietSince, events, boost = 0, last = 0;
  const left = new Map(), runs = new Map(), clocks = new Map(), cooldowns = new Map();
  return {
    begin(now, character, profile, speaking, manual=false, token=false) {
      const first = !previous;
      const change = !first && previous.character !== character;
      if (change) left.set(previous.character,now);
      if (first || change || previous.profile !== profile) { runs.clear(); clocks.clear(); }
      const speech = speaking && !previous?.speaking;
      events = {now, first, change, expression:!first && !change && previous.profile !== profile,
        speech, silence:speech && quietSince != null ? now-quietSince : 0,
        absence:now-(left.get(character) ?? -Infinity), manual, token};
      if (first || change) { quietSince = null; events.silence=0; boost=0; }
      if (!speaking && previous?.speaking && !change) quietSince=now;
      const dt = first || change ? 0 : Math.min(.25,now-last);
      boost += (Number(speaking)-boost)*(1-Math.exp(-dt/(speaking ? .09 : .32)));
      events.dt=dt;
      previous={character,profile,speaking}; last=now;
    },
    sample(layer, time, preview=false) {
      const cfg=layer.trigger;
      if (layer.activation==='voice') {
        const strength=boost*cfg.boost/100;
        // Integrate speed instead of multiplying the wall clock on every speech edge.
        const advance=(clocks.get(layer.id) || 0)+events.dt*strength*.65;
        clocks.set(layer.id,advance);
        return {strength, time:time+advance, alpha:1};
      }
      if (layer.activation!=='entry') return {strength:0,time,alpha:1};
      const e=events;
      let run=runs.get(layer.id);
      const entered=(cfg.first && e.first)||(cfg.change && e.change);
      const requested=entered || (cfg.token && e.token) || (cfg.expression && e.expression)
        || (cfg.speech && e.speech) || (cfg.resume && e.silence>=cfg.silence);
      const fire=(e.manual && cfg.manual) || (requested && (!cfg.entrance ||
        ((e.first || e.change) && e.absence>=cfg.absence)));
      const key=previous.profile+":"+layer.id;
      if (preview || (fire && e.now-(cooldowns.get(key) ?? -Infinity)>=cfg.cooldown)) {
        cooldowns.set(key,e.now);
        run={start:e.now+cfg.delay};
        runs.set(layer.id,run);
      }
      const elapsed=e.now-run?.start;
      if (!(elapsed>=0 && elapsed<cfg.duration*cfg.repeats)) return null;
      const phase=elapsed%cfg.duration;
      const fade=cfg.fade ? Math.min(1,(cfg.duration-phase)/Math.min(cfg.fade,cfg.duration)) : 1;
      return {time:phase,alpha:fade*Math.min(1,cfg.intensity/100),strength:Math.max(0,cfg.intensity/100-1)};
    }
  };
}

// Apply the same envelope to all drawing backends, including effects without a voice parameter.
export function styleTrigger(ctx, sample) {
  ctx.globalAlpha *= sample.alpha;
  const b=sample.strength;
  if (b<.001) return;
  ctx.filter='brightness('+(1+.48*b)+') saturate('+(1+.38*b)+')';
  const scale=1+b*(.065+.017*Math.sin(sample.time*9));
  ctx.translate(180,140);
  ctx.scale(scale,scale);
  ctx.translate(-180,-140);
}

export function triggerEditor(editor,T,current,dirty,replay) {
  const select=editor.querySelector('.rp-background-layer-activation');
  const box=document.createElement('div');
  box.className='rp-background-wide-field rp-trigger-options';
  select.closest('label').after(box);
  for (const [key,def] of Object.entries({...switches,...ranges})) {
    const label=document.createElement('label');
    const input=document.createElement('input');
    input.dataset.trigger=key;
    if (ranges[key]) {
      Object.assign(input,{type:'number',min:def[1],max:def[2],step:def[3]});
      label.append(T(def[4],def[5]),input);
    } else {
      input.type='checkbox';
      label.append(input,T(def[1],def[2]));
    }
    box.append(label);
  }
  const button=document.createElement('button');
  button.type='button';button.textContent=T('Rejouer dans l’aperçu','Replay in preview');
  button.addEventListener('click',replay);
  box.append(button);
  function show(item) {
    item.trigger=triggerSettings(item.trigger);
    box.hidden=!['voice','entry'].includes(item.activation);
    button.hidden=item.activation!=='entry';
    for (const n of box.querySelectorAll('input')) {
      const k=n.dataset.trigger;
      n.parentElement.hidden=(k==='boost')!==(item.activation==='voice');
      n[n.type==='checkbox'?'checked':'value']=item.trigger[k];
    }
  }
  box.addEventListener('input',e=>{
    const item=current(),n=e.target;
    if (!item || !n.dataset.trigger || (n.type==='number' && n.value==='')) return;
    item.trigger=triggerSettings({...item.trigger,[n.dataset.trigger]:n.type==='checkbox'?n.checked:Number(n.value)});
    dirty();
    if(item.activation==='entry')replay();
  });
  box.addEventListener('change',()=>show(current()));
  return show;
}
