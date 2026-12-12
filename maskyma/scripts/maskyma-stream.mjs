const MODULE_ID = "reactive-portraits";
const LEGACY_STREAM_ID = "maskyma-stream";
const CORE_ID = "reactive-portraits";
const OBS_DEFAULT_PORT = 17891;
const STREAMDECK_DEFAULT_PORT = 17890;

function isFrench() { return String(game?.i18n?.lang || "en").toLowerCase().startsWith("fr"); }
function tr(fr, en) { return isFrench() ? fr : en; }

const state = {
  obsTimer: null,
  streamDeckTimer: null,
  commandSeq: 0,
  clientId: null,
  obsConnected: false,
  streamDeckConnected: false,
  lastObsSeen: 0,
  lastStreamDeckSeen: 0,
  lastError: "",
  pushQueued: false,
  pushTimer: null,
  pushing: false,
  obsPushing: false,
  obsPending: false,
  streamDeckPolling: false,
  coreHooks: []
};

Hooks.once("init", () => {
  registerSetting("obsEnabled", tr("Maskyma Stream : OBS activé", "Maskyma Stream: OBS enabled"), Boolean, true);
  registerSetting("obsPort", tr("Port OBS", "OBS port"), Number, OBS_DEFAULT_PORT, true, { range: { min: 1024, max: 65535, step: 1 } });
  registerSetting("obsToken", tr("Clé de sécurité OBS", "OBS security key"), String, "", true);
  registerSetting("obsShowNames", tr("OBS : afficher les noms", "OBS: show names"), Boolean, true);
  registerSetting("obsPortraitSize", tr("OBS : taille portraits", "OBS: portrait size"), Number, 260, true, { range: { min: 80, max: 600, step: 10 } });
  registerSetting("obsPortraitGap", tr("OBS : espacement portraits", "OBS: portrait spacing"), Number, 16, true, { range: { min: 0, max: 100, step: 1 } });
  registerSetting("obsHighlightSpeaker", tr("OBS : mettre en avant l’intervenant", "OBS: highlight speaker"), Boolean, true);
  registerSetting("obsPlayersPortraitSize", tr("OBS joueurs : taille portraits", "OBS players: portrait size"), Number, 220, true, { range: { min: 80, max: 600, step: 10 } });
  registerSetting("obsPlayersPortraitGap", tr("OBS joueurs : espacement", "OBS players: spacing"), Number, 16, true, { range: { min: 0, max: 100, step: 1 } });
  game.settings.register(MODULE_ID, "obsPlayersOrientation", { name: tr("OBS joueurs : orientation", "OBS players: orientation"), scope: "client", config: true, type: String, choices: { horizontal: tr("Horizontal", "Horizontal"), vertical: tr("Vertical", "Vertical") }, default: "horizontal", onChange: restart });
  registerSetting("obsGmPortraitSize", tr("OBS MJ / PNJ : taille portrait", "OBS GM / NPC: portrait size"), Number, 320, true, { range: { min: 80, max: 800, step: 10 } });
  registerSetting("obsSpeakerPortraitSize", tr("OBS intervenant : taille portrait", "OBS speaker: portrait size"), Number, 360, true, { range: { min: 80, max: 800, step: 10 } });

  registerSetting("streamDeckEnabled", tr("Maskyma Stream : Stream Deck activé", "Maskyma Stream: Stream Deck enabled"), Boolean, true);
  registerSetting("streamDeckPort", "Port Stream Deck", Number, STREAMDECK_DEFAULT_PORT, true, { range: { min: 1024, max: 65535, step: 1 } });
  registerSetting("streamDeckToken", tr("Clé de sécurité Stream Deck", "Stream Deck security key"), String, "", true);
  registerSetting("streamDeckPolling", tr("Fréquence Stream Deck (ms)", "Stream Deck polling rate (ms)"), Number, 250, true, { range: { min: 100, max: 2000, step: 50 } });
});

