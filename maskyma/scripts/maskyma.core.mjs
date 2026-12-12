import { uid, esc, clamp, cloneData, validHex, normalizeCategoryLabel, categoryKey, dedupeCategories, sanitizeSocketText, sanitizePortraitSource, isAnimatedImageCandidate } from "./utils.mjs";
// Maskyma Core 1.2 — unified runtime
// Phase 2: shared behavior code with localized UI renderers.
function getMaskymaLanguage() {
  try { return localStorage.getItem("maskyma.language") === "fr" ? "fr" : "en"; } catch { return "en"; }
}
function L(en, fr) { return CURRENT_LANGUAGE === "fr" ? fr : en; }

const MODULE_ID = "reactive-portraits";
const CURRENT_LANGUAGE = getMaskymaLanguage();
const LANGUAGE_STORAGE_KEY = "maskyma.language";
const SOCKET = `module.${MODULE_ID}`;
const NARRATOR_ID = "narrator";
const MYSTERY = "icons/svg/mystery-man.svg";
const VERSION_FALLBACK = "1.0.0";
const DEFAULT_HALO_INTENSITY = 60;
const DEFAULT_HALO_SIZE = 100;

const state = {
  users: new Map(),
  profiles: [],
  categories: [],
  shortcutPages: Array.from({ length: 10 }, () => Array(10).fill(null)),
  activeProfileId: "",
  temporaryProfile: null,
  stream: null,
  context: null,
  analyser: null,
  gain: null,
  raf: null,
  speaking: false,
  previewSpeaking: false,
  previewTimer: null,
  aboveSince: 0,
  belowSince: 0,
  noiseFloor: 0.0015,
  lastLevel: 0,
  lastThreshold: 0.01,
  imageCache: new Map(),
  lastGoodImages: new Map(),
  socketRegistered: false,
  sync: { status: "local", lastPong: 0, peers: new Set(), timer: null },
  dragCleanup: [],
  lifecycleHooks: [],
  destroyed: false,
  sensitivityPreview: null,
  socketActivity: new Map()
};

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "language", {
    name: CURRENT_LANGUAGE === "fr" ? "Langue de Maskyma" : "Maskyma language",
    hint: CURRENT_LANGUAGE === "fr"
      ? "Choisit la langue de l’interface Maskyma. Ce choix est personnel à ce navigateur et est conservé lors des mises à jour."
      : "Selects the Maskyma interface language. This choice is personal to this browser and is preserved across updates.",
    scope: "client",
    config: true,
    type: String,
    choices: { en: "English", fr: "Français" },
    default: "en",
    onChange: handleLanguageChange
  });
  syncLanguageSelection();
  // Legacy settings retained for safe migration from 1.x / 2.0.x.
  registerSetting("displayName", L("Display name", "Nom affiché"), String, "", true);
  registerSetting("idleImage", L("Idle portrait (legacy setting)", "Portrait silencieux (ancien réglage)"), String, "", false);
  registerSetting("speakingImage", L("Speaking portrait (legacy setting)", "Portrait parlant (ancien réglage)"), String, "", false);
  registerSetting("profiles", L("Portrait profiles (legacy storage)", "Profils de portraits (ancien stockage)"), String, "[]", false);
  registerSetting("activeProfileId", L("Active profile (legacy storage)", "Profil actif (ancien stockage)"), String, NARRATOR_ID, false);
  registerSetting("threshold", L("Legacy microphone threshold", "Ancien seuil micro"), Number, 0.025, false);

  registerSetting("sensitivity", L("Microphone sensitivity", "Sensibilité du microphone"), Number, 75, true, {
    hint: L("Higher values make voice detection more sensitive.", "Plus la valeur est élevée, plus la détection est sensible."),
    range: { min: 1, max: 100, step: 1 }
  });
  // Personal preference: microphone is enabled by default on first use.
  // If the user disables it, that choice is remembered on this browser.
  registerSetting("microphoneEnabled", L("Microphone enabled", "Microphone activé"), Boolean, true, false);
  registerSetting("portraitSize", L("Player portrait size", "Taille des portraits joueurs"), Number, 190, false, { onChange: renderHUD });
  registerSetting("gmPortraitSize", L("GM portrait size", "Taille du portrait MJ"), Number, 190, false, { onChange: renderHUD });
  registerSetting("showGMName", L("Show GM name", "Afficher le nom du MJ"), Boolean, true, false, { onChange: renderHUD });
  registerSetting("showPlayerNames", L("Show player names", "Afficher les noms des joueurs"), Boolean, true, false, { onChange: renderHUD });
  registerSetting("showGMPortrait", L("Show GM portrait", "Afficher le portrait MJ"), Boolean, true, false, { onChange: renderHUD });
  registerSetting("showPlayerPortraits", L("Show player portraits", "Afficher les portraits joueurs"), Boolean, true, false, { onChange: renderHUD });
  registerSetting("gmDetached", L("GM portrait detached from the rail", "Portrait MJ détaché du rail"), Boolean, false, false, { onChange: renderHUD });
  registerSetting("gmPortraitCoords", L("Independent GM portrait position", "Position indépendante du portrait MJ"), String, "", false, { onChange: applySavedPositions });
  registerSetting("gmCrossfadeDuration", L("GM/NPC crossfade duration", "Durée du fondu MJ/PNJ"), Number, 350, false);
  registerSetting("preloadPortraits", L("Preload portraits", "Précharger les portraits"), Boolean, true, false, { onChange: value => { if (value) schedulePortraitPreload(); else clearPortraitPreloadCache(); } });
  registerSetting("hudPosition", L("Legacy HUD position", "Ancienne position du HUD"), String, "bottom-center", false);

  // v2.1 client-only HUD preferences.
  registerSetting("layout", L("Portrait orientation", "Orientation des portraits"), String, "horizontal", false, { onChange: renderHUD });
  registerSetting("controlsLayout", L("Control bar orientation", "Orientation de la barre de commandes"), String, "horizontal", false, { onChange: rebuildUI });
  registerSetting("portraitGap", L("Portrait spacing", "Espacement des portraits"), Number, 18, false, { onChange: renderHUD });
  registerSetting("zoomEnabled", L("Animation: zoom", "Animation : zoom"), Boolean, false, false, { onChange: renderHUD });
  registerSetting("bounceEnabled", L("Animation: bounce", "Animation : rebond"), Boolean, false, false, { onChange: renderHUD });
  registerSetting("glowEnabled", L("Animation: halo", "Animation : halo"), Boolean, false, false, { onChange: renderHUD });
  registerSetting("transitionEnabled", L("Animation: transition", "Animation : transition"), Boolean, true, false, { onChange: renderHUD });
  // Maskyma animation suite — client-local appearance preferences.
  registerSetting("shakeEnabled", L("Animation: shake", "Animation : shake"), Boolean, false, false, { onChange: renderHUD });
  registerSetting("popEnabled", L("Animation: pop", "Animation : pop"), Boolean, false, false, { onChange: renderHUD });
  registerSetting("tiltEnabled", L("Animation: tilt", "Animation : tilt"), Boolean, false, false, { onChange: renderHUD });
  registerSetting("slideEnabled", L("Animation: slide", "Animation : slide"), Boolean, false, false, { onChange: renderHUD });
  registerSetting("breathingEnabled", L("Animation: breathing", "Animation : breathing"), Boolean, false, false, { onChange: renderHUD });
  registerSetting("floatEnabled", L("Animation: float", "Animation : float"), Boolean, false, false, { onChange: renderHUD });
  registerSetting("glowPulseEnabled", L("Animation: glow pulse", "Animation : glow pulse"), Boolean, false, false, { onChange: renderHUD });
  for (const animation of ["zoom","bounce","shake","pop","tilt","slide","breathing","float","glowPulse"]) {
    if (CURRENT_LANGUAGE === "fr") { registerSetting(`${animation}Intensity`, `Intensité : ${animation}`, Number, 50, false, { onChange: renderHUD }); } else { registerSetting(`${animation}Intensity`, `Intensity: ${animation}`, Number, 50, false, { onChange: renderHUD }); }
    if (CURRENT_LANGUAGE === "fr") { registerSetting(`${animation}Speed`, `Vitesse : ${animation}`, Number, 100, false, { onChange: renderHUD }); } else { registerSetting(`${animation}Speed`, `Speed: ${animation}`, Number, 100, false, { onChange: renderHUD }); }
  }
  // Legacy global halo retained only for migration to per-profile colors.
  registerSetting("haloColor", L("Legacy global halo color", "Ancienne couleur globale du halo"), String, "#50beff", false);
  registerSetting("placementMode", L("HUD placement mode", "Mode placement du HUD"), Boolean, false, false, { onChange: rebuildUI });
  registerSetting("portraitsCoords", L("Custom portrait position", "Position personnalisée des portraits"), String, "", false, { onChange: applySavedPositions });
  registerSetting("controlsCoords", L("Custom controls position", "Position personnalisée des commandes"), String, "", false, { onChange: applySavedPositions });
  registerSetting("shortcutCoords", L("Custom shortcut bar position", "Position personnalisée de la barre de raccourcis"), String, "", false, { onChange: applySavedPositions });
  registerSetting("shortcutBarVisible", L("Show shortcut bar", "Afficher la barre de raccourcis"), Boolean, true, false, { onChange: rebuildUI });
  registerSetting("shortcutBarLayout", L("Shortcut bar orientation", "Orientation de la barre de raccourcis"), String, "horizontal", false, { onChange: rebuildUI });
  registerSetting("shortcutBarSize", L("Shortcut size", "Taille des raccourcis"), Number, 58, false, { onChange: renderShortcutBar });
  registerSetting("shortcutBarGap", L("Shortcut spacing", "Espacement des raccourcis"), Number, 3, false, { onChange: renderShortcutBar });
  registerSetting("controlsSize", L("Control button size", "Taille des boutons de commande"), Number, 36, false, { onChange: rebuildUI });
  registerSetting("controlsGap", L("Control button spacing", "Espacement des boutons de commande"), Number, 4, false, { onChange: rebuildUI });
  registerSetting("shortcutPage", L("Active shortcut bar page", "Page active de la barre de raccourcis"), Number, 1, false, { onChange: renderShortcutBar });
  // Maskyma v1.0.0 — tailles de fenêtres et ordre local des portraits.
  registerSetting("configWindowSize", L("Configuration window size", "Taille de la fenêtre de configuration"), String, "", false);
  registerSetting("configActiveTab", L("Last Maskyma control panel tab", "Dernier onglet du panneau Maskyma"), String, "profiles", false);
  registerSetting("profilesWindowSize", L("Profile library window size", "Taille de la bibliothèque de profils"), String, "", false);
  registerSetting("portraitOrder", L("Local portrait order", "Ordre local des portraits"), String, "[]", false, { onChange: renderHUD });

  // v2.4 temporary-avatar defaults. These are personal GM preferences and do not alter saved profiles.
  registerSetting("temporaryHaloColor", L("Temporary avatar halo color", "Couleur du halo des avatars temporaires"), String, "#50beff", false);
  registerSetting("temporaryHaloIntensity", L("Temporary avatar halo intensity", "Intensité du halo des avatars temporaires"), Number, DEFAULT_HALO_INTENSITY, false);
  registerSetting("temporaryHaloSize", L("Temporary avatar halo size", "Taille du halo des avatars temporaires"), Number, DEFAULT_HALO_SIZE, false);



  registerKeybindings();

  const api = {
    // Profiles
    activateProfile: (profileId) => activateProfile(profileId, { notify: false }),
    activateNarrator: () => activateNarrator({ notify: false }),
    activateFavorite: (slot) => activateFavorite(slot, { notify: false }),
    getActiveProfile: () => cloneData(getActiveProfile()),
    getProfiles: () => cloneData(getProfiles()),
    getFavorite: (slot) => cloneData(getFavorite(slot)),

    // Session shortcut bar
    activateShortcut: (slot, page = getShortcutPage()) => activateShortcutSlot(slot, page, { notify: false }),
    setShortcutPage,
    nextShortcutPage,
    previousShortcutPage,
    getCurrentShortcutPage: getShortcutPage,
    getShortcut,
    getShortcuts,
    clearShortcut: clearShortcutSlot,

    // Temporary token avatars (GM only)
    useSelectedToken: () => useSelectedToken({ notify: false }),
    useHoveredToken: () => useHoveredToken({ notify: false }),
    useToken: (token) => activateTokenAvatar(token, { notify: false }),
    releaseTemporaryAvatar: () => releaseTemporaryToken({ notify: false }),
    releaseToken: () => releaseTemporaryToken({ notify: false }),
    toggleTemporaryAvatar: () => toggleTemporaryAvatar({ notify: false }),
    isTemporaryAvatarActive: () => Boolean(state.temporaryProfile),

    // Microphone
    enableMicrophone: () => enableMicrophone({ silent: true }),
    disableMicrophone: () => disableMicrophone({ silent: true }),
    toggleMicrophone: () => toggleMicrophone({ silent: true }),
    isMicrophoneEnabled: () => Boolean(state.stream),
    start: startMicrophone,
    stop: stopMicrophone,

    // UI / maintenance
    refresh: announceConfig,
    showConfig: showConfigPanel,
    showProfiles: toggleProfilesMenu,
    testSpeaking: testSpeakingState,
    resetHUD: resetHudPositions,
    rebuildHUD: rebuildUI,
    exportProfiles: exportProfileLibrary,
    importProfiles: importProfileLibrary,

    // Introspection available to extension modules
    getState: () => ({
      activeProfile: cloneData(getActiveProfile()),
      shortcutPage: getShortcutPage(),
      microphoneEnabled: Boolean(state.stream),
      temporaryAvatarActive: Boolean(state.temporaryProfile)
    }),
    getPresentationUsers: () => cloneData([...state.users.values()].map(config => ({
      ...config,
      isGM: Boolean(game.users.get(config.userId)?.isGM)
    })))
  };
  window.Maskyma = api;
  Hooks.once("ready", () => {
    const module = game.modules.get(MODULE_ID);
    if (module) module.api = api;
  });
});

Hooks.once("ready", async () => {
  state.destroyed = false;
  await loadPersonalProfileData();
  await migrateProfiles();
  registerSocketOnce();
  registerLifecycleHooks();
  rebuildUI();
  // Foundry v14 can rebuild parts of the interface just after ready. Re-render
  // the shortcut bar once the initial layout has settled so it cannot vanish.
  await prepareAndAnnounceConfig();
  requestConfigs();
  startSyncHeartbeat();
  if (game.settings.get(MODULE_ID, "preloadPortraits")) schedulePortraitPreload();
  // Try to restore the user's preferred microphone state. Browsers may still
  // require a one-time permission gesture; in that case the regular HUD button remains available.
  if (game.settings.get(MODULE_ID, "microphoneEnabled")) {
    setTimeout(() => startMicrophone({ silent: true }).catch(() => {}), 350);
  }
  console.info(`${MODULE_ID} | v${getModuleVersion()} ready for ${game.user.name}`);
});

function handleLanguageChange(value) {
  const language = value === "fr" ? "fr" : "en";
  try { localStorage.setItem(LANGUAGE_STORAGE_KEY, language); } catch {}
  if (language !== CURRENT_LANGUAGE && globalThis.location?.reload) {
    setTimeout(() => globalThis.location.reload(), 50);
  }
}

function syncLanguageSelection() {
  let saved = "en";
  try { saved = game.settings.get(MODULE_ID, "language") === "fr" ? "fr" : "en"; } catch {}
  try { localStorage.setItem(LANGUAGE_STORAGE_KEY, saved); } catch {}
  if (saved !== CURRENT_LANGUAGE && globalThis.location?.reload) {
    setTimeout(() => globalThis.location.reload(), 50);
  }
}

function registerSetting(key, name, type, defaultValue, config, extra = {}) {
  game.settings.register(MODULE_ID, key, {
    name,
    scope: "client",
    config,
    type,
    default: defaultValue,
    ...extra
  });
}

function registerKeybindings() {
  let count = 0;
  const register = (id, name, callback, gmOnly = false) => {
    game.keybindings.register(MODULE_ID, id, keybinding(name, callback, gmOnly));
    count++;
  };

  // GM-only commands must still be REGISTERED during init.
  // Foundry handles GM visibility/availability through `restricted: true`.
  // Checking game.user.isGM here is unreliable because user data may not yet be ready during init.
  register("narrator", L("Activate Narrator profile", "Activer le profil Narrateur"), () => activateNarrator({ notify: false }), true);
  register("selectedToken", L("Use selected token as temporary avatar", "Utiliser le token sélectionné comme avatar temporaire"), () => useSelectedToken({ notify: false }), true);
  register("hoveredToken", L("Use hovered token as temporary avatar", "Utiliser le token survolé comme avatar temporaire"), () => useHoveredToken({ notify: false }), true);
  register("releaseToken", L("Release temporary avatar", "Libérer l’avatar temporaire"), () => releaseTemporaryToken({ notify: false }), true);
  register("toggleTemporary", L("Select / release temporary avatar", "Sélectionner / libérer l’avatar temporaire"), () => toggleTemporaryAvatar({ notify: false }), true);

  register("toggleMicrophone", L("Toggle microphone", "Activer / couper le microphone"), () => toggleMicrophone({ silent: true }));
  register("enableMicrophone", L("Enable microphone", "Activer le microphone"), () => enableMicrophone({ silent: true }));
  register("disableMicrophone", L("Disable microphone", "Couper le microphone"), () => disableMicrophone({ silent: true }));
  register("openProfiles", L("Open profile library", "Ouvrir la bibliothèque de profils"), () => toggleProfilesMenu());

  // Session bar: ten keys address the ten slots of the currently selected page.
  for (let slot = 1; slot <= 10; slot++) {
    if (CURRENT_LANGUAGE === "fr") { register(`shortcut${slot}`, `Activer le raccourci d’avatar ${slot} de la page courante`, () => activateShortcutSlot(slot, getShortcutPage(), { notify: false })); } else { register(`shortcut${slot}`, `Activate avatar shortcut ${slot} on the current page`, () => activateShortcutSlot(slot, getShortcutPage(), { notify: false })); }
  }
  register("nextShortcutPage", L("Next shortcut page", "Page de raccourcis suivante"), () => nextShortcutPage());
  register("previousShortcutPage", L("Previous shortcut page", "Page de raccourcis précédente"), () => previousShortcutPage());

  // Stable favourites for permanent profile shortcuts.
  for (let slot = 1; slot <= 32; slot++) {
    if (CURRENT_LANGUAGE === "fr") { register(`favorite${slot}`, `Activer mon favori ${slot}`, () => activateFavorite(slot, { notify: false })); } else { register(`favorite${slot}`, `Activate my favorite ${slot}`, () => activateFavorite(slot, { notify: false })); }
  }
  if (CURRENT_LANGUAGE === "fr") { console.info(`${MODULE_ID} | ${count} raccourcis clavier personnels enregistrés.`); } else { console.info(`${MODULE_ID} | ${count} personal keyboard shortcuts registered.`); }
}

function keybinding(name, callback, gmOnly = false) {
  return {
    name,
    hint: gmOnly ? L("GM only.", "Réservé au MJ.") : L("Compatible with Maskyma shortcuts.", "Compatible avec les raccourcis Maskyma."),
    editable: [],
    onDown: () => {
      if (gmOnly && !game.user.isGM) return false;
      Promise.resolve(callback()).catch(err => console.error(`${MODULE_ID} | keybinding`, err));
      return true;
    },
    restricted: gmOnly,
    precedence: CONST.KEYBINDING_PRECEDENCE?.NORMAL ?? 0
  };
}




function getModuleVersion() {
  return String(game?.modules?.get?.(MODULE_ID)?.version || VERSION_FALLBACK || "1.0.5");
}
function maskymaBrandHTML() {
  const version = esc(getModuleVersion());
  return `<div class="rp-maskyma-brand" aria-label="Maskyma V${version}">
    <img class="rp-maskyma-wordmark" src="modules/${MODULE_ID}/assets/maskyma-title-wordmark.png" alt="Maskyma">
    <div class="rp-maskyma-version-row"><span class="rp-maskyma-version-line"></span><span class="rp-maskyma-version-text">V${version}</span><span class="rp-maskyma-version-line"></span></div>
  </div>`;
}


function emitPublicHook(name, payload) { try { Hooks.callAll(`maskyma.${name}`, cloneData(payload)); } catch (err) { console.warn(`${MODULE_ID} | hook ${name}`, err); } }


