import { isMaskymaFrench } from "./maskyma-language.mjs";
const MODULE_ID = "reactive-portraits";
const LEGACY_STREAM_ID = "maskyma-stream";
const CORE_ID = "reactive-portraits";
const OBS_DEFAULT_PORT = 17891;
const STREAMDECK_DEFAULT_PORT = 17890;

function isFrench() { return isMaskymaFrench(); }
function tr(fr, en) { return isFrench() ? fr : en; }

const state = {
  generation: 0,
  obsRetryAt: 0, obsDelay: 0,
  streamDeckRetryAt: 0, streamDeckDelay: 0,
  deckNeedsSnapshot: false,
  deckReceipt: null, nextDeckCheck: 0,
  savingSettings: false,
  closed: false,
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
  registerSetting("streamDeckPort", tr("Port Stream Deck", "Stream Deck port"), Number, STREAMDECK_DEFAULT_PORT, true, { range: { min: 1024, max: 65535, step: 1 } });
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

Hooks.once("shutdown", () => { state.closed = true; stopAll(); unregisterCoreHooks(); });

async function migrateLegacySettings() {
  const clientStore = game.settings.storage?.get?.("client");
  if (!clientStore) return;
  // Client storage can be Web Storage (JSON strings) or a collection of Settings.
  function readClient(key) {
    let entry;
    if (typeof clientStore.getItem === "function") {
      const raw = clientStore.getItem(key);
      if (raw == null) return undefined;
      try { entry = JSON.parse(raw); } catch { return undefined; }
    } else entry = clientStore.get?.(key);
    return entry && typeof entry === "object" ? entry.value : entry;
  }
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
    if (readClient(`${MODULE_ID}.${newKey}`) !== undefined) continue;
    const previous = readClient(`${LEGACY_STREAM_ID}.${newKey}`) ?? readClient(`${CORE_ID}.${oldKey}`);
    if (previous == null) continue;
    const current = game.settings.get(MODULE_ID, newKey);
    const setting = game.settings.settings.get(`${MODULE_ID}.${newKey}`);
    if (!setting || current !== setting.default) continue;
    try { await game.settings.set(MODULE_ID, newKey, previous); }
    catch (err) { console.warn(`${MODULE_ID} | migration failed for ${newKey}`); }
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
    "maskyma.expressionContextChanged", "maskyma.profileChanged", "maskyma.profilesChanged", "maskyma.temporaryAvatarChanged",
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
      portraitGap: Number(game.settings.get(MODULE_ID, "obsPortraitGap") ?? 16),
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

// Share a retry window between all requests to the same local bridge.
async function bridgeFetch(service, url, options) {
  const generation = state.generation;
  try {
    const response = await fetch(url, options);
    if (generation === state.generation) {
      state[service + "RetryAt"] = 0;
      state[service + "Delay"] = 0;
    }
    return response;
  } catch (error) {
    if (generation === state.generation) {
      const delay = Math.min(30000, (state[service + "Delay"] || 1000) * 2);
      state[service + "Delay"] = delay;
      state[service + "RetryAt"] = Date.now() + delay;
      if (service === "streamDeck") state.deckNeedsSnapshot = true;
    }
    throw error;
  }
}

async function pushObsState() {
  if (Date.now() < state.obsRetryAt) return false;
  if (!game.ready || !game.user.isGM || !game.settings.get(MODULE_ID, "obsEnabled")) return false;
  const token = getObsToken();
  if (!tokenValid(token)) { state.obsConnected = false; return false; }
  if (state.obsPushing) { state.obsPending = true; return false; }
  state.obsPushing = true;
  try {
    const response = await bridgeFetch("obs", `http://127.0.0.1:${getObsPort()}/foundry/state`, {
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
    isNarrator: Boolean(profile.isNarrator),
    temporary: Boolean(profile.temporary)
  };
}

// The desktop bridge cannot use the Foundry session or decode large assets.
// Send labels and active ID immediately, then refresh with small browser thumbnails.
const deckIcons = new Map();
let deckQueue = [], iconWorkers = 0;
async function loadDeckIcons() {
  iconWorkers++;
  try {
    while (deckQueue.length && !state.closed) {
      const url = deckQueue.shift();
      if (deckIcons.has(url)) continue;
      deckIcons.set(url, "");
      try {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.src = url;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 96;
        const scale = 96 / Math.max(image.naturalWidth, image.naturalHeight);
        const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
        canvas.getContext("2d").drawImage(image, (96-w)/2, (96-h)/2, w, h);
        // Prefer transparent PNG. Bound detailed portraits with a JPEG fallback.
        let icon = canvas.toDataURL("image/png");
        if (icon.length > 16384) icon = canvas.toDataURL("image/jpeg", .85);
        if (icon.length <= 16384) {
          deckIcons.set(url, icon);
          schedulePush();
        }
      } catch { /* Leave imageUrl available for the native bridge. */ }
      if (deckIcons.size > 256) deckIcons.delete(deckIcons.keys().next().value);
    }
  } finally { iconWorkers--; }
}
function deckExpressions(context) {
  if (!context) return null;
  const expressions = context.expressions.slice(0,100).map(profileSummary);
  for (const profile of expressions) {
    const icon = deckIcons.get(profile.imageUrl);
    if (icon) profile.icon = icon;
  }
  return {characterId:context.characterId, revision:context.revision, activeId:context.activeId, expressions};
}

function buildStreamDeckSnapshot() {
  const api = core();
  const profiles = api?.getProfiles?.() || [];
  const active = api?.getActiveProfile?.() || null;
  const shortcuts = api?.getShortcuts?.() || [];
  // Match getFavorite's first numeric match, using the snapshot already cloned by the core.
  const favorites = Array(100).fill(null);
  for (const profile of profiles) {
    const slot = Number(profile.favoriteSlot);
    if (Number.isInteger(slot) && slot >= 1 && slot <= favorites.length) {
      favorites[slot - 1] ??= profile;
    }
  }
  const snapshot = {
    protocol: 2,
    moduleVersion: game.modules.get(CORE_ID)?.version || "unknown",
    foundryVersion: game.version,
    userId: game.user.id,
    userName: game.user.name,
    isGM: Boolean(game.user.isGM),
    expressionContext: deckExpressions(api?.getExpressionContext?.()),
    activeProfile: profileSummary(active),
    shortcutPage: Number(api?.getCurrentShortcutPage?.() || 1),
    shortcuts: shortcuts.map((p, i) => ({ slot: i + 1, profile: profileSummary(p) })),
    favorites: favorites.map((p, i) => ({ slot: i + 1, profile: profileSummary(p) })),
    profiles: profiles.map(profileSummary),
    microphoneEnabled: Boolean(api?.isMicrophoneEnabled?.()),
    temporaryAvatarActive: Boolean(api?.isTemporaryAvatarActive?.()),
    timestamp: Date.now()
  };
  // Respect the plugin's 2 MiB request limit, including non-ASCII names.
  let budget = 2*1024*1024 - new Blob([JSON.stringify(snapshot)]).size;
  for (const p of [...(snapshot.expressionContext?.expressions || [])].reverse()) {
    if (budget >= 0) break;
    if (p.icon) { budget += p.icon.length; delete p.icon; }
  }
  deckQueue = (snapshot.expressionContext?.expressions || []).map(p=>p.imageUrl)
    .filter(url=>/^https?:/i.test(url) && !deckIcons.has(url));
  while (deckQueue.length && iconWorkers < 3) void loadDeckIcons();
  return snapshot;
}

async function streamDeckFetch(path, options = {}) {
  const token = getStreamDeckToken();
  if (!tokenValid(token)) throw new Error(tr("Clé Stream Deck manquante ou invalide", "Missing or invalid Stream Deck key"));
  return bridgeFetch("streamDeck", `http://127.0.0.1:${getStreamDeckPort()}${path}`, {
    signal: AbortSignal.timeout(1800),
    cache: "no-store", mode: "cors", credentials: "omit",
    ...options,
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}`, "X-Maskyma-Protocol": "2", ...(options.headers || {}) }
  });
}

function expressionKey(context) {
  return JSON.stringify([context?.characterId, context?.revision, context?.activeId,
    context?.expressions.slice(0,100).map(p=>p.id)]);
}

function notifyDeckStatus() {
  globalThis.document?.getElementById("rp-config")?.dispatchEvent(new Event("maskyma-deck-status"));
}

async function pushStreamDeckState() {
  if (Date.now() < state.streamDeckRetryAt) return false;
  if (!game.ready || !game.settings.get(MODULE_ID, "streamDeckEnabled")) return false;
  if (state.pushing) { state.pushPending = true; return false; }
  const generation = state.generation;
  state.pushing = true;
  state.nextDeckCheck = Date.now()+2000;
  try {
    const snapshot = buildStreamDeckSnapshot();
    const response = await streamDeckFetch("/foundry/state", { method: "POST", body: JSON.stringify(snapshot) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json().catch(() => ({}));
    if (generation !== state.generation) return false;
    const context = snapshot.expressionContext;
    state.deckReceipt = {key:expressionKey(context), icons:context?.expressions.filter(p=>p.icon).length || 0};
    state.streamDeckConnected = data.streamDeckConnected !== false;
    state.lastStreamDeckSeen = Date.now();
    return true;
  } catch (err) {
    if (generation !== state.generation) return false;
    state.deckReceipt = null;
    if (game.user.isGM || state.deckNeedsSnapshot) state.streamDeckConnected = false;
    state.lastError = err?.message || String(err);
    return false;
  } finally { state.pushing = false; notifyDeckStatus(); if (state.pushPending) { state.pushPending=false; queueMicrotask(() => void pushStreamDeckState()); } }
}

async function executeCommand(command = {}) {
  const api = core();
  switch (command.type) {
    case "activateExpression": return api.activateExpression(String(command.profileId || ""), String(command.characterId || ""), Number(command.revision));
    case "activateNarrator": return api.activateNarrator();
    case "nextShortcutPage": return api.nextShortcutPage();
    case "previousShortcutPage": return api.previousShortcutPage();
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
  if (Date.now() < state.streamDeckRetryAt) return;
  if (!game.settings.get(MODULE_ID, "streamDeckEnabled") || state.streamDeckPolling) return;
  const generation = state.generation;
  state.streamDeckPolling = true;
  try {
    const client = encodeURIComponent(state.clientId || game.user.id);
    const response = await streamDeckFetch(`/foundry/commands?clientId=${client}&after=${Number(state.commandSeq || 0)}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json().catch(() => ({}));
    if (generation !== state.generation) return;
    if (state.deckNeedsSnapshot || (!state.streamDeckConnected && data.streamDeckConnected === true)) {
      state.deckNeedsSnapshot = false;
      void pushStreamDeckState();
    }
    // Recover a missed selection event or a failed state POST even if polling works.
    if (!game.user.isGM && !state.pushing && !state.pushQueued && Date.now() >= state.nextDeckCheck) {
      state.nextDeckCheck = Date.now()+2000;
      if (expressionKey(core()?.getExpressionContext?.()) !== state.deckReceipt?.key) void pushStreamDeckState();
    }
    // A restarted bridge has a fresh sequence. Never jump past a partial batch.
    const latest = data.latestSeq;
    if (Number.isSafeInteger(latest) && latest >= 0 && latest < state.commandSeq) {
      state.commandSeq = 0;
      schedulePush();
    }
    const connected = data.streamDeckConnected !== false;
    const changed = connected !== state.streamDeckConnected;
    state.streamDeckConnected = connected;
    if (changed) notifyDeckStatus();
    state.lastStreamDeckSeen = Date.now();
    for (const item of Array.isArray(data.commands) ? data.commands.slice(0, 100) : []) {
      if (generation !== state.generation) return;
      const seq = Number(item?.seq);
      if (!Number.isSafeInteger(seq) || seq <= state.commandSeq) continue;
      // Mark each command as consumed before execution to prevent replay on failure.
      state.commandSeq = seq;
      const result = await executeCommand(item.command || {});
      if (item.command?.type === "activateExpression" && !result) schedulePush();
    }
  } catch (err) {
    if (generation !== state.generation) return;
    if (state.streamDeckConnected) {
      state.streamDeckConnected = false;
      notifyDeckStatus();
    }
    state.lastError = err?.message || String(err);
  } finally {
    state.streamDeckPolling = false;
  }
}

async function startStreamDeck() {
  const generation = state.generation;
  if (!game.settings.get(MODULE_ID, "streamDeckEnabled") || !tokenValid(getStreamDeckToken())) return false;
  try {
    const response = await streamDeckFetch("/status");
    if (response.ok) {
      const data = await response.json().catch(() => ({}));
      if (generation !== state.generation) return false;
      state.commandSeq = Number(data.latestSeq || 0);
      state.streamDeckConnected = data.streamDeckConnected !== false;
      await pushStreamDeckState();
    }
  } catch {}
  if (generation !== state.generation) return false;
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
  state.generation++;
  state.obsRetryAt = state.obsDelay = 0;
  state.streamDeckRetryAt = state.streamDeckDelay = 0;
  state.deckNeedsSnapshot = false;
  state.deckReceipt = null;
  clearInterval(state.obsTimer); clearInterval(state.streamDeckTimer);
  if (state.pushTimer) clearTimeout(state.pushTimer);
  state.obsTimer = state.streamDeckTimer = state.pushTimer = null;
  state.pushQueued = false;
  state.obsPending = false;
}

function restart() {
  if (!game.ready || state.closed || state.savingSettings) return;
  stopAll();
  startObs();
  startStreamDeck();
}

function exposeApi() {
  const api = {
    restart,
    testOBS: pushObsState,
    testStreamDeck: pushStreamDeckState,
    deckFeedback(context) {
      if (!game.settings.get(MODULE_ID,"streamDeckEnabled")) return tr("désactivé","disabled");
      if (!tokenValid(getStreamDeckToken())) return tr("clé à configurer dans Système","set key in System");
      if (!state.streamDeckConnected || !state.deckReceipt) return tr("connexion à vérifier dans Système","check connection in System");
      if (state.deckReceipt?.key !== expressionKey(context)) return tr("en attente","pending");
      return tr("miniatures envoyées au plugin","thumbnails sent to plugin") +
        " " + state.deckReceipt.icons + "/" + Math.min(100,context.expressions.length);
    },
    resyncDeck() {
      for (const [url,icon] of deckIcons) if (!icon) deckIcons.delete(url);
      return pushStreamDeckState();
    },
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

// Integration keys are not website credentials. Mask text visually without password
// fields that make Chromium classify the entire settings panel as a login form.
function streamPanelHtml() {
  const obsEnabled = Boolean(game.settings.get(MODULE_ID, "obsEnabled"));
  const sdEnabled = Boolean(game.settings.get(MODULE_ID, "streamDeckEnabled"));
  const orientation = game.settings.get(MODULE_ID, "obsPlayersOrientation") || "horizontal";
  return `<div class="ms-stream-grid">
    <section class="rp-section rp-compact-card ms-card">
      <div class="ms-card-head"><div><h3><i class="fas fa-video"></i> OBS Studio</h3><small>${tr("Superposition des portraits Maskyma dans OBS.", "Maskyma portrait overlay in OBS.")}</small></div><div data-ms-status="obs">${streamStatusLabel(state.obsConnected, obsEnabled)}</div></div>
      <label class="rp-checkbox"><input data-ms="obsEnabled" type="checkbox" ${obsEnabled ? "checked" : ""}> ${tr("Activer l’intégration OBS","Enable OBS integration")}</label>
      <div class="ms-form-grid">
        <label>Port<input data-ms="obsPort" type="number" min="1024" max="65535" value="${getObsPort()}"></label>
        <label>${tr("Clé de sécurité","Security key")}<div class="ms-token-row"><input data-ms="obsToken" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore style="-webkit-text-security:disc" value="${escHtml(getObsToken())}" placeholder="${tr("64 caractères hexadécimaux", "64 hexadecimal characters")}"><button type="button" data-ms-action="copy-obs" title="${tr("Copier", "Copy")}"><i class="fas fa-copy"></i></button></div></label>
      </div>
      <div class="ms-inline-actions"><button type="button" data-ms-action="test-obs"><i class="fas fa-plug"></i> ${tr("Tester OBS","Test OBS")}</button></div>
      <details class="ms-details"><summary>${tr("Options de superposition", "Overlay options")}</summary>
        <div class="ms-form-grid ms-options">
          <label class="rp-checkbox"><input data-ms="obsShowNames" type="checkbox" ${game.settings.get(MODULE_ID,"obsShowNames") ? "checked" : ""}> ${tr("Afficher les noms","Show names")}</label>
          <label class="rp-checkbox"><input data-ms="obsHighlightSpeaker" type="checkbox" ${game.settings.get(MODULE_ID,"obsHighlightSpeaker") ? "checked" : ""}> ${tr("Mettre en avant l’intervenant","Highlight speaker")}</label>
          <label>${tr("Taille portraits","Portrait size")}<input data-ms="obsPortraitSize" type="number" min="80" max="600" step="10" value="${game.settings.get(MODULE_ID,"obsPortraitSize")}"></label>
          <label>${tr("Espacement", "Spacing")}<input data-ms="obsPortraitGap" type="number" min="0" max="100" value="${game.settings.get(MODULE_ID,"obsPortraitGap")}"></label>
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
        <label>${tr("Clé de sécurité","Security key")}<div class="ms-token-row"><input data-ms="streamDeckToken" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore style="-webkit-text-security:disc" value="${escHtml(getStreamDeckToken())}" placeholder="${tr("64 caractères hexadécimaux", "64 hexadecimal characters")}"><button type="button" data-ms-action="copy-streamdeck" title="${tr("Copier", "Copy")}"><i class="fas fa-copy"></i></button></div></label>
        <label>${tr("Fréquence de synchronisation (ms)", "Synchronization interval (ms)")}<input data-ms="streamDeckPolling" type="number" min="100" max="2000" step="50" value="${game.settings.get(MODULE_ID,"streamDeckPolling")}"></label>
        <div class="ms-inline-actions ms-grid-actions"><button type="button" data-ms-action="test-streamdeck"><i class="fas fa-plug"></i> ${tr("Tester Stream Deck","Test Stream Deck")}</button></div>
      </div>
    </section>
    <div class="ms-savebar"><span data-ms-message></span><button type="button" data-ms-action="save"><i class="fas fa-floppy-disk"></i> ${tr("Enregistrer les intégrations", "Save integrations")}</button></div>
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
  const revision = panel.maskymaBeginSave?.("integrations");
  const keys = ["obsEnabled","obsPort","obsToken","obsShowNames","obsPortraitSize","obsPortraitGap","obsHighlightSpeaker","obsPlayersPortraitSize","obsPlayersPortraitGap","obsPlayersOrientation","obsGmPortraitSize","obsSpeakerPortraitSize","streamDeckEnabled","streamDeckPort","streamDeckToken","streamDeckPolling"];
  if (state.savingSettings) return;
  state.savingSettings = true;
  try {
    for (const key of keys) {
      const input = panel.querySelector(`[data-ms="${key}"]`); if (!input) continue;
      const setting = game.settings.settings.get(`${MODULE_ID}.${key}`);
      let value = input.type === "checkbox" ? input.checked : input.value;
      if (setting?.type === Number) value = Number(value);
      if (setting?.type === Boolean) value = Boolean(value);
      await game.settings.set(MODULE_ID, key, value);
    }
  } finally {
    state.savingSettings = false;
    restart();
  }
  panel.dispatchEvent(new CustomEvent("maskyma:settings-saved", {detail:{scope:"integrations",revision}}));
  const msg = panel.querySelector("[data-ms-message]"); if (msg) msg.textContent = tr("Réglages enregistrés.", "Settings saved.");
  ui.notifications?.info(tr("Réglages Maskyma Stream enregistrés.", "Maskyma integration settings saved."));
}

function injectSystemIntegrations(panel) {
  if (!panel || panel.dataset.maskymaStreamIntegrated === "1") return;
  const systemGrid = panel.querySelector('[data-config-tab-panel="system"] .rp-tab-scroll');
  if (!systemGrid) return;
  panel.dataset.maskymaStreamIntegrated = "1";
  const section = document.createElement("div");
  section.className = "ms-system-integrations";
  section.innerHTML = streamPanelHtml();
  section.querySelector(".ms-savebar").before(communityLinks());
  systemGrid.append(section);
  panel.maskymaRefreshIntegrations?.();
  updateIntegratedStatuses(panel);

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
      return ui.notifications?.[ok ? "info" : "warn"](ok ? tr("OBS connecté.", "OBS connected.") : tr("OBS non détecté. Vérifie le plugin, le port et la clé.", "OBS not detected. Check the plugin, port and key."));
    }
    if (action === "test-streamdeck") {
      await saveIntegratedSettings(panel); const ok = await pushStreamDeckState(); updateIntegratedStatuses(panel);
      return ui.notifications?.[ok ? "info" : "warn"](ok ? tr("Passerelle Stream Deck connectée.", "Stream Deck bridge connected.") : tr("Passerelle Stream Deck non détectée. Vérifie la passerelle, le port et la clé.", "Stream Deck bridge not detected. Check the bridge, port and key."));
    }
  });

  const statusTimer = setInterval(() => document.body.contains(panel) ? updateIntegratedStatuses(panel) : clearInterval(statusTimer), 1000);
}

function installCoreConfigIntegration() {
  const scan = () => injectSystemIntegrations(document.getElementById("rp-config"));
  scan();
  const observer = new MutationObserver(scan);
  observer.observe(document.body, { childList: true, subtree: true });
}

function communityLinks() {
  const links = document.createElement('div');
  links.className = 'ms-community';
  for (const [id, name, subtitle, url] of [
    ['discord','Discord',tr('Rejoindre la communauté','Join the community'),'https://discord.gg/CHzReCJQy'],
    ['tipeee','Tipeee',tr('Soutenir Maskyma','Support Maskyma'),'https://fr.tipeee.com/maskyma']
  ]) {
    const link = document.createElement('a');
    link.className = 'ms-' + id;
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.innerHTML = `<i aria-hidden="true"></i><span><strong>${name}</strong>${subtitle}</span><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M4 20 20 4M5 4h15v15"/></svg>`;
    links.append(link);
  }
  return links;
}