Hooks.once("ready", () => {
  if (!core()) {
    ui.notifications?.error("Maskyma : API des portraits indisponible.");
    return;
  }
  state.clientId = `${game.user.id}-${crypto.randomUUID?.() || foundry.utils.randomID()}`;
  migrateLegacySettings().then(() => restart()).catch(err => { console.warn(`${MODULE_ID} | migration`, err); restart(); });
  registerCoreHooks();
  exposeApi();
  installCoreConfigIntegration();
  console.info(`${MODULE_ID} | unified stream bridge ready`);
});

Hooks.once("shutdown", () => { stopAll(); unregisterCoreHooks(); });

async function migrateLegacySettings() {
  const clientStore = game.settings.storage.get("client");
  if (!clientStore) return;
  const mappings = {
    obsOverlayEnabled: "obsEnabled", obsOverlayPort: "obsPort", obsBridgeToken: "obsToken",
    obsShowNames: "obsShowNames", obsPortraitSize: "obsPortraitSize", obsPortraitGap: "obsPortraitGap",
    obsHighlightSpeaker: "obsHighlightSpeaker", obsPlayersPortraitSize: "obsPlayersPortraitSize",
    obsPlayersPortraitGap: "obsPlayersPortraitGap", obsPlayersOrientation: "obsPlayersOrientation",
    obsGmPortraitSize: "obsGmPortraitSize", obsSpeakerPortraitSize: "obsSpeakerPortraitSize",
    streamDeckBridgeEnabled: "streamDeckEnabled", streamDeckBridgePort: "streamDeckPort",
    streamDeckBridgeToken: "streamDeckToken", streamDeckBridgePolling: "streamDeckPolling"
  };
  for (const [oldKey, newKey] of Object.entries(mappings)) {
    const oldEntry = clientStore.get(`${LEGACY_STREAM_ID}.${newKey}`) || clientStore.get(`${CORE_ID}.${oldKey}`);
    if (!oldEntry) continue;
    const current = game.settings.get(MODULE_ID, newKey);
    const setting = game.settings.settings.get(`${MODULE_ID}.${newKey}`);
    if (!setting || current !== setting.default) continue;
    try { await game.settings.set(MODULE_ID, newKey, oldEntry.value); }
    catch (err) { console.warn(`${MODULE_ID} | migration failed for ${newKey}`, err); }
  }
}

function registerSetting(key, name, type, defaultValue, config = true, extra = {}) {
  game.settings.register(MODULE_ID, key, { name, scope: "client", config, type, default: defaultValue, onChange: restart, ...extra });
}

function core() {
  return game.modules.get(CORE_ID)?.api || globalThis.Maskyma || null;
}

function clamp(value, min, max) { const n = Number(value); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min; }
function tokenValid(value) { return /^[0-9a-f]{64}$/i.test(String(value || "").trim()); }
function clone(value) { return value == null ? value : structuredClone(value); }

function absoluteAssetUrl(url = "") {
  const value = String(url || "").trim();
  if (!value) return "";
  try { return new URL(value, globalThis.location?.href || "http://127.0.0.1/").href; }
  catch { return value; }
}

function getObsPort() { return clamp(game.settings.get(MODULE_ID, "obsPort") || OBS_DEFAULT_PORT, 1024, 65535); }
function getStreamDeckPort() { return clamp(game.settings.get(MODULE_ID, "streamDeckPort") || STREAMDECK_DEFAULT_PORT, 1024, 65535); }
function getObsToken() { return String(game.settings.get(MODULE_ID, "obsToken") || "").trim(); }
function getStreamDeckToken() { return String(game.settings.get(MODULE_ID, "streamDeckToken") || "").trim(); }