function defaultHaloColor() {
  const legacy = game?.settings?.get?.(MODULE_ID, "haloColor");
  return validHex(legacy) ? String(legacy).toLowerCase() : "#50beff";
}
function defaultHaloIntensity() { return DEFAULT_HALO_INTENSITY; }
function defaultHaloSize() { return DEFAULT_HALO_SIZE; }
function normalizeHaloIntensity(value) {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, 0, 100) : defaultHaloIntensity();
}
function normalizeHaloSize(value) {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, 50, 200) : defaultHaloSize();
}
// Maskyma v1.0.5 — decoded portrait preloading with visible progress.
const portraitPreloadCache = new Map();
// Keep decoded image objects alive for the session so Chromium does not immediately evict them.
const portraitPreloadImages = new Map();
let portraitPreloadGeneration = 0;
const portraitPreloadProgress = { ready: 0, total: 0, running: false };
function updatePortraitPreloadProgress() {
  document.querySelectorAll("[data-rp-preload-progress]").forEach(el => {
    if (!game.settings.get(MODULE_ID, "preloadPortraits")) el.textContent = L("Preloading disabled", "Préchargement désactivé");
    else if (!portraitPreloadProgress.total) el.textContent = L("Preloading: 0 / 0 portraits ready", "Préchargement : 0 / 0 portraits prêts");
    else el.textContent = CURRENT_LANGUAGE === "fr" ? `Préchargement : ${portraitPreloadProgress.ready} / ${portraitPreloadProgress.total} portraits prêts${portraitPreloadProgress.running ? "…" : ""}` : `Preloading: ${portraitPreloadProgress.ready} / ${portraitPreloadProgress.total} portraits ready${portraitPreloadProgress.running ? "…" : ""}`;
  });
}
function clearPortraitPreloadCache() {
  portraitPreloadGeneration++;
  portraitPreloadCache.clear();
  portraitPreloadImages.clear();
  portraitPreloadProgress.ready = 0; portraitPreloadProgress.total = 0; portraitPreloadProgress.running = false;
  updatePortraitPreloadProgress();
}
function preloadPortraitUrl(url) {
  const src = String(url || "").trim();
  if (!src) return Promise.resolve(false);
  if (portraitPreloadCache.has(src)) return portraitPreloadCache.get(src);
  const promise = new Promise(resolve => {
    const img = new Image();
    img.decoding = "sync";
    img.onload = async () => {
      if (typeof img.decode === "function") { try { await img.decode(); } catch {} }
      // Retain the decoded object and also warm the cache used by resolveImages().
      portraitPreloadImages.set(src, img);
      if (!state.imageCache.has(src)) state.imageCache.set(src, Promise.resolve({ ok: true, url: src }));
      // Force one compositor pass off-screen. This is especially useful for animated WebP/GIF.
      try {
        const warm = document.createElement("img");
        warm.src = src; warm.alt = ""; warm.setAttribute("aria-hidden", "true");
        warm.style.cssText = "position:fixed;left:-10000px;top:-10000px;width:2px;height:2px;opacity:0.001;pointer-events:none";
        document.body.appendChild(warm);
        requestAnimationFrame(() => requestAnimationFrame(() => warm.remove()));
      } catch {}
      resolve(true);
    };
    img.onerror = () => resolve(false);
    img.src = src;
  });
  portraitPreloadCache.set(src, promise);
  return promise;
}
async function preloadProfileImages(profile) {
  if (!profile || !game.settings.get(MODULE_ID, "preloadPortraits")) return false;
  const idle = String(profile.idleImage || "").trim();
  const speaking = String(profile.speakingImage || idle).trim();
  const results = await Promise.all([preloadPortraitUrl(idle), speaking === idle ? preloadPortraitUrl(idle) : preloadPortraitUrl(speaking)]);
  return results.every(Boolean);
}
function prioritizedProfilesForPreload() {
  const profiles = getProfiles();
  const byId = new Map(profiles.map(p => [p.id, p]));
  const ids = [];
  for (const page of normalizeShortcutPages(state.shortcutPages || [])) for (const id of page) if (id && byId.has(id) && !ids.includes(id)) ids.push(id);
  for (const p of profiles) if ((Number(p.favoriteSlot || 0) > 0 || p.libraryFavorite) && !ids.includes(p.id)) ids.push(p.id);
  for (const p of profiles) if (!ids.includes(p.id)) ids.push(p.id);
  return ids.map(id => byId.get(id)).filter(Boolean);
}
function schedulePortraitPreload() {
  if (!game?.settings?.get(MODULE_ID, "preloadPortraits")) { updatePortraitPreloadProgress(); return; }
  const generation = ++portraitPreloadGeneration;
  const queue = prioritizedProfilesForPreload();
  portraitPreloadProgress.ready = 0; portraitPreloadProgress.total = queue.length; portraitPreloadProgress.running = queue.length > 0;
  updatePortraitPreloadProgress();
  let index = 0;
  const step = async deadline => {
    if (generation !== portraitPreloadGeneration || !game.settings.get(MODULE_ID, "preloadPortraits")) return;
    let count = 0;
    while (index < queue.length && count < 2 && (!deadline || deadline.timeRemaining() > 4)) {
      await preloadProfileImages(queue[index++]);
      portraitPreloadProgress.ready = index; count++; updatePortraitPreloadProgress();
    }
    if (index < queue.length) {
      if (typeof requestIdleCallback === "function") requestIdleCallback(step, { timeout: 500 });
      else setTimeout(() => step(null), 80);
    } else { portraitPreloadProgress.running = false; updatePortraitPreloadProgress(); }
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(step, { timeout: 700 });
  else setTimeout(() => step(null), 150);
}

function getProfiles() { return Array.isArray(state.profiles) ? state.profiles : []; }
function getActiveProfileId() { return state.activeProfileId || ""; }

async function saveProfiles(profiles) {
  state.profiles = Array.isArray(profiles) ? profiles : [];
  await game.user.setFlag(MODULE_ID, "profiles", state.profiles);
  emitPublicHook("profilesChanged", { userId: game.user.id, profiles: state.profiles });
}



async function saveCategories(categories) {
  state.categories = dedupeCategories(categories);
  await game.user.setFlag(MODULE_ID, "categories", state.categories);
}
function getCategories() {
  const fromProfiles = getProfiles().flatMap(p => Array.isArray(p.categories) ? p.categories : []);
  return dedupeCategories([...(state.categories || []), ...fromProfiles]);
}
function canonicalCategory(value) {
  const label = normalizeCategoryLabel(value);
  if (!label) return "";
  return getCategories().find(c => c.toLocaleLowerCase() === label.toLocaleLowerCase()) || label;
}
async function setActiveProfileId(profileId) {
  state.activeProfileId = profileId || "";
  await game.user.setFlag(MODULE_ID, "activeProfileId", state.activeProfileId);
}
async function loadPersonalProfileData() {
  const storedProfiles = game.user.getFlag(MODULE_ID, "profiles");
  const storedActive = game.user.getFlag(MODULE_ID, "activeProfileId");
  const storedCategories = game.user.getFlag(MODULE_ID, "categories");
  const storedShortcutPages = game.user.getFlag(MODULE_ID, "shortcutPages");
  state.profiles = Array.isArray(storedProfiles) ? storedProfiles : [];
  state.categories = Array.isArray(storedCategories) ? storedCategories : [];
  state.shortcutPages = normalizeShortcutPages(storedShortcutPages);
  state.activeProfileId = typeof storedActive === "string" ? storedActive : "";
}

function normalizeShortcutPages(value) {
  const pages = Array.from({ length: 10 }, () => Array(10).fill(null));
  if (!Array.isArray(value)) return pages;
  for (let page = 0; page < Math.min(10, value.length); page++) {
    if (!Array.isArray(value[page])) continue;
    for (let slot = 0; slot < Math.min(10, value[page].length); slot++) {
      const id = value[page][slot];
      pages[page][slot] = typeof id === "string" && id ? id : null;
    }
  }
  return pages;
}
async function saveShortcutPages(pages = state.shortcutPages) {
  state.shortcutPages = normalizeShortcutPages(pages);
  await game.user.setFlag(MODULE_ID, "shortcutPages", state.shortcutPages);
  renderShortcutBar();
  emitPublicHook("shortcutsChanged", { userId: game.user.id, pages: state.shortcutPages });
}
function getShortcutPage() {
  return clamp(game.settings.get(MODULE_ID, "shortcutPage") || 1, 1, 10);
}
async function setShortcutPage(page) {
  const next = clamp(page, 1, 10);
  await game.settings.set(MODULE_ID, "shortcutPage", next);
  renderShortcutBar();
  emitPublicHook("shortcutPageChanged", { page: next, userId: game.user.id });
  return next;
}
async function nextShortcutPage() {
  const page = getShortcutPage();
  return setShortcutPage(page >= 10 ? 1 : page + 1);
}
async function previousShortcutPage() {
  const page = getShortcutPage();
  return setShortcutPage(page <= 1 ? 10 : page - 1);
}
function getShortcut(slot, page = getShortcutPage()) {
  const p = clamp(page, 1, 10) - 1;
  const s = clamp(slot, 1, 10) - 1;
  const profileId = state.shortcutPages?.[p]?.[s] ?? null;
  const profile = profileId ? getProfiles().find(x => x.id === profileId) : null;
  return profile ? cloneData(profile) : null;
}
function getShortcuts(page = getShortcutPage()) {
  return Array.from({ length: 10 }, (_, index) => getShortcut(index + 1, page));
}
function getFavorite(slot) {
  return getProfiles().find(p => Number(p.favoriteSlot) === Number(slot)) ?? null;
}
async function assignShortcutSlot(page, slot, profileId) {
  const p = clamp(page, 1, 10) - 1;
  const s = clamp(slot, 1, 10) - 1;
  const profile = getProfiles().find(x => x.id === profileId);
  if (!profile) return false;
  const pages = normalizeShortcutPages(state.shortcutPages);
  pages[p][s] = profile.id;
  await saveShortcutPages(pages);
  return true;
}
async function clearShortcutSlot(page, slot) {
  const p = clamp(page, 1, 10) - 1;
  const s = clamp(slot, 1, 10) - 1;
  const pages = normalizeShortcutPages(state.shortcutPages);
  pages[p][s] = null;
  await saveShortcutPages(pages);
  return true;
}
async function activateShortcutSlot(slot, page = getShortcutPage(), { notify = true } = {}) {
  const p = clamp(page, 1, 10) - 1;
  const s = clamp(slot, 1, 10) - 1;
  const profileId = state.shortcutPages?.[p]?.[s];
  if (!profileId) return false;
  const profile = getProfiles().find(x => x.id === profileId);
  if (!profile) {
    await clearShortcutSlot(page, slot);
    ui.notifications.warn(L("This shortcut pointed to a deleted profile and was cleared.", "Ce raccourci pointait vers un profil supprimé et a été nettoyé."));
    return false;
  }
  return activateProfile(profileId, { notify });
}
async function moveShortcutSlot(fromPage, fromSlot, toPage, toSlot) {
  const fp = clamp(fromPage, 1, 10) - 1, fs = clamp(fromSlot, 1, 10) - 1;
  const tp = clamp(toPage, 1, 10) - 1, ts = clamp(toSlot, 1, 10) - 1;
  const pages = normalizeShortcutPages(state.shortcutPages);
  const temp = pages[tp][ts];
  pages[tp][ts] = pages[fp][fs];
  pages[fp][fs] = temp;
  await saveShortcutPages(pages);
}
function getActiveProfile() {
  if (state.temporaryProfile) return state.temporaryProfile;
  const profiles = getProfiles();
  return profiles.find(p => p.id === getActiveProfileId())
    ?? (game.user.isGM ? profiles.find(p => p.isNarrator) : null)
    ?? profiles[0]
    ?? null;
}

async function migrateProfiles() {
  // User flags are authoritative. v2.1.4 enriches existing profiles with per-profile halo color, intensity and size.
  if (getProfiles().length) {
    const legacyHalo = defaultHaloColor();
    let changed = false;
    const migrated = getProfiles().map(profile => {
      const haloColor = validHex(profile.haloColor) ? profile.haloColor.toLowerCase() : legacyHalo;
      const haloIntensity = normalizeHaloIntensity(profile.haloIntensity);
      const haloSize = normalizeHaloSize(profile.haloSize);
      const categories = Array.isArray(profile.categories) ? [...new Set(profile.categories.map(v => String(v).trim()).filter(Boolean))] : [];
      const libraryFavorite = Boolean(profile.libraryFavorite);
      const order = Number.isFinite(Number(profile.order)) ? Number(profile.order) : getProfiles().indexOf(profile);
      if (haloColor === profile.haloColor && haloIntensity === profile.haloIntensity && haloSize === profile.haloSize && Array.isArray(profile.categories) && Boolean(profile.libraryFavorite) === libraryFavorite && Number(profile.order) === order) return profile;
      changed = true;
      return { ...profile, haloColor, haloIntensity, haloSize, categories, libraryFavorite, order };
    });
    if (changed) await saveProfiles(migrated);
    return;
  }
  let legacyProfiles = [];
  try { legacyProfiles = JSON.parse(game.settings.get(MODULE_ID, "profiles") || "[]"); }
  catch { legacyProfiles = []; }
  const legacyActiveId = game.settings.get(MODULE_ID, "activeProfileId");
  const legacyActive = Array.isArray(legacyProfiles) ? legacyProfiles.find(p => p.id === legacyActiveId) : null;
  let profiles;
  if (game.user.isGM && Array.isArray(legacyProfiles) && legacyProfiles.length) {
    profiles = legacyProfiles.map((p, index) => ({ ...p, haloColor: validHex(p.haloColor) ? p.haloColor.toLowerCase() : defaultHaloColor(), haloIntensity: normalizeHaloIntensity(p.haloIntensity), haloSize: normalizeHaloSize(p.haloSize), isNarrator: Boolean(p.isNarrator), categories: Array.isArray(p.categories) ? p.categories : [], libraryFavorite: Boolean(p.libraryFavorite), order: index }));
  } else {
    const source = legacyActive ?? (Array.isArray(legacyProfiles) ? legacyProfiles[0] : null);
    profiles = [{
      id: game.user.isGM ? NARRATOR_ID : `profile-${game.user.id}`,
      profileName: game.user.isGM ? L("Narrator", "Narrateur") : L("Main profile", "Profil principal"),
      displayName: source?.displayName || game.settings.get(MODULE_ID, "displayName") || game.user.name,
      idleImage: source?.idleImage || game.settings.get(MODULE_ID, "idleImage") || "",
      speakingImage: source?.speakingImage || game.settings.get(MODULE_ID, "speakingImage") || source?.idleImage || "",
      favoriteSlot: 0,
      haloColor: defaultHaloColor(),
      haloIntensity: defaultHaloIntensity(),
      haloSize: defaultHaloSize(),
      isNarrator: Boolean(game.user.isGM),
      categories: [],
      libraryFavorite: Boolean(game.user.isGM),
      order: 0
    }];
  }
  await saveProfiles(profiles);
  const initial = game.user.isGM ? (profiles.find(p => p.isNarrator)?.id ?? profiles[0]?.id) : profiles[0]?.id;
  await setActiveProfileId(initial || "");
}

function localConfig() {
  const profile = getActiveProfile();
  return {
    userId: game.user.id,
    name: profile?.displayName || game.user.name,
    idleImage: profile?.idleImage || "",
    speakingImage: profile?.speakingImage || profile?.idleImage || "",
    profileId: profile?.id || "",
    haloColor: validHex(profile?.haloColor) ? profile.haloColor.toLowerCase() : defaultHaloColor(),
    haloIntensity: normalizeHaloIntensity(profile?.haloIntensity),
    haloSize: normalizeHaloSize(profile?.haloSize),
    haloEnabled: Boolean(game.settings.get(MODULE_ID, "glowEnabled")),
    temporary: Boolean(profile?.temporary),
    active: game.user.active
  };
}

function socketRateAllowed(userId, type) {
  const now = performance.now();
  const key = `${userId}:${type}`;
  const minimumGap = type === "speaking" ? 15 : type === "config" ? 100 : 500;
  const previous = state.socketActivity.get(key) ?? -Infinity;
  if (now - previous < minimumGap) return false;
  state.socketActivity.set(key, now);
  if (state.socketActivity.size > 256) {
    for (const [entry, at] of state.socketActivity) if (now - at > 60_000) state.socketActivity.delete(entry);
  }
  return true;
}

function normalizeUserConfig(config = {}) {
  const userId = sanitizeSocketText(config.userId, 128);
  return {
    userId,
    name: sanitizeSocketText(config.name, 200),
    idleImage: sanitizePortraitSource(config.idleImage ?? config.idle ?? ""),
    speakingImage: sanitizePortraitSource(config.speakingImage ?? (typeof config.speaking === "string" ? config.speaking : "")),
    profileId: sanitizeSocketText(config.profileId ?? "", 128),
    haloColor: validHex(config.haloColor) ? String(config.haloColor).toLowerCase() : "#50beff",
    haloIntensity: normalizeHaloIntensity(config.haloIntensity),
    haloSize: normalizeHaloSize(config.haloSize),
    haloEnabled: Boolean(config.haloEnabled),
    temporary: Boolean(config.temporary),
    active: config.active
  };
}

async function preloadImage(url) {
  if (!url) return { ok: false, url: "" };
  if (state.imageCache.has(url)) return state.imageCache.get(url);
  const promise = new Promise(resolve => {
    const img = new Image();
    img.decoding = "async";
    img.onload = async () => {
      try { await img.decode?.(); } catch {}
      resolve({ ok: true, url });
    };
    img.onerror = () => resolve({ ok: false, url });
    img.src = url;
  });
  state.imageCache.set(url, promise);
  return promise;
}

async function resolveImages(config, previous = {}) {
  const requestedIdle = config.idleImage || "";
  const requestedSpeaking = config.speakingImage || requestedIdle;
  const idleResult = await preloadImage(requestedIdle);
  let idle = idleResult.ok ? requestedIdle : (previous.idleImage || state.lastGoodImages.get(config.userId)?.idle || MYSTERY);
  const fallbackCheck = await preloadImage(idle);
  if (!fallbackCheck.ok) idle = MYSTERY;

  const speakingResult = requestedSpeaking === requestedIdle ? idleResult : await preloadImage(requestedSpeaking);
  const speaking = speakingResult.ok ? requestedSpeaking : idle;
  state.lastGoodImages.set(config.userId, { idle, speaking });
  return { idleImage: idle, speakingImage: speaking, speakingFallback: !speakingResult.ok };
}

async function prepareConfig(config, previous = {}) {
  const normalized = normalizeUserConfig(config);
  const resolved = await resolveImages(normalized, previous);
  return { ...normalized, ...resolved };
}

async function prepareAndAnnounceConfig() {
  const raw = localConfig();
  const previous = state.users.get(game.user.id) ?? {};
  const prepared = await prepareConfig(raw, previous);
  state.users.set(game.user.id, { ...previous, ...prepared, isSpeaking: state.speaking || state.previewSpeaking });
  markSync("syncing");
  game.socket.emit(SOCKET, { type: "config", config: raw });
  renderHUDWithGMCrossfade(game.user.id, previous, prepared);
  updateActiveProfileUI();
}
function announceConfig() { return prepareAndAnnounceConfig(); }
function requestConfigs() {
  game.socket.emit(SOCKET, { type: "request-config", sender: game.user.id });
}

function registerSocketOnce() {
  if (state.socketRegistered) return;
  game.socket.on(SOCKET, onSocket);
  state.socketRegistered = true;
}
// Unauthenticated Foundry module sockets: apply strict limits before any parsing,
// network image preload, or UI changes. This is abuse mitigation, NOT sender authentication.
const SOCKET_MAX_BYTES = 12_000;
const SOCKET_GLOBAL_BURST = 100;
const socketGlobalWindow = [];
function socketEnvelopeAllowed(message) {
  if (!message || typeof message !== "object" || Array.isArray(message)) return false;
  try { if (JSON.stringify(message).length > SOCKET_MAX_BYTES) return false; } catch { return false; }
  const now = performance.now();
  while (socketGlobalWindow.length && now - socketGlobalWindow[0] > 1000) socketGlobalWindow.shift();
  if (socketGlobalWindow.length >= SOCKET_GLOBAL_BURST) return false;
  socketGlobalWindow.push(now);
  return true;
}

async function onSocket(message) {
  if (state.destroyed || !socketEnvelopeAllowed(message)) return;
  if (!["request-config", "config", "speaking", "ping", "pong"].includes(message.type)) return;
  // A Foundry module socket message has no trustworthy sender identity.
  // Validate and throttle claimed IDs, but do not treat them as authentication.
  const claimedSender = sanitizeSocketText(message.sender, 128);
  if (["request-config", "ping", "pong"].includes(message.type)) {
    if (!game.users.get(claimedSender)?.active || !socketRateAllowed(claimedSender, message.type)) return;
  }
  if (message.type === "request-config" && message.sender !== game.user.id) {
    state.sync.peers.add(message.sender);
    await prepareAndAnnounceConfig();
    return;
  }
  if (message.type === "config") {
    if (!message.config || typeof message.config !== "object" || Array.isArray(message.config)) return;
    const allowedConfigFields = new Set(["userId", "name", "idleImage", "idle", "speakingImage", "speaking", "profileId", "haloColor", "haloIntensity", "haloSize", "haloEnabled", "temporary", "active"]);
    if (Object.keys(message.config).some(key => !allowedConfigFields.has(key))) return;
    const claimedUserId = sanitizeSocketText(message.config?.userId, 128);
    const claimedUser = claimedUserId ? game.users.get(claimedUserId) : null;
    if (!claimedUser || !claimedUser.active || claimedUserId === game.user.id || !socketRateAllowed(claimedUserId, "config")) return;
    const previous = state.users.get(claimedUserId) ?? {};
    // A remote peer must not inject data/blob/active-content URLs into another client's DOM.
    const safeRemoteImage = (value) => {
      const raw = String(value ?? "").trim();
      if (!raw) return true;
      if (/^(?:data|blob|javascript|vbscript|file):/i.test(raw)) return false;
      if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw)) return false;
      if (raw.startsWith("//")) return false;
      return !/[\u0000-\u001f]/.test(raw);
    };
    if (![message.config.idleImage, message.config.idle, message.config.speakingImage, typeof message.config.speaking === "string" ? message.config.speaking : ""].every(safeRemoteImage)) return;
    const prepared = await prepareConfig({ ...message.config, userId: claimedUserId, name: claimedUser.name }, previous);
    state.users.set(claimedUserId, { ...previous, ...prepared, name: claimedUser.name });
    state.sync.peers.add(claimedUserId);
    renderHUDWithGMCrossfade(claimedUserId, previous, prepared);
    markSync("ok");
    return;
  }
  if (message.type === "speaking") {
    if (typeof message.value !== "boolean") return;
    const claimedUserId = sanitizeSocketText(message.userId, 128);
    const claimedUser = claimedUserId ? game.users.get(claimedUserId) : null;
    if (!claimedUser || !claimedUser.active || claimedUserId === game.user.id || !socketRateAllowed(claimedUserId, "speaking")) return;
    const previous = state.users.get(claimedUserId) ?? {
      userId: claimedUserId,
      name: claimedUser.name ?? "{fallback_name}",
      idleImage: MYSTERY,
      speakingImage: MYSTERY,
      isSpeaking: false
    };
    const speaking = Boolean(message.value);
    if (Boolean(previous.isSpeaking) === speaking) return;
    state.users.set(claimedUserId, { ...previous, name: claimedUser.name, isSpeaking: speaking });
    updatePortrait(claimedUserId);
    emitPublicHook("speakingChanged", { userId: claimedUserId, speaking, local: false });
    markSync("ok");
    return;
  }
  if (message.type === "ping" && message.sender !== game.user.id && typeof message.nonce === "string" && message.nonce.length <= 128) {
    state.sync.peers.add(message.sender);
    game.socket.emit(SOCKET, { type: "pong", target: message.sender, sender: game.user.id, nonce: message.nonce });
    return;
  }
  if (message.type === "pong" && message.target === game.user.id && typeof message.nonce === "string" && message.nonce.length <= 128) {
    state.sync.peers.add(message.sender);
    state.sync.lastPong = Date.now();
    markSync("ok");
  }
}

function startSyncHeartbeat() {
  if (state.sync.timer) clearInterval(state.sync.timer);
  const ping = () => {
    if (state.destroyed) return;
    if (state.sync.peers.size) markSync("syncing");
    game.socket.emit(SOCKET, { type: "ping", sender: game.user.id, nonce: uid() });
    window.setTimeout(() => {
      if (!state.sync.peers.size) markSync("local");
      else if (Date.now() - state.sync.lastPong > 15000) markSync("warning");
    }, 2500);
  };
  ping();
  state.sync.timer = window.setInterval(ping, 10000);
}
function markSync(status) {
  state.sync.status = status;
  const dot = document.querySelector("#rp-sync-indicator");
  if (!dot) return;
  dot.dataset.status = status;
  const peerCount = state.sync.peers.size;
  const labels = {
    local: L("Maskyma: no other client detected", "Maskyma : aucun autre client détecté"),
    syncing: "Maskyma : synchronisation…",
    ok: (CURRENT_LANGUAGE === "fr" ? `Maskyma : synchronisé${peerCount ? ` avec ${peerCount} autre client${peerCount > 1 ? "s" : ""}` : ""}` : `Maskyma: synchronized${peerCount ? ` avec ${peerCount} autre client${peerCount > 1 ? "s" : ""}` : ""}`),
    warning: L("Maskyma: no recent response from other clients", "Maskyma : aucune réponse récente des autres clients")
  };
  dot.title = labels[status] ?? labels.local;
}

const PROFILE_ANIMATION_KEYS = ["zoom","bounce","shake","pop","tilt","slide","breathing","float","glowPulse"];
function emptyProfileAnimations() {
  const out = { transitionEnabled: false, glowEnabled: false };
  for (const key of PROFILE_ANIMATION_KEYS) {
    out[`${key}Enabled`] = false;
    out[`${key}Intensity`] = 50;
    out[`${key}Speed`] = 100;
  }
  return out;
}
function profileAnimations(profile) {
  return { ...emptyProfileAnimations(), ...(profile?.animations && typeof profile.animations === "object" ? profile.animations : {}) };
}
async function applyProfileAnimations(profile) {
  const animations = profileAnimations(profile);
  for (const [key, value] of Object.entries(animations)) {
    if (game.settings.settings.has(`${MODULE_ID}.${key}`)) await game.settings.set(MODULE_ID, key, value);
  }
}

async function activateProfile(profileId, { notify = true } = {}) {
  const profile = getProfiles().find(p => p.id === profileId);
  if (!profile) { if (notify) ui.notifications.warn(L("Maskyma profile not found.", "Profil Maskyma introuvable.")); return false; }
  state.temporaryProfile = null;
  if (game.settings.get(MODULE_ID, "preloadPortraits")) await preloadProfileImages(profile);
  await applyProfileAnimations(profile);
  await setActiveProfileId(profile.id);
  await prepareAndAnnounceConfig();
  closeProfilesMenu();
  updateActiveProfileUI();
  emitPublicHook("profileChanged", { userId: game.user.id, profile, temporary: false });
  emitPublicHook("temporaryAvatarChanged", { userId: game.user.id, active: false, profile: null });
  if (CURRENT_LANGUAGE === "fr") { if (notify) ui.notifications.info(`Avatar activé : ${profile.profileName || profile.displayName}`); } else { if (notify) ui.notifications.info(`Avatar activated: ${profile.profileName || profile.displayName}`); }
  return true;
}
async function activateNarrator({ notify = true } = {}) {
  if (!game.user.isGM) return false;
  const narrator = getProfiles().find(p => p.isNarrator) ?? getProfiles().find(p => p.id === NARRATOR_ID);
  if (!narrator) { if (notify) ui.notifications.warn(L("No Narrator profile is configured.", "Aucun profil Narrateur n’est configuré.")); return false; }
  return activateProfile(narrator.id, { notify });
}
async function activateFavorite(slot, { notify = true } = {}) {
  const profile = getFavorite(slot);
  if (CURRENT_LANGUAGE === "fr") { if (!profile) { if (notify) ui.notifications.warn(`Aucun profil n’est associé au favori ${slot}.`); return false; } } else { if (!profile) { if (notify) ui.notifications.warn(`No profile is assigned to favorite ${slot}.`); return false; } }
  return activateProfile(profile.id, { notify });
}
async function activateTokenAvatar(token, { notify = true, notifySuccess = notify } = {}) {
  if (!game.user.isGM) { if (notify) ui.notifications.warn(L("This function is GM only.", "Cette fonction est réservée au MJ.")); return false; }
  const document = token?.document ?? token;
  const image = document?.texture?.src || document?.actor?.img || token?.actor?.img;
  if (!image) { if (notify) ui.notifications.warn(L("This token has no usable image.", "Ce token ne possède pas d’image utilisable.")); return false; }

  // Preload before switching so the previous portrait remains visible until the token art is ready.
  const prepared = await preloadImage(image);
  if (!prepared.ok) { if (notify) ui.notifications.warn(L("This token image could not be loaded.", "L’image de ce token n’a pas pu être chargée.")); return false; }

  const tempColorSetting = game.settings.get(MODULE_ID, "temporaryHaloColor");
  const tempIntensitySetting = game.settings.get(MODULE_ID, "temporaryHaloIntensity");
  const tempSizeSetting = game.settings.get(MODULE_ID, "temporaryHaloSize");
  const fallbackProfile = getActiveProfile();
  const haloColor = validHex(tempColorSetting)
    ? String(tempColorSetting).toLowerCase()
    : (validHex(fallbackProfile?.haloColor) ? fallbackProfile.haloColor : defaultHaloColor());

  state.temporaryProfile = {
    id: `token-${document.id || uid()}`,
    profileName: (CURRENT_LANGUAGE === "fr" ? `Token : ${document.name || document.actor?.name || "PNJ"}` : `Token: ${document.name || document.actor?.name || "NPC"}`),
    displayName: document.name || document.actor?.name || L("NPC", "PNJ"),
    idleImage: image,
    speakingImage: image,
    haloColor,
    haloIntensity: normalizeHaloIntensity(tempIntensitySetting),
    haloSize: normalizeHaloSize(tempSizeSetting),
    temporary: true,
    sourceTokenId: document.id || "",
    sourceSceneId: canvas?.scene?.id || ""
  };
  await prepareAndAnnounceConfig();
  closeProfilesMenu();
  updateActiveProfileUI();
  emitPublicHook("temporaryAvatarChanged", { userId: game.user.id, active: true, profile: state.temporaryProfile });
  emitPublicHook("profileChanged", { userId: game.user.id, profile: state.temporaryProfile, temporary: true });
  if (CURRENT_LANGUAGE === "fr") { if (notifySuccess) ui.notifications.info(`Avatar temporaire : ${state.temporaryProfile.displayName}`); } else { if (notifySuccess) ui.notifications.info(`Temporary Avatar : ${state.temporaryProfile.displayName}`); }
  return true;
}
async function useSelectedToken({ notify = true, notifySuccess = notify } = {}) {
  if (!game.user.isGM) return false;
  const controlled = canvas?.tokens?.controlled ?? [];
  if (controlled.length !== 1) {
    if (notify) ui.notifications.warn(controlled.length ? L("Select only one token.", "Sélectionne un seul token.") : L("Select a token first.", "Sélectionne d’abord un token."));
    return false;
  }
  return activateTokenAvatar(controlled[0], { notify, notifySuccess });
}
async function useHoveredToken({ notify = true } = {}) {
  if (!game.user.isGM) return false;
  const hovered = canvas?.tokens?.hover;
  if (!hovered) {
    if (notify) ui.notifications.warn(L("Hover over a token with the mouse first.", "Survole d’abord un token avec la souris."));
    return false;
  }
  return activateTokenAvatar(hovered, { notify });
}
async function releaseTemporaryToken({ notify = true } = {}) {
  if (!game.user.isGM) return false;
  const hadTemporary = Boolean(state.temporaryProfile);
  state.temporaryProfile = null;
  updateActiveProfileUI();
  if (hadTemporary) emitPublicHook("temporaryAvatarChanged", { userId: game.user.id, active: false, profile: null });
  // v2.4 contract: releasing a temporary avatar always returns to Narrator.
  return activateNarrator({ notify });
}
async function toggleTemporaryAvatar({ notify = true } = {}) {
  if (!game.user.isGM) return false;
  if (state.temporaryProfile) return releaseTemporaryToken({ notify });
  return useSelectedToken({ notify });
}

function rebuildUI() {
  removeUI();
  createHUD();
  createControls();
  createShortcutBar();
  applySavedPositions();
  updateControlButton(Boolean(state.stream));
  updateActiveProfileUI();
  markSync(state.sync.status);
}
function removeUI() {
  for (const id of ["rp-hud", "rp-gm-detached", "rp-controls", "rp-shortcuts", "rp-config", "rp-profiles-menu"]) document.getElementById(id)?.remove();
  cleanupDragging();
}
function createHUD() {
  if (document.getElementById("rp-hud")) return;
  const hud = document.createElement("div");
  hud.id = "rp-hud";
  const placementMode = Boolean(game.settings.get(MODULE_ID, "placementMode"));
  hud.classList.toggle("rp-placement-mode", placementMode);
  hud.innerHTML = CURRENT_LANGUAGE === "fr" ? `${placementMode ? '<button type="button" class="rp-drag-handle rp-hud-drag" title="Déplacer les portraits"><i class="fas fa-grip"></i></button>' : ''}<div class="rp-portrait-list"></div>` : `${placementMode ? '<button type="button" class="rp-drag-handle rp-hud-drag" title="Move portraits"><i class="fas fa-grip"></i></button>' : ''}<div class="rp-portrait-list"></div>`;
  document.body.appendChild(hud);
  if (placementMode) makeDraggable(hud, hud.querySelector(".rp-hud-drag"), "portraitsCoords");
  renderHUD();
}
function isGMUser(userId) {
  return Boolean(game.users.get(userId)?.isGM);
}
function getVisibleGM(users = [...state.users.values()]) {
  return users.find(user => user?.active !== false && isGMUser(user?.userId) && (user.idleImage || user.speakingImage)) ?? null;
}
function gmDetached() { return Boolean(game.settings.get(MODULE_ID, "gmDetached")); }
function getGMSize() { return clamp(game.settings.get(MODULE_ID, "gmPortraitSize") || game.settings.get(MODULE_ID, "portraitSize") || 190, 80, 400); }

function renderHUDWithGMCrossfade(userId, previousConfig, nextConfig) {
  const changed = Boolean(isGMUser(userId) && previousConfig && (
    String(previousConfig.profileId || "") !== String(nextConfig?.profileId || "") ||
    String(previousConfig.idleImage || "") !== String(nextConfig?.idleImage || "") ||
    String(previousConfig.speakingImage || "") !== String(nextConfig?.speakingImage || "")
  ));
  if (!changed) return renderHUD();
  const selector = `.rp-card[data-user-id="${CSS.escape(String(userId))}"]`;
  const oldCard = document.querySelector(selector);
  const oldRect = oldCard?.getBoundingClientRect?.();
  const ghost = oldCard?.cloneNode(true);
  renderHUD();
  const newCard = document.querySelector(selector);
  const duration = clamp(game.settings.get(MODULE_ID, "gmCrossfadeDuration") || 350, 100, 1500);
  if (newCard) {
    newCard.style.setProperty("--rp-gm-crossfade-duration", `${duration}ms`);
    newCard.classList.remove("rp-gm-crossfade-in");
    void newCard.offsetWidth;
    newCard.classList.add("rp-gm-crossfade-in");
    window.setTimeout(() => newCard.classList.remove("rp-gm-crossfade-in"), duration + 80);
  }
  if (ghost && oldRect && oldRect.width > 0 && oldRect.height > 0) {
    ghost.classList.add("rp-gm-crossfade-ghost");
    ghost.style.position = "fixed";
    ghost.style.left = `${oldRect.left}px`;
    ghost.style.top = `${oldRect.top}px`;
    ghost.style.width = `${oldRect.width}px`;
    ghost.style.height = `${oldRect.height}px`;
    ghost.style.margin = "0";
    ghost.style.zIndex = "10000";
    ghost.style.pointerEvents = "none";
    ghost.style.setProperty("--rp-gm-crossfade-duration", `${duration}ms`);
    ghost.querySelectorAll("button").forEach(button => button.remove());
    document.body.appendChild(ghost);
    window.setTimeout(() => ghost.remove(), duration + 100);
  }
}

