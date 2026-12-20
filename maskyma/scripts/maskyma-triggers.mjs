function power(value) {
  const n=Number(value ?? 150);
  return Number.isFinite(n) ? Math.min(300,Math.max(0,n)) : 150;
}

export function normalizeActivation(layer) {
  return {
    // Preserve legacy layers without turning a one-shot into a permanent effect.
    enabled:layer.enabled!==false && layer.activation!=='entry',
    activation:['always','only','voice'].includes(layer.activation) ? layer.activation : 'always',
    trigger:{boost:power(layer.trigger?.boost)}
  };
}

export function createBoost() {
  let profile, last=0, boost=0, dt=0;
  const clocks=new Map();
  return {
    begin(now,id,speaking) {
      if (profile!==id) {
        profile=id;
        last=now;
        clocks.clear();
        boost=0;
      }
      dt=Math.max(0,Math.min(.25,now-last));
      boost+=(Number(speaking)-boost)*(1-Math.exp(-dt/(speaking ? .09 : .32)));
      last=now;
    },
    apply(ctx,layer,time) {
      if (layer.activation!=='voice') return time;
      const b=boost*layer.trigger.boost/100;
      const advance=(clocks.get(layer.id) || 0)+dt*b*.65;
      clocks.set(layer.id,advance);
      time+=advance;
      if (b>=.001) {
        ctx.filter='brightness('+(1+.48*b)+') saturate('+(1+.38*b)+')';
        const scale=1+b*(.065+.017*Math.sin(time*9));
        ctx.translate(180,140);
        ctx.scale(scale,scale);
        ctx.translate(-180,-140);
      }
      return time;
    }
  };
}

export function boostEditor(editor,T,current,dirty) {
  const select=editor.querySelector('.rp-background-layer-activation');
  const label=document.createElement('label');
  label.className='rp-boost-power';
  const input=document.createElement('input');
  Object.assign(input,{type:'number',min:0,max:300,step:5});
  label.append(T('Puissance du boost (%)','Boost power (%)'),input);
  select.closest('label').after(label);
  input.addEventListener('input',()=>{
    const item=current();
    if (!item || input.value==='') return;
    item.trigger={boost:power(input.value)};
    dirty();
  });
  input.addEventListener('change',()=>{input.value=power(current()?.trigger?.boost);});
  return item=>{
    item.trigger={boost:power(item.trigger?.boost)};
    label.hidden=item.activation!=='voice';
    input.value=item.trigger.boost;
  };
}