function registerCoreHooks() {
  if (state.coreHooks.length) return;
  const add = (name, fn) => state.coreHooks.push([name, Hooks.on(name, fn)]);
  // Speaking is an OBS-only presentation concern. Do not rebuild Stream Deck
  // keys for every voice activity transition.
  add("maskyma.speakingChanged", onSpeakingChangedForObs);
  for (const hook of [
    "maskyma.profileChanged", "maskyma.profilesChanged", "maskyma.temporaryAvatarChanged",
    "maskyma.shortcutPageChanged", "maskyma.shortcutsChanged", "maskyma.microphoneChanged"
  ]) add(hook, schedulePush);
}
function unregisterCoreHooks() {
  for (const [name, id] of state.coreHooks.splice(0)) Hooks.off(name, id);
}

// Voice activity is latency-sensitive. Core is the single source of truth, so
// speakingChanged bypasses the normal 60 ms debounce and is pushed to OBS
// immediately. Other presentation/configuration events keep the debounce.
function onSpeakingChangedForObs() {
  void pushObsState();
}

function schedulePush() {
  if (state.pushQueued) return;
  state.pushQueued = true;
  state.pushTimer = setTimeout(async () => {
    state.pushTimer = null;
    state.pushQueued = false;
    await Promise.allSettled([pushObsState(), pushStreamDeckState()]);
  }, 60);
}

function buildObsSnapshot() {
  const users = (core()?.getPresentationUsers?.() || []).map(config => ({
    userId: config.userId,
    name: config.name || game.users.get(config.userId)?.name || "Joueur",
    isGM: Boolean(config.isGM ?? game.users.get(config.userId)?.isGM),
    isSpeaking: Boolean(config.isSpeaking),
    idleImage: absoluteAssetUrl(config.idleImage || "icons/svg/mystery-man.svg"),
    speakingImage: absoluteAssetUrl(config.speakingImage || config.idleImage || "icons/svg/mystery-man.svg"),
    haloColor: config.haloColor || "#50beff",
    haloIntensity: Number(config.haloIntensity ?? 60),
    haloSize: Number(config.haloSize ?? 100),
    haloEnabled: Boolean(config.haloEnabled)
  }));
  return {
    protocol: 1,
    moduleVersion: game.modules.get(CORE_ID)?.version || "unknown",
    timestamp: Date.now(),
    settings: {
      showNames: Boolean(game.settings.get(MODULE_ID, "obsShowNames")),
      portraitSize: Number(game.settings.get(MODULE_ID, "obsPortraitSize") || 260),
      portraitGap: Number(game.settings.get(MODULE_ID, "obsPortraitGap") || 16),
      highlightSpeaker: Boolean(game.settings.get(MODULE_ID, "obsHighlightSpeaker")),
      playersPortraitSize: Number(game.settings.get(MODULE_ID, "obsPlayersPortraitSize") || 220),
      playersPortraitGap: Number(game.settings.get(MODULE_ID, "obsPlayersPortraitGap") ?? 16),
      playersOrientation: game.settings.get(MODULE_ID, "obsPlayersOrientation") || "horizontal",
      gmPortraitSize: Number(game.settings.get(MODULE_ID, "obsGmPortraitSize") || 320),
      speakerPortraitSize: Number(game.settings.get(MODULE_ID, "obsSpeakerPortraitSize") || 360)
    },
    users
  };
}