function renderHUD() {
  const hud = document.getElementById("rp-hud");
  if (!hud) return;
  const list = hud.querySelector(".rp-portrait-list");
  if (!list) return;
  const size = clamp(game.settings.get(MODULE_ID, "portraitSize") || 190, 80, 400);
  const gmSize = getGMSize();
  const gap = clamp(game.settings.get(MODULE_ID, "portraitGap") ?? 18, 0, 80);
  const layout = game.settings.get(MODULE_ID, "layout") === "vertical" ? "vertical" : "horizontal";
  hud.style.setProperty("--rp-size", `${size}px`);
  hud.style.setProperty("--rp-gm-size", `${gmSize}px`);
  hud.style.setProperty("--rp-gap", `${gap}px`);
  // The portrait artwork often contains transparent margins. A small size-relative overlap
  // makes spacing 0 visually tight while portraitGap still progressively opens the rail.
  hud.style.setProperty("--rp-portrait-overlap", `${Math.round(size * 0.14)}px`);
  hud.classList.toggle("rp-layout-vertical", layout === "vertical");
  hud.classList.toggle("rp-layout-horizontal", layout === "horizontal");
  hud.classList.toggle("rp-no-zoom", !game.settings.get(MODULE_ID, "zoomEnabled"));
  hud.classList.toggle("rp-no-bounce", !game.settings.get(MODULE_ID, "bounceEnabled"));
  hud.classList.toggle("rp-no-glow", !game.settings.get(MODULE_ID, "glowEnabled"));
  hud.classList.toggle("rp-no-transition", !game.settings.get(MODULE_ID, "transitionEnabled"));
  for (const animation of ["shake","pop","tilt","slide","breathing","float","glowPulse"]) hud.classList.toggle(`rp-${animation.replace(/[A-Z]/g, m => `-${m.toLowerCase()}`)}`, Boolean(game.settings.get(MODULE_ID, `${animation}Enabled`)));
  for (const animation of ["zoom","bounce","shake","pop","tilt","slide","breathing","float","glowPulse"]) {
    hud.style.setProperty(`--rp-${animation}-intensity`, String(clamp(game.settings.get(MODULE_ID, `${animation}Intensity`) ?? 50, 0, 100) / 100));
    hud.style.setProperty(`--rp-${animation}-speed`, String(clamp(game.settings.get(MODULE_ID, `${animation}Speed`) ?? 100, 25, 300) / 100));
  }
  // Pre-compute animation amplitudes. CSS calc() cannot portably multiply a length/scale
  // by another custom-property number in Foundry's Chromium runtime.
  const ai = key => clamp(game.settings.get(MODULE_ID, `${key}Intensity`) ?? 50, 0, 100) / 100;
  hud.style.setProperty("--rp-shake-x", `${(8 * ai("shake")).toFixed(2)}px`);
  hud.style.setProperty("--rp-slide-x", `${(10 * ai("slide")).toFixed(2)}px`);
  hud.style.setProperty("--rp-tilt-deg", `${(5 * ai("tilt")).toFixed(2)}deg`);
  hud.style.setProperty("--rp-pop-min", String((1 - .18 * ai("pop")).toFixed(4)));
  hud.style.setProperty("--rp-pop-max", String((1 + .12 * ai("pop")).toFixed(4)));
  hud.style.setProperty("--rp-breathing-max", String((.96 + .045 * ai("breathing")).toFixed(4)));
  hud.style.setProperty("--rp-float-y", `${(-12 * ai("float")).toFixed(2)}px`);
  hud.style.setProperty("--rp-glow-pulse-low", String((.12 + .30 * ai("glowPulse")).toFixed(3)));
  const showGMPortrait = Boolean(game.settings.get(MODULE_ID, "showGMPortrait"));
  const showPlayerPortraits = Boolean(game.settings.get(MODULE_ID, "showPlayerPortraits"));
  const users = [...state.users.values()].filter(u => u.active !== false && (u.idleImage || u.speakingImage) && (isGMUser(u.userId) ? showGMPortrait : showPlayerPortraits));
  const gmUser = getVisibleGM(users);
  const railUsers = gmDetached() && gmUser ? users.filter(u => u.userId !== gmUser.userId) : users;
  const orderedUsers = sortPortraitUsers(railUsers);
  list.innerHTML = orderedUsers.map(user => portraitHTML(user, { detached: false })).join("");
  setupPortraitReordering(list);
  setupGMDetachButtons(list);
  renderDetachedGM(gmUser);
  applySavedPositions();
}

function setupGMDetachButtons(root) {
  if (!root || !game.settings.get(MODULE_ID, "placementMode")) return;
  root.querySelectorAll("[data-rp-gm-eject]").forEach(button => button.addEventListener("click", event => {
    event.preventDefault(); event.stopPropagation(); detachGMFromRail();
  }));
}

async function detachGMFromRail() {
  const users = [...state.users.values()].filter(u => u.active !== false && (u.idleImage || u.speakingImage));
  const gmUser = getVisibleGM(users);
  if (!gmUser) return ui.notifications.warn(L("Maskyma: no GM portrait available.", "Maskyma : aucun portrait MJ disponible."));
  const size = getGMSize();
  const left = Math.max(0, Math.round((window.innerWidth - size) / 2));
  const top = Math.max(0, Math.round((window.innerHeight - size) / 2));
  await game.settings.set(MODULE_ID, "gmPortraitCoords", JSON.stringify({ left, top }));
  await game.settings.set(MODULE_ID, "gmDetached", true);
  renderHUD();
}

async function attachGMToRail() {
  const users = [...state.users.values()].filter(u => u.active !== false && (u.idleImage || u.speakingImage));
  const gmUser = getVisibleGM(users);
  if (!gmUser) return ui.notifications.warn(L("Maskyma: no GM portrait available.", "Maskyma : aucun portrait MJ disponible."));
  // Reinsert the GM at the first/highest position of the local portrait rail.
  const existing = getPortraitOrder().filter(id => id !== gmUser.userId);
  const allVisibleIds = users.filter(u => u.userId !== gmUser.userId).map(u => String(u.userId));
  const remainder = allVisibleIds.filter(id => !existing.includes(id));
  await game.settings.set(MODULE_ID, "portraitOrder", JSON.stringify([String(gmUser.userId), ...existing, ...remainder]));
  await game.settings.set(MODULE_ID, "gmDetached", false);
  renderHUD();
}

function renderDetachedGM(gmUser) {
  let floating = document.getElementById("rp-gm-detached");
  if (!gmDetached() || !gmUser) {
    floating?.remove();
    return;
  }
  if (!floating) {
    floating = document.createElement("div");
    floating.id = "rp-gm-detached";
    document.body.appendChild(floating);
  }
  const placementMode = Boolean(game.settings.get(MODULE_ID, "placementMode"));
  const gmSize = getGMSize();
  floating.className = `rp-gm-detached${placementMode ? " rp-placement-mode" : ""}`;
  floating.style.setProperty("--rp-size", `${gmSize}px`);
  floating.style.setProperty("--rp-gm-size", `${gmSize}px`);
  floating.classList.toggle("rp-no-zoom", !game.settings.get(MODULE_ID, "zoomEnabled"));
  floating.classList.toggle("rp-no-bounce", !game.settings.get(MODULE_ID, "bounceEnabled"));
  floating.classList.toggle("rp-no-glow", !game.settings.get(MODULE_ID, "glowEnabled"));
  floating.classList.toggle("rp-no-transition", !game.settings.get(MODULE_ID, "transitionEnabled"));
  for (const animation of ["shake","pop","tilt","slide","breathing","float","glowPulse"]) floating.classList.toggle(`rp-${animation.replace(/[A-Z]/g, m => `-${m.toLowerCase()}`)}`, Boolean(game.settings.get(MODULE_ID, `${animation}Enabled`)));
  const sourceHud = document.getElementById("rp-hud");
  for (const prop of ["--rp-shake-x","--rp-slide-x","--rp-tilt-deg","--rp-pop-min","--rp-pop-max","--rp-breathing-max","--rp-float-y","--rp-glow-pulse-low", ...["shake","pop","tilt","slide","breathing","float","glowPulse"].map(a => `--rp-${a}-speed`)]) {
    const value = sourceHud?.style.getPropertyValue(prop);
    if (value) floating.style.setProperty(prop, value);
  }
  floating.innerHTML = CURRENT_LANGUAGE === "fr" ? `${placementMode ? '<button type="button" class="rp-drag-handle rp-gm-drag" title="Déplacer le portrait MJ"><i class="fas fa-grip"></i></button>' : ''}${portraitHTML(gmUser, { detached: true })}${placementMode ? '<button type="button" class="rp-gm-attach" data-rp-gm-attach title="Rattacher automatiquement le MJ au rail"><i class="fas fa-link"></i> Rattacher</button>' : ''}` : `${placementMode ? '<button type="button" class="rp-drag-handle rp-gm-drag" title="Move GM portrait"><i class="fas fa-grip"></i></button>' : ''}${portraitHTML(gmUser, { detached: true })}${placementMode ? '<button type="button" class="rp-gm-attach" data-rp-gm-attach title="Automatically reattach the GM to the portrait rail"><i class="fas fa-link"></i> Reattach</button>' : ''}`;
  const attach = floating.querySelector("[data-rp-gm-attach]");
  attach?.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); attachGMToRail(); });
  if (placementMode) makeDraggable(floating, floating.querySelector(".rp-gm-drag"), "gmPortraitCoords");
  const coords = readCoords("gmPortraitCoords");
  if (coords) setFixedCoords(floating, clamp(coords.left, 0, Math.max(0, innerWidth - floating.offsetWidth)), clamp(coords.top, 0, Math.max(0, innerHeight - floating.offsetHeight)));
  else setFixedCoords(floating, Math.max(0, (innerWidth - floating.offsetWidth) / 2), Math.max(0, (innerHeight - floating.offsetHeight) / 2));
}

function getPortraitOrder() {
  try {
    const parsed = JSON.parse(game.settings.get(MODULE_ID, "portraitOrder") || "[]");
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch { return []; }
}
function sortPortraitUsers(users) {
  const order = getPortraitOrder();
  const ranks = new Map(order.map((id, index) => [id, index]));
  return users.map((user, index) => ({ user, index })).sort((a, b) => {
    const ar = ranks.has(a.user.userId) ? ranks.get(a.user.userId) : Number.MAX_SAFE_INTEGER;
    const br = ranks.has(b.user.userId) ? ranks.get(b.user.userId) : Number.MAX_SAFE_INTEGER;
    return ar - br || a.index - b.index;
  }).map(entry => entry.user);
}
function clearPortraitDropMarkers(list) {
  for (const card of list?.querySelectorAll?.(".rp-card") || []) card.classList.remove("rp-drop-before", "rp-drop-after", "rp-reorder-dragging");
}
function setupPortraitReordering(list) {
  if (!list || !game.settings.get(MODULE_ID, "placementMode")) return;
  let draggedId = "";
  let dropSide = "after";

  const onDragStart = event => {
    const handle = event.target.closest?.("[data-rp-portrait-drag]");
    if (!handle) return;
    const card = handle.closest?.(".rp-card[data-user-id]");
    if (!card) return;
    draggedId = handle.dataset.rpPortraitDrag || card.dataset.userId || "";
    if (!draggedId) return;
    card.classList.add("rp-reorder-dragging");
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", draggedId);
    }
  };
  const onDragOver = event => {
    if (!draggedId) return;
    const target = event.target.closest?.(".rp-card[data-user-id]");
    if (!target || target.dataset.userId === draggedId) return;
    event.preventDefault();
    clearPortraitDropMarkers(list);
    list.querySelector(`.rp-card[data-user-id="${CSS.escape(draggedId)}"]`)?.classList.add("rp-reorder-dragging");
    const rect = target.getBoundingClientRect();
    const vertical = game.settings.get(MODULE_ID, "layout") === "vertical";
    dropSide = vertical
      ? (event.clientY < rect.top + rect.height / 2 ? "before" : "after")
      : (event.clientX < rect.left + rect.width / 2 ? "before" : "after");
    target.classList.add(dropSide === "before" ? "rp-drop-before" : "rp-drop-after");
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  };
  const onDrop = async event => {
    if (!draggedId) return;
    const target = event.target.closest?.(".rp-card[data-user-id]");
    if (!target || target.dataset.userId === draggedId) return clearPortraitDropMarkers(list);
    event.preventDefault();
    const ids = [...list.querySelectorAll(".rp-card[data-user-id]")].map(card => card.dataset.userId).filter(Boolean);
    const from = ids.indexOf(draggedId);
    if (from < 0) return clearPortraitDropMarkers(list);
    ids.splice(from, 1);
    let to = ids.indexOf(target.dataset.userId);
    if (to < 0) return clearPortraitDropMarkers(list);
    if (dropSide === "after") to += 1;
    ids.splice(to, 0, draggedId);
    clearPortraitDropMarkers(list);
    draggedId = "";
    await game.settings.set(MODULE_ID, "portraitOrder", JSON.stringify(ids));
  };
  const onDragEnd = () => { draggedId = ""; clearPortraitDropMarkers(list); };

  const onHandleClick = event => { if (event.target.closest?.("[data-rp-portrait-drag]")) event.preventDefault(); };
  list.addEventListener("click", onHandleClick);
  list.addEventListener("dragstart", onDragStart);
  list.addEventListener("dragover", onDragOver);
  list.addEventListener("drop", onDrop);
  list.addEventListener("dragend", onDragEnd);
  state.dragCleanup.push(() => {
    list.removeEventListener("click", onHandleClick);
    list.removeEventListener("dragstart", onDragStart);
    list.removeEventListener("dragover", onDragOver);
    list.removeEventListener("drop", onDrop);
    list.removeEventListener("dragend", onDragEnd);
  });
}


function restartAnimatedPortraitImage(card, selector, url) {
  if (!card || !url || !isAnimatedImageCandidate(url)) return;
  const img = card.querySelector(selector);
  if (!img) return;
  const replacement = img.cloneNode(false);
  replacement.removeAttribute("src");
  img.replaceWith(replacement);
  requestAnimationFrame(() => { replacement.src = url; });
}

// Localized renderer: behavior remains shared; only presentation markup is duplicated.
function portraitHTMLEN(user, options = {}) {
  const idle = esc(user.idleImage || MYSTERY);
  const speaking = esc(user.speakingImage || user.idleImage || MYSTERY);
  const halo = validHex(user.haloColor) ? user.haloColor : "#50beff";
  const haloIntensity = normalizeHaloIntensity(user.haloIntensity);
  const haloSize = normalizeHaloSize(user.haloSize);
  const activeScale = (1.16 * haloSize / 100).toFixed(3);
  const idleScale = (0.80 * haloSize / 100).toFixed(3);
  const placementMode = Boolean(game.settings.get(MODULE_ID, "placementMode"));
  const isGM = isGMUser(user.userId);
  const detached = Boolean(options.detached);
  const cardSize = isGM ? getGMSize() : clamp(game.settings.get(MODULE_ID, "portraitSize") || 190, 80, 400);
  const showName = isGM ? Boolean(game.settings.get(MODULE_ID, "showGMName")) : Boolean(game.settings.get(MODULE_ID, "showPlayerNames"));
  return `<div class="rp-card ${isGM ? "rp-gm-card" : "rp-player-card"} ${detached ? "rp-gm-card-detached" : ""} ${user.isSpeaking ? "rp-speaking" : ""}" data-user-id="${esc(user.userId)}" style="--rp-card-size:${cardSize}px;--rp-halo:${esc(halo)};--rp-halo-mix:${haloIntensity}%;--rp-halo-opacity:${(haloIntensity / 100).toFixed(2)};--rp-halo-scale-idle:${idleScale};--rp-halo-scale-active:${activeScale}">
    <div class="rp-glow"></div>
    <img class="rp-image rp-image-idle" src="${idle}" alt="">
    <img class="rp-image rp-image-speaking" src="${speaking}" alt="">
    ${showName ? `<div class="rp-name">${esc(user.name || (isGM ? "GM" : "Player"))}</div>` : ""}
    ${placementMode && !detached ? `<button type="button" class="rp-portrait-reorder-handle" draggable="true" data-rp-portrait-drag="${esc(user.userId)}" title="Move this portrait in the order" aria-label="Reorder ${esc(user.name || "portrait")}"><i class="fas fa-grip-vertical"></i></button>` : ""}
    ${placementMode && isGM && !detached ? `<button type="button" class="rp-gm-eject" data-rp-gm-eject title="Detach GM portrait from the rail"><i class="fas fa-arrow-up-right-from-square"></i></button>` : ""}
  </div>`;
}
function portraitHTMLFR(user, options = {}) {
  const idle = esc(user.idleImage || MYSTERY);
  const speaking = esc(user.speakingImage || user.idleImage || MYSTERY);
  const halo = validHex(user.haloColor) ? user.haloColor : "#50beff";
  const haloIntensity = normalizeHaloIntensity(user.haloIntensity);
  const haloSize = normalizeHaloSize(user.haloSize);
  const activeScale = (1.16 * haloSize / 100).toFixed(3);
  const idleScale = (0.80 * haloSize / 100).toFixed(3);
  const placementMode = Boolean(game.settings.get(MODULE_ID, "placementMode"));
  const isGM = isGMUser(user.userId);
  const detached = Boolean(options.detached);
  const cardSize = isGM ? getGMSize() : clamp(game.settings.get(MODULE_ID, "portraitSize") || 190, 80, 400);
  const showName = isGM ? Boolean(game.settings.get(MODULE_ID, "showGMName")) : Boolean(game.settings.get(MODULE_ID, "showPlayerNames"));
  return `<div class="rp-card ${isGM ? "rp-gm-card" : "rp-player-card"} ${detached ? "rp-gm-card-detached" : ""} ${user.isSpeaking ? "rp-speaking" : ""}" data-user-id="${esc(user.userId)}" style="--rp-card-size:${cardSize}px;--rp-halo:${esc(halo)};--rp-halo-mix:${haloIntensity}%;--rp-halo-opacity:${(haloIntensity / 100).toFixed(2)};--rp-halo-scale-idle:${idleScale};--rp-halo-scale-active:${activeScale}">
    <div class="rp-glow"></div>
    <img class="rp-image rp-image-idle" src="${idle}" alt="">
    <img class="rp-image rp-image-speaking" src="${speaking}" alt="">
    ${showName ? `<div class="rp-name">${esc(user.name || (isGM ? "MJ" : "Joueur"))}</div>` : ""}
    ${placementMode && !detached ? `<button type="button" class="rp-portrait-reorder-handle" draggable="true" data-rp-portrait-drag="${esc(user.userId)}" title="Déplacer ce portrait dans l’ordre" aria-label="Réordonner ${esc(user.name || "portrait")}"><i class="fas fa-grip-vertical"></i></button>` : ""}
    ${placementMode && isGM && !detached ? `<button type="button" class="rp-gm-eject" data-rp-gm-eject title="Détacher le portrait MJ du rail"><i class="fas fa-arrow-up-right-from-square"></i></button>` : ""}
  </div>`;
}
function portraitHTML(...args) { return (CURRENT_LANGUAGE === "fr" ? portraitHTMLFR : portraitHTMLEN)(...args); }
function updatePortrait(userId) {
  const user = state.users.get(userId);
  const card = document.querySelector(`.rp-card[data-user-id="${CSS.escape(userId)}"]`);
  if (!user || !card) return renderHUD();
  const wasSpeaking = card.classList.contains("rp-speaking");
  const isSpeaking = Boolean(user.isSpeaking);
  if (isSpeaking && !wasSpeaking) restartAnimatedPortraitImage(card, ".rp-image-speaking", user.speakingImage || user.idleImage);
  card.classList.toggle("rp-speaking", isSpeaking);
}

// Localized renderer: behavior remains shared; only presentation markup is duplicated.
function createControlsEN() {
  if (document.getElementById("rp-controls")) return;
  const controls = document.createElement("div");
  controls.id = "rp-controls";
  const placementMode = Boolean(game.settings.get(MODULE_ID, "placementMode"));
  const controlsLayout = game.settings.get(MODULE_ID, "controlsLayout") === "vertical" ? "vertical" : "horizontal";
  const controlsSize = clamp(game.settings.get(MODULE_ID, "controlsSize") || 36, 28, 72);
  const controlsGap = clamp(game.settings.get(MODULE_ID, "controlsGap") || 4, 0, 30);
  controls.style.setProperty("--rp-control-size", `${controlsSize}px`);
  controls.style.setProperty("--rp-control-gap", `${controlsGap}px`);
  controls.classList.toggle("rp-placement-mode", placementMode);
  controls.classList.toggle("rp-controls-vertical", controlsLayout === "vertical");
  controls.classList.toggle("rp-controls-horizontal", controlsLayout !== "vertical");

  // GM-only controls are never constructed on player clients.
  const narratorButton = game.user.isGM
    ? '<button type="button" data-action="narrator" data-rp-tooltip="Return immediately to the Narrator avatar"><i class="fas fa-book-open"></i></button>'
    : "";
  const temporaryButtons = game.user.isGM
    ? '<button type="button" data-action="selected-token" data-rp-tooltip="Use selected token as temporary avatar"><i class="fas fa-user-tag"></i></button><button type="button" data-action="release-token" data-rp-tooltip="Release temporary avatar and return to Narrator"><i class="fas fa-unlink"></i></button>'
    : "";

  // Requested order: Narrator → Profiles → Temporary → Release → Config → Micro → Placement.
  controls.innerHTML = `
    ${narratorButton}
    <button type="button" data-action="profiles" data-rp-tooltip="Quickly choose one of my profiles"><i class="fas fa-masks-theater"></i></button>
    ${temporaryButtons}
    <button type="button" data-action="config" data-rp-tooltip="Configure my portraits and HUD"><i class="fas fa-user-gear"></i></button>
    <button type="button" data-action="toggle" data-rp-tooltip="Toggle microphone detection"><i class="fas fa-microphone-slash"></i></button>
    <button type="button" data-action="placement" class="${placementMode ? "active rp-placement-active" : ""}" data-rp-tooltip="${placementMode ? "Lock HUD position" : "Enable HUD placement mode"}"><i class="fas ${placementMode ? "fa-lock-open" : "fa-lock"}"></i></button>
    ${placementMode ? '<button type="button" class="rp-drag-handle rp-controls-drag" data-rp-tooltip="Move Maskyma bar"><i class="fas fa-grip-vertical"></i></button>' : ''}
    <span id="rp-sync-indicator" data-status="local" aria-label="Synchronization status"></span>`;
  for (const el of controls.querySelectorAll("[data-rp-tooltip]")) el.title = el.dataset.rpTooltip;
  controls.addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]");
    const action = button?.dataset.action;
    if (!action || button.disabled) return;
    if (action === "placement") await togglePlacementMode();
    else if (action === "toggle") await toggleMicrophone();
    else if (action === "config") showConfigPanel();
    else if (action === "profiles") toggleProfilesMenu();
    else if (action === "narrator") await activateNarrator({ notify: false });
    else if (action === "selected-token") await useSelectedToken({ notify: true, notifySuccess: false });
    else if (action === "release-token") await releaseTemporaryToken({ notify: false });
  });
  document.body.appendChild(controls);
  if (placementMode) makeDraggable(controls, controls.querySelector(".rp-controls-drag"), "controlsCoords");
  updateActiveProfileUI();
  markSync(state.sync.status);
}
function createControlsFR() {
  if (document.getElementById("rp-controls")) return;
  const controls = document.createElement("div");
  controls.id = "rp-controls";
  const placementMode = Boolean(game.settings.get(MODULE_ID, "placementMode"));
  const controlsLayout = game.settings.get(MODULE_ID, "controlsLayout") === "vertical" ? "vertical" : "horizontal";
  const controlsSize = clamp(game.settings.get(MODULE_ID, "controlsSize") || 36, 28, 72);
  const controlsGap = clamp(game.settings.get(MODULE_ID, "controlsGap") || 4, 0, 30);
  controls.style.setProperty("--rp-control-size", `${controlsSize}px`);
  controls.style.setProperty("--rp-control-gap", `${controlsGap}px`);
  controls.classList.toggle("rp-placement-mode", placementMode);
  controls.classList.toggle("rp-controls-vertical", controlsLayout === "vertical");
  controls.classList.toggle("rp-controls-horizontal", controlsLayout !== "vertical");

  // GM-only controls are never constructed on player clients.
  const narratorButton = game.user.isGM
    ? '<button type="button" data-action="narrator" data-rp-tooltip="Revenir immédiatement à l’avatar Narrateur"><i class="fas fa-book-open"></i></button>'
    : "";
  const temporaryButtons = game.user.isGM
    ? '<button type="button" data-action="selected-token" data-rp-tooltip="Utiliser le token sélectionné comme avatar temporaire"><i class="fas fa-user-tag"></i></button><button type="button" data-action="release-token" data-rp-tooltip="Libérer l’avatar temporaire et revenir au Narrateur"><i class="fas fa-unlink"></i></button>'
    : "";

  // Requested order: Narrator → Profiles → Temporary → Release → Config → Micro → Placement.
  controls.innerHTML = `
    ${narratorButton}
    <button type="button" data-action="profiles" data-rp-tooltip="Choisir rapidement un de mes profils"><i class="fas fa-masks-theater"></i></button>
    ${temporaryButtons}
    <button type="button" data-action="config" data-rp-tooltip="Configurer mes portraits et mon HUD"><i class="fas fa-user-gear"></i></button>
    <button type="button" data-action="toggle" data-rp-tooltip="Activer ou couper la détection du microphone"><i class="fas fa-microphone-slash"></i></button>
    <button type="button" data-action="placement" class="${placementMode ? "active rp-placement-active" : ""}" data-rp-tooltip="${placementMode ? "Verrouiller la position du HUD" : "Activer le mode placement du HUD"}"><i class="fas ${placementMode ? "fa-lock-open" : "fa-lock"}"></i></button>
    ${placementMode ? '<button type="button" class="rp-drag-handle rp-controls-drag" data-rp-tooltip="Déplacer la barre Maskyma"><i class="fas fa-grip-vertical"></i></button>' : ''}
    <span id="rp-sync-indicator" data-status="local" aria-label="État de synchronisation"></span>`;
  for (const el of controls.querySelectorAll("[data-rp-tooltip]")) el.title = el.dataset.rpTooltip;
  controls.addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]");
    const action = button?.dataset.action;
    if (!action || button.disabled) return;
    if (action === "placement") await togglePlacementMode();
    else if (action === "toggle") await toggleMicrophone();
    else if (action === "config") showConfigPanel();
    else if (action === "profiles") toggleProfilesMenu();
    else if (action === "narrator") await activateNarrator({ notify: false });
    else if (action === "selected-token") await useSelectedToken({ notify: true, notifySuccess: false });
    else if (action === "release-token") await releaseTemporaryToken({ notify: false });
  });
  document.body.appendChild(controls);
  if (placementMode) makeDraggable(controls, controls.querySelector(".rp-controls-drag"), "controlsCoords");
  updateActiveProfileUI();
  markSync(state.sync.status);
}
function createControls(...args) { return (CURRENT_LANGUAGE === "fr" ? createControlsFR : createControlsEN)(...args); }

