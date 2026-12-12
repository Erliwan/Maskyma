const running = new Map();
export function clearExpressionCrossfades(userId) {
  const keys = userId == null ? [...running.keys()] : [String(userId)];
  for (const key of keys) { const entry = running.get(key); if (!entry) continue; running.delete(key); entry.animations.forEach(a => a.cancel()); entry.ghost.remove(); }
}
export function isExpressionChange(previous, next) {
  return Boolean(previous?.profileId && next?.profileId && previous.profileId !== next.profileId
    && (previous.characterId || previous.profileId) === (next.characterId || next.profileId));
}
export function renderExpressionCrossfade(userId, render, duration = 450) {
  const key = String(userId), selector = `.rp-card[data-user-id="${CSS.escape(key)}"]`;
  const old = document.querySelector(selector);
  clearExpressionCrossfades(key);
  if (!old || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { render(); return; }
  const rect = old.getBoundingClientRect();
  if (!rect.width || !rect.height) { render(); return; }
  const ghost = old.cloneNode(true);
  // Freeze actual computed presentation, including speech pose and inherited HUD
  // animation settings. Copy canvas pixels: cloneNode alone produces blank layers.
  const originals = [old, ...old.querySelectorAll('*')], copies = [ghost, ...ghost.querySelectorAll('*')];
  originals.forEach((source, i) => {
    const target = copies[i], style = getComputedStyle(source);
    for (const name of style) target.style.setProperty(name, style.getPropertyValue(name));
    target.style.setProperty('animation', 'none', 'important');
    target.style.setProperty('transition', 'none', 'important');
    target.removeAttribute('id'); target.removeAttribute('data-user-id');
    if (source.tagName === 'CANVAS') { try { target.getContext('2d')?.drawImage(source, 0, 0); } catch {} }
  });
  ghost.querySelectorAll('button').forEach(button => button.remove());
  ghost.classList.remove('rp-gm-crossfade-in', 'rp-gm-crossfade-ghost');
  ghost.classList.add('rp-expression-fade-snapshot');
  ghost.setAttribute('aria-hidden', 'true'); ghost.inert = true;
  Object.assign(ghost.style, {position:'fixed',left:`${rect.left}px`,top:`${rect.top}px`,width:`${rect.width}px`,height:`${rect.height}px`,right:'auto',bottom:'auto',margin:'0',transform:'none',opacity:'1',pointerEvents:'none',zIndex:'10000'});
  render();
  const next = document.querySelector(selector);
  if (!next) return;
  document.body.appendChild(ghost);
  const options = {duration, easing:'cubic-bezier(.4, 0, .2, 1)', fill:'both'};
  const animations = [next.animate([{opacity:0},{opacity:1}],options), ghost.animate([{opacity:1},{opacity:0}],options)];
  const entry = {ghost, animations}; running.set(key, entry);
  Promise.all(animations.map(a => a.finished.catch(() => {}))).then(() => {
    if (running.get(key) === entry) clearExpressionCrossfades(key);
  });
}