async function pushObsState() {
  if (!game.ready || !game.user.isGM || !game.settings.get(MODULE_ID, "obsEnabled")) return false;
  const token = getObsToken();
  if (!tokenValid(token)) { state.obsConnected = false; return false; }
  if (state.obsPushing) { state.obsPending = true; return false; }
  state.obsPushing = true;
  try {
    const response = await fetch(`http://127.0.0.1:${getObsPort()}/foundry/state`, {
      method: "POST", cache: "no-store", mode: "cors", credentials: "omit",
      signal: AbortSignal.timeout(1800),
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}`, "X-Maskyma-OBS": "1" },
      body: JSON.stringify(buildObsSnapshot())
    });
    state.obsConnected = response.ok;
    if (response.ok) state.lastObsSeen = Date.now();
    return response.ok;
  } catch (err) {
    state.obsConnected = false;
    state.lastError = err?.message || String(err);
    return false;
  } finally {
    state.obsPushing = false;
    if (state.obsPending) {
      state.obsPending = false;
      queueMicrotask(() => void pushObsState());
    }
  }
}

function profileSummary(profile) {
  if (!profile) return null;
  return {
    id: profile.id,
    name: profile.profileName || profile.displayName || "",
    displayName: profile.displayName || profile.profileName || "",
    imageUrl: absoluteAssetUrl(profile.idleImage || profile.speakingImage || ""),
    favoriteSlot: Number(profile.favoriteSlot || 0),
    temporary: Boolean(profile.temporary)
  };
}

function buildStreamDeckSnapshot() {
  const api = core();
  const profiles = api?.getProfiles?.() || [];
  const active = api?.getActiveProfile?.() || null;
  const shortcuts = api?.getShortcuts?.() || [];
  const favorites = Array.from({ length: 100 }, (_, i) => api?.getFavorite?.(i + 1) || null);
  return {
    protocol: 2,
    moduleVersion: game.modules.get(CORE_ID)?.version || "unknown",
    foundryVersion: game.version,
    userId: game.user.id,
    userName: game.user.name,
    isGM: Boolean(game.user.isGM),
    activeProfile: profileSummary(active),
    shortcutPage: Number(api?.getCurrentShortcutPage?.() || 1),
    shortcuts: shortcuts.map((p, i) => ({ slot: i + 1, profile: profileSummary(p) })),
    favorites: favorites.map((p, i) => ({ slot: i + 1, profile: profileSummary(p) })),
    profiles: profiles.map(profileSummary),
    microphoneEnabled: Boolean(api?.isMicrophoneEnabled?.()),
    temporaryAvatarActive: Boolean(api?.isTemporaryAvatarActive?.()),
    timestamp: Date.now()
  };
}

async function streamDeckFetch(path, options = {}) {
  const token = getStreamDeckToken();
  if (!tokenValid(token)) throw new Error(tr("Clé Stream Deck manquante ou invalide", "Missing or invalid Stream Deck key"));
  return fetch(`http://127.0.0.1:${getStreamDeckPort()}${path}`, {
    signal: AbortSignal.timeout(1800),
    cache: "no-store", mode: "cors", credentials: "omit",
    ...options,
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}`, "X-Maskyma-Protocol": "2", ...(options.headers || {}) }
  });
}

async function pushStreamDeckState() {
  if (!game.ready || !game.settings.get(MODULE_ID, "streamDeckEnabled") || state.pushing) return false;
  state.pushing = true;
  try {
    const response = await streamDeckFetch("/foundry/state", { method: "POST", body: JSON.stringify(buildStreamDeckSnapshot()) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json().catch(() => ({}));
    state.streamDeckConnected = data.streamDeckConnected !== false;
    state.lastStreamDeckSeen = Date.now();
    return true;
  } catch (err) {
    state.streamDeckConnected = false;
    state.lastError = err?.message || String(err);
    return false;
  } finally { state.pushing = false; }
}

async function executeCommand(command = {}) {
  const api = core();
  switch (command.type) {
    case "activateNarrator": return api.activateNarrator();
    case "nextShortcutPage": return api.nextShortcutPage();
    case "previousShortcutPage": return api.previousShortcutPage();
    case "toggleTemporaryAvatar": return api.toggleTemporaryAvatar();
    case "useSelectedToken": return api.useSelectedToken();
    case "releaseTemporaryAvatar": return api.releaseTemporaryAvatar();
    case "toggleMicrophone": return api.toggleMicrophone();
    case "enableMicrophone": return api.enableMicrophone();
    case "disableMicrophone": return api.disableMicrophone();
    case "activateProfile": return api.activateProfile(String(command.profileId || command.id || ""));
    case "activateFavorite": return api.activateFavorite(Number(command.slot || command.favorite || 0));
    case "activateShortcut": return api.activateShortcut(Number(command.slot || 0), command.page ? Number(command.page) : undefined);
    case "setShortcutPage": return api.setShortcutPage(Number(command.page || 1));
    case "requestState": return pushStreamDeckState();
    default: return false;
  }
}

async function pollStreamDeck() {
  if (!game.settings.get(MODULE_ID, "streamDeckEnabled") || state.streamDeckPolling) return;
  state.streamDeckPolling = true;
  try {
    const client = encodeURIComponent(state.clientId || game.user.id);
    const response = await streamDeckFetch(`/foundry/commands?clientId=${client}&after=${Number(state.commandSeq || 0)}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json().catch(() => ({}));
    state.streamDeckConnected = data.streamDeckConnected !== false;
    state.lastStreamDeckSeen = Date.now();
    for (const item of Array.isArray(data.commands) ? data.commands.slice(0, 100) : []) {
      const seq = Number(item?.seq);
      if (!Number.isSafeInteger(seq) || seq <= state.commandSeq) continue;
      // Mark each command as consumed before execution to prevent replay on failure.
      state.commandSeq = seq;
      await executeCommand(item.command || {});
    }
    const latestSeq = Number(data.latestSeq);
    if (Number.isSafeInteger(latestSeq)) state.commandSeq = Math.max(state.commandSeq, latestSeq);
  } catch (err) {
    state.streamDeckConnected = false;
    state.lastError = err?.message || String(err);
  } finally {
    state.streamDeckPolling = false;
  }
}