function createShortcutBar() {
  if (!game.settings.get(MODULE_ID, "shortcutBarVisible")) return;
  if (document.getElementById("rp-shortcuts")) return;
  const bar = document.createElement("div");
  bar.id = "rp-shortcuts";
  const placementMode = Boolean(game.settings.get(MODULE_ID, "placementMode"));
  bar.classList.toggle("rp-placement-mode", placementMode);
  document.body.appendChild(bar);
  renderShortcutBar();
}
// Localized renderer: behavior remains shared; only presentation markup is duplicated.
function renderShortcutBarEN() {
  let bar = document.getElementById("rp-shortcuts");
  if (!game.settings.get(MODULE_ID, "shortcutBarVisible")) { bar?.remove(); return; }
  // Self-heal the shortcut bar if Foundry or another UI rebuild removed it.
  // Do not call createShortcutBar() here to avoid recursive render calls.
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "rp-shortcuts";
    document.body.appendChild(bar);
  }
  const page = getShortcutPage();
  const layout = game.settings.get(MODULE_ID, "shortcutBarLayout") === "vertical" ? "vertical" : "horizontal";
  const placementMode = Boolean(game.settings.get(MODULE_ID, "placementMode"));
  const shortcutSize = clamp(game.settings.get(MODULE_ID, "shortcutBarSize") || 58, 36, 100);
  const shortcutGap = clamp(game.settings.get(MODULE_ID, "shortcutBarGap") || 3, 0, 30);
  bar.style.setProperty("--rp-shortcut-size", `${shortcutSize}px`);
  bar.style.setProperty("--rp-shortcut-gap", `${shortcutGap}px`);
  const slots = state.shortcutPages?.[page - 1] || Array(10).fill(null);
  bar.className = `rp-shortcuts-${layout}${placementMode ? " rp-placement-mode" : ""}`;
  const slotsHtml = slots.map((profileId, index) => {
    const profile = profileId ? getProfiles().find(p => p.id === profileId) : null;
    const active = Boolean(profile && !state.temporaryProfile && profile.id === getActiveProfileId());
    const img = profile?.idleImage || MYSTERY;
    const label = profile?.profileName || profile?.displayName || `Emplacement ${index + 1}`;
    return `<button type="button" class="rp-shortcut-slot ${profile ? "filled" : "empty"} ${active ? "active" : ""}" data-shortcut-slot="${index + 1}" title="${esc(profile ? `${index + 1}. ${label}` : `${index + 1}. Drop a profile here`)}" draggable="${profile ? "true" : "false"}"><span class="rp-shortcut-number">${index + 1}</span>${profile ? `<img src="${esc(img)}" alt=""><span class="rp-shortcut-name">${esc(label)}</span>` : '<i class="fas fa-plus rp-shortcut-empty-icon"></i>'}</button>`;
  }).join("");
  bar.innerHTML = `${placementMode ? '<button type="button" class="rp-drag-handle rp-shortcuts-drag" title="Move shortcut bar"><i class="fas fa-grip"></i></button>' : ''}<div class="rp-shortcut-slots">${slotsHtml}</div><div class="rp-shortcut-pages"><button type="button" data-shortcut-page="next" title="Next page (+1)"><i class="fas fa-caret-up"></i></button><span title="Shortcut page">${page}</span><button type="button" data-shortcut-page="prev" title="Previous page (-1)"><i class="fas fa-caret-down"></i></button></div>`;
  bar.onclick = async event => {
    const pageAction = event.target.closest("[data-shortcut-page]")?.dataset.shortcutPage;
    if (pageAction) {
      const next = pageAction === "prev" ? (page <= 1 ? 10 : page - 1) : (page >= 10 ? 1 : page + 1);
      return setShortcutPage(next);
    }
    const slot = Number(event.target.closest("[data-shortcut-slot]")?.dataset.shortcutSlot || 0);
    if (slot) return activateShortcutSlot(slot, page);
  };
  bar.oncontextmenu = async event => {
    const slotEl = event.target.closest("[data-shortcut-slot]");
    if (!slotEl) return;
    event.preventDefault();
    const slot = Number(slotEl.dataset.shortcutSlot);
    if (state.shortcutPages?.[page - 1]?.[slot - 1]) {
      await clearShortcutSlot(page, slot);
      ui.notifications.info(`Shortcut ${slot} removed from page ${page}.`);
    }
  };
  bar.ondragstart = event => {
    const slotEl = event.target.closest("[data-shortcut-slot].filled");
    if (!slotEl) return;
    const payload = { type: "MaskymaShortcut", profileId: state.shortcutPages?.[page - 1]?.[Number(slotEl.dataset.shortcutSlot) - 1], page, slot: Number(slotEl.dataset.shortcutSlot) };
    event.dataTransfer?.setData("text/plain", JSON.stringify(payload));
    event.dataTransfer.effectAllowed = "move";
  };
  bar.ondragover = event => { if (event.target.closest("[data-shortcut-slot]")) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } };
  bar.ondrop = async event => {
    const target = event.target.closest("[data-shortcut-slot]");
    if (!target) return;
    event.preventDefault();
    let payload = null;
    try { payload = JSON.parse(event.dataTransfer?.getData("text/plain") || "null"); } catch {}
    const slot = Number(target.dataset.shortcutSlot);
    if (payload?.type === "MaskymaProfile" && payload.profileId) return assignShortcutSlot(page, slot, payload.profileId);
    if (payload?.type === "MaskymaShortcut" && payload.profileId) return moveShortcutSlot(payload.page, payload.slot, page, slot);
  };
  if (placementMode) makeDraggable(bar, bar.querySelector(".rp-shortcuts-drag"), "shortcutCoords");
  applySavedPositions();
}
function renderShortcutBarFR() {
  let bar = document.getElementById("rp-shortcuts");
  if (!game.settings.get(MODULE_ID, "shortcutBarVisible")) { bar?.remove(); return; }
  // Self-heal the shortcut bar if Foundry or another UI rebuild removed it.
  // Do not call createShortcutBar() here to avoid recursive render calls.
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "rp-shortcuts";
    document.body.appendChild(bar);
  }
  const page = getShortcutPage();
  const layout = game.settings.get(MODULE_ID, "shortcutBarLayout") === "vertical" ? "vertical" : "horizontal";
  const placementMode = Boolean(game.settings.get(MODULE_ID, "placementMode"));
  const shortcutSize = clamp(game.settings.get(MODULE_ID, "shortcutBarSize") || 58, 36, 100);
  const shortcutGap = clamp(game.settings.get(MODULE_ID, "shortcutBarGap") || 3, 0, 30);
  bar.style.setProperty("--rp-shortcut-size", `${shortcutSize}px`);
  bar.style.setProperty("--rp-shortcut-gap", `${shortcutGap}px`);
  const slots = state.shortcutPages?.[page - 1] || Array(10).fill(null);
  bar.className = `rp-shortcuts-${layout}${placementMode ? " rp-placement-mode" : ""}`;
  const slotsHtml = slots.map((profileId, index) => {
    const profile = profileId ? getProfiles().find(p => p.id === profileId) : null;
    const active = Boolean(profile && !state.temporaryProfile && profile.id === getActiveProfileId());
    const img = profile?.idleImage || MYSTERY;
    const label = profile?.profileName || profile?.displayName || `Emplacement ${index + 1}`;
    return `<button type="button" class="rp-shortcut-slot ${profile ? "filled" : "empty"} ${active ? "active" : ""}" data-shortcut-slot="${index + 1}" title="${esc(profile ? `${index + 1}. ${label}` : `${index + 1}. Déposer un profil ici`)}" draggable="${profile ? "true" : "false"}"><span class="rp-shortcut-number">${index + 1}</span>${profile ? `<img src="${esc(img)}" alt=""><span class="rp-shortcut-name">${esc(label)}</span>` : '<i class="fas fa-plus rp-shortcut-empty-icon"></i>'}</button>`;
  }).join("");
  bar.innerHTML = `${placementMode ? '<button type="button" class="rp-drag-handle rp-shortcuts-drag" title="Déplacer la barre de raccourcis"><i class="fas fa-grip"></i></button>' : ''}<div class="rp-shortcut-slots">${slotsHtml}</div><div class="rp-shortcut-pages"><button type="button" data-shortcut-page="next" title="Page suivante (+1)"><i class="fas fa-caret-up"></i></button><span title="Page de raccourcis">${page}</span><button type="button" data-shortcut-page="prev" title="Page précédente (-1)"><i class="fas fa-caret-down"></i></button></div>`;
  bar.onclick = async event => {
    const pageAction = event.target.closest("[data-shortcut-page]")?.dataset.shortcutPage;
    if (pageAction) {
      const next = pageAction === "prev" ? (page <= 1 ? 10 : page - 1) : (page >= 10 ? 1 : page + 1);
      return setShortcutPage(next);
    }
    const slot = Number(event.target.closest("[data-shortcut-slot]")?.dataset.shortcutSlot || 0);
    if (slot) return activateShortcutSlot(slot, page);
  };
  bar.oncontextmenu = async event => {
    const slotEl = event.target.closest("[data-shortcut-slot]");
    if (!slotEl) return;
    event.preventDefault();
    const slot = Number(slotEl.dataset.shortcutSlot);
    if (state.shortcutPages?.[page - 1]?.[slot - 1]) {
      await clearShortcutSlot(page, slot);
      ui.notifications.info(`Raccourci ${slot} retiré de la page ${page}.`);
    }
  };
  bar.ondragstart = event => {
    const slotEl = event.target.closest("[data-shortcut-slot].filled");
    if (!slotEl) return;
    const payload = { type: "MaskymaShortcut", profileId: state.shortcutPages?.[page - 1]?.[Number(slotEl.dataset.shortcutSlot) - 1], page, slot: Number(slotEl.dataset.shortcutSlot) };
    event.dataTransfer?.setData("text/plain", JSON.stringify(payload));
    event.dataTransfer.effectAllowed = "move";
  };
  bar.ondragover = event => { if (event.target.closest("[data-shortcut-slot]")) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } };
  bar.ondrop = async event => {
    const target = event.target.closest("[data-shortcut-slot]");
    if (!target) return;
    event.preventDefault();
    let payload = null;
    try { payload = JSON.parse(event.dataTransfer?.getData("text/plain") || "null"); } catch {}
    const slot = Number(target.dataset.shortcutSlot);
    if (payload?.type === "MaskymaProfile" && payload.profileId) return assignShortcutSlot(page, slot, payload.profileId);
    if (payload?.type === "MaskymaShortcut" && payload.profileId) return moveShortcutSlot(payload.page, payload.slot, page, slot);
  };
  if (placementMode) makeDraggable(bar, bar.querySelector(".rp-shortcuts-drag"), "shortcutCoords");
  applySavedPositions();
}
function renderShortcutBar(...args) { return (CURRENT_LANGUAGE === "fr" ? renderShortcutBarFR : renderShortcutBarEN)(...args); }
async function togglePlacementMode() {
  const next = !Boolean(game.settings.get(MODULE_ID, "placementMode"));
  await game.settings.set(MODULE_ID, "placementMode", next);
  ui.notifications.info(next ? L("Maskyma: placement mode enabled.", "Maskyma : mode placement activé.") : L("Maskyma: positions locked.", "Maskyma : positions verrouillées."));
}

function updateActiveProfileUI() {
  const profileButton = document.querySelector('#rp-controls [data-action="profiles"]');
  const narratorButton = document.querySelector('#rp-controls [data-action="narrator"]');
  const releaseButton = document.querySelector('#rp-controls [data-action="release-token"]');
  const selectedTokenButton = document.querySelector('#rp-controls [data-action="selected-token"]');
  const active = getActiveProfile();
  if (profileButton) {
    profileButton.title = CURRENT_LANGUAGE === "fr" ? `Profil actif : ${active?.profileName || active?.displayName || "aucun"}` : `Active profile: ${active?.profileName || active?.displayName || "none"}`;
    profileButton.classList.toggle("rp-active-profile", Boolean(active));
    profileButton.classList.toggle("temporary", Boolean(state.temporaryProfile));
  }
  if (narratorButton) {
    const narrator = getProfiles().find(p => p.isNarrator) ?? getProfiles().find(p => p.id === NARRATOR_ID);
    narratorButton.classList.toggle("active", Boolean(!state.temporaryProfile && narrator && narrator.id === getActiveProfileId()));
  }
  if (releaseButton) {
    releaseButton.disabled = !state.temporaryProfile;
    releaseButton.classList.toggle("active", Boolean(state.temporaryProfile));
  }
  if (selectedTokenButton) selectedTokenButton.classList.toggle("temporary", Boolean(state.temporaryProfile));
  renderShortcutBar();
}

function toggleProfilesMenu() {
  if (document.getElementById("rp-profiles-menu")) closeProfilesMenu();
  else showProfilesMenu();
}
function closeProfilesMenu() { document.getElementById("rp-profiles-menu")?.remove(); }
function profileSort(a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.profileName || a.displayName).localeCompare(String(b.profileName || b.displayName)); }
function profileCardHTML(p, activeId) {
  const categories = Array.isArray(p.categories) ? p.categories : [];
  return `<article class="rp-library-card ${activeId === p.id && !state.temporaryProfile ? "active" : ""}" draggable="true" data-profile-card="${esc(p.id)}" data-search="${esc(`${p.profileName || ""} ${p.displayName || ""} ${categories.join(" ")}`.toLowerCase())}">
    <button class="rp-library-activate" data-profile-id="${esc(p.id)}" title=L("Activate ${esc(p.profileName || p.displayName)}", "Activer ${esc(p.profileName || p.displayName)}")><img src="${esc(p.idleImage || MYSTERY)}" alt=""><span>${esc(p.profileName || p.displayName)}</span></button>
    <div class="rp-library-meta"><i class="rp-halo-swatch" style="--rp-profile-halo:${esc(validHex(p.haloColor) ? p.haloColor : defaultHaloColor())}"></i>${p.libraryFavorite ? L("<i class=\"fas fa-star\" title=\"Favorite\"></i>", "<i class=\"fas fa-star\" title=\"Favori\"></i>") : ""}${game.user.isGM && p.isNarrator ? L("<i class=\"fas fa-book-open\" title=\"Narrator\"></i>", "<i class=\"fas fa-book-open\" title=\"Narrateur\"></i>") : ""}</div>
  </article>`;
}
// Localized renderer: behavior remains shared; only presentation markup is duplicated.
function showProfilesMenuEN() {
  closeProfilesMenu();
  const profiles = [...getProfiles()].sort(profileSort);
  const active = getActiveProfile();
  const categories = getCategories();
  const menu = document.createElement("div");
  menu.id = "rp-profiles-menu";
  menu.classList.add("rp-library");
  menu.innerHTML = `<button class="rp-window-close" data-action="close" title="Close"><i class="fas fa-xmark"></i></button><button type="button" class="rp-resize-handle" title="Resize window" aria-label="Resize window"><i class="fas fa-up-right-and-down-left-from-center"></i></button>${maskymaBrandHTML()}<div class="rp-menu-header"><strong>Profile Library</strong></div>
    <div class="rp-library-toolbar"><input type="search" data-library-search placeholder="Search profiles…"><select data-library-category><option value="">All categories</option>${categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select></div>
    <div class="rp-library-subtitle"><button type="button" class="rp-library-collapse" data-collapse-target="favorites" aria-expanded="true" title="Collapse favorites"><i class="fas fa-chevron-down"></i></button><i class="fas fa-star"></i> Favoris</div><div class="rp-library-favorites" data-library-section="favorites">${profiles.filter(p => p.libraryFavorite).map(p => profileCardHTML(p, active?.id)).join("") || '<span class="rp-library-empty">Aucun favori.</span>'}</div>
    <div class="rp-library-subtitle rp-library-current-title"><button type="button" class="rp-library-collapse" data-collapse-target="profiles" aria-expanded="true" title="Collapse profiles"><i class="fas fa-chevron-down"></i></button><span data-library-current-title>All profiles</span> <small>— drag and drop to reorder</small></div><div class="rp-library-grid" data-library-section="profiles">${profiles.map(p => profileCardHTML(p, active?.id)).join("")}</div>
    <div class="rp-library-footer"><button data-action="new"><i class="fas fa-plus"></i> New</button>${game.user.isGM && state.temporaryProfile ? '<button data-action="save-temp"><i class="fas fa-floppy-disk"></i> Save temporary avatar</button>' : ""}<button data-action="export"><i class="fas fa-file-export"></i> Export</button><button data-action="import"><i class="fas fa-file-import"></i> Import</button><input data-import-file type="file" accept="application/json,.json" hidden></div>`;
  const applyFilter = () => {
    const q = (menu.querySelector("[data-library-search]")?.value || "").trim().toLowerCase();
    const category = menu.querySelector("[data-library-category]")?.value || "";
    const title = menu.querySelector("[data-library-current-title]");
    if (title) title.textContent = category || "All profiles";
    for (const card of menu.querySelectorAll(".rp-library-grid [data-profile-card]")) {
      const p = getProfiles().find(x => x.id === card.dataset.profileCard);
      const okQ = !q || (card.dataset.search || "").includes(q);
      const okCat = !category || (Array.isArray(p?.categories) && p.categories.includes(category));
      card.hidden = !(okQ && okCat);
    }
  };
  menu.querySelector("[data-library-search]").addEventListener("input", applyFilter);
  menu.querySelector("[data-library-category]").addEventListener("change", applyFilter);
  menu.addEventListener("click", async event => {
    const profile = event.target.closest("[data-profile-id]")?.dataset.profileId;
    const actionEl = event.target.closest("[data-action]");
    const action = actionEl?.dataset.action;
    const id = actionEl?.dataset.id;
    const collapse = event.target.closest("[data-collapse-target]");
    if (collapse) {
      const target = collapse.dataset.collapseTarget;
      const section = menu.querySelector(`[data-library-section="${target}"]`);
      const collapsed = !section?.classList.contains("rp-collapsed");
      section?.classList.toggle("rp-collapsed", collapsed);
      collapse.setAttribute("aria-expanded", String(!collapsed));
      collapse.querySelector("i")?.classList.toggle("fa-chevron-down", !collapsed);
      collapse.querySelector("i")?.classList.toggle("fa-chevron-right", collapsed);
      collapse.title = collapsed ? "Expand this section" : "Collapse this section";
      return;
    }
    if (profile) return activateProfile(profile);
    if (action === "close") return closeProfilesMenu();
    if (action === "new") { closeProfilesMenu(); return showConfigPanel(); }
    if (action === "save-temp") return saveTemporaryAsProfile();
    if (action === "export") return exportProfileLibrary();
    if (action === "import") return menu.querySelector("[data-import-file]").click();
  });
  menu.querySelector("[data-import-file]").addEventListener("change", async e => { const file=e.target.files?.[0]; if (file) await importProfileLibrary(file); });
  let draggedId = null;
  menu.addEventListener("dragstart", e => { const card=e.target.closest("[data-profile-card]"); if (!card) return; const profileId=card.dataset.profileCard; e.dataTransfer?.setData("text/plain", JSON.stringify({ type: "MaskymaProfile", profileId })); e.dataTransfer.effectAllowed="copyMove"; if (card.closest(".rp-library-grid")) draggedId=profileId; card.classList.add("dragging"); });
  menu.addEventListener("dragend", e => { e.target.closest("[data-profile-card]")?.classList.remove("dragging"); draggedId=null; });
  menu.addEventListener("dragover", e => { if (draggedId && e.target.closest('.rp-library-grid')) e.preventDefault(); });
  menu.addEventListener("drop", async e => { const target=e.target.closest('.rp-library-grid [data-profile-card]'); if (!draggedId || !target || target.dataset.profileCard===draggedId) return; e.preventDefault(); const ordered=[...getProfiles()].sort(profileSort); const from=ordered.findIndex(p=>p.id===draggedId), to=ordered.findIndex(p=>p.id===target.dataset.profileCard); const [moved]=ordered.splice(from,1); ordered.splice(to,0,moved); ordered.forEach((p,i)=>p.order=i); await saveProfiles(ordered); showProfilesMenu(); });
  document.body.appendChild(menu);
  applySavedWindowSize(menu, "profilesWindowSize", { minWidth: 430, minHeight: 360 });
  makeResizableWindow(menu, menu.querySelector(".rp-resize-handle"), "profilesWindowSize", { minWidth: 430, minHeight: 360 });
}
function showProfilesMenuFR() {
  closeProfilesMenu();
  const profiles = [...getProfiles()].sort(profileSort);
  const active = getActiveProfile();
  const categories = getCategories();
  const menu = document.createElement("div");
  menu.id = "rp-profiles-menu";
  menu.classList.add("rp-library");
  menu.innerHTML = `<button class="rp-window-close" data-action="close" title="Fermer"><i class="fas fa-xmark"></i></button><button type="button" class="rp-resize-handle" title="Redimensionner la fenêtre" aria-label="Redimensionner la fenêtre"><i class="fas fa-up-right-and-down-left-from-center"></i></button>${maskymaBrandHTML()}<div class="rp-menu-header"><strong>Bibliothèque de profils</strong></div>
    <div class="rp-library-toolbar"><input type="search" data-library-search placeholder="Rechercher un profil…"><select data-library-category><option value="">Toutes les catégories</option>${categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select></div>
    <div class="rp-library-subtitle"><button type="button" class="rp-library-collapse" data-collapse-target="favorites" aria-expanded="true" title="Replier les favoris"><i class="fas fa-chevron-down"></i></button><i class="fas fa-star"></i> Favoris</div><div class="rp-library-favorites" data-library-section="favorites">${profiles.filter(p => p.libraryFavorite).map(p => profileCardHTML(p, active?.id)).join("") || '<span class="rp-library-empty">Aucun favori.</span>'}</div>
    <div class="rp-library-subtitle rp-library-current-title"><button type="button" class="rp-library-collapse" data-collapse-target="profiles" aria-expanded="true" title="Replier les profils"><i class="fas fa-chevron-down"></i></button><span data-library-current-title>Tous les profils</span> <small>— glisser-déposer pour réordonner</small></div><div class="rp-library-grid" data-library-section="profiles">${profiles.map(p => profileCardHTML(p, active?.id)).join("")}</div>
    <div class="rp-library-footer"><button data-action="new"><i class="fas fa-plus"></i> Nouveau</button>${game.user.isGM && state.temporaryProfile ? '<button data-action="save-temp"><i class="fas fa-floppy-disk"></i> Enregistrer l’avatar temporaire</button>' : ""}<button data-action="export"><i class="fas fa-file-export"></i> Exporter</button><button data-action="import"><i class="fas fa-file-import"></i> Importer</button><input data-import-file type="file" accept="application/json,.json" hidden></div>`;
  const applyFilter = () => {
    const q = (menu.querySelector("[data-library-search]")?.value || "").trim().toLowerCase();
    const category = menu.querySelector("[data-library-category]")?.value || "";
    const title = menu.querySelector("[data-library-current-title]");
    if (title) title.textContent = category || "Tous les profils";
    for (const card of menu.querySelectorAll(".rp-library-grid [data-profile-card]")) {
      const p = getProfiles().find(x => x.id === card.dataset.profileCard);
      const okQ = !q || (card.dataset.search || "").includes(q);
      const okCat = !category || (Array.isArray(p?.categories) && p.categories.includes(category));
      card.hidden = !(okQ && okCat);
    }
  };
  menu.querySelector("[data-library-search]").addEventListener("input", applyFilter);
  menu.querySelector("[data-library-category]").addEventListener("change", applyFilter);
  menu.addEventListener("click", async event => {
    const profile = event.target.closest("[data-profile-id]")?.dataset.profileId;
    const actionEl = event.target.closest("[data-action]");
    const action = actionEl?.dataset.action;
    const id = actionEl?.dataset.id;
    const collapse = event.target.closest("[data-collapse-target]");
    if (collapse) {
      const target = collapse.dataset.collapseTarget;
      const section = menu.querySelector(`[data-library-section="${target}"]`);
      const collapsed = !section?.classList.contains("rp-collapsed");
      section?.classList.toggle("rp-collapsed", collapsed);
      collapse.setAttribute("aria-expanded", String(!collapsed));
      collapse.querySelector("i")?.classList.toggle("fa-chevron-down", !collapsed);
      collapse.querySelector("i")?.classList.toggle("fa-chevron-right", collapsed);
      collapse.title = collapsed ? "Déplier cette section" : "Replier cette section";
      return;
    }
    if (profile) return activateProfile(profile);
    if (action === "close") return closeProfilesMenu();
    if (action === "new") { closeProfilesMenu(); return showConfigPanel(); }
    if (action === "save-temp") return saveTemporaryAsProfile();
    if (action === "export") return exportProfileLibrary();
    if (action === "import") return menu.querySelector("[data-import-file]").click();
  });
  menu.querySelector("[data-import-file]").addEventListener("change", async e => { const file=e.target.files?.[0]; if (file) await importProfileLibrary(file); });
  let draggedId = null;
  menu.addEventListener("dragstart", e => { const card=e.target.closest("[data-profile-card]"); if (!card) return; const profileId=card.dataset.profileCard; e.dataTransfer?.setData("text/plain", JSON.stringify({ type: "MaskymaProfile", profileId })); e.dataTransfer.effectAllowed="copyMove"; if (card.closest(".rp-library-grid")) draggedId=profileId; card.classList.add("dragging"); });
  menu.addEventListener("dragend", e => { e.target.closest("[data-profile-card]")?.classList.remove("dragging"); draggedId=null; });
  menu.addEventListener("dragover", e => { if (draggedId && e.target.closest('.rp-library-grid')) e.preventDefault(); });
  menu.addEventListener("drop", async e => { const target=e.target.closest('.rp-library-grid [data-profile-card]'); if (!draggedId || !target || target.dataset.profileCard===draggedId) return; e.preventDefault(); const ordered=[...getProfiles()].sort(profileSort); const from=ordered.findIndex(p=>p.id===draggedId), to=ordered.findIndex(p=>p.id===target.dataset.profileCard); const [moved]=ordered.splice(from,1); ordered.splice(to,0,moved); ordered.forEach((p,i)=>p.order=i); await saveProfiles(ordered); showProfilesMenu(); });
  document.body.appendChild(menu);
  applySavedWindowSize(menu, "profilesWindowSize", { minWidth: 430, minHeight: 360 });
  makeResizableWindow(menu, menu.querySelector(".rp-resize-handle"), "profilesWindowSize", { minWidth: 430, minHeight: 360 });
}
function showProfilesMenu(...args) { return (CURRENT_LANGUAGE === "fr" ? showProfilesMenuFR : showProfilesMenuEN)(...args); }
async function duplicateProfile(id) {
  const source = getProfiles().find(p => p.id === id);
  if (!source) return null;
  const copy = { ...structuredClone(source), id: uid(), profileName: `${source.profileName || source.displayName} — copie`, isNarrator: false, favoriteSlot: 0, order: getProfiles().length };
  await saveProfiles([...getProfiles(), copy]);
  if (CURRENT_LANGUAGE === "fr") { ui.notifications.info(`Profil dupliqué : ${copy.profileName}`); } else { ui.notifications.info(`Profile duplicated: ${copy.profileName}`); }
  return copy;
}
async function saveTemporaryAsProfile() {
  if (!game.user.isGM || !state.temporaryProfile) return false;
  const t=state.temporaryProfile; const profile={...structuredClone(t), id:uid(), profileName:String(t.displayName || L("NPC", "PNJ")), temporary:false, speakingImage:t.idleImage, categories:[], libraryFavorite:false, favoriteSlot:0, isNarrator:false, order:getProfiles().length};
  if (CURRENT_LANGUAGE === "fr") { await saveProfiles([...getProfiles(), profile]); ui.notifications.info(`Avatar temporaire enregistré : ${profile.profileName}`); showProfilesMenu(); return true; } else { await saveProfiles([...getProfiles(), profile]); ui.notifications.info(`Temporary avatar saved: ${profile.profileName}`); showProfilesMenu(); return true; }
}
// Localized renderer: behavior remains shared; only presentation markup is duplicated.
function exportProfileLibraryEN() {
  const payload={schema:1,module:MODULE_ID,version:getModuleVersion(),exportedAt:new Date().toISOString(),profiles:getProfiles(),categories:getCategories()};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`maskyma-${game.user.name.replace(/[^a-z0-9_-]+/gi,"-")}.json`; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); ui.notifications.info("Maskyma library exported.");
}
function exportProfileLibraryFR() {
  const payload={schema:1,module:MODULE_ID,version:getModuleVersion(),exportedAt:new Date().toISOString(),profiles:getProfiles(),categories:getCategories()};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}); const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`maskyma-${game.user.name.replace(/[^a-z0-9_-]+/gi,"-")}.json`; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); ui.notifications.info("Bibliothèque Maskyma exportée.");
}
function exportProfileLibrary(...args) { return (CURRENT_LANGUAGE === "fr" ? exportProfileLibraryFR : exportProfileLibraryEN)(...args); }
function sanitizeImportedAnimations(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const clean = {};
  for (const key of PROFILE_ANIMATION_KEYS) {
    clean[`${key}Enabled`] = Boolean(source[`${key}Enabled`]);
    clean[`${key}Intensity`] = clamp(source[`${key}Intensity`] ?? 50, 0, 100);
    clean[`${key}Speed`] = clamp(source[`${key}Speed`] ?? 100, 25, 300);
  }
  clean.glowEnabled = Boolean(source.glowEnabled);
  clean.transitionEnabled = source.transitionEnabled !== false;
  return clean;
}
function sanitizeImportedProfile(value, order, usedIds) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  let id = sanitizeSocketText(value.id, 128).trim();
  if (!id || usedIds.has(id)) id = uid();
  usedIds.add(id);
  const profileName = sanitizeSocketText(value.profileName || value.displayName, 120).trim();
  if (!profileName) return null;
  const displayName = sanitizeSocketText(value.displayName || profileName, 120).trim() || profileName;
  const idleImage = sanitizePortraitSource(value.idleImage);
  const speakingImage = sanitizePortraitSource(value.speakingImage) || idleImage;
  const categories = dedupeCategories((Array.isArray(value.categories) ? value.categories : []).slice(0, 20).map(v => canonicalCategory(sanitizeSocketText(v, 80))).filter(Boolean));
  return {
    id, profileName, displayName, idleImage, speakingImage,
    haloColor: validHex(value.haloColor) ? String(value.haloColor).toLowerCase() : defaultHaloColor(),
    haloIntensity: normalizeHaloIntensity(value.haloIntensity), haloSize: normalizeHaloSize(value.haloSize),
    categories, libraryFavorite: Boolean(value.libraryFavorite), order,
    favoriteSlot: clamp(value.favoriteSlot || 0, 0, 100), isNarrator: false,
    animations: sanitizeImportedAnimations(value.animations)
  };
}
// Localized renderer: behavior remains shared; only presentation markup is duplicated.
async function importProfileLibraryEN(file) {
  try {
    if (!file || Number(file.size || 0) > 2 * 1024 * 1024) throw new Error("Maskyma file is too large");
    const data = JSON.parse(await file.text());
    if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.profiles)) throw new Error("Invalid Maskyma format");
    if (data.schema != null && Number(data.schema) !== 1) throw new Error("Invalid Maskyma format");
    if (data.module != null && data.module !== MODULE_ID) throw new Error("Invalid Maskyma format");
    if (data.profiles.length > 500) throw new Error("Maskyma file is too large");
    const existing = [...getProfiles()];
    const usedIds = new Set(existing.map(p => p.id));
    const imported = data.profiles.map((p, i) => sanitizeImportedProfile(p, existing.length + i, usedIds)).filter(Boolean);
    const importedCategories = (Array.isArray(data.categories) ? data.categories : []).slice(0, 200).map(v => canonicalCategory(sanitizeSocketText(v, 80))).filter(Boolean);
    await saveProfiles([...existing, ...imported]);
    await saveCategories(dedupeCategories([...getCategories(), ...importedCategories]));
    ui.notifications.info(`${imported.length} profile(s) imported.`);
    showProfilesMenu();
    return true;
  } catch(err) {
    console.error(`${MODULE_ID} | import`, err);
    ui.notifications.error("Unable to import this Maskyma file.");
    return false;
  }
}
async function importProfileLibraryFR(file) {
  try {
    if (!file || Number(file.size || 0) > 2 * 1024 * 1024) throw new Error("Fichier Maskyma trop volumineux");
    const data = JSON.parse(await file.text());
    if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.profiles)) throw new Error("Format Maskyma invalide");
    if (data.schema != null && Number(data.schema) !== 1) throw new Error("Format Maskyma invalide");
    if (data.module != null && data.module !== MODULE_ID) throw new Error("Format Maskyma invalide");
    if (data.profiles.length > 500) throw new Error("Fichier Maskyma trop volumineux");
    const existing = [...getProfiles()];
    const usedIds = new Set(existing.map(p => p.id));
    const imported = data.profiles.map((p, i) => sanitizeImportedProfile(p, existing.length + i, usedIds)).filter(Boolean);
    const importedCategories = (Array.isArray(data.categories) ? data.categories : []).slice(0, 200).map(v => canonicalCategory(sanitizeSocketText(v, 80))).filter(Boolean);
    await saveProfiles([...existing, ...imported]);
    await saveCategories(dedupeCategories([...getCategories(), ...importedCategories]));
    ui.notifications.info(`${imported.length} profil(s) importé(s).`);
    showProfilesMenu();
    return true;
  } catch(err) {
    console.error(`${MODULE_ID} | import`, err);
    ui.notifications.error("Impossible d’importer ce fichier Maskyma.");
    return false;
  }
}
async function importProfileLibrary(...args) { return await (CURRENT_LANGUAGE === "fr" ? importProfileLibraryFR : importProfileLibraryEN)(...args); }

