const pending = new WeakMap();

// Keep the current image in the document until its replacement has decoded.
// A stop, new utterance or card replacement invalidates the pending swap.
export async function showSpeech(card, speaking, restart) {
  if (!speaking) {
    pending.delete(card);
    card.classList.remove("rp-speaking");
    return;
  }
  if (pending.has(card) || card.classList.contains("rp-speaking")) return;
  const original = card.querySelector(".rp-image-speaking");
  if (!original) return;
  const next = restart ? original.cloneNode(false) : original;
  const request = {};
  pending.set(card,request);
  try {
    if (restart) next.src=original.src;
    if (next.decode) await next.decode();
    else if (!next.complete) await new Promise((resolve,reject)=>{
      next.addEventListener("load",resolve,{once:true});
      next.addEventListener("error",reject,{once:true});
    });
    if (pending.get(card)!==request || !card.isConnected || !card.contains(original) || !next.naturalWidth) return;
    if (restart) original.replaceWith(next);
    card.classList.add("rp-speaking");
  } catch {
    // A failed decode leaves the idle portrait visible.
  } finally {
    if (pending.get(card)===request) pending.delete(card);
  }
}

export function linkedActor(game,canvas,ownerId,profileId) {
  const owner=game.users.get(ownerId);
  if (!owner || owner.isGM || !profileId) return null;
  const links=Array.from(game.actors.values()).filter(a=>
    a.getFlag?.("reactive-portraits","tokenPortraitProfiles")?.[ownerId]===profileId);
  if(links.length!==1)return null;
  const source=links[0];
  const tokens=(canvas?.tokens?.placeables ?? []).filter(t=>t.document?.actorId===source.id && t.actor);
  // Only an unambiguous scene instance can supply a synthetic token sheet.
  const actor=tokens.length===1 ? tokens[0].actor : source;
  if (!game.user.isGM && !actor.testUserPermission?.(game.user,"OBSERVER"))return null;
  return actor;
}

export function watchImageSize(panel,L) {
  const box=panel.querySelector(".rp-editor-images");
  if (!box)return;
  const hint=document.createElement("small");
  hint.setAttribute("role","status");
  box.append(hint);
  function refresh() {
    hint.textContent="";
    for(const input of box.querySelectorAll('input[name="idleImage"],input[name="speakingImage"]')) {
      if(!input.value)continue;
      try {
        const url=new URL(input.value,location.href);
        const size=performance.getEntriesByName(url.href,"resource").at(-1)?.encodedBodySize;
        if(size>10*1024*1024) {
          hint.textContent=L("Large portrait","Portrait volumineux")+" ("+Math.round(size/1048576)+" "+
            L("MB). Consider optimizing this image.","Mo). Pense à optimiser cette image.");
          break;
        }
      } catch {}
    }
  }
  box.addEventListener("input",refresh);
  box.addEventListener("load",refresh,true);
  panel.addEventListener("maskyma:profile-editor-selected",refresh);
  refresh();
}