async function startStreamDeck() {
  if (!game.settings.get(MODULE_ID, "streamDeckEnabled") || !tokenValid(getStreamDeckToken())) return false;
  try {
    const response = await streamDeckFetch("/status");
    if (response.ok) {
      const data = await response.json().catch(() => ({}));
      state.commandSeq = Number(data.latestSeq || 0);
      state.streamDeckConnected = data.streamDeckConnected !== false;
      await pushStreamDeckState();
    }
  } catch {}
  clearInterval(state.streamDeckTimer);
  state.streamDeckTimer = setInterval(pollStreamDeck, clamp(game.settings.get(MODULE_ID, "streamDeckPolling") || 250, 100, 2000));
  return true;
}

function startObs() {
  clearInterval(state.obsTimer);
  if (!game.user.isGM || !game.settings.get(MODULE_ID, "obsEnabled")) return;
  pushObsState();
  state.obsTimer = setInterval(pushObsState, 2000);
}

function stopAll() {
  clearInterval(state.obsTimer); clearInterval(state.streamDeckTimer);
  if (state.pushTimer) clearTimeout(state.pushTimer);
  state.obsTimer = state.streamDeckTimer = state.pushTimer = null;
  state.pushQueued = false;
  state.obsPending = false;
}

function restart() {
  if (!game.ready) return;
  stopAll();
  startObs();
  startStreamDeck();
}

function exposeApi() {
  const api = {
    restart,
    testOBS: pushObsState,
    testStreamDeck: pushStreamDeckState,
    getStatus: () => clone({
      obsConnected: state.obsConnected,
      streamDeckConnected: state.streamDeckConnected,
      lastObsSeen: state.lastObsSeen,
      lastStreamDeckSeen: state.lastStreamDeckSeen,
      obsPort: getObsPort(),
      streamDeckPort: getStreamDeckPort(),
      lastError: state.lastError
    })
  };
  globalThis.MaskymaStream = api;
  const module = game.modules.get(MODULE_ID);
  if (module) {
    module.api = module.api || {};
    module.api.stream = api;
  }
}


// ---- Integrated Maskyma configuration ------------------------------------
function escHtml(value = "") {
  return String(value).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}