async function toggleMicrophone({ silent = false } = {}) {
  return state.stream ? disableMicrophone({ silent }) : enableMicrophone({ silent });
}
async function enableMicrophone({ silent = false } = {}) {
  await game.settings.set(MODULE_ID, "microphoneEnabled", true);
  return startMicrophone({ silent });
}
async function disableMicrophone({ silent = false } = {}) {
  await game.settings.set(MODULE_ID, "microphoneEnabled", false);
  stopMicrophone(!silent);
  return true;
}
async function startMicrophone({ silent = false } = {}) {
  if (state.stream) return true;
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      video: false
    });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    state.context = new AudioCtx();
    await state.context.resume();
    const source = state.context.createMediaStreamSource(state.stream);
    state.gain = state.context.createGain();
    state.gain.gain.value = 1;
    state.analyser = state.context.createAnalyser();
    state.analyser.fftSize = 2048;
    state.analyser.smoothingTimeConstant = 0.12;
    source.connect(state.gain);
    state.gain.connect(state.analyser);
    state.noiseFloor = 0.0015;
    state.aboveSince = 0;
    state.belowSince = 0;
    updateControlButton(true);
    detectVoice();
    if (!silent) ui.notifications.info(L("Maskyma: microphone detection enabled.", "Maskyma : détection micro activée."));
    emitPublicHook("microphoneChanged", { userId: game.user.id, enabled: true });
    return true;
  } catch (error) {
    console.error(`${MODULE_ID} | microphone`, error);
    stopMicrophone(false);
    if (!silent) ui.notifications.error(L("Unable to access the microphone.", "Impossible d’accéder au microphone."));
    return false;
  }
}
function stopMicrophone(show = true) {
  if (state.raf) cancelAnimationFrame(state.raf);
  state.raf = null;
  state.stream?.getTracks().forEach(track => track.stop());
  if (state.context && state.context.state !== "closed") state.context.close().catch(() => {});
  state.stream = null;
  state.context = null;
  state.analyser = null;
  state.gain = null;
  setSpeaking(false);
  updateControlButton(false);
  emitPublicHook("microphoneChanged", { userId: game.user.id, enabled: false });
  if (show) ui.notifications.info(L("Maskyma: microphone detection disabled.", "Maskyma : détection micro coupée."));
}
function sensitivityParams(percent = game.settings.get(MODULE_ID, "sensitivity")) {
  const sensitivity = clamp(Number(percent ?? 75) / 100, 0.01, 1);
  // Logarithmic base threshold: moving the slider has a perceptible effect over the whole range.
  // 1% ≈ 0.070 RMS, 50% ≈ 0.012 RMS, 100% ≈ 0.0022 RMS before ambient compensation.
  const maxBase = 0.070;
  const minBase = 0.0022;
  const base = maxBase * Math.pow(minBase / maxBase, sensitivity);
  // Ambient compensation also follows sensitivity instead of overriding it.
  const noiseMultiplier = 3.4 - sensitivity * 2.15; // 3.38 → 1.25
  const noiseMargin = 0.0045 * Math.pow(0.18, sensitivity); // ~0.0044 → 0.0008
  return { sensitivity, base, noiseMultiplier, noiseMargin };
}
function effectiveSensitivity() {
  return Number.isFinite(state.sensitivityPreview)
    ? state.sensitivityPreview
    : Number(game.settings.get(MODULE_ID, "sensitivity") ?? 75);
}
function voiceThreshold(percent = effectiveSensitivity(), noiseFloor = state.noiseFloor) {
  const p = sensitivityParams(percent);
  return Math.max(p.base, noiseFloor * p.noiseMultiplier + p.noiseMargin);
}
function detectVoice() {
  if (!state.analyser) return;
  const samples = new Float32Array(state.analyser.fftSize);
  state.analyser.getFloatTimeDomainData(samples);
  let sum = 0, peak = 0;
  for (const sample of samples) {
    const abs = Math.abs(sample);
    sum += sample * sample;
    if (abs > peak) peak = abs;
  }
  const rms = Math.sqrt(sum / samples.length);
  const level = Math.max(rms, peak * 0.32);
  state.lastLevel = level;
  const sensitivity = effectiveSensitivity();
  const params = sensitivityParams(sensitivity);
  const provisional = voiceThreshold(sensitivity, state.noiseFloor);
  // Learn ambient sound only while clearly below the current speech threshold.
  if (!state.speaking && level < provisional * 0.72) {
    const learningRate = 0.008 + (1 - params.sensitivity) * 0.012;
    state.noiseFloor = state.noiseFloor * (1 - learningRate) + level * learningRate;
  }
  const threshold = voiceThreshold(sensitivity, state.noiseFloor);
  state.lastThreshold = threshold;
  const release = threshold * 0.68;
  const now = performance.now();
  if (level >= threshold) {
    state.belowSince = 0;
    if (!state.aboveSince) state.aboveSince = now;
    if (!state.speaking && now - state.aboveSince > 35) setSpeaking(true);
  } else if (level < release) {
    state.aboveSince = 0;
    if (!state.belowSince) state.belowSince = now;
    if (state.speaking && now - state.belowSince > 420) setSpeaking(false);
  }
  updateMeter(level, threshold);
  state.raf = requestAnimationFrame(detectVoice);
}
function setSpeaking(value) {
  value = Boolean(value);
  if (state.speaking === value) return;
  state.speaking = value;
  const local = state.users.get(game.user.id) ?? localConfig();
  state.users.set(game.user.id, { ...local, isSpeaking: value || state.previewSpeaking });
  updatePortrait(game.user.id);
  emitPublicHook("speakingChanged", { userId: game.user.id, speaking: value, local: true });
  markSync("syncing");
  game.socket.emit(SOCKET, { type: "speaking", userId: game.user.id, value });
}
function updateControlButton(enabled) {
  const button = document.querySelector('#rp-controls [data-action="toggle"]');
  const icon = button?.querySelector("i");
  if (!button || !icon) return;
  icon.className = enabled ? "fas fa-microphone" : "fas fa-microphone-slash";
  button.classList.toggle("active", enabled);
  button.title = enabled ? L("Microphone active — click to disable detection", "Micro actif — cliquer pour couper la détection") : L("Microphone inactive — click to enable detection", "Micro inactif — cliquer pour activer la détection");
}
function meterPercent(value) {
  // dBFS-like logarithmic display from -60 dB to 0 dB. This avoids instant visual saturation.
  const safe = Math.max(0.000001, Number(value) || 0);
  const db = 20 * Math.log10(safe);
  return clamp((db + 60) / 60 * 100, 0, 100);
}
function updateMeter(level, threshold) {
  const fill = document.querySelector("#rp-meter-fill");
  const marker = document.querySelector("#rp-meter-threshold");
  const value = document.querySelector("#rp-meter-value");
  const thresholdValue = document.querySelector("#rp-meter-threshold-value");
  if (!fill || !marker) return;
  fill.style.width = `${meterPercent(level)}%`;
  marker.style.left = `${meterPercent(threshold)}%`;
  if (value) value.textContent = Number(level || 0).toFixed(4);
  if (thresholdValue) thresholdValue.textContent = Number(threshold || 0).toFixed(4);
}

async function testSpeakingState() {
  if (state.previewTimer) clearTimeout(state.previewTimer);
  state.previewSpeaking = true;
  const local = state.users.get(game.user.id) ?? localConfig();
  state.users.set(game.user.id, { ...local, isSpeaking: true });
  updatePortrait(game.user.id);
  state.previewTimer = window.setTimeout(() => {
    state.previewSpeaking = false;
    const current = state.users.get(game.user.id);
    if (current) state.users.set(game.user.id, { ...current, isSpeaking: state.speaking });
    updatePortrait(game.user.id);
  }, 2200);
}

function readWindowSize(settingKey) {
  try {
    const parsed = JSON.parse(game.settings.get(MODULE_ID, settingKey) || "");
    if (Number.isFinite(parsed?.width) && Number.isFinite(parsed?.height)) return parsed;
  } catch {}
  return null;
}
function applySavedWindowSize(element, settingKey, { minWidth = 360, minHeight = 300 } = {}) {
  if (!element) return;
  const saved = readWindowSize(settingKey);
  if (!saved) return;
  const maxWidth = Math.max(minWidth, window.innerWidth - 24);
  const maxHeight = Math.max(minHeight, window.innerHeight - 24);
  element.style.width = `${Math.round(clamp(saved.width, minWidth, maxWidth))}px`;
  element.style.height = `${Math.round(clamp(saved.height, minHeight, maxHeight))}px`;
  element.style.maxHeight = `${maxHeight}px`;
}
function makeResizableWindow(element, handle, settingKey, { minWidth = 360, minHeight = 300 } = {}) {
  if (!element || !handle) return;
  let resize = null;
  const onPointerDown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = element.getBoundingClientRect();
    // Remove centering transforms while resizing so the top-left corner stays anchored.
    setFixedCoords(element, rect.left, rect.top);
    resize = { startX: event.clientX, startY: event.clientY, width: rect.width, height: rect.height };
    element.classList.add("rp-resizing");
    handle.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = event => {
    if (!resize) return;
    const rect = element.getBoundingClientRect();
    const maxWidth = Math.max(minWidth, window.innerWidth - rect.left - 8);
    const maxHeight = Math.max(minHeight, window.innerHeight - rect.top - 8);
    const width = clamp(resize.width + event.clientX - resize.startX, minWidth, maxWidth);
    const height = clamp(resize.height + event.clientY - resize.startY, minHeight, maxHeight);
    element.style.width = `${Math.round(width)}px`;
    element.style.height = `${Math.round(height)}px`;
    element.style.maxHeight = `${Math.round(maxHeight)}px`;
  };
  const onPointerUp = async event => {
    if (!resize) return;
    resize = null;
    element.classList.remove("rp-resizing");
    handle.releasePointerCapture?.(event.pointerId);
    const rect = element.getBoundingClientRect();
    await game.settings.set(MODULE_ID, settingKey, JSON.stringify({ width: Math.round(rect.width), height: Math.round(rect.height) }));
  };
  handle.addEventListener("pointerdown", onPointerDown);
  handle.addEventListener("pointermove", onPointerMove);
  handle.addEventListener("pointerup", onPointerUp);
  handle.addEventListener("pointercancel", onPointerUp);
  state.dragCleanup.push(() => {
    handle.removeEventListener("pointerdown", onPointerDown);
    handle.removeEventListener("pointermove", onPointerMove);
    handle.removeEventListener("pointerup", onPointerUp);
    handle.removeEventListener("pointercancel", onPointerUp);
  });
}

function makeDraggable(element, handle, settingKey) {
  if (!element || !handle) return;
  let drag = null;
  const onPointerDown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    const rect = element.getBoundingClientRect();
    drag = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    element.classList.add("rp-dragging");
    handle.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = event => {
    if (!drag) return;
    const maxX = Math.max(0, window.innerWidth - element.offsetWidth);
    const maxY = Math.max(0, window.innerHeight - element.offsetHeight);
    const left = clamp(event.clientX - drag.dx, 0, maxX);
    const top = clamp(event.clientY - drag.dy, 0, maxY);
    setFixedCoords(element, left, top);
  };
  const onPointerUp = async event => {
    if (!drag) return;
    drag = null;
    element.classList.remove("rp-dragging");
    handle.releasePointerCapture?.(event.pointerId);
    const rect = element.getBoundingClientRect();
    await game.settings.set(MODULE_ID, settingKey, JSON.stringify({ left: Math.round(rect.left), top: Math.round(rect.top) }));
  };
  handle.addEventListener("pointerdown", onPointerDown);
  handle.addEventListener("pointermove", onPointerMove);
  handle.addEventListener("pointerup", onPointerUp);
  handle.addEventListener("pointercancel", onPointerUp);
  state.dragCleanup.push(() => {
    handle.removeEventListener("pointerdown", onPointerDown);
    handle.removeEventListener("pointermove", onPointerMove);
    handle.removeEventListener("pointerup", onPointerUp);
    handle.removeEventListener("pointercancel", onPointerUp);
  });
}
function cleanupDragging() {
  for (const fn of state.dragCleanup.splice(0)) try { fn(); } catch {}
}
function setFixedCoords(element, left, top) {
  element.style.left = `${Math.round(left)}px`;
  element.style.top = `${Math.round(top)}px`;
  element.style.right = "auto";
  element.style.bottom = "auto";
  element.style.transform = "none";
}
function readCoords(key) {
  const raw = game.settings.get(MODULE_ID, key);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (Number.isFinite(value?.left) && Number.isFinite(value?.top)) return value;
  } catch {}
  return null;
}
function applySavedPositions() {
  const hud = document.getElementById("rp-hud");
  const controls = document.getElementById("rp-controls");
  const shortcuts = document.getElementById("rp-shortcuts");
  if (hud) {
    const coords = readCoords("portraitsCoords");
    if (coords) setFixedCoords(hud, clamp(coords.left, 0, Math.max(0, innerWidth - hud.offsetWidth)), clamp(coords.top, 0, Math.max(0, innerHeight - hud.offsetHeight)));
    else applyLegacyHudPosition(hud);
  }
  if (controls) {
    const coords = readCoords("controlsCoords");
    if (coords) setFixedCoords(controls, clamp(coords.left, 0, Math.max(0, innerWidth - controls.offsetWidth)), clamp(coords.top, 0, Math.max(0, innerHeight - controls.offsetHeight)));
    else {
      controls.style.left = "auto"; controls.style.top = "auto"; controls.style.right = "324px"; controls.style.bottom = "8px"; controls.style.transform = "none";
    }
  }
  if (shortcuts) {
    const coords = readCoords("shortcutCoords");
    if (coords) setFixedCoords(shortcuts, clamp(coords.left, 0, Math.max(0, innerWidth - shortcuts.offsetWidth)), clamp(coords.top, 0, Math.max(0, innerHeight - shortcuts.offsetHeight)));
    else {
      shortcuts.style.left = "50%"; shortcuts.style.top = "auto"; shortcuts.style.right = "auto"; shortcuts.style.bottom = "62px"; shortcuts.style.transform = "translateX(-50%)";
    }
  }
  const gmFloating = document.getElementById("rp-gm-detached");
  if (gmFloating && gmDetached()) {
    const coords = readCoords("gmPortraitCoords");
    if (coords) setFixedCoords(gmFloating, clamp(coords.left, 0, Math.max(0, innerWidth - gmFloating.offsetWidth)), clamp(coords.top, 0, Math.max(0, innerHeight - gmFloating.offsetHeight)));
  }
}
function applyLegacyHudPosition(hud) {
  const position = game.settings.get(MODULE_ID, "hudPosition") || "bottom-center";
  hud.style.left = "auto"; hud.style.top = "auto"; hud.style.right = "auto"; hud.style.bottom = "auto"; hud.style.transform = "none";
  if (position === "bottom-left") { hud.style.left = "110px"; hud.style.bottom = "16px"; }
  else if (position === "left-center") { hud.style.left = "110px"; hud.style.top = "50%"; hud.style.transform = "translateY(-50%)"; }
  else if (position === "right-center") { hud.style.right = "320px"; hud.style.top = "50%"; hud.style.transform = "translateY(-50%)"; }
  else { hud.style.left = "50%"; hud.style.bottom = "16px"; hud.style.transform = "translateX(-50%)"; }
}
async function resetHudPositions() {
  await game.settings.set(MODULE_ID, "portraitsCoords", "");
  await game.settings.set(MODULE_ID, "controlsCoords", "");
  await game.settings.set(MODULE_ID, "shortcutCoords", "");
  await game.settings.set(MODULE_ID, "gmPortraitCoords", "");
  applySavedPositions();
  ui.notifications.info(L("Maskyma: HUD positions reset.", "Maskyma : positions du HUD réinitialisées."));
}

function getUsedHaloColors() {
  const groups = new Map();
  for (const profile of getProfiles()) {
    const color = validHex(profile?.haloColor) ? String(profile.haloColor).toLowerCase() : defaultHaloColor();
    if (!groups.has(color)) groups.set(color, []);
    const label = profile?.profileName || profile?.displayName || "Profil";
    if (!groups.get(color).includes(label)) groups.get(color).push(label);
  }
  return [...groups.entries()].map(([color, profileNames]) => ({ color, profileNames }));
}

function renderHaloColorFavorites() {
  const colors = getUsedHaloColors();
  if (!colors.length) return L("<div class=\"rp-color-favorites-empty\">No previously used colors.</div>", "<div class=\"rp-color-favorites-empty\">Aucune couleur déjà utilisée.</div>");
  return CURRENT_LANGUAGE === "fr" ? `<div class="rp-color-favorites" role="group" aria-label="Couleurs déjà utilisées">${colors.map(({ color, profileNames }) => `<button type="button" class="rp-color-favorite" data-halo-favorite="${esc(color)}" style="--rp-favorite-color:${esc(color)}" title="${esc(color.toUpperCase())} — ${esc(profileNames.join(", "))}" aria-label="Utiliser ${esc(color.toUpperCase())}"></button>`).join("")}</div>` : `<div class="rp-color-favorites" role="group" aria-label="Previously used colors">${colors.map(({ color, profileNames }) => `<button type="button" class="rp-color-favorite" data-halo-favorite="${esc(color)}" style="--rp-favorite-color:${esc(color)}" title="${esc(color.toUpperCase())} — ${esc(profileNames.join(", "))}" aria-label="Use ${esc(color.toUpperCase())}"></button>`).join("")}</div>`;
}

function animationControlHTML(key, label, legacy = false) {
  const enabledKey = legacy ? (key === "bounce" ? "bounceEnabled" : "zoomEnabled") : `${key}Enabled`;
  const enabled = Boolean(game.settings.get(MODULE_ID, enabledKey));
  const intensity = clamp(game.settings.get(MODULE_ID, `${key}Intensity`) ?? 50, 0, 100);
  const speed = clamp(game.settings.get(MODULE_ID, `${key}Speed`) ?? 100, 25, 300);
  return CURRENT_LANGUAGE === "fr" ? `<div class="rp-animation-control"><label class="rp-checkbox"><input name="${enabledKey}" type="checkbox" ${enabled ? "checked" : ""}> ${label}</label><label>Intensité <input name="${key}Intensity" type="range" min="0" max="100" step="5" value="${intensity}"></label><label>Vitesse <input name="${key}Speed" type="range" min="25" max="300" step="5" value="${speed}"></label></div>` : `<div class="rp-animation-control"><label class="rp-checkbox"><input name="${enabledKey}" type="checkbox" ${enabled ? "checked" : ""}> ${label}</label><label>Intensity <input name="${key}Intensity" type="range" min="0" max="100" step="5" value="${intensity}"></label><label>Speed <input name="${key}Speed" type="range" min="25" max="300" step="5" value="${speed}"></label></div>`;
}

