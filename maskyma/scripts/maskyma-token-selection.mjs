// Actor flags survive scene changes and new token drops. Profile IDs belong to
// each user's personal library, so each user has an independent association.
export const TOKEN_PROFILE_FLAG = 'tokenPortraitProfiles';
export function sourceActor(token, actors) {
  const doc = token?.document ?? token;
  return actors?.get(doc?.actorId ?? doc?.actor?.id) ?? null;
}
export function excludedActorIds(game, moduleId) {
  const ids = game.settings.get(moduleId, 'excludedAvatarActors');
  return Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : [];
}
export function tokenExcluded(token, game, moduleId) {
  const doc = token?.document ?? token;
  const id = doc?.actorId ?? doc?.actor?.id;
  return Boolean(id && excludedActorIds(game, moduleId).includes(id));
}
export function profileExcluded(profileId, game, moduleId) {
  return excludedActorIds(game, moduleId).some(id => game.actors.get(id)?.getFlag(moduleId, TOKEN_PROFILE_FLAG)?.[game.user.id] === profileId);
}
export function createTokenSelection({ game, canvas, hooks, moduleId, profiles, activateProfile, activateToken, activateNarrator, reportError, onChange = () => {} }) {
  let busy = false;
  let revision = 0, timer, queue = Promise.resolve();
  const enabled = () => Boolean(game.user?.isGM && game.settings.get(moduleId, 'autoTokenPortrait'));
  const locked = () => Boolean(game.user?.isGM && game.settings.get(moduleId, 'narratorLocked'));
  const actorFor = token => sourceActor(token, game.actors);
  const profileFor = token => {
    const id = actorFor(token)?.getFlag(moduleId, TOKEN_PROFILE_FLAG)?.[game.user.id];
    return profiles().find(p => p.id === id);
  };
  // Resolve only the local user's library. A blank selection keeps manual playback.
  function playerProfile(active) {
    if (game.user.isGM) return active;
    const tokens = canvas.tokens?.controlled ?? [];
    if (!tokens.length) return active;
    const actor = actorFor(tokens[0]);
    if (tokens.length !== 1 || !actor?.isOwner || tokens[0].isOwner === false) return null;
    const linked = profileFor(tokens[0]);
    if (linked) return linked;
    const normalize = value => String(value || '').trim().normalize().toLowerCase();
    const name = normalize(actor.name);
    const matches = profiles().filter(p => !p.parentProfileId && name &&
      [p.profileName,p.displayName].some(label => normalize(label) === name));
    // An unrelated owned token must not erase the displayed portrait's keys.
    if (!matches.length) return active;
    return matches.length === 1 ? matches[0] : null;
  }
  function schedule() {
    const request = ++revision;
    clearTimeout(timer);
    busy = locked() || enabled();
    onChange();
    if (locked()) {
      queue = queue.then(() => { if (locked()) return activateNarrator({ notify: false }); }).catch(reportError).finally(() => { if (request === revision) { busy = false; onChange(); } });
      return;
    }
    if (!enabled()) return;
    timer = setTimeout(() => {
      const selected = canvas.tokens?.controlled ?? [];
      if (selected.length > 1) { busy = false; onChange(); return; }
      const token = selected[0];
      queue = queue.then(async () => {
        const current = canvas.tokens?.controlled ?? [];
        if (request !== revision || locked() || !enabled() || current.length !== selected.length || current[0] !== token) return;
        if (!token || tokenExcluded(token, game, moduleId)) { await activateNarrator({ notify: false }); return; }
        const profile = profileFor(token);
        if (profile) await activateProfile(profile.id, { notify: false });
        else await activateToken(token, { notify: false });
      }).catch(reportError).finally(() => { if (request === revision) { busy = false; onChange(); } });
    }, 60);
  }
  async function associate(token, profileId) {
    const actor = actorFor(token);
    if (!game.user?.isGM && (!actor?.isOwner || token.isOwner === false)) return false;
    if (!actor || (profileId && !profiles().some(p => p.id === profileId))) return false;
    if (profileId) await actor.update({[`flags.${moduleId}.${TOKEN_PROFILE_FLAG}.${game.user.id}`]: profileId});
    else await actor.update({[`flags.${moduleId}.${TOKEN_PROFILE_FLAG}.-=${game.user.id}`]: null});
    const saved = actor.getFlag(moduleId, TOKEN_PROFILE_FLAG)?.[game.user.id];
    schedule();
    return (saved || "") === (profileId || "");
  }
  hooks.on('controlToken', schedule);
  hooks.on('canvasReady', schedule);
  hooks.on('canvasTearDown', () => { ++revision; clearTimeout(timer); busy = true; onChange(); });
  hooks.on('updateActor', actor => {
    if (!game.user.isGM && canvas.tokens?.controlled?.some(t => actorFor(t)?.id === actor.id)) schedule();
  });
  return { schedule, playerProfile, associate, profileFor, actorFor, revision: () => revision, busy: () => busy };
}