function streamStatusLabel(connected, enabled) {
  if (!enabled) return `<span class="ms-status off"><i class="fas fa-circle"></i> ${tr("Désactivé", "Disabled")}</span>`;
  return connected
    ? `<span class="ms-status ok"><i class="fas fa-circle"></i> ${tr("Connecté", "Connected")}</span>`
    : `<span class="ms-status warn"><i class="fas fa-circle"></i> ${tr("En attente", "Waiting")}</span>`;
}

function streamPanelHtml() {
  const obsEnabled = Boolean(game.settings.get(MODULE_ID, "obsEnabled"));
  const sdEnabled = Boolean(game.settings.get(MODULE_ID, "streamDeckEnabled"));
  const orientation = game.settings.get(MODULE_ID, "obsPlayersOrientation") || "horizontal";
  return `<div class="rp-tab-scroll ms-stream-grid">
    <section class="rp-section rp-compact-card ms-card">
      <div class="ms-card-head"><div><h3><i class="fas fa-video"></i> OBS Studio</h3><small>Overlay des portraits Maskyma dans OBS.</small></div><div data-ms-status="obs">${streamStatusLabel(state.obsConnected, obsEnabled)}</div></div>
      <label class="rp-checkbox"><input data-ms="obsEnabled" type="checkbox" ${obsEnabled ? "checked" : ""}> ${tr("Activer l’intégration OBS","Enable OBS integration")}</label>
      <div class="ms-form-grid">
        <label>Port<input data-ms="obsPort" type="number" min="1024" max="65535" value="${getObsPort()}"></label>
        <label>${tr("Clé de sécurité","Security key")}<div class="ms-token-row"><input data-ms="obsToken" type="password" value="${escHtml(getObsToken())}" placeholder="64 caractères hexadécimaux"><button type="button" data-ms-action="copy-obs" title="Copier"><i class="fas fa-copy"></i></button></div></label>
      </div>
      <div class="ms-inline-actions"><button type="button" data-ms-action="test-obs"><i class="fas fa-plug"></i> ${tr("Tester OBS","Test OBS")}</button></div>
      <details class="ms-details"><summary>Options d’overlay</summary>
        <div class="ms-form-grid ms-options">
          <label class="rp-checkbox"><input data-ms="obsShowNames" type="checkbox" ${game.settings.get(MODULE_ID,"obsShowNames") ? "checked" : ""}> ${tr("Afficher les noms","Show names")}</label>
          <label class="rp-checkbox"><input data-ms="obsHighlightSpeaker" type="checkbox" ${game.settings.get(MODULE_ID,"obsHighlightSpeaker") ? "checked" : ""}> ${tr("Mettre en avant l’intervenant","Highlight speaker")}</label>
          <label>${tr("Taille portraits","Portrait size")}<input data-ms="obsPortraitSize" type="number" min="80" max="600" step="10" value="${game.settings.get(MODULE_ID,"obsPortraitSize")}"></label>
          <label>Espacement<input data-ms="obsPortraitGap" type="number" min="0" max="100" value="${game.settings.get(MODULE_ID,"obsPortraitGap")}"></label>
          <label>${tr("Taille joueurs","Player size")}<input data-ms="obsPlayersPortraitSize" type="number" min="80" max="600" step="10" value="${game.settings.get(MODULE_ID,"obsPlayersPortraitSize")}"></label>
          <label>${tr("Espacement joueurs","Player spacing")}<input data-ms="obsPlayersPortraitGap" type="number" min="0" max="100" value="${game.settings.get(MODULE_ID,"obsPlayersPortraitGap")}"></label>
          <label>${tr("Orientation joueurs","Player orientation")}<select data-ms="obsPlayersOrientation"><option value="horizontal" ${orientation==="horizontal"?"selected":""}>${tr("Horizontale","Horizontal")}</option><option value="vertical" ${orientation==="vertical"?"selected":""}>${tr("Verticale","Vertical")}</option></select></label>
          <label>${tr("Taille MJ / PNJ","GM / NPC size")}<input data-ms="obsGmPortraitSize" type="number" min="80" max="800" step="10" value="${game.settings.get(MODULE_ID,"obsGmPortraitSize")}"></label>
          <label>${tr("Taille intervenant","Speaker size")}<input data-ms="obsSpeakerPortraitSize" type="number" min="80" max="800" step="10" value="${game.settings.get(MODULE_ID,"obsSpeakerPortraitSize")}"></label>
        </div>
      </details>
    </section>
    <section class="rp-section rp-compact-card ms-card">
      <div class="ms-card-head"><div><h3><i class="fas fa-table-cells-large"></i> Stream Deck</h3><small>${tr("Contrôle de Maskyma depuis le plugin Stream Deck.","Control Maskyma from the Stream Deck plugin.")}</small></div><div data-ms-status="streamdeck">${streamStatusLabel(state.streamDeckConnected, sdEnabled)}</div></div>
      <label class="rp-checkbox"><input data-ms="streamDeckEnabled" type="checkbox" ${sdEnabled ? "checked" : ""}> ${tr("Activer l’intégration Stream Deck","Enable Stream Deck integration")}</label>
      <div class="ms-form-grid">
        <label>Port<input data-ms="streamDeckPort" type="number" min="1024" max="65535" value="${getStreamDeckPort()}"></label>
        <label>${tr("Clé de sécurité","Security key")}<div class="ms-token-row"><input data-ms="streamDeckToken" type="password" value="${escHtml(getStreamDeckToken())}" placeholder="64 caractères hexadécimaux"><button type="button" data-ms-action="copy-streamdeck" title="Copier"><i class="fas fa-copy"></i></button></div></label>
        <label>Fréquence de synchronisation (ms)<input data-ms="streamDeckPolling" type="number" min="100" max="2000" step="50" value="${game.settings.get(MODULE_ID,"streamDeckPolling")}"></label>
        <div class="ms-inline-actions ms-grid-actions"><button type="button" data-ms-action="test-streamdeck"><i class="fas fa-plug"></i> ${tr("Tester Stream Deck","Test Stream Deck")}</button></div>
      </div>
    </section>
    <div class="ms-savebar"><span data-ms-message></span><button type="button" data-ms-action="save"><i class="fas fa-floppy-disk"></i> Enregistrer Stream</button></div>
  </div>`;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { return false; }
}