// Localized renderer: behavior remains shared; only presentation markup is duplicated.
function showConfigPanelEN(initialProfileId = "", profileScrollTop = null, editorScrollTop = null, systemScrollTop = null) {
  state.sensitivityPreview = null;
  document.getElementById("rp-config")?.remove();
  const profiles = getProfiles();
  const categories = getCategories();
  const panel = document.createElement("div");
  panel.id = "rp-config";
  const narratorField = game.user.isGM ? '<label class="rp-checkbox"><input name="isNarrator" type="checkbox"> Set as Narrator</label>' : "";
  const allowedConfigTabs = ["profiles", "hud", "shortcuts", "system"];
  const rememberedTab = String(game.settings.get(MODULE_ID, "configActiveTab") || "profiles");
  const initialTab = initialProfileId ? "profiles" : (allowedConfigTabs.includes(rememberedTab) ? rememberedTab : "profiles");
  panel.innerHTML = `<button type="button" class="rp-resize-handle" title="Resize window" aria-label="Resize window"><i class="fas fa-up-right-and-down-left-from-center"></i></button><div class="rp-config-header rp-branded-header">${maskymaBrandHTML()}<button data-action="close" title="Close"><i class="fas fa-xmark"></i></button></div>
    <nav class="rp-config-tabs" role="tablist" aria-label="Maskyma control panel">
      <button type="button" data-config-tab="profiles" role="tab"><i class="fas fa-user"></i><span>Profiles</span></button>
      <button type="button" data-config-tab="hud" role="tab"><i class="fas fa-display"></i><span>HUD</span></button>
      <button type="button" data-config-tab="shortcuts" role="tab"><i class="fas fa-keyboard"></i><span>Shortcuts</span></button>
      <button type="button" data-config-tab="system" role="tab"><i class="fas fa-gear"></i><span>System</span></button>
    </nav>
    <div class="rp-config-tab-panels">
      <section class="rp-config-tab-panel" data-config-tab-panel="profiles" role="tabpanel">
        <div class="rp-config-profiles-layout">
          <aside class="rp-config-column rp-config-column-profiles">
            <div class="rp-column-title"><h3>My profiles</h3><span>${profiles.length}</span></div>
            <div class="rp-config-profile-browser">
              <div class="rp-config-profile-toolbar"><input type="search" data-config-profile-search placeholder="Search profiles…"><select data-config-profile-category><option value="">All categories</option>${categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select></div>
              <button type="button" class="rp-new-profile-button" data-action="new"><i class="fas fa-plus"></i> New profile</button>
              <div class="rp-config-profile-count" data-config-profile-count>${profiles.length} profile${profiles.length !== 1 ? "s" : ""} — ${profiles.length} shown</div>
              <div class="rp-profile-list rp-profile-list-scroll">${profiles.map(p => `<button data-edit-id="${esc(p.id)}" data-profile-search="${esc(`${p.profileName || ""} ${p.displayName || ""} ${(p.categories || []).join(" ")}`.toLowerCase())}"><img src="${esc(p.idleImage || MYSTERY)}" alt=""><span>${esc(p.profileName)}</span>${game.user.isGM && p.isNarrator ? '<i class="fas fa-book-open" title="Narrator"></i>' : ""}</button>`).join("")}</div>
            </div>
          </aside>
          <main class="rp-config-column rp-config-column-profile">
            <div class="rp-column-title"><h3>Create / edit profile</h3></div>
            <div class="rp-profile-editor"><input type="hidden" name="id">
              <div class="rp-form-grid rp-form-grid-2">
                <label>Profile name<input name="profileName" type="text" placeholder="e.g. Merchant"></label>
                <label>Display name<input name="displayName" type="text"></label>
              </div>
              <label>Idle image <small class="rp-field-hint">PNG, WebP, GIF or animated WebP</small><input name="idleImage" type="text" placeholder="worlds/.../idle.png, idle.webp ou idle.gif"></label>
              <label>Speaking image <small class="rp-field-hint">PNG, WebP, GIF or animated WebP</small><input name="speakingImage" type="text" placeholder="worlds/.../talking.png, talking.webp ou talking.gif"></label>
              <div class="rp-profile-animation-section rp-compact-card">
                <h4>Speech-triggered animations</h4>
                <div class="rp-animation-controls">${animationControlHTML("zoom", "Zoom", true)}${animationControlHTML("bounce", "Rebond", true)}${animationControlHTML("shake", "Shake")}${animationControlHTML("pop", "Pop")}${animationControlHTML("tilt", "Tilt")}${animationControlHTML("slide", "Slide")}<label class="rp-checkbox"><input name="transitionEnabled" type="checkbox" ${game.settings.get(MODULE_ID, "transitionEnabled") ? "checked" : ""}> Transition</label></div>
                <h4>Continuous animations</h4>
                <div class="rp-animation-controls">${animationControlHTML("breathing", "Breathing")}${animationControlHTML("float", "Float")}${animationControlHTML("glowPulse", "Glow Pulse")}<label class="rp-checkbox"><input name="glowEnabled" type="checkbox" ${game.settings.get(MODULE_ID, "glowEnabled") ? "checked" : ""}> Halo</label></div>
                <label>Halo Color<div class="rp-color-row"><input name="profileHaloPicker" type="color" value="#50beff"><input name="profileHaloColor" type="text" value="#50beff" maxlength="7" placeholder="#50beff"></div></label>
                <div class="rp-color-favorites-wrap"><span class="rp-color-favorites-label">Previously used colors</span>${renderHaloColorFavorites()}</div>
                <div class="rp-form-grid rp-form-grid-2 rp-range-grid">
                  <label>Intensity: <span id="rp-profile-halo-intensity-value">${DEFAULT_HALO_INTENSITY}</span>%<input name="profileHaloIntensity" type="range" min="0" max="100" step="1" value="${DEFAULT_HALO_INTENSITY}"></label>
                  <label>Taille : <span id="rp-profile-halo-size-value">${DEFAULT_HALO_SIZE}</span>%<input name="profileHaloSize" type="range" min="50" max="200" step="5" value="${DEFAULT_HALO_SIZE}"></label>
                </div>
              </div>
              <div class="rp-category-section rp-compact-card">
                <h4>Categories</h4>
                <div class="rp-category-picker"><select name="categorySelect"><option value="">Choose an existing category…</option>${categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select><button type="button" data-action="addCategoryToProfile"><i class="fas fa-plus"></i> Add</button></div>
                <div class="rp-selected-categories" data-selected-categories></div>
                <div class="rp-category-create"><input name="newCategory" type="text" placeholder="E.g. Guild, Army, Merchants"><button type="button" data-action="createCategory"><i class="fas fa-folder-plus"></i> Create</button></div>
                <details class="rp-category-manager-wrap"><summary>Manage categories</summary><div class="rp-category-manager" data-category-manager></div></details>
              </div>
              <div class="rp-form-grid rp-form-grid-2 rp-profile-meta">
                <label class="rp-checkbox"><input name="libraryFavorite" type="checkbox"> Library favorite</label>
                <label>Favorite<select name="favoriteSlot"><option value="0">None</option></select></label>
              </div>
              ${narratorField}
              <div class="rp-config-actions rp-profile-actions"><button data-action="saveProfile"><i class="fas fa-floppy-disk"></i> Save</button><button data-action="duplicateProfile"><i class="fas fa-copy"></i> Duplicate</button><button data-action="deleteProfile"><i class="fas fa-trash"></i> Delete</button></div>
            </div>
          </main>
        </div>
      </section>

      <section class="rp-config-tab-panel" data-config-tab-panel="hud" role="tabpanel">
        <div class="rp-tab-scroll rp-card-grid">
          <section class="rp-section rp-compact-card rp-hud-settings"><h3>Portraits du HUD</h3>
            <div class="rp-form-grid rp-form-grid-3"><label>Player size (px)<input name="portraitSize" type="number" min="80" max="400" step="10" value="${game.settings.get(MODULE_ID, "portraitSize")}"></label><label>GM size (px)<input name="gmPortraitSize" type="number" min="80" max="400" step="10" value="${game.settings.get(MODULE_ID, "gmPortraitSize")}"></label><label>Spacing (px)<input name="portraitGap" type="number" min="0" max="80" step="1" value="${game.settings.get(MODULE_ID, "portraitGap")}"></label></div>
            <label>Orientation<select name="layout"><option value="horizontal" ${game.settings.get(MODULE_ID, "layout") === "horizontal" ? "selected" : ""}>Horizontal</option><option value="vertical" ${game.settings.get(MODULE_ID, "layout") === "vertical" ? "selected" : ""}>Vertical</option></select></label>
            <label>GM/NPC switch fade (ms)<input name="gmCrossfadeDuration" type="number" min="100" max="1500" step="50" value="${game.settings.get(MODULE_ID, "gmCrossfadeDuration")}"></label>
            <div class="rp-form-grid rp-form-grid-2"><label class="rp-checkbox"><input name="showPlayerPortraits" type="checkbox" ${game.settings.get(MODULE_ID, "showPlayerPortraits") ? "checked" : ""}> Show player portraits</label><label class="rp-checkbox"><input name="showGMPortrait" type="checkbox" ${game.settings.get(MODULE_ID, "showGMPortrait") ? "checked" : ""}> Show GM portrait</label><label class="rp-checkbox"><input name="showPlayerNames" type="checkbox" ${game.settings.get(MODULE_ID, "showPlayerNames") ? "checked" : ""}> Show player names</label><label class="rp-checkbox"><input name="showGMName" type="checkbox" ${game.settings.get(MODULE_ID, "showGMName") ? "checked" : ""}> Show GM name</label></div>
          </section>
          <section class="rp-section rp-compact-card"><h3>Control Bar</h3>
            <div class="rp-form-grid rp-form-grid-3"><label>Orientation<select name="controlsLayout"><option value="horizontal" ${game.settings.get(MODULE_ID, "controlsLayout") === "horizontal" ? "selected" : ""}>Horizontal</option><option value="vertical" ${game.settings.get(MODULE_ID, "controlsLayout") === "vertical" ? "selected" : ""}>Vertical</option></select></label><label>Size<input name="controlsSize" type="number" min="28" max="72" step="2" value="${game.settings.get(MODULE_ID, "controlsSize")}"></label><label>Spacing<input name="controlsGap" type="number" min="0" max="30" step="1" value="${game.settings.get(MODULE_ID, "controlsGap")}"></label></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Save HUD</button><button data-action="resetPositions"><i class="fas fa-arrows-to-dot"></i> Reset positions</button></div>
          </section>
          ${game.user.isGM ? `<section class="rp-section rp-compact-card"><h3>Temporary Avatar</h3>
            <div class="rp-form-grid rp-form-grid-2"><label>Color<div class="rp-color-row"><input name="temporaryHaloPicker" type="color" value="${esc(validHex(game.settings.get(MODULE_ID, "temporaryHaloColor")) ? game.settings.get(MODULE_ID, "temporaryHaloColor") : defaultHaloColor())}"><input name="temporaryHaloColor" type="text" maxlength="7" value="${esc(validHex(game.settings.get(MODULE_ID, "temporaryHaloColor")) ? game.settings.get(MODULE_ID, "temporaryHaloColor") : defaultHaloColor())}" placeholder="#50beff"></div></label><label>Intensity: <span id="rp-temp-halo-intensity-value">${normalizeHaloIntensity(game.settings.get(MODULE_ID, "temporaryHaloIntensity"))}</span>%<input name="temporaryHaloIntensity" type="range" min="0" max="100" step="1" value="${normalizeHaloIntensity(game.settings.get(MODULE_ID, "temporaryHaloIntensity"))}"></label></div>
            <label>Size: <span id="rp-temp-halo-size-value">${normalizeHaloSize(game.settings.get(MODULE_ID, "temporaryHaloSize"))}</span>%<input name="temporaryHaloSize" type="range" min="50" max="200" step="5" value="${normalizeHaloSize(game.settings.get(MODULE_ID, "temporaryHaloSize"))}"></label>
            <div class="rp-config-actions"><button data-action="saveTemporaryAvatarDefaults"><i class="fas fa-floppy-disk"></i> Save</button></div>
          </section>` : ""}
        </div>
      </section>

      <section class="rp-config-tab-panel" data-config-tab-panel="shortcuts" role="tabpanel">
        <div class="rp-tab-scroll rp-card-grid">
          <section class="rp-section rp-compact-card"><h3>Shortcut bar</h3>
            <label class="rp-checkbox"><input name="shortcutBarVisible" type="checkbox" ${game.settings.get(MODULE_ID, "shortcutBarVisible") ? "checked" : ""}> Show shortcut bar</label>
            <div class="rp-form-grid rp-form-grid-3"><label>Orientation<select name="shortcutBarLayout"><option value="horizontal" ${game.settings.get(MODULE_ID, "shortcutBarLayout") === "horizontal" ? "selected" : ""}>Horizontal</option><option value="vertical" ${game.settings.get(MODULE_ID, "shortcutBarLayout") === "vertical" ? "selected" : ""}>Vertical</option></select></label><label>Size<input name="shortcutBarSize" type="number" min="36" max="100" step="2" value="${game.settings.get(MODULE_ID, "shortcutBarSize")}"></label><label>Spacing<input name="shortcutBarGap" type="number" min="0" max="30" step="1" value="${game.settings.get(MODULE_ID, "shortcutBarGap")}"></label></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Save shortcuts</button></div>
          </section>
          <section class="rp-section rp-compact-card"><h3>Foundry keyboard shortcuts</h3>
            <p class="rp-help">The 10 slots on the current page and the Next Page / Previous Page commands are available in Foundry <strong>Configure Controls</strong>. Assign profiles to slots directly by drag-and-drop in the shortcut bar.</p>
            <div class="rp-diagnostic"><span>Active page</span><strong>${getShortcutPage()} / 10</strong></div>
          </section>
        </div>
      </section>

      <section class="rp-config-tab-panel" data-config-tab-panel="system" role="tabpanel">
        <div class="rp-tab-scroll rp-card-grid">
          <section class="rp-section rp-compact-card"><h3>Microphone</h3>
            <label>Sensitivity: <span id="rp-sensitivity-value">${game.settings.get(MODULE_ID, "sensitivity")}</span>%<input name="sensitivity" type="range" min="1" max="100" value="${game.settings.get(MODULE_ID, "sensitivity")}"></label>
            <div class="rp-meter-label">Level: <span id="rp-meter-value">0.0000</span> · Threshold: <span id="rp-meter-threshold-value">0.0000</span></div><div id="rp-meter"><div id="rp-meter-fill"></div><div id="rp-meter-threshold"></div></div>
            <div class="rp-config-actions"><button data-action="saveSensitivity">Save</button><button data-action="toggleMicro"><i class="fas fa-microphone"></i> ${state.stream ? "Disable" : "Enable"}</button></div>
          </section>
          <section class="rp-section rp-compact-card"><h3>Preloading</h3>
            <label class="rp-checkbox"><input name="preloadPortraits" type="checkbox" ${game.settings.get(MODULE_ID, "preloadPortraits") ? "checked" : ""}> Preload portraits <small class="rp-field-hint">Loads and decodes images before their first activation.</small></label><div class="rp-preload-progress" data-rp-preload-progress></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Save</button></div>
          </section>
          <section class="rp-section rp-compact-card"><h3>Diagnostic</h3>
            <div class="rp-diagnostic"><span>Synchronization</span><strong id="rp-diagnostic-sync">${esc(state.sync.status)}</strong></div>
            <div class="rp-config-actions"><button data-action="testSpeaking"><i class="fas fa-comment-dots"></i> Test speaking</button><button data-action="rebuild"><i class="fas fa-rotate"></i> Rebuild HUD</button></div>
          </section>
        </div>
      </section>
    </div>`;

  const activateConfigTab = async (tab, { persist = true } = {}) => {
    const next = allowedConfigTabs.includes(tab) ? tab : "profiles";
    for (const button of panel.querySelectorAll("[data-config-tab]")) {
      const active = button.dataset.configTab === next;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
      button.tabIndex = active ? 0 : -1;
    }
    for (const tabPanel of panel.querySelectorAll("[data-config-tab-panel]")) {
      const active = tabPanel.dataset.configTabPanel === next;
      tabPanel.classList.toggle("active", active);
      tabPanel.hidden = !active;
    }
    if (persist && game.settings.get(MODULE_ID, "configActiveTab") !== next) await game.settings.set(MODULE_ID, "configActiveTab", next);
  };
  activateConfigTab(initialTab, { persist: false });

  const fields = {
    id: panel.querySelector('[name="id"]'), profileName: panel.querySelector('[name="profileName"]'), displayName: panel.querySelector('[name="displayName"]'),
    idleImage: panel.querySelector('[name="idleImage"]'), speakingImage: panel.querySelector('[name="speakingImage"]'), haloColor: panel.querySelector('[name="profileHaloColor"]'), haloPicker: panel.querySelector('[name="profileHaloPicker"]'), haloIntensity: panel.querySelector('[name="profileHaloIntensity"]'), haloSize: panel.querySelector('[name="profileHaloSize"]'), categorySelect: panel.querySelector('[name="categorySelect"]'), newCategory: panel.querySelector('[name="newCategory"]'), libraryFavorite: panel.querySelector('[name="libraryFavorite"]'), favoriteSlot: panel.querySelector('[name="favoriteSlot"]'), isNarrator: panel.querySelector('[name="isNarrator"]')
  };
  let selectedCategories = [];
  const renderSelectedCategories = () => {
    const wrap = panel.querySelector("[data-selected-categories]");
    if (!wrap) return;
    wrap.innerHTML = selectedCategories.length
      ? selectedCategories.map(c => `<span class="rp-category-chip">${esc(c)}<button type="button" data-remove-category="${esc(c)}" title="Retirer ${esc(c)}"><i class="fas fa-xmark"></i></button></span>`).join("")
      : '<span class="rp-category-empty">No category assigned.</span>';
  };
  const addSelectedCategory = value => {
    const category = canonicalCategory(value);
    if (!category) return false;
    if (!selectedCategories.some(c => c.toLocaleLowerCase() === category.toLocaleLowerCase())) selectedCategories.push(category);
    selectedCategories = dedupeCategories(selectedCategories);
    renderSelectedCategories();
    return true;
  };
  const usedFavoriteSlots = (exceptProfileId = "") => new Set(getProfiles()
    .filter(p => p.id !== exceptProfileId)
    .map(p => Number(p.favoriteSlot || 0))
    .filter(n => Number.isInteger(n) && n >= 1 && n <= 100));
  const refreshFavoriteOptions = (profileId = "", preferredSlot = 0) => {
    const used = usedFavoriteSlots(profileId);
    const currentProfile = profileId ? getProfiles().find(p => p.id === profileId) : null;
    const currentSlot = Number(currentProfile?.favoriteSlot || preferredSlot || 0);
    const options = ['<option value="0">None</option>'];
    for (let slot = 1; slot <= 100; slot++) {
      if (used.has(slot) && slot !== currentSlot) continue;
      options.push(`<option value="${slot}">Favorite ${slot}${slot === currentSlot && currentSlot ? " (current)" : ""}</option>`);
    }
    fields.favoriteSlot.innerHTML = options.join("");
    fields.favoriteSlot.value = String(currentSlot && !used.has(currentSlot) ? currentSlot : (currentSlot && currentProfile ? currentSlot : 0));
  };
  const clear = () => {
    fields.id.value = ""; fields.profileName.value = ""; fields.displayName.value = ""; fields.idleImage.value = ""; fields.speakingImage.value = ""; fields.haloColor.value = defaultHaloColor(); fields.haloPicker.value = defaultHaloColor(); fields.haloIntensity.value = String(defaultHaloIntensity()); fields.haloSize.value = String(defaultHaloSize()); panel.querySelector("#rp-profile-halo-intensity-value").textContent = String(defaultHaloIntensity()); panel.querySelector("#rp-profile-halo-size-value").textContent = String(defaultHaloSize()); selectedCategories = []; renderSelectedCategories(); fields.categorySelect.value = ""; fields.newCategory.value = ""; fields.libraryFavorite.checked = false; refreshFavoriteOptions("", 0);
    if (fields.isNarrator) fields.isNarrator.checked = false;
    const defaults = emptyProfileAnimations();
    for (const [key, value] of Object.entries(defaults)) { const input = panel.querySelector(`[name="${key}"]`); if (!input) continue; if (input.type === "checkbox") input.checked = Boolean(value); else input.value = String(value); }
  };
  const load = id => {
    const profile = getProfiles().find(p => p.id === id); if (!profile) return;
    fields.id.value = profile.id; fields.profileName.value = profile.profileName || ""; fields.displayName.value = profile.displayName || ""; fields.idleImage.value = profile.idleImage || ""; fields.speakingImage.value = profile.speakingImage || ""; fields.haloColor.value = validHex(profile.haloColor) ? profile.haloColor : defaultHaloColor(); fields.haloPicker.value = fields.haloColor.value; fields.haloIntensity.value = String(normalizeHaloIntensity(profile.haloIntensity)); fields.haloSize.value = String(normalizeHaloSize(profile.haloSize)); panel.querySelector("#rp-profile-halo-intensity-value").textContent = fields.haloIntensity.value; panel.querySelector("#rp-profile-halo-size-value").textContent = fields.haloSize.value; selectedCategories = dedupeCategories(Array.isArray(profile.categories) ? profile.categories.map(canonicalCategory) : []); renderSelectedCategories(); fields.categorySelect.value = ""; fields.newCategory.value = ""; fields.libraryFavorite.checked = Boolean(profile.libraryFavorite); refreshFavoriteOptions(profile.id, Number(profile.favoriteSlot || 0));
    if (fields.isNarrator) fields.isNarrator.checked = Boolean(profile.isNarrator);
    const animations = profileAnimations(profile);
    for (const [key, value] of Object.entries(animations)) { const input = panel.querySelector(`[name="${key}"]`); if (!input) continue; if (input.type === "checkbox") input.checked = Boolean(value); else input.value = String(value); }
  };

  const configSearch = panel.querySelector("[data-config-profile-search]");
  const configCategory = panel.querySelector("[data-config-profile-category]");
  const applyConfigProfileFilter = () => {
    const q = (configSearch?.value || "").trim().toLowerCase();
    const category = configCategory?.value || "";
    let visible = 0;
    for (const button of panel.querySelectorAll("[data-edit-id]")) {
      const p = getProfiles().find(profile => profile.id === button.dataset.editId);
      const okQ = !q || (button.dataset.profileSearch || "").includes(q);
      const okCat = !category || (Array.isArray(p?.categories) && p.categories.some(c => c.toLocaleLowerCase() === category.toLocaleLowerCase()));
      button.hidden = !(okQ && okCat);
      if (!button.hidden) visible++;
    }
    const count = panel.querySelector("[data-config-profile-count]");
    if (count) count.textContent = `${profiles.length} profile${profiles.length !== 1 ? "s" : ""} — ${visible} shown`;
  };
  configSearch?.addEventListener("input", applyConfigProfileFilter);
  configCategory?.addEventListener("change", applyConfigProfileFilter);

  const refreshProfileSearchMetadata = () => {
    for (const button of panel.querySelectorAll("[data-edit-id]")) {
      const p = getProfiles().find(profile => profile.id === button.dataset.editId);
      if (!p) continue;
      button.dataset.profileSearch = `${p.profileName || ""} ${p.displayName || ""} ${(p.categories || []).join(" ")}`.toLowerCase();
    }
  };
  const renderCategoryManager = () => {
    const wrap = panel.querySelector("[data-category-manager]");
    if (!wrap) return;
    const items = getCategories();
    wrap.innerHTML = items.length ? items.map(c => `<div class="rp-category-manager-row" data-category-row="${esc(c)}"><input type="text" value="${esc(c)}" aria-label="Category name ${esc(c)}"><button type="button" data-action="renameCategory" data-category="${esc(c)}" title="Rename"><i class="fas fa-pen"></i></button><button type="button" data-action="deleteCategory" data-category="${esc(c)}" title="Delete"><i class="fas fa-trash"></i></button></div>`).join("") : '<span class="rp-category-empty">No categories created.</span>';
  };
  const refreshCategoryControls = () => {
    const items = getCategories();
    const selectedCategory = fields.categorySelect.value;
    const filterCategory = configCategory?.value || "";
    fields.categorySelect.innerHTML = `<option value="">Choose an existing category…</option>${items.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}`;
    if (selectedCategory && items.some(c => categoryKey(c) === categoryKey(selectedCategory))) fields.categorySelect.value = items.find(c => categoryKey(c) === categoryKey(selectedCategory));
    if (configCategory) {
      configCategory.innerHTML = `<option value="">All categories</option>${items.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}`;
      if (filterCategory && items.some(c => categoryKey(c) === categoryKey(filterCategory))) configCategory.value = items.find(c => categoryKey(c) === categoryKey(filterCategory));
    }
    renderCategoryManager();
    refreshProfileSearchMetadata();
    applyConfigProfileFilter();
  };
  renderCategoryManager();

  const sensitivityInput = panel.querySelector('[name="sensitivity"]');
  sensitivityInput.addEventListener("input", event => {
    const value = Number(event.target.value);
    state.sensitivityPreview = value;
    panel.querySelector("#rp-sensitivity-value").textContent = event.target.value;
    const previewThreshold = voiceThreshold(value, state.noiseFloor);
    state.lastThreshold = previewThreshold;
    updateMeter(state.lastLevel, previewThreshold);
  });
  fields.haloPicker.addEventListener("input", () => { fields.haloColor.value = fields.haloPicker.value; });
  fields.haloColor.addEventListener("input", () => { if (validHex(fields.haloColor.value)) fields.haloPicker.value = fields.haloColor.value; });
  fields.haloIntensity.addEventListener("input", () => { panel.querySelector("#rp-profile-halo-intensity-value").textContent = fields.haloIntensity.value; });
  fields.haloSize.addEventListener("input", () => { panel.querySelector("#rp-profile-halo-size-value").textContent = fields.haloSize.value; });
  const tempHaloPicker = panel.querySelector('[name="temporaryHaloPicker"]');
  const tempHaloColor = panel.querySelector('[name="temporaryHaloColor"]');
  const tempHaloIntensity = panel.querySelector('[name="temporaryHaloIntensity"]');
  const tempHaloSize = panel.querySelector('[name="temporaryHaloSize"]');
  tempHaloPicker?.addEventListener("input", () => { if (tempHaloColor) tempHaloColor.value = tempHaloPicker.value; });
  tempHaloColor?.addEventListener("input", () => { if (tempHaloPicker && validHex(tempHaloColor.value)) tempHaloPicker.value = tempHaloColor.value; });
  tempHaloIntensity?.addEventListener("input", () => { const el = panel.querySelector("#rp-temp-halo-intensity-value"); if (el) el.textContent = tempHaloIntensity.value; });
  tempHaloSize?.addEventListener("input", () => { const el = panel.querySelector("#rp-temp-halo-size-value"); if (el) el.textContent = tempHaloSize.value; });
  for (const input of panel.querySelectorAll('[name="portraitSize"],[name="gmPortraitSize"],[name="portraitGap"],[name="layout"],[name="showGMPortrait"],[name="showPlayerPortraits"],[name="showGMName"],[name="showPlayerNames"],[name="controlsLayout"],[name="controlsSize"],[name="controlsGap"],[name="shortcutBarVisible"],[name="shortcutBarLayout"],[name="shortcutBarSize"],[name="shortcutBarGap"],[name$="Enabled"],[name$="Intensity"],[name$="Speed"]')) input.addEventListener("input", () => previewAppearance(panel));

  panel.addEventListener("click", async event => {
    const requestedTab = event.target.closest("[data-config-tab]")?.dataset.configTab;
    if (requestedTab) { await activateConfigTab(requestedTab); return; }
    const favoriteColor = event.target.closest("[data-halo-favorite]")?.dataset.haloFavorite;
    if (favoriteColor && validHex(favoriteColor)) {
      fields.haloColor.value = favoriteColor.toLowerCase();
      fields.haloPicker.value = favoriteColor.toLowerCase();
      return;
    }
    const removeCategory = event.target.closest("[data-remove-category]")?.dataset.removeCategory;
    if (removeCategory) {
      selectedCategories = selectedCategories.filter(c => c.toLocaleLowerCase() !== removeCategory.toLocaleLowerCase());
      renderSelectedCategories();
      return;
    }
    const edit = event.target.closest("[data-edit-id]")?.dataset.editId;
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (edit) return load(edit);
    if (action === "addCategoryToProfile") {
      if (!fields.categorySelect.value) return ui.notifications.warn("Choose an existing category first.");
      addSelectedCategory(fields.categorySelect.value);
      fields.categorySelect.value = "";
      return;
    }
    if (action === "createCategory") {
      const raw = normalizeCategoryLabel(fields.newCategory.value);
      if (!raw) return ui.notifications.warn("Enter a category name.");
      const existing = getCategories().find(c => c.toLocaleLowerCase() === raw.toLocaleLowerCase());
      const category = existing || raw;
      if (!existing) await saveCategories([...getCategories(), category]);
      addSelectedCategory(category);
      refreshCategoryControls();
      fields.newCategory.value = "";
      if (existing) ui.notifications.info(`Category “${existing}” already exists and has been used.`);
      else ui.notifications.info(`Category “${category}” created.`);
      return;
    }
    if (action === "renameCategory") {
      const oldName = normalizeCategoryLabel(actionEl?.dataset.category || "");
      const row = actionEl?.closest("[data-category-row]");
      const requested = normalizeCategoryLabel(row?.querySelector("input")?.value || "");
      if (!oldName || !requested) return ui.notifications.warn("Enter a valid category name.");
      const oldKey = categoryKey(oldName);
      const duplicate = getCategories().find(c => categoryKey(c) === categoryKey(requested) && categoryKey(c) !== oldKey);
      const target = duplicate || requested;
      const updatedProfiles = getProfiles().map(profile => ({
        ...profile,
        categories: dedupeCategories((profile.categories || []).map(c => categoryKey(c) === oldKey ? target : c))
      }));
      selectedCategories = dedupeCategories(selectedCategories.map(c => categoryKey(c) === oldKey ? target : c));
      const nextStored = dedupeCategories((state.categories || []).filter(c => categoryKey(c) !== oldKey).concat(target));
      await saveProfiles(updatedProfiles);
      await saveCategories(nextStored);
      renderSelectedCategories();
      refreshCategoryControls();
      ui.notifications.info(duplicate ? `Category “${oldName}” merged with “${duplicate}”.` : `Category renamed to “${target}”.`);
      return;
    }
    if (action === "deleteCategory") {
      const oldName = normalizeCategoryLabel(actionEl?.dataset.category || "");
      if (!oldName) return;
      if (!window.confirm(`Delete category “${oldName}”? Profiles will be kept.`)) return;
      const oldKey = categoryKey(oldName);
      const updatedProfiles = getProfiles().map(profile => ({
        ...profile,
        categories: dedupeCategories((profile.categories || []).filter(c => categoryKey(c) !== oldKey))
      }));
      selectedCategories = selectedCategories.filter(c => categoryKey(c) !== oldKey);
      await saveProfiles(updatedProfiles);
      await saveCategories((state.categories || []).filter(c => categoryKey(c) !== oldKey));
      renderSelectedCategories();
      refreshCategoryControls();
      ui.notifications.info(`Category “${oldName}” deleted.`);
      return;
    }
    if (action === "close") { state.sensitivityPreview = null; renderHUD(); return panel.remove(); }
    if (action === "new") { await activateConfigTab("profiles"); return clear(); }
    if (action === "duplicateProfile") {
      const id = fields.id.value;
      if (!id) return ui.notifications.warn("Select a saved profile to duplicate first.");
      const copy = await duplicateProfile(id);
      if (!copy) return ui.notifications.warn("Could not find the profile to duplicate.");
      panel.remove();
      showConfigPanel();
      return setTimeout(() => document.querySelector(`[data-edit-id="${CSS.escape(copy.id)}"]`)?.click(), 0);
    }
    if (action === "toggleMicro") { await toggleMicrophone(); await game.settings.set(MODULE_ID, "configActiveTab", "system"); panel.remove(); return showConfigPanel(); }
    if (action === "saveTemporaryAvatarDefaults") {
      if (!game.user.isGM) return;
      const color = tempHaloColor?.value?.trim() || "";
      if (!validHex(color)) return ui.notifications.warn("Temporary halo color must use HEX format, for example #50BEFF.");
      await game.settings.set(MODULE_ID, "temporaryHaloColor", color.toLowerCase());
      await game.settings.set(MODULE_ID, "temporaryHaloIntensity", normalizeHaloIntensity(tempHaloIntensity?.value));
      await game.settings.set(MODULE_ID, "temporaryHaloSize", normalizeHaloSize(tempHaloSize?.value));
      return ui.notifications.info("Temporary avatar settings saved.");
    }
    if (action === "saveSensitivity") {
      const sensitivity = Number(panel.querySelector('[name="sensitivity"]').value);
      await game.settings.set(MODULE_ID, "sensitivity", sensitivity);
      state.sensitivityPreview = null;
      state.lastThreshold = voiceThreshold(sensitivity, state.noiseFloor);
      updateMeter(state.lastLevel, state.lastThreshold);
      return ui.notifications.info("Sensitivity saved.");
    }
    if (action === "saveAppearance") return saveAppearance(panel);
    if (action === "resetPositions") return resetHudPositions();
    if (action === "testSpeaking") return testSpeakingState();
    if (action === "rebuild") { rebuildUI(); return ui.notifications.info("Maskyma : HUD reconstruit."); }
    if (action === "saveProfile") {
      const list = [...getProfiles()];
      const id = fields.id.value || uid();
      const slot = Number(fields.favoriteSlot.value || 0);
      if (!fields.profileName.value.trim()) return ui.notifications.warn("Enter a profile name.");
      const profileHalo = fields.haloColor.value.trim();
      if (!validHex(profileHalo)) return ui.notifications.warn("Halo color must use HEX format, for example #50BEFF.");
      const favoriteConflict = slot ? list.find(profile => profile.id !== id && Number(profile.favoriteSlot) === slot) : null;
      if (favoriteConflict) return ui.notifications.warn(`Favorite ${slot} is already used by “${favoriteConflict.profileName || favoriteConflict.displayName}”.`);
      if (game.user.isGM && fields.isNarrator?.checked) for (const profile of list) profile.isNarrator = false;
      const existingIndex = list.findIndex(p => p.id === id);
      const profile = {
        id,
        profileName: fields.profileName.value.trim(),
        displayName: fields.displayName.value.trim() || fields.profileName.value.trim(),
        idleImage: fields.idleImage.value.trim(),
        speakingImage: fields.speakingImage.value.trim() || fields.idleImage.value.trim(),
        haloColor: profileHalo.toLowerCase(),
        haloIntensity: normalizeHaloIntensity(fields.haloIntensity.value),
        haloSize: normalizeHaloSize(fields.haloSize.value),
        categories: dedupeCategories(selectedCategories.map(canonicalCategory)),
        libraryFavorite: Boolean(fields.libraryFavorite.checked),
        order: existingIndex >= 0 ? (Number(list[existingIndex].order) || existingIndex) : list.length,
        favoriteSlot: slot,
        isNarrator: Boolean(game.user.isGM && fields.isNarrator?.checked),
        animations: {
          zoomEnabled: panel.querySelector('[name="zoomEnabled"]')?.checked ?? false, bounceEnabled: panel.querySelector('[name="bounceEnabled"]')?.checked ?? false, glowEnabled: panel.querySelector('[name="glowEnabled"]')?.checked ?? false, transitionEnabled: panel.querySelector('[name="transitionEnabled"]')?.checked ?? false,
          shakeEnabled: panel.querySelector('[name="shakeEnabled"]')?.checked ?? false, popEnabled: panel.querySelector('[name="popEnabled"]')?.checked ?? false, tiltEnabled: panel.querySelector('[name="tiltEnabled"]')?.checked ?? false, slideEnabled: panel.querySelector('[name="slideEnabled"]')?.checked ?? false, breathingEnabled: panel.querySelector('[name="breathingEnabled"]')?.checked ?? false, floatEnabled: panel.querySelector('[name="floatEnabled"]')?.checked ?? false, glowPulseEnabled: panel.querySelector('[name="glowPulseEnabled"]')?.checked ?? false,
          ...Object.fromEntries(PROFILE_ANIMATION_KEYS.flatMap(a => [[`${a}Intensity`, clamp(panel.querySelector(`[name="${a}Intensity"]`)?.value ?? 50, 0, 100)], [`${a}Speed`, clamp(panel.querySelector(`[name="${a}Speed"]`)?.value ?? 100, 25, 300)]]))
        }
      };
      if (existingIndex >= 0) list[existingIndex] = profile; else list.push(profile);
      // Preserve both independent scroll positions before any async refresh/rerender work.
      const profileListScrollTop = panel.querySelector(".rp-profile-list-scroll")?.scrollTop ?? 0;
      const profileEditorScrollTop = panel.querySelector(".rp-profile-editor")?.scrollTop ?? 0;
      const systemGridScrollTop = panel.querySelector('[data-config-tab-panel="system"] .rp-tab-scroll')?.scrollTop ?? 0;
      await saveCategories([...getCategories(), ...profile.categories]);
      await saveProfiles(list);
      if (profile.id === getActiveProfileId() || profile.isNarrator) await applyProfileAnimations(profile);
      if (profile.isNarrator) await setActiveProfileId(profile.id);
      await prepareAndAnnounceConfig();
      if (game.settings.get(MODULE_ID, "preloadPortraits")) preloadProfileImages(profile).catch(() => {});
      panel.remove(); showConfigPanel(profile.id, profileListScrollTop, profileEditorScrollTop, systemGridScrollTop);
      return ui.notifications.info("Profile saved.");
    }
    if (action === "deleteProfile") {
      const id = fields.id.value; if (!id) return;
      let list = [...getProfiles()];
      const profile = list.find(p => p.id === id);
      if (game.user.isGM && profile?.isNarrator) return ui.notifications.warn("Set another Narrator profile first.");
      list = list.filter(p => p.id !== id);
      await saveProfiles(list);
      const cleanedPages = normalizeShortcutPages(state.shortcutPages).map(page => page.map(profileId => profileId === id ? null : profileId));
      await saveShortcutPages(cleanedPages);
      if (getActiveProfileId() === id) await setActiveProfileId((game.user.isGM ? list.find(p => p.isNarrator)?.id : null) || list[0]?.id || "");
      await prepareAndAnnounceConfig();
      panel.remove(); showConfigPanel();
    }
  });
  document.body.appendChild(panel);
  if (profileScrollTop !== null || editorScrollTop !== null || systemScrollTop !== null) {
    requestAnimationFrame(() => {
      const list = panel.querySelector(".rp-profile-list-scroll"); if (list && profileScrollTop !== null) list.scrollTop = Number(profileScrollTop) || 0;
      const editor = panel.querySelector(".rp-profile-editor"); if (editor && editorScrollTop !== null) editor.scrollTop = Number(editorScrollTop) || 0;
      const systemGrid = panel.querySelector('[data-config-tab-panel="system"] .rp-tab-scroll'); if (systemGrid && systemScrollTop !== null) systemGrid.scrollTop = Number(systemScrollTop) || 0;
    });
  }
  updatePortraitPreloadProgress();
  applySavedWindowSize(panel, "configWindowSize", { minWidth: 760, minHeight: 560 });
  makeResizableWindow(panel, panel.querySelector(".rp-resize-handle"), "configWindowSize", { minWidth: 760, minHeight: 560 });
  renderSelectedCategories();
  applyConfigProfileFilter();
  updateMeter(state.lastLevel, voiceThreshold(Number(panel.querySelector('[name="sensitivity"]').value), state.noiseFloor));
  // Opening the menu starts on a clean new profile, unless we intentionally reopen a just-saved profile.
  if (initialProfileId) load(initialProfileId); else clear();
}
function showConfigPanelFR(initialProfileId = "", profileScrollTop = null, editorScrollTop = null, systemScrollTop = null) {
  state.sensitivityPreview = null;
  document.getElementById("rp-config")?.remove();
  const profiles = getProfiles();
  const categories = getCategories();
  const panel = document.createElement("div");
  panel.id = "rp-config";
  const narratorField = game.user.isGM ? '<label class="rp-checkbox"><input name="isNarrator" type="checkbox"> Définir comme Narrateur</label>' : "";
  const allowedConfigTabs = ["profiles", "hud", "shortcuts", "system"];
  const rememberedTab = String(game.settings.get(MODULE_ID, "configActiveTab") || "profiles");
  const initialTab = initialProfileId ? "profiles" : (allowedConfigTabs.includes(rememberedTab) ? rememberedTab : "profiles");
  panel.innerHTML = `<button type="button" class="rp-resize-handle" title="Redimensionner la fenêtre" aria-label="Redimensionner la fenêtre"><i class="fas fa-up-right-and-down-left-from-center"></i></button><div class="rp-config-header rp-branded-header">${maskymaBrandHTML()}<button data-action="close" title="Fermer"><i class="fas fa-xmark"></i></button></div>
    <nav class="rp-config-tabs" role="tablist" aria-label="Panneau de contrôle Maskyma">
      <button type="button" data-config-tab="profiles" role="tab"><i class="fas fa-user"></i><span>Profils</span></button>
      <button type="button" data-config-tab="hud" role="tab"><i class="fas fa-display"></i><span>HUD</span></button>
      <button type="button" data-config-tab="shortcuts" role="tab"><i class="fas fa-keyboard"></i><span>Raccourcis</span></button>
      <button type="button" data-config-tab="system" role="tab"><i class="fas fa-gear"></i><span>Système</span></button>
    </nav>
    <div class="rp-config-tab-panels">
      <section class="rp-config-tab-panel" data-config-tab-panel="profiles" role="tabpanel">
        <div class="rp-config-profiles-layout">
          <aside class="rp-config-column rp-config-column-profiles">
            <div class="rp-column-title"><h3>Mes profils</h3><span>${profiles.length}</span></div>
            <div class="rp-config-profile-browser">
              <div class="rp-config-profile-toolbar"><input type="search" data-config-profile-search placeholder="Rechercher un profil…"><select data-config-profile-category><option value="">Toutes les catégories</option>${categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select></div>
              <button type="button" class="rp-new-profile-button" data-action="new"><i class="fas fa-plus"></i> Nouveau profil</button>
              <div class="rp-config-profile-count" data-config-profile-count>${profiles.length} profil${profiles.length > 1 ? "s" : ""} — ${profiles.length} affiché${profiles.length > 1 ? "s" : ""}</div>
              <div class="rp-profile-list rp-profile-list-scroll">${profiles.map(p => `<button data-edit-id="${esc(p.id)}" data-profile-search="${esc(`${p.profileName || ""} ${p.displayName || ""} ${(p.categories || []).join(" ")}`.toLowerCase())}"><img src="${esc(p.idleImage || MYSTERY)}" alt=""><span>${esc(p.profileName)}</span>${game.user.isGM && p.isNarrator ? '<i class="fas fa-book-open" title="Narrateur"></i>' : ""}</button>`).join("")}</div>
            </div>
          </aside>
          <main class="rp-config-column rp-config-column-profile">
            <div class="rp-column-title"><h3>Création / modification du profil</h3></div>
            <div class="rp-profile-editor"><input type="hidden" name="id">
              <div class="rp-form-grid rp-form-grid-2">
                <label>Nom du profil<input name="profileName" type="text" placeholder="Ex. Marchand"></label>
                <label>Nom affiché<input name="displayName" type="text"></label>
              </div>
              <label>Image neutre <small class="rp-field-hint">PNG, WebP, GIF ou WebP animé</small><input name="idleImage" type="text" placeholder="worlds/.../idle.png, idle.webp ou idle.gif"></label>
              <label>Image parlante <small class="rp-field-hint">PNG, WebP, GIF ou WebP animé</small><input name="speakingImage" type="text" placeholder="worlds/.../talking.png, talking.webp ou talking.gif"></label>
              <div class="rp-profile-animation-section rp-compact-card">
                <h4>Animations déclenchées par la parole</h4>
                <div class="rp-animation-controls">${animationControlHTML("zoom", "Zoom", true)}${animationControlHTML("bounce", "Rebond", true)}${animationControlHTML("shake", "Shake")}${animationControlHTML("pop", "Pop")}${animationControlHTML("tilt", "Tilt")}${animationControlHTML("slide", "Slide")}<label class="rp-checkbox"><input name="transitionEnabled" type="checkbox" ${game.settings.get(MODULE_ID, "transitionEnabled") ? "checked" : ""}> Transition</label></div>
                <h4>Animations continues</h4>
                <div class="rp-animation-controls">${animationControlHTML("breathing", "Breathing")}${animationControlHTML("float", "Float")}${animationControlHTML("glowPulse", "Glow Pulse")}<label class="rp-checkbox"><input name="glowEnabled" type="checkbox" ${game.settings.get(MODULE_ID, "glowEnabled") ? "checked" : ""}> Halo</label></div>
                <label>Couleur du halo<div class="rp-color-row"><input name="profileHaloPicker" type="color" value="#50beff"><input name="profileHaloColor" type="text" value="#50beff" maxlength="7" placeholder="#50beff"></div></label>
                <div class="rp-color-favorites-wrap"><span class="rp-color-favorites-label">Couleurs déjà utilisées</span>${renderHaloColorFavorites()}</div>
                <div class="rp-form-grid rp-form-grid-2 rp-range-grid">
                  <label>Intensité : <span id="rp-profile-halo-intensity-value">${DEFAULT_HALO_INTENSITY}</span>%<input name="profileHaloIntensity" type="range" min="0" max="100" step="1" value="${DEFAULT_HALO_INTENSITY}"></label>
                  <label>Taille : <span id="rp-profile-halo-size-value">${DEFAULT_HALO_SIZE}</span>%<input name="profileHaloSize" type="range" min="50" max="200" step="5" value="${DEFAULT_HALO_SIZE}"></label>
                </div>
              </div>
              <div class="rp-category-section rp-compact-card">
                <h4>Catégories</h4>
                <div class="rp-category-picker"><select name="categorySelect"><option value="">Choisir une catégorie existante…</option>${categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select><button type="button" data-action="addCategoryToProfile"><i class="fas fa-plus"></i> Ajouter</button></div>
                <div class="rp-selected-categories" data-selected-categories></div>
                <div class="rp-category-create"><input name="newCategory" type="text" placeholder="Ex. Guilde, Armée, Marchands"><button type="button" data-action="createCategory"><i class="fas fa-folder-plus"></i> Créer</button></div>
                <details class="rp-category-manager-wrap"><summary>Gérer les catégories</summary><div class="rp-category-manager" data-category-manager></div></details>
              </div>
              <div class="rp-form-grid rp-form-grid-2 rp-profile-meta">
                <label class="rp-checkbox"><input name="libraryFavorite" type="checkbox"> Favori bibliothèque</label>
                <label>Favori<select name="favoriteSlot"><option value="0">Aucun</option></select></label>
              </div>
              ${narratorField}
              <div class="rp-config-actions rp-profile-actions"><button data-action="saveProfile"><i class="fas fa-floppy-disk"></i> Enregistrer</button><button data-action="duplicateProfile"><i class="fas fa-copy"></i> Dupliquer</button><button data-action="deleteProfile"><i class="fas fa-trash"></i> Supprimer</button></div>
            </div>
          </main>
        </div>
      </section>

      <section class="rp-config-tab-panel" data-config-tab-panel="hud" role="tabpanel">
        <div class="rp-tab-scroll rp-card-grid">
          <section class="rp-section rp-compact-card rp-hud-settings"><h3>Portraits du HUD</h3>
            <div class="rp-form-grid rp-form-grid-3"><label>Taille joueurs (px)<input name="portraitSize" type="number" min="80" max="400" step="10" value="${game.settings.get(MODULE_ID, "portraitSize")}"></label><label>Taille MJ (px)<input name="gmPortraitSize" type="number" min="80" max="400" step="10" value="${game.settings.get(MODULE_ID, "gmPortraitSize")}"></label><label>Espacement (px)<input name="portraitGap" type="number" min="0" max="80" step="1" value="${game.settings.get(MODULE_ID, "portraitGap")}"></label></div>
            <label>Orientation<select name="layout"><option value="horizontal" ${game.settings.get(MODULE_ID, "layout") === "horizontal" ? "selected" : ""}>Horizontale</option><option value="vertical" ${game.settings.get(MODULE_ID, "layout") === "vertical" ? "selected" : ""}>Verticale</option></select></label>
            <label>Fondu changement MJ/PNJ (ms)<input name="gmCrossfadeDuration" type="number" min="100" max="1500" step="50" value="${game.settings.get(MODULE_ID, "gmCrossfadeDuration")}"></label>
            <div class="rp-form-grid rp-form-grid-2"><label class="rp-checkbox"><input name="showPlayerPortraits" type="checkbox" ${game.settings.get(MODULE_ID, "showPlayerPortraits") ? "checked" : ""}> Afficher les portraits joueurs</label><label class="rp-checkbox"><input name="showGMPortrait" type="checkbox" ${game.settings.get(MODULE_ID, "showGMPortrait") ? "checked" : ""}> Afficher le portrait MJ</label><label class="rp-checkbox"><input name="showPlayerNames" type="checkbox" ${game.settings.get(MODULE_ID, "showPlayerNames") ? "checked" : ""}> Afficher les noms des joueurs</label><label class="rp-checkbox"><input name="showGMName" type="checkbox" ${game.settings.get(MODULE_ID, "showGMName") ? "checked" : ""}> Afficher le nom du MJ</label></div>
          </section>
          <section class="rp-section rp-compact-card"><h3>Barre de commandes</h3>
            <div class="rp-form-grid rp-form-grid-3"><label>Orientation<select name="controlsLayout"><option value="horizontal" ${game.settings.get(MODULE_ID, "controlsLayout") === "horizontal" ? "selected" : ""}>Horizontale</option><option value="vertical" ${game.settings.get(MODULE_ID, "controlsLayout") === "vertical" ? "selected" : ""}>Verticale</option></select></label><label>Taille<input name="controlsSize" type="number" min="28" max="72" step="2" value="${game.settings.get(MODULE_ID, "controlsSize")}"></label><label>Espacement<input name="controlsGap" type="number" min="0" max="30" step="1" value="${game.settings.get(MODULE_ID, "controlsGap")}"></label></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Enregistrer HUD</button><button data-action="resetPositions"><i class="fas fa-arrows-to-dot"></i> Réinitialiser positions</button></div>
          </section>
          ${game.user.isGM ? `<section class="rp-section rp-compact-card"><h3>Avatar temporaire</h3>
            <div class="rp-form-grid rp-form-grid-2"><label>Couleur<div class="rp-color-row"><input name="temporaryHaloPicker" type="color" value="${esc(validHex(game.settings.get(MODULE_ID, "temporaryHaloColor")) ? game.settings.get(MODULE_ID, "temporaryHaloColor") : defaultHaloColor())}"><input name="temporaryHaloColor" type="text" maxlength="7" value="${esc(validHex(game.settings.get(MODULE_ID, "temporaryHaloColor")) ? game.settings.get(MODULE_ID, "temporaryHaloColor") : defaultHaloColor())}" placeholder="#50beff"></div></label><label>Intensité : <span id="rp-temp-halo-intensity-value">${normalizeHaloIntensity(game.settings.get(MODULE_ID, "temporaryHaloIntensity"))}</span>%<input name="temporaryHaloIntensity" type="range" min="0" max="100" step="1" value="${normalizeHaloIntensity(game.settings.get(MODULE_ID, "temporaryHaloIntensity"))}"></label></div>
            <label>Taille : <span id="rp-temp-halo-size-value">${normalizeHaloSize(game.settings.get(MODULE_ID, "temporaryHaloSize"))}</span>%<input name="temporaryHaloSize" type="range" min="50" max="200" step="5" value="${normalizeHaloSize(game.settings.get(MODULE_ID, "temporaryHaloSize"))}"></label>
            <div class="rp-config-actions"><button data-action="saveTemporaryAvatarDefaults"><i class="fas fa-floppy-disk"></i> Enregistrer</button></div>
          </section>` : ""}
        </div>
      </section>

      <section class="rp-config-tab-panel" data-config-tab-panel="shortcuts" role="tabpanel">
        <div class="rp-tab-scroll rp-card-grid">
          <section class="rp-section rp-compact-card"><h3>Barre de raccourcis</h3>
            <label class="rp-checkbox"><input name="shortcutBarVisible" type="checkbox" ${game.settings.get(MODULE_ID, "shortcutBarVisible") ? "checked" : ""}> Afficher la barre de raccourcis</label>
            <div class="rp-form-grid rp-form-grid-3"><label>Orientation<select name="shortcutBarLayout"><option value="horizontal" ${game.settings.get(MODULE_ID, "shortcutBarLayout") === "horizontal" ? "selected" : ""}>Horizontale</option><option value="vertical" ${game.settings.get(MODULE_ID, "shortcutBarLayout") === "vertical" ? "selected" : ""}>Verticale</option></select></label><label>Taille<input name="shortcutBarSize" type="number" min="36" max="100" step="2" value="${game.settings.get(MODULE_ID, "shortcutBarSize")}"></label><label>Espacement<input name="shortcutBarGap" type="number" min="0" max="30" step="1" value="${game.settings.get(MODULE_ID, "shortcutBarGap")}"></label></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Enregistrer les raccourcis</button></div>
          </section>
          <section class="rp-section rp-compact-card"><h3>Raccourcis clavier Foundry</h3>
            <p class="rp-help">Les 10 emplacements de la page courante et les commandes Page suivante / précédente sont disponibles dans <strong>Configurer les contrôles</strong> de Foundry. Les affectations de profils aux emplacements se font directement par glisser-déposer dans la barre de raccourcis.</p>
            <div class="rp-diagnostic"><span>Page active</span><strong>${getShortcutPage()} / 10</strong></div>
          </section>
        </div>
      </section>

      <section class="rp-config-tab-panel" data-config-tab-panel="system" role="tabpanel">
        <div class="rp-tab-scroll rp-card-grid">
          <section class="rp-section rp-compact-card"><h3>Microphone</h3>
            <label>Sensibilité : <span id="rp-sensitivity-value">${game.settings.get(MODULE_ID, "sensitivity")}</span>%<input name="sensitivity" type="range" min="1" max="100" value="${game.settings.get(MODULE_ID, "sensitivity")}"></label>
            <div class="rp-meter-label">Niveau : <span id="rp-meter-value">0.0000</span> · Seuil : <span id="rp-meter-threshold-value">0.0000</span></div><div id="rp-meter"><div id="rp-meter-fill"></div><div id="rp-meter-threshold"></div></div>
            <div class="rp-config-actions"><button data-action="saveSensitivity">Enregistrer</button><button data-action="toggleMicro"><i class="fas fa-microphone"></i> ${state.stream ? "Couper" : "Activer"}</button></div>
          </section>
          <section class="rp-section rp-compact-card"><h3>Préchargement</h3>
            <label class="rp-checkbox"><input name="preloadPortraits" type="checkbox" ${game.settings.get(MODULE_ID, "preloadPortraits") ? "checked" : ""}> Précharger les portraits <small class="rp-field-hint">Charge et décode les images avant leur première activation.</small></label><div class="rp-preload-progress" data-rp-preload-progress></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Enregistrer</button></div>
          </section>
          <section class="rp-section rp-compact-card"><h3>Diagnostic</h3>
            <div class="rp-diagnostic"><span>Synchronisation</span><strong id="rp-diagnostic-sync">${esc(state.sync.status)}</strong></div>
            <div class="rp-config-actions"><button data-action="testSpeaking"><i class="fas fa-comment-dots"></i> Tester parlant</button><button data-action="rebuild"><i class="fas fa-rotate"></i> Reconstruire HUD</button></div>
          </section>
        </div>
      </section>
    </div>`;

  const activateConfigTab = async (tab, { persist = true } = {}) => {
    const next = allowedConfigTabs.includes(tab) ? tab : "profiles";
    for (const button of panel.querySelectorAll("[data-config-tab]")) {
      const active = button.dataset.configTab === next;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
      button.tabIndex = active ? 0 : -1;
    }
    for (const tabPanel of panel.querySelectorAll("[data-config-tab-panel]")) {
      const active = tabPanel.dataset.configTabPanel === next;
      tabPanel.classList.toggle("active", active);
      tabPanel.hidden = !active;
    }
    if (persist && game.settings.get(MODULE_ID, "configActiveTab") !== next) await game.settings.set(MODULE_ID, "configActiveTab", next);
  };
  activateConfigTab(initialTab, { persist: false });

  const fields = {
    id: panel.querySelector('[name="id"]'), profileName: panel.querySelector('[name="profileName"]'), displayName: panel.querySelector('[name="displayName"]'),
    idleImage: panel.querySelector('[name="idleImage"]'), speakingImage: panel.querySelector('[name="speakingImage"]'), haloColor: panel.querySelector('[name="profileHaloColor"]'), haloPicker: panel.querySelector('[name="profileHaloPicker"]'), haloIntensity: panel.querySelector('[name="profileHaloIntensity"]'), haloSize: panel.querySelector('[name="profileHaloSize"]'), categorySelect: panel.querySelector('[name="categorySelect"]'), newCategory: panel.querySelector('[name="newCategory"]'), libraryFavorite: panel.querySelector('[name="libraryFavorite"]'), favoriteSlot: panel.querySelector('[name="favoriteSlot"]'), isNarrator: panel.querySelector('[name="isNarrator"]')
  };
  let selectedCategories = [];
  const renderSelectedCategories = () => {
    const wrap = panel.querySelector("[data-selected-categories]");
    if (!wrap) return;
    wrap.innerHTML = selectedCategories.length
      ? selectedCategories.map(c => `<span class="rp-category-chip">${esc(c)}<button type="button" data-remove-category="${esc(c)}" title="Retirer ${esc(c)}"><i class="fas fa-xmark"></i></button></span>`).join("")
      : '<span class="rp-category-empty">Aucune catégorie associée.</span>';
  };
  const addSelectedCategory = value => {
    const category = canonicalCategory(value);
    if (!category) return false;
    if (!selectedCategories.some(c => c.toLocaleLowerCase() === category.toLocaleLowerCase())) selectedCategories.push(category);
    selectedCategories = dedupeCategories(selectedCategories);
    renderSelectedCategories();
    return true;
  };
  const usedFavoriteSlots = (exceptProfileId = "") => new Set(getProfiles()
    .filter(p => p.id !== exceptProfileId)
    .map(p => Number(p.favoriteSlot || 0))
    .filter(n => Number.isInteger(n) && n >= 1 && n <= 100));
  const refreshFavoriteOptions = (profileId = "", preferredSlot = 0) => {
    const used = usedFavoriteSlots(profileId);
    const currentProfile = profileId ? getProfiles().find(p => p.id === profileId) : null;
    const currentSlot = Number(currentProfile?.favoriteSlot || preferredSlot || 0);
    const options = ['<option value="0">Aucun</option>'];
    for (let slot = 1; slot <= 100; slot++) {
      if (used.has(slot) && slot !== currentSlot) continue;
      options.push(`<option value="${slot}">Favori ${slot}${slot === currentSlot && currentSlot ? " (actuel)" : ""}</option>`);
    }
    fields.favoriteSlot.innerHTML = options.join("");
    fields.favoriteSlot.value = String(currentSlot && !used.has(currentSlot) ? currentSlot : (currentSlot && currentProfile ? currentSlot : 0));
  };
  const clear = () => {
    fields.id.value = ""; fields.profileName.value = ""; fields.displayName.value = ""; fields.idleImage.value = ""; fields.speakingImage.value = ""; fields.haloColor.value = defaultHaloColor(); fields.haloPicker.value = defaultHaloColor(); fields.haloIntensity.value = String(defaultHaloIntensity()); fields.haloSize.value = String(defaultHaloSize()); panel.querySelector("#rp-profile-halo-intensity-value").textContent = String(defaultHaloIntensity()); panel.querySelector("#rp-profile-halo-size-value").textContent = String(defaultHaloSize()); selectedCategories = []; renderSelectedCategories(); fields.categorySelect.value = ""; fields.newCategory.value = ""; fields.libraryFavorite.checked = false; refreshFavoriteOptions("", 0);
    if (fields.isNarrator) fields.isNarrator.checked = false;
    const defaults = emptyProfileAnimations();
    for (const [key, value] of Object.entries(defaults)) { const input = panel.querySelector(`[name="${key}"]`); if (!input) continue; if (input.type === "checkbox") input.checked = Boolean(value); else input.value = String(value); }
  };
  const load = id => {
    const profile = getProfiles().find(p => p.id === id); if (!profile) return;
    fields.id.value = profile.id; fields.profileName.value = profile.profileName || ""; fields.displayName.value = profile.displayName || ""; fields.idleImage.value = profile.idleImage || ""; fields.speakingImage.value = profile.speakingImage || ""; fields.haloColor.value = validHex(profile.haloColor) ? profile.haloColor : defaultHaloColor(); fields.haloPicker.value = fields.haloColor.value; fields.haloIntensity.value = String(normalizeHaloIntensity(profile.haloIntensity)); fields.haloSize.value = String(normalizeHaloSize(profile.haloSize)); panel.querySelector("#rp-profile-halo-intensity-value").textContent = fields.haloIntensity.value; panel.querySelector("#rp-profile-halo-size-value").textContent = fields.haloSize.value; selectedCategories = dedupeCategories(Array.isArray(profile.categories) ? profile.categories.map(canonicalCategory) : []); renderSelectedCategories(); fields.categorySelect.value = ""; fields.newCategory.value = ""; fields.libraryFavorite.checked = Boolean(profile.libraryFavorite); refreshFavoriteOptions(profile.id, Number(profile.favoriteSlot || 0));
    if (fields.isNarrator) fields.isNarrator.checked = Boolean(profile.isNarrator);
    const animations = profileAnimations(profile);
    for (const [key, value] of Object.entries(animations)) { const input = panel.querySelector(`[name="${key}"]`); if (!input) continue; if (input.type === "checkbox") input.checked = Boolean(value); else input.value = String(value); }
  };

  const configSearch = panel.querySelector("[data-config-profile-search]");
  const configCategory = panel.querySelector("[data-config-profile-category]");
  const applyConfigProfileFilter = () => {
    const q = (configSearch?.value || "").trim().toLowerCase();
    const category = configCategory?.value || "";
    let visible = 0;
    for (const button of panel.querySelectorAll("[data-edit-id]")) {
      const p = getProfiles().find(profile => profile.id === button.dataset.editId);
      const okQ = !q || (button.dataset.profileSearch || "").includes(q);
      const okCat = !category || (Array.isArray(p?.categories) && p.categories.some(c => c.toLocaleLowerCase() === category.toLocaleLowerCase()));
      button.hidden = !(okQ && okCat);
      if (!button.hidden) visible++;
    }
    const count = panel.querySelector("[data-config-profile-count]");
    if (count) count.textContent = `${profiles.length} profil${profiles.length > 1 ? "s" : ""} — ${visible} affiché${visible > 1 ? "s" : ""}`;
  };
  configSearch?.addEventListener("input", applyConfigProfileFilter);
  configCategory?.addEventListener("change", applyConfigProfileFilter);

  const refreshProfileSearchMetadata = () => {
    for (const button of panel.querySelectorAll("[data-edit-id]")) {
      const p = getProfiles().find(profile => profile.id === button.dataset.editId);
      if (!p) continue;
      button.dataset.profileSearch = `${p.profileName || ""} ${p.displayName || ""} ${(p.categories || []).join(" ")}`.toLowerCase();
    }
  };
  const renderCategoryManager = () => {
    const wrap = panel.querySelector("[data-category-manager]");
    if (!wrap) return;
    const items = getCategories();
    wrap.innerHTML = items.length ? items.map(c => `<div class="rp-category-manager-row" data-category-row="${esc(c)}"><input type="text" value="${esc(c)}" aria-label="Nom de la catégorie ${esc(c)}"><button type="button" data-action="renameCategory" data-category="${esc(c)}" title="Renommer"><i class="fas fa-pen"></i></button><button type="button" data-action="deleteCategory" data-category="${esc(c)}" title="Supprimer"><i class="fas fa-trash"></i></button></div>`).join("") : '<span class="rp-category-empty">Aucune catégorie créée.</span>';
  };
  const refreshCategoryControls = () => {
    const items = getCategories();
    const selectedCategory = fields.categorySelect.value;
    const filterCategory = configCategory?.value || "";
    fields.categorySelect.innerHTML = `<option value="">Choisir une catégorie existante…</option>${items.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}`;
    if (selectedCategory && items.some(c => categoryKey(c) === categoryKey(selectedCategory))) fields.categorySelect.value = items.find(c => categoryKey(c) === categoryKey(selectedCategory));
    if (configCategory) {
      configCategory.innerHTML = `<option value="">Toutes les catégories</option>${items.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}`;
      if (filterCategory && items.some(c => categoryKey(c) === categoryKey(filterCategory))) configCategory.value = items.find(c => categoryKey(c) === categoryKey(filterCategory));
    }
    renderCategoryManager();
    refreshProfileSearchMetadata();
    applyConfigProfileFilter();
  };
  renderCategoryManager();

  const sensitivityInput = panel.querySelector('[name="sensitivity"]');
  sensitivityInput.addEventListener("input", event => {
    const value = Number(event.target.value);
    state.sensitivityPreview = value;
    panel.querySelector("#rp-sensitivity-value").textContent = event.target.value;
    const previewThreshold = voiceThreshold(value, state.noiseFloor);
    state.lastThreshold = previewThreshold;
    updateMeter(state.lastLevel, previewThreshold);
  });
  fields.haloPicker.addEventListener("input", () => { fields.haloColor.value = fields.haloPicker.value; });
  fields.haloColor.addEventListener("input", () => { if (validHex(fields.haloColor.value)) fields.haloPicker.value = fields.haloColor.value; });
  fields.haloIntensity.addEventListener("input", () => { panel.querySelector("#rp-profile-halo-intensity-value").textContent = fields.haloIntensity.value; });
  fields.haloSize.addEventListener("input", () => { panel.querySelector("#rp-profile-halo-size-value").textContent = fields.haloSize.value; });
  const tempHaloPicker = panel.querySelector('[name="temporaryHaloPicker"]');
  const tempHaloColor = panel.querySelector('[name="temporaryHaloColor"]');
  const tempHaloIntensity = panel.querySelector('[name="temporaryHaloIntensity"]');
  const tempHaloSize = panel.querySelector('[name="temporaryHaloSize"]');
  tempHaloPicker?.addEventListener("input", () => { if (tempHaloColor) tempHaloColor.value = tempHaloPicker.value; });
  tempHaloColor?.addEventListener("input", () => { if (tempHaloPicker && validHex(tempHaloColor.value)) tempHaloPicker.value = tempHaloColor.value; });
  tempHaloIntensity?.addEventListener("input", () => { const el = panel.querySelector("#rp-temp-halo-intensity-value"); if (el) el.textContent = tempHaloIntensity.value; });
  tempHaloSize?.addEventListener("input", () => { const el = panel.querySelector("#rp-temp-halo-size-value"); if (el) el.textContent = tempHaloSize.value; });
  for (const input of panel.querySelectorAll('[name="portraitSize"],[name="gmPortraitSize"],[name="portraitGap"],[name="layout"],[name="showGMPortrait"],[name="showPlayerPortraits"],[name="showGMName"],[name="showPlayerNames"],[name="controlsLayout"],[name="controlsSize"],[name="controlsGap"],[name="shortcutBarVisible"],[name="shortcutBarLayout"],[name="shortcutBarSize"],[name="shortcutBarGap"],[name$="Enabled"],[name$="Intensity"],[name$="Speed"]')) input.addEventListener("input", () => previewAppearance(panel));

  panel.addEventListener("click", async event => {
    const requestedTab = event.target.closest("[data-config-tab]")?.dataset.configTab;
    if (requestedTab) { await activateConfigTab(requestedTab); return; }
    const favoriteColor = event.target.closest("[data-halo-favorite]")?.dataset.haloFavorite;
    if (favoriteColor && validHex(favoriteColor)) {
      fields.haloColor.value = favoriteColor.toLowerCase();
      fields.haloPicker.value = favoriteColor.toLowerCase();
      return;
    }
    const removeCategory = event.target.closest("[data-remove-category]")?.dataset.removeCategory;
    if (removeCategory) {
      selectedCategories = selectedCategories.filter(c => c.toLocaleLowerCase() !== removeCategory.toLocaleLowerCase());
      renderSelectedCategories();
      return;
    }
    const edit = event.target.closest("[data-edit-id]")?.dataset.editId;
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (edit) return load(edit);
    if (action === "addCategoryToProfile") {
      if (!fields.categorySelect.value) return ui.notifications.warn("Choisis d’abord une catégorie existante.");
      addSelectedCategory(fields.categorySelect.value);
      fields.categorySelect.value = "";
      return;
    }
    if (action === "createCategory") {
      const raw = normalizeCategoryLabel(fields.newCategory.value);
      if (!raw) return ui.notifications.warn("Indique un nom de catégorie.");
      const existing = getCategories().find(c => c.toLocaleLowerCase() === raw.toLocaleLowerCase());
      const category = existing || raw;
      if (!existing) await saveCategories([...getCategories(), category]);
      addSelectedCategory(category);
      refreshCategoryControls();
      fields.newCategory.value = "";
      if (existing) ui.notifications.info(`La catégorie « ${existing} » existe déjà et a été utilisée.`);
      else ui.notifications.info(`Catégorie « ${category} » créée.`);
      return;
    }
    if (action === "renameCategory") {
      const oldName = normalizeCategoryLabel(actionEl?.dataset.category || "");
      const row = actionEl?.closest("[data-category-row]");
      const requested = normalizeCategoryLabel(row?.querySelector("input")?.value || "");
      if (!oldName || !requested) return ui.notifications.warn("Indique un nom de catégorie valide.");
      const oldKey = categoryKey(oldName);
      const duplicate = getCategories().find(c => categoryKey(c) === categoryKey(requested) && categoryKey(c) !== oldKey);
      const target = duplicate || requested;
      const updatedProfiles = getProfiles().map(profile => ({
        ...profile,
        categories: dedupeCategories((profile.categories || []).map(c => categoryKey(c) === oldKey ? target : c))
      }));
      selectedCategories = dedupeCategories(selectedCategories.map(c => categoryKey(c) === oldKey ? target : c));
      const nextStored = dedupeCategories((state.categories || []).filter(c => categoryKey(c) !== oldKey).concat(target));
      await saveProfiles(updatedProfiles);
      await saveCategories(nextStored);
      renderSelectedCategories();
      refreshCategoryControls();
      ui.notifications.info(duplicate ? `Catégorie « ${oldName} » fusionnée avec « ${duplicate} ».` : `Catégorie renommée en « ${target} ».`);
      return;
    }
    if (action === "deleteCategory") {
      const oldName = normalizeCategoryLabel(actionEl?.dataset.category || "");
      if (!oldName) return;
      if (!window.confirm(`Supprimer la catégorie « ${oldName} » ? Les profils seront conservés.`)) return;
      const oldKey = categoryKey(oldName);
      const updatedProfiles = getProfiles().map(profile => ({
        ...profile,
        categories: dedupeCategories((profile.categories || []).filter(c => categoryKey(c) !== oldKey))
      }));
      selectedCategories = selectedCategories.filter(c => categoryKey(c) !== oldKey);
      await saveProfiles(updatedProfiles);
      await saveCategories((state.categories || []).filter(c => categoryKey(c) !== oldKey));
      renderSelectedCategories();
      refreshCategoryControls();
      ui.notifications.info(`Catégorie « ${oldName} » supprimée.`);
      return;
    }
    if (action === "close") { state.sensitivityPreview = null; renderHUD(); return panel.remove(); }
    if (action === "new") { await activateConfigTab("profiles"); return clear(); }
    if (action === "duplicateProfile") {
      const id = fields.id.value;
      if (!id) return ui.notifications.warn("Sélectionne d’abord un profil enregistré à dupliquer.");
      const copy = await duplicateProfile(id);
      if (!copy) return ui.notifications.warn("Impossible de trouver le profil à dupliquer.");
      panel.remove();
      showConfigPanel();
      return setTimeout(() => document.querySelector(`[data-edit-id="${CSS.escape(copy.id)}"]`)?.click(), 0);
    }
    if (action === "toggleMicro") { await toggleMicrophone(); await game.settings.set(MODULE_ID, "configActiveTab", "system"); panel.remove(); return showConfigPanel(); }
    if (action === "saveTemporaryAvatarDefaults") {
      if (!game.user.isGM) return;
      const color = tempHaloColor?.value?.trim() || "";
      if (!validHex(color)) return ui.notifications.warn("La couleur du halo temporaire doit être au format HEX, par exemple #50BEFF.");
      await game.settings.set(MODULE_ID, "temporaryHaloColor", color.toLowerCase());
      await game.settings.set(MODULE_ID, "temporaryHaloIntensity", normalizeHaloIntensity(tempHaloIntensity?.value));
      await game.settings.set(MODULE_ID, "temporaryHaloSize", normalizeHaloSize(tempHaloSize?.value));
      return ui.notifications.info("Réglages de l’avatar temporaire enregistrés.");
    }
    if (action === "saveSensitivity") {
      const sensitivity = Number(panel.querySelector('[name="sensitivity"]').value);
      await game.settings.set(MODULE_ID, "sensitivity", sensitivity);
      state.sensitivityPreview = null;
      state.lastThreshold = voiceThreshold(sensitivity, state.noiseFloor);
      updateMeter(state.lastLevel, state.lastThreshold);
      return ui.notifications.info("Sensibilité enregistrée.");
    }
    if (action === "saveAppearance") return saveAppearance(panel);
    if (action === "resetPositions") return resetHudPositions();
    if (action === "testSpeaking") return testSpeakingState();
    if (action === "rebuild") { rebuildUI(); return ui.notifications.info("Maskyma : HUD reconstruit."); }
    if (action === "saveProfile") {
      const list = [...getProfiles()];
      const id = fields.id.value || uid();
      const slot = Number(fields.favoriteSlot.value || 0);
      if (!fields.profileName.value.trim()) return ui.notifications.warn("Indique un nom de profil.");
      const profileHalo = fields.haloColor.value.trim();
      if (!validHex(profileHalo)) return ui.notifications.warn("La couleur du halo doit être au format HEX, par exemple #50BEFF.");
      const favoriteConflict = slot ? list.find(profile => profile.id !== id && Number(profile.favoriteSlot) === slot) : null;
      if (favoriteConflict) return ui.notifications.warn(`Le Favori ${slot} est déjà utilisé par « ${favoriteConflict.profileName || favoriteConflict.displayName} ».`);
      if (game.user.isGM && fields.isNarrator?.checked) for (const profile of list) profile.isNarrator = false;
      const existingIndex = list.findIndex(p => p.id === id);
      const profile = {
        id,
        profileName: fields.profileName.value.trim(),
        displayName: fields.displayName.value.trim() || fields.profileName.value.trim(),
        idleImage: fields.idleImage.value.trim(),
        speakingImage: fields.speakingImage.value.trim() || fields.idleImage.value.trim(),
        haloColor: profileHalo.toLowerCase(),
        haloIntensity: normalizeHaloIntensity(fields.haloIntensity.value),
        haloSize: normalizeHaloSize(fields.haloSize.value),
        categories: dedupeCategories(selectedCategories.map(canonicalCategory)),
        libraryFavorite: Boolean(fields.libraryFavorite.checked),
        order: existingIndex >= 0 ? (Number(list[existingIndex].order) || existingIndex) : list.length,
        favoriteSlot: slot,
        isNarrator: Boolean(game.user.isGM && fields.isNarrator?.checked),
        animations: {
          zoomEnabled: panel.querySelector('[name="zoomEnabled"]')?.checked ?? false, bounceEnabled: panel.querySelector('[name="bounceEnabled"]')?.checked ?? false, glowEnabled: panel.querySelector('[name="glowEnabled"]')?.checked ?? false, transitionEnabled: panel.querySelector('[name="transitionEnabled"]')?.checked ?? false,
          shakeEnabled: panel.querySelector('[name="shakeEnabled"]')?.checked ?? false, popEnabled: panel.querySelector('[name="popEnabled"]')?.checked ?? false, tiltEnabled: panel.querySelector('[name="tiltEnabled"]')?.checked ?? false, slideEnabled: panel.querySelector('[name="slideEnabled"]')?.checked ?? false, breathingEnabled: panel.querySelector('[name="breathingEnabled"]')?.checked ?? false, floatEnabled: panel.querySelector('[name="floatEnabled"]')?.checked ?? false, glowPulseEnabled: panel.querySelector('[name="glowPulseEnabled"]')?.checked ?? false,
          ...Object.fromEntries(PROFILE_ANIMATION_KEYS.flatMap(a => [[`${a}Intensity`, clamp(panel.querySelector(`[name="${a}Intensity"]`)?.value ?? 50, 0, 100)], [`${a}Speed`, clamp(panel.querySelector(`[name="${a}Speed"]`)?.value ?? 100, 25, 300)]]))
        }
      };
      if (existingIndex >= 0) list[existingIndex] = profile; else list.push(profile);
      // Preserve both independent scroll positions before any async refresh/rerender work.
      const profileListScrollTop = panel.querySelector(".rp-profile-list-scroll")?.scrollTop ?? 0;
      const profileEditorScrollTop = panel.querySelector(".rp-profile-editor")?.scrollTop ?? 0;
      const systemGridScrollTop = panel.querySelector('[data-config-tab-panel="system"] .rp-tab-scroll')?.scrollTop ?? 0;
      await saveCategories([...getCategories(), ...profile.categories]);
      await saveProfiles(list);
      if (profile.id === getActiveProfileId() || profile.isNarrator) await applyProfileAnimations(profile);
      if (profile.isNarrator) await setActiveProfileId(profile.id);
      await prepareAndAnnounceConfig();
      if (game.settings.get(MODULE_ID, "preloadPortraits")) preloadProfileImages(profile).catch(() => {});
      panel.remove(); showConfigPanel(profile.id, profileListScrollTop, profileEditorScrollTop, systemGridScrollTop);
      return ui.notifications.info("Profil enregistré.");
    }
    if (action === "deleteProfile") {
      const id = fields.id.value; if (!id) return;
      let list = [...getProfiles()];
      const profile = list.find(p => p.id === id);
      if (game.user.isGM && profile?.isNarrator) return ui.notifications.warn("Définis d’abord un autre profil Narrateur.");
      list = list.filter(p => p.id !== id);
      await saveProfiles(list);
      const cleanedPages = normalizeShortcutPages(state.shortcutPages).map(page => page.map(profileId => profileId === id ? null : profileId));
      await saveShortcutPages(cleanedPages);
      if (getActiveProfileId() === id) await setActiveProfileId((game.user.isGM ? list.find(p => p.isNarrator)?.id : null) || list[0]?.id || "");
      await prepareAndAnnounceConfig();
      panel.remove(); showConfigPanel();
    }
  });
  document.body.appendChild(panel);
  if (profileScrollTop !== null || editorScrollTop !== null || systemScrollTop !== null) {
    requestAnimationFrame(() => {
      const list = panel.querySelector(".rp-profile-list-scroll"); if (list && profileScrollTop !== null) list.scrollTop = Number(profileScrollTop) || 0;
      const editor = panel.querySelector(".rp-profile-editor"); if (editor && editorScrollTop !== null) editor.scrollTop = Number(editorScrollTop) || 0;
      const systemGrid = panel.querySelector('[data-config-tab-panel="system"] .rp-tab-scroll'); if (systemGrid && systemScrollTop !== null) systemGrid.scrollTop = Number(systemScrollTop) || 0;
    });
  }
  updatePortraitPreloadProgress();
  applySavedWindowSize(panel, "configWindowSize", { minWidth: 760, minHeight: 560 });
  makeResizableWindow(panel, panel.querySelector(".rp-resize-handle"), "configWindowSize", { minWidth: 760, minHeight: 560 });
  renderSelectedCategories();
  applyConfigProfileFilter();
  updateMeter(state.lastLevel, voiceThreshold(Number(panel.querySelector('[name="sensitivity"]').value), state.noiseFloor));
  // Opening the menu starts on a clean new profile, unless we intentionally reopen a just-saved profile.
  if (initialProfileId) load(initialProfileId); else clear();
}
function showConfigPanel(...args) { return (CURRENT_LANGUAGE === "fr" ? showConfigPanelFR : showConfigPanelEN)(...args); }

