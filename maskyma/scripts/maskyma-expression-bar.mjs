// Uses the same active-character context and guarded activation as Stream Deck.
export function expressionPage(context, state) {
  if (state.characterId !== context.characterId) { state.characterId = context.characterId; state.page = 1; }
  const pages = Math.max(3, Math.ceil(context.expressions.length / 10));
  state.page = Math.max(1, Math.min(pages, state.page || 1));
  return {pages, page:state.page, slots:Array.from({length:10}, (_,i)=>context.expressions[(state.page-1)*10+i] || null)};
}
export function renderExpressionBar({context, state, visible, layout, size, gap, placement, esc, L, activate, drag, position, rerender}) {
  state.cleanup?.(); state.cleanup = null;
  let bar = document.getElementById('rp-expression-shortcuts');
  if (!visible) { bar?.remove(); return; }
  if (!bar) { bar=document.createElement('div');bar.id='rp-expression-shortcuts';document.body.append(bar); }
  const {pages,page,slots}=expressionPage(context,state);
  bar.className=`rp-shortcuts-${layout}${placement?' rp-placement-mode':''}`;
  bar.setAttribute('aria-label',L('Character expressions','Expressions du personnage'));
  bar.style.setProperty('--rp-shortcut-size',`${size}px`);
  bar.style.setProperty('--rp-shortcut-gap',`${gap}px`);
  bar.innerHTML=`${placement?`<button type="button" class="rp-drag-handle rp-shortcuts-drag" title="${L('Move expression bar','Déplacer la barre d’expressions')}"><i class="fas fa-grip"></i></button>`:''}<div class="rp-shortcut-slots">${slots.map((p,i)=>`<button type="button" class="rp-shortcut-slot ${p?'':'empty'} ${p?.id===context.activeId?'active':''}" ${p?'':'disabled'} data-expression-slot="${i}" title="${esc(p?.profileName || L('Empty expression slot','Emplacement d’expression vide'))}" aria-pressed="${Boolean(p && p.id===context.activeId)}"><span class="rp-shortcut-number">${i+1}</span>${p?`<img src="${esc(p.idleImage || 'icons/svg/mystery-man.svg')}" alt=""><span class="rp-shortcut-name">${esc(p.id===context.characterId?L('Default','Par défaut'):p.profileName)}</span>`:'<i class="fas fa-masks-theater rp-shortcut-empty-icon"></i>'}</button>`).join('')}</div><div class="rp-shortcut-pages"><button type="button" data-expression-page="1" title="${L('Next page','Page suivante')}"><i class="fas fa-caret-up"></i></button><span>${page}/${pages}</span><button type="button" data-expression-page="-1" title="${L('Previous page','Page précédente')}"><i class="fas fa-caret-down"></i></button></div>`;
  bar.querySelectorAll('[data-expression-page]').forEach(b=>b.onclick=()=>{state.page=(page-1+Number(b.dataset.expressionPage)+pages)%pages+1;rerender();});
  bar.querySelectorAll('[data-expression-slot]').forEach(b=>b.onclick=()=>{const p=slots[Number(b.dataset.expressionSlot)];if(p)void activate(p.id,context.characterId,context.revision);});
  if(placement)state.cleanup=drag(bar,bar.querySelector('.rp-shortcuts-drag'));
  position();
}