function updateIntegratedStatuses(panel) {
  panel.querySelector('[data-ms-status="obs"]')?.replaceChildren();
  const obs = panel.querySelector('[data-ms-status="obs"]');
  const sd = panel.querySelector('[data-ms-status="streamdeck"]');
  if (obs) obs.innerHTML = streamStatusLabel(state.obsConnected, Boolean(game.settings.get(MODULE_ID,"obsEnabled")));
  if (sd) sd.innerHTML = streamStatusLabel(state.streamDeckConnected, Boolean(game.settings.get(MODULE_ID,"streamDeckEnabled")));
}

async function saveIntegratedSettings(panel) {
  const keys = ["obsEnabled","obsPort","obsToken","obsShowNames","obsPortraitSize","obsPortraitGap","obsHighlightSpeaker","obsPlayersPortraitSize","obsPlayersPortraitGap","obsPlayersOrientation","obsGmPortraitSize","obsSpeakerPortraitSize","streamDeckEnabled","streamDeckPort","streamDeckToken","streamDeckPolling"];
  for (const key of keys) {
    const input = panel.querySelector(`[data-ms="${key}"]`); if (!input) continue;
    const setting = game.settings.settings.get(`${MODULE_ID}.${key}`);
    let value = input.type === "checkbox" ? input.checked : input.value;
    if (setting?.type === Number) value = Number(value);
    if (setting?.type === Boolean) value = Boolean(value);
    await game.settings.set(MODULE_ID, key, value);
  }
  restart();
  const msg = panel.querySelector("[data-ms-message]"); if (msg) msg.textContent = "Réglages enregistrés.";
  ui.notifications?.info("Réglages Maskyma Stream enregistrés.");
}