function previewAppearance(panel) {
  const hud = document.getElementById("rp-hud"); if (!hud) return;
  const size = clamp(panel.querySelector('[name="portraitSize"]').value, 80, 400);
  const gmSize = clamp(panel.querySelector('[name="gmPortraitSize"]')?.value || size, 80, 400);
  const showGMName = panel.querySelector('[name="showGMName"]')?.checked ?? true;
  const showPlayerNames = panel.querySelector('[name="showPlayerNames"]')?.checked ?? true;
  const showGMPortrait = panel.querySelector('[name="showGMPortrait"]')?.checked ?? true;
  const showPlayerPortraits = panel.querySelector('[name="showPlayerPortraits"]')?.checked ?? true;
  const gap = clamp(panel.querySelector('[name="portraitGap"]').value, 0, 80);
  const layout = panel.querySelector('[name="layout"]').value;
  const controlsLayout = panel.querySelector('[name="controlsLayout"]')?.value || "horizontal";
  const controls = document.getElementById("rp-controls");
  const shortcuts = document.getElementById("rp-shortcuts");
  hud.style.setProperty("--rp-size", `${size}px`);
  hud.style.setProperty("--rp-gm-size", `${gmSize}px`);
  hud.style.setProperty("--rp-gap", `${gap}px`);
  hud.querySelectorAll(".rp-player-card").forEach(card => { card.style.setProperty("--rp-card-size", `${size}px`); card.style.display = showPlayerPortraits ? "" : "none"; });
  hud.querySelectorAll(".rp-gm-card").forEach(card => { card.style.setProperty("--rp-card-size", `${gmSize}px`); card.style.display = showGMPortrait ? "" : "none"; });
  hud.querySelectorAll(".rp-player-card .rp-name").forEach(name => name.style.display = showPlayerNames ? "" : "none");
  hud.querySelectorAll(".rp-gm-card .rp-name").forEach(name => name.style.display = showGMName ? "" : "none");
  const floatingGM = document.getElementById("rp-gm-detached");
  if (floatingGM) {
    floatingGM.style.setProperty("--rp-size", `${gmSize}px`);
    floatingGM.style.setProperty("--rp-gm-size", `${gmSize}px`);
    floatingGM.querySelectorAll(".rp-gm-card").forEach(card => card.style.setProperty("--rp-card-size", `${gmSize}px`));
    floatingGM.querySelectorAll(".rp-name").forEach(name => name.style.display = showGMName ? "" : "none");
  }
  hud.style.setProperty("--rp-portrait-overlap", `${Math.round(size * 0.14)}px`);
  hud.classList.toggle("rp-layout-vertical", layout === "vertical");
  hud.classList.toggle("rp-layout-horizontal", layout !== "vertical");
  hud.classList.toggle("rp-no-zoom", !panel.querySelector('[name="zoomEnabled"]').checked);
  hud.classList.toggle("rp-no-bounce", !panel.querySelector('[name="bounceEnabled"]').checked);
  hud.classList.toggle("rp-no-glow", !panel.querySelector('[name="glowEnabled"]').checked);
  hud.classList.toggle("rp-no-transition", !panel.querySelector('[name="transitionEnabled"]').checked);
  if (controls) {
    const controlsSize = clamp(panel.querySelector('[name="controlsSize"]')?.value || 36, 28, 72);
    const controlsGap = clamp(panel.querySelector('[name="controlsGap"]')?.value || 4, 0, 30);
    controls.style.setProperty("--rp-control-size", `${controlsSize}px`);
    controls.style.setProperty("--rp-control-gap", `${controlsGap}px`);
    controls.classList.toggle("rp-controls-vertical", controlsLayout === "vertical");
    controls.classList.toggle("rp-controls-horizontal", controlsLayout !== "vertical");
  }
  const shortcutVisible = panel.querySelector('[name="shortcutBarVisible"]')?.checked ?? true;
  const shortcutLayout = panel.querySelector('[name="shortcutBarLayout"]')?.value === "vertical" ? "vertical" : "horizontal";
  if (shortcuts) {
    const shortcutSize = clamp(panel.querySelector('[name="shortcutBarSize"]')?.value || 58, 36, 100);
    const shortcutGap = clamp(panel.querySelector('[name="shortcutBarGap"]')?.value || 3, 0, 30);
    shortcuts.style.setProperty("--rp-shortcut-size", `${shortcutSize}px`);
    shortcuts.style.setProperty("--rp-shortcut-gap", `${shortcutGap}px`);
    shortcuts.style.display = shortcutVisible ? "flex" : "none";
    shortcuts.classList.toggle("rp-shortcuts-vertical", shortcutLayout === "vertical");
    shortcuts.classList.toggle("rp-shortcuts-horizontal", shortcutLayout !== "vertical");
  }
}
async function saveAppearance(panel) {
  const values = {
    portraitSize: clamp(panel.querySelector('[name="portraitSize"]').value, 80, 400),
    gmPortraitSize: clamp(panel.querySelector('[name="gmPortraitSize"]')?.value || panel.querySelector('[name="portraitSize"]').value, 80, 400),
    showGMPortrait: panel.querySelector('[name="showGMPortrait"]')?.checked ?? true,
    showPlayerPortraits: panel.querySelector('[name="showPlayerPortraits"]')?.checked ?? true,
    showGMName: panel.querySelector('[name="showGMName"]')?.checked ?? true,
    showPlayerNames: panel.querySelector('[name="showPlayerNames"]')?.checked ?? true,
    portraitGap: clamp(panel.querySelector('[name="portraitGap"]').value, 0, 80),
    gmCrossfadeDuration: clamp(panel.querySelector('[name="gmCrossfadeDuration"]')?.value ?? 350, 100, 1500),
    preloadPortraits: panel.querySelector('[name="preloadPortraits"]')?.checked ?? true,
    layout: panel.querySelector('[name="layout"]').value === "vertical" ? "vertical" : "horizontal",
    controlsLayout: panel.querySelector('[name="controlsLayout"]').value === "vertical" ? "vertical" : "horizontal",
    controlsSize: clamp(panel.querySelector('[name="controlsSize"]').value, 28, 72),
    controlsGap: clamp(panel.querySelector('[name="controlsGap"]').value, 0, 30),
    shortcutBarVisible: panel.querySelector('[name="shortcutBarVisible"]').checked,
    shortcutBarLayout: panel.querySelector('[name="shortcutBarLayout"]').value === "vertical" ? "vertical" : "horizontal",
    shortcutBarSize: clamp(panel.querySelector('[name="shortcutBarSize"]').value, 36, 100),
    shortcutBarGap: clamp(panel.querySelector('[name="shortcutBarGap"]').value, 0, 30),
    zoomEnabled: panel.querySelector('[name="zoomEnabled"]').checked,
    bounceEnabled: panel.querySelector('[name="bounceEnabled"]').checked,
    glowEnabled: panel.querySelector('[name="glowEnabled"]').checked,
    transitionEnabled: panel.querySelector('[name="transitionEnabled"]').checked,
    shakeEnabled: panel.querySelector('[name="shakeEnabled"]').checked, popEnabled: panel.querySelector('[name="popEnabled"]').checked, tiltEnabled: panel.querySelector('[name="tiltEnabled"]').checked, slideEnabled: panel.querySelector('[name="slideEnabled"]').checked,
    breathingEnabled: panel.querySelector('[name="breathingEnabled"]').checked, floatEnabled: panel.querySelector('[name="floatEnabled"]').checked, glowPulseEnabled: panel.querySelector('[name="glowPulseEnabled"]').checked,
    ...Object.fromEntries(["zoom","bounce","shake","pop","tilt","slide","breathing","float","glowPulse"].flatMap(a => [[`${a}Intensity`, clamp(panel.querySelector(`[name="${a}Intensity"]`)?.value ?? 50, 0, 100)], [`${a}Speed`, clamp(panel.querySelector(`[name="${a}Speed"]`)?.value ?? 100, 25, 300)]]))
  };
  for (const [key, value] of Object.entries(values)) await game.settings.set(MODULE_ID, key, value);
  rebuildUI();
  ui.notifications.info(L("Maskyma display settings saved.", "Affichage Maskyma enregistré."));
}