function injectStreamTab(panel) {
  if (!panel || panel.dataset.maskymaStreamIntegrated === "1") return;
  const nav = panel.querySelector(".rp-config-tabs");
  const panels = panel.querySelector(".rp-config-tab-panels");
  const systemButton = nav?.querySelector('[data-config-tab="system"]');
  if (!nav || !panels || !systemButton) return;
  panel.dataset.maskymaStreamIntegrated = "1";
  const button = document.createElement("button");
  button.type = "button"; button.dataset.msStreamTab = "1"; button.setAttribute("role","tab");
  button.innerHTML = '<i class="fas fa-tower-broadcast"></i><span>Stream</span>';
  nav.insertBefore(button, systemButton);
  const section = document.createElement("section");
  section.className = "rp-config-tab-panel ms-stream-panel"; section.dataset.msStreamPanel = "1"; section.hidden = true;
  section.innerHTML = streamPanelHtml();
  panels.insertBefore(section, panels.querySelector('[data-config-tab-panel="system"]'));

  button.addEventListener("click", event => {
    event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
    for (const b of nav.querySelectorAll("button")) { b.classList.remove("active"); b.setAttribute("aria-selected","false"); }
    for (const p of panels.children) { p.classList.remove("active"); p.hidden = true; }
    button.classList.add("active"); button.setAttribute("aria-selected","true"); section.classList.add("active"); section.hidden = false;
    updateIntegratedStatuses(panel);
  }, true);

  // Core owns its four tabs. When one of them is selected, explicitly release the
  // injected Stream tab after Core has switched panels so only one tab stays active.
  nav.addEventListener("click", event => {
    const target = event.target.closest("button");
    if (!target || target === button) return;
    queueMicrotask(() => {
      button.classList.remove("active");
      button.setAttribute("aria-selected", "false");
      section.classList.remove("active");
      section.hidden = true;
    });
  }, true);

  section.addEventListener("click", async event => {
    const action = event.target.closest("[data-ms-action]")?.dataset.msAction; if (!action) return;
    event.preventDefault(); event.stopPropagation();
    if (action === "save") return saveIntegratedSettings(panel);
    if (action === "copy-obs" || action === "copy-streamdeck") {
      const key = action.endsWith("obs") ? "obsToken" : "streamDeckToken";
      const ok = await copyText(panel.querySelector(`[data-ms="${key}"]`)?.value || "");
      return ui.notifications?.[ok ? "info" : "warn"](ok ? tr("Clé copiée.", "Key copied.") : tr("Impossible de copier la clé.", "Could not copy key."));
    }
    if (action === "test-obs") {
      await saveIntegratedSettings(panel); const ok = await pushObsState(); updateIntegratedStatuses(panel);
      return ui.notifications?.[ok ? "info" : "warn"](ok ? "OBS connecté." : "OBS non détecté. Vérifie le plugin, le port et la clé.");
    }
    if (action === "test-streamdeck") {
      await saveIntegratedSettings(panel); const ok = await pushStreamDeckState(); updateIntegratedStatuses(panel);
      return ui.notifications?.[ok ? "info" : "warn"](ok ? tr("Bridge Stream Deck connecté.", "Stream Deck bridge connected.") : tr("Bridge Stream Deck non détecté. Vérifie le bridge, le port et la clé.", "Stream Deck bridge not detected. Check the bridge, port and key."));
    }
  });

  const statusTimer = setInterval(() => document.body.contains(panel) ? updateIntegratedStatuses(panel) : clearInterval(statusTimer), 1000);
}

function installCoreConfigIntegration() {
  const scan = () => injectStreamTab(document.getElementById("rp-config"));
  scan();
  const observer = new MutationObserver(scan);
  observer.observe(document.body, { childList: true, subtree: true });
}