function registerLifecycleHooks() {
  if (state.lifecycleHooks.length) return;
  const add = (name, fn) => { const id = Hooks.on(name, fn); state.lifecycleHooks.push([name, id]); };
  add("canvasReady", () => {
    const shortcutMissing = game.settings.get(MODULE_ID, "shortcutBarVisible") && !document.getElementById("rp-shortcuts");
    if (!document.getElementById("rp-hud") || !document.getElementById("rp-controls") || shortcutMissing) rebuildUI();
    else applySavedPositions();
    // Foundry v14 may finish rebuilding the interface after canvasReady.
    // Ensure the shortcut bar survives that final DOM pass.
    setTimeout(() => {
      if (game.settings.get(MODULE_ID, "shortcutBarVisible") && !document.getElementById("rp-shortcuts")) createShortcutBar();
    }, 1000);
  });
  add("userConnected", (user, connected) => {
    if (!connected) {
      state.users.delete(user.id);
      state.sync.peers.delete(user.id);
      for (const key of state.socketActivity.keys()) if (key.startsWith(`${user.id}:`)) state.socketActivity.delete(key);
      renderHUD();
    } else requestConfigs();
  });
  window.addEventListener("resize", applySavedPositions);
  window.addEventListener("beforeunload", destroyRuntime, { once: true });
}
function destroyRuntime() {
  if (state.destroyed) return;
  state.destroyed = true;
  stopMicrophone(false);
  if (state.sync.timer) clearInterval(state.sync.timer);
  state.sync.timer = null;
  if (state.previewTimer) clearTimeout(state.previewTimer);
  state.previewTimer = null;
  cleanupDragging();
  state.socketActivity.clear();
  removeUI();
  window.removeEventListener("resize", applySavedPositions);
  for (const [name, id] of state.lifecycleHooks.splice(0)) Hooks.off(name, id);
  if (state.socketRegistered && game.socket?.off) {
    try { game.socket.off(SOCKET, onSocket); } catch {}
    state.socketRegistered = false;
  }
}
