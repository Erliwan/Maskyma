import {showSpeech,linkedActor,watchImageSize} from './maskyma-portrait-transition.mjs';
import {motionVariables} from './maskyma-motion.mjs';
import { showImagePicker } from "./maskyma-compatibility.mjs";
import {preparePortraitMask} from './maskyma-spectral-hd.mjs';
import {installConfigDraft} from './maskyma-config-draft.mjs';
import {createLivePortraitDraft} from './maskyma-live-draft.mjs';
import {warmMenuAssets} from './maskyma-banner-assets.mjs';
import {renderExpressionBar} from './maskyma-expression-bar.mjs';
import { getMaskymaLanguage } from "./maskyma-language.mjs";
import { isExpressionChange, renderExpressionCrossfade, clearExpressionCrossfades } from "./maskyma-expression-fade.mjs";
import { expressionRoot, expressionFamily, expressionAllowed } from "./maskyma-expressions.mjs";
import { createTokenSelection, sourceActor, excludedActorIds, tokenExcluded, profileExcluded } from "./maskyma-token-selection.mjs";
import { uid, esc, clamp, cloneData, validHex, normalizeCategoryLabel, categoryKey, dedupeCategories, sanitizeSocketText, sanitizePortraitSource, isAnimatedImageCandidate } from "./utils.mjs";
// Maskyma Core 1.2 — unified runtime
// Phase 2: shared behavior code with localized UI renderers.
function L(en, fr) { return CURRENT_LANGUAGE === "fr" ? fr : en; }

const MODULE_ID = "reactive-portraits";
const CURRENT_LANGUAGE = getMaskymaLanguage();
const LANGUAGE_STORAGE_KEY = "maskyma.language";
const SOCKET = `module.${MODULE_ID}`;
const NARRATOR_ID = "narrator";
const TEMPORARY_TEMPLATE_ID = "maskyma-temporary-template";
const MYSTERY = "icons/svg/mystery-man.svg";
let tokenSelection;
let portraitActivationRevision = 0;
let installedVersion = "";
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
  voiceSamples: null,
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
  pendingPortraits: new Map(),
  microphoneRequest: null,
  microphoneRevision: 0,
  socketRegistered: false,
  sync: { status: "local", lastPong: 0, peers: new Set(), timer: null },
  dragCleanup: [],
  lifecycleHooks: [],
  destroyed: false,
  sensitivityPreview: null,
  socketActivity: new Map()
};

Hooks.once("init", () => {
  void warmMenuAssets();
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
  registerSetting("restartSpeech", L("Restart speaking images","Relancer les images parlantes"), Boolean, true, false);
  registerSetting("preloadPortraits", L("Preload portraits and expressions", "Précharger les portraits et expressions"), Boolean, true, false, { onChange: value => { if (value) schedulePortraitPreload(); else clearPortraitPreloadCache(); } });
  registerSetting("hudPosition", L("Legacy HUD position", "Ancienne position du HUD"), String, "bottom-center", false);

  // v2.1 client-only HUD preferences.
  registerSetting("layout", L("Portrait orientation", "Orientation des portraits"), String, "horizontal", false, { onChange: renderHUD });
  registerSetting("controlsLayout", L("Control bar orientation", "Orientation de la barre de commandes"), String, "horizontal", false, { onChange: rebuildUI });
  registerSetting("portraitGap", L("Portrait spacing", "Espacement des portraits"), Number, 18, false, { onChange: renderHUD });
  registerSetting("zoomEnabled", L("Animation: zoom", "Animation : zoom"), Boolean, false, false);
  registerSetting("bounceEnabled", L("Animation: bounce", "Animation : rebond"), Boolean, false, false);
  registerSetting("glowEnabled", L("Animation: halo", "Animation : halo"), Boolean, false, false);
  registerSetting("transitionEnabled", L("Animation: transition", "Animation : transition"), Boolean, true, false);
  // Legacy client settings mirror the profile. Repaint once when its config is ready.
  registerSetting("shakeEnabled", L("Animation: shake", "Animation : secousse"), Boolean, false, false);
  registerSetting("popEnabled", L("Animation: pop", "Animation : impulsion"), Boolean, false, false);
  registerSetting("tiltEnabled", L("Animation: tilt", "Animation : inclinaison"), Boolean, false, false);
  registerSetting("slideEnabled", L("Animation: slide", "Animation : glissement"), Boolean, false, false);
  registerSetting("breathingEnabled", L("Animation: breathing", "Animation : respiration"), Boolean, false, false);
  registerSetting("floatEnabled", L("Animation: float", "Animation : flottement"), Boolean, false, false);
  registerSetting("glowPulseEnabled", L("Animation: glow pulse", "Animation : pulsation lumineuse"), Boolean, false, false);
  registerSetting("glowPulseColor", L("Glow Pulse color", "Couleur de la pulsation lumineuse"), String, "#50beff", false);
  for (const animation of ["zoom","bounce","shake","pop","tilt","slide","breathing","float","glowPulse"]) {
    if (CURRENT_LANGUAGE === "fr") { registerSetting(`${animation}Intensity`, `Intensité : ${animation}`, Number, 50, false); } else { registerSetting(`${animation}Intensity`, `Intensity: ${animation}`, Number, 50, false); }
    if (CURRENT_LANGUAGE === "fr") { registerSetting(`${animation}Speed`, `Vitesse : ${animation}`, Number, 100, false); } else { registerSetting(`${animation}Speed`, `Speed: ${animation}`, Number, 100, false); }
  }
  // Legacy global halo retained only for migration to per-profile colors.
  registerSetting("haloColor", L("Legacy global halo color", "Ancienne couleur globale du halo"), String, "#50beff", false);
  registerSetting("placementMode", L("HUD placement mode", "Mode placement du HUD"), Boolean, false, false, { onChange: rebuildUI });
  registerSetting("portraitsCoords", L("Custom portrait position", "Position personnalisée des portraits"), String, "", false, { onChange: applySavedPositions });
  registerSetting("controlsCoords", L("Custom controls position", "Position personnalisée des commandes"), String, "", false, { onChange: applySavedPositions });
  registerSetting("shortcutCoords", L("Custom shortcut bar position", "Position personnalisée de la barre de raccourcis"), String, "", false, { onChange: applySavedPositions });
  registerSetting("expressionBarVisible", L("Show expression bar", "Afficher la barre d’expressions"), Boolean, false, false, {onChange: renderExpressionShortcuts});
  registerSetting("expressionCoords", L("Expression bar position", "Position de la barre d’expressions"), String, "", false, {onChange: positionExpressionShortcuts});
  registerSetting("shortcutBarVisible", L("Show shortcut bar", "Afficher la barre de raccourcis"), Boolean, true, false, { onChange: rebuildUI });
  registerSetting("shortcutBarLayout", L("Shortcut bar orientation", "Orientation de la barre de raccourcis"), String, "horizontal", false, { onChange: rebuildUI });
  registerSetting("shortcutBarSize", L("Shortcut size", "Taille des raccourcis"), Number, 58, false, { onChange: renderShortcutBar });
  registerSetting("shortcutBarGap", L("Shortcut spacing", "Espacement des raccourcis"), Number, 3, false, { onChange: renderShortcutBar });
  registerSetting("controlsSize", L("Control button size", "Taille des boutons de commande"), Number, 36, false, { onChange: rebuildUI });
  registerSetting("controlsGap", L("Control button spacing", "Espacement des boutons de commande"), Number, 4, false, { onChange: rebuildUI });
  registerSetting("shortcutPage", L("Active shortcut bar page", "Page active de la barre de raccourcis"), Number, 1, false, { onChange: renderShortcutBar });
  // Maskyma v1.0.0 — tailles de fenêtres et ordre local des portraits.
  registerSetting("configWindowCoords", L("Configuration window position", "Position de la fenêtre de configuration"), String, "", false);
  registerSetting("configWindowSize", L("Configuration window size", "Taille de la fenêtre de configuration"), String, "", false);
  registerSetting("configActiveTab", L("Last Maskyma control panel tab", "Dernier onglet du panneau Maskyma"), String, "profiles", false);
  registerSetting("profilesWindowSize", L("Profile library window size", "Taille de la bibliothèque de profils"), String, "", false);
  registerSetting("portraitOrder", L("Local portrait order", "Ordre local des portraits"), String, "[]", false, { onChange: renderHUD });

  registerSetting("autoTokenPortrait", L("Activate portrait on token selection (GM)", "Activer le portrait à la sélection du token (MJ)"), Boolean, false, false, { onChange: () => { refreshTokenAutoButtons(); tokenSelection?.schedule(); } });
  registerSetting("narratorButtonCoords", L("Narrator button position", "Position du bouton Narrateur"), String, "", false);
  registerSetting("excludedAvatarActors", L("Actors excluded from GM avatars", "Acteurs exclus des avatars MJ"), Array, [], false, { scope: "world", onChange: () => {
    refreshAvatarExclusions();
    if (game.user?.isGM) {
      const current = getActiveProfile();
      if (avatarProfileExcluded(current)) activateNarrator({ notify: false });
      tokenSelection?.schedule();
    }
  } });
  registerSetting("narratorLocked", L("Lock Narrator", "Verrouiller le narrateur"), Boolean, false, false, { onChange: () => { refreshTokenAutoButtons(); tokenSelection?.schedule(); } });
  // v2.4 temporary-avatar defaults. These are personal GM preferences and do not alter saved profiles.
  registerSetting("temporaryHaloColor", L("Temporary avatar halo color", "Couleur du halo des avatars temporaires"), String, "#50beff", false);
  registerSetting("temporaryHaloIntensity", L("Temporary avatar halo intensity", "Intensité du halo des avatars temporaires"), Number, DEFAULT_HALO_INTENSITY, false);
  registerSetting("temporaryHaloSize", L("Temporary avatar halo size", "Taille du halo des avatars temporaires"), Number, DEFAULT_HALO_SIZE, false);



  registerKeybindings();

  const api = {
    // Profiles
    activateProfile: (profileId) => activateProfile(profileId, { notify: false }),
    getExpressionContext, replayAppearance,
    activateExpression,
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
    useHoveredToken: () => useHoveredToken({ notify: false }),
    useToken: (token) => activateTokenAvatar(token, { notify: false }),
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
  document.documentElement.dataset.maskymaTheme = "opera";
  void warmMenuAssets();
  void refreshInstalledVersion();
  loadPortraitVisibility();
  await loadPersonalProfileData();
  await migrateProfiles();
  registerSocketOnce();
  registerLifecycleHooks();
  tokenSelection = createTokenSelection({ game, canvas, hooks: Hooks, moduleId: MODULE_ID,
    onChange: () => { renderExpressionShortcuts(); emitPublicHook("expressionContextChanged", {userId:game.user.id}); }, profiles: getProfiles, activateProfile, activateToken: activateTokenAvatar, activateNarrator,
    reportError: error => { console.error("Maskyma | Token portrait", error); ui.notifications.error(L("Could not activate the token portrait.", "Impossible d’activer le portrait du token.")); }
  });
  rebuildUI();
  // Foundry can rebuild parts of the interface just after ready. Re-render
  // the shortcut bar once the initial layout has settled so it cannot vanish.
  await prepareAndAnnounceConfig();
  requestConfigs();
  startSyncHeartbeat();
  if (game.settings.get(MODULE_ID, "preloadPortraits")) schedulePortraitPreload();
  // Try to restore the user's preferred microphone state. Browsers may still
  // require a one-time permission gesture; in that case the regular HUD button remains available.
  if (game.settings.get(MODULE_ID, "microphoneEnabled")) {
    const revision = state.microphoneRevision;
    setTimeout(() => {
      if (!state.destroyed && revision === state.microphoneRevision && game.settings.get(MODULE_ID, "microphoneEnabled")) {
        void startMicrophone({ silent: true });
      }
    }, 350);
  }
  tokenSelection?.schedule();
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
  register("hoveredToken", L("Use hovered token as temporary avatar", "Utiliser le token survolé comme avatar temporaire"), () => useHoveredToken({ notify: false }), true);

  register("replayAppearance", L("Replay appearance","Rejouer l’apparition"), replayAppearance);
  register("resetHudPositions", L("Reset HUD positions", "Réinitialiser les positions du HUD"), resetHudPositions);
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
  return installedVersion || String(game.modules?.get?.(MODULE_ID)?.version || "1.3.5");
}
async function refreshInstalledVersion() {
  try {
    const response = await fetch(new URL("../module.json", import.meta.url), {cache:"no-store"});
    if (!response.ok) return;
    const manifest = await response.json();
    if (manifest.id !== MODULE_ID || !manifest.version) return;
    installedVersion = String(manifest.version);
    for (const brand of document.querySelectorAll(".rp-maskyma-brand")) {
      brand.setAttribute("aria-label", "Maskyma V" + installedVersion);
      brand.querySelector(".rp-maskyma-version-text").textContent = "V" + installedVersion;
    }
  } catch (error) {
    console.debug("Maskyma: using Foundry module version", error);
  }
}
function maskymaBrandHTML() {
  const version = esc(getModuleVersion());
  return `<div class="rp-maskyma-brand" aria-label="Maskyma V${version}">
    <img class="rp-maskyma-logo" src="modules/${MODULE_ID}/assets/maskyma-official.webp" alt="${L("Official Maskyma logo", "Logo officiel Maskyma")}">
    <div class="rp-maskyma-name">Maskyma</div>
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
let expressionPreloadKey = "";
let expressionQueue = [];
let expressionWorkers = 0;

// Follow the selected character even when the expression bar is hidden.
// Keep at most two priority jobs and share their promises with activation.
function prioritizeExpressions(expressions) {
  if (!game.settings.get(MODULE_ID, "preloadPortraits")) return;
  const key = JSON.stringify(expressions.map(p => [p.id, p.idleImage, p.speakingImage]));
  if (key === expressionPreloadKey) return;
  expressionPreloadKey = key;
  expressionQueue = expressions.length > 1 ? expressions.slice() : [];
  function pump() {
    while (expressionWorkers < 2 && expressionQueue.length) {
      expressionWorkers++;
      preloadProfileImages(expressionQueue.shift()).catch(() => false).finally(() => {
        expressionWorkers--;
        pump();
      });
    }
  }
  pump();
}

function clearPortraitPreloadCache() {
  expressionPreloadKey = "";
  expressionQueue = [];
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
      // Keep animated candidates bounded. The displayed pair stays live in the HUD.
      if (isAnimatedImageCandidate(src)) {
        const animated = [...portraitPreloadImages.keys()].filter(isAnimatedImageCandidate);
        if (animated.length >= 8) {
          portraitPreloadImages.delete(animated[0]);
          portraitPreloadCache.delete(animated[0]);
          state.imageCache.delete(animated[0]);
        }
      }
      portraitPreloadImages.set(src, img);
      if (!state.imageCache.has(src)) state.imageCache.set(src, Promise.resolve({ ok: true, url: src }));
      // Force one compositor pass off-screen. This is especially useful for animated WebP/GIF.
      try {
        const warm = img;
        warm.alt = ""; warm.setAttribute("aria-hidden", "true");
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
  const forget = () => {
    if (portraitPreloadCache.get(src) === promise) portraitPreloadCache.delete(src);
  };
  promise.then(ok => { if (!ok) forget(); }, forget);
  return promise;
}
async function preloadProfileImages(profile) {
  if (!profile || !game.settings.get(MODULE_ID, "preloadPortraits")) return false;
  const idle = String(profile.idleImage || "").trim();
  const speaking = String(profile.speakingImage || idle).trim();
  if (speaking === idle) return preloadPortraitUrl(idle);
  const results = await Promise.all([preloadPortraitUrl(idle), preloadPortraitUrl(speaking)]);
  return results.every(Boolean);
}
function prioritizedProfilesForPreload() {
  const profiles = getProfiles();
  const byId = new Map(profiles.map(p => [p.id, p]));
  const ids = expressionFamily(profiles, getActiveProfile()).map(p => p.id);
  // Keep the family's original order, then shortcuts, favorites and the remaining portraits.
  const queued = new Set(ids);
  const enqueue = id => {
    if (queued.has(id)) return;
    queued.add(id);
    ids.push(id);
  };
  for (const page of normalizeShortcutPages(state.shortcutPages || [])) {
    for (const id of page) if (id && byId.has(id)) enqueue(id);
  }
  for (const p of profiles) if (Number(p.favoriteSlot || 0) > 0 || p.libraryFavorite) enqueue(p.id);
  for (const p of profiles) enqueue(p.id);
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
    while (index < queue.length && count < 2 && (!deadline || (deadline.didTimeout && count === 0) || deadline.timeRemaining() > 4)) {
      await preloadProfileImages(queue[index++]);
      if (generation !== portraitPreloadGeneration) return;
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

// Library-card framing is independent of the original portrait and HUD image.
function libraryFraming(profile) {
  const f = profile?.libraryFraming || {};
  return { zoom: clamp(Number(f.zoom) || 100, 100, 300), x: clamp(Number(f.x) || 50, 0, 100), y: clamp(Number(f.y) || 32, 0, 100) };
}
function libraryFramingStyle(profile) {
  const f = libraryFraming(profile);
  return `object-position:${f.x}% ${f.y}%;transform:scale(${f.zoom / 100});transform-origin:${f.x}% ${f.y}%;`;
}
function getExpressionContext() {
  const active = getActiveProfile();
  const selected = tokenSelection?.playerProfile ? tokenSelection.playerProfile(active) : active;
  const root = expressionRoot(getProfiles(), selected);
  return {characterId: root?.id || "", revision: tokenSelection?.revision() ?? 0,
    activeId: active?.id || "", expressions: tokenSelection?.busy() ? [] : expressionFamily(getProfiles(), selected)};
}
async function activateExpression(profileId, characterId, revision) {
  const valid = () => !tokenSelection?.busy() && Number(revision) === (tokenSelection?.revision() ?? 0)
    && expressionAllowed(getProfiles(), tokenSelection?.playerProfile ? tokenSelection.playerProfile(getActiveProfile()) : getActiveProfile(), profileId, characterId);
  if (!valid()) return false;
  return activateProfile(profileId, {notify:false, isCurrent:valid});
}
async function createExpression(parentId, name) {
  const parent = getProfiles().find(p => p.id === parentId && !p.parentProfileId);
  if (!parent || !String(name).trim()) return null;
  const copy = {...structuredClone(parent), id:uid(), parentProfileId:parent.id,
    profileName:String(name).trim().slice(0,120), isNarrator:false, favoriteSlot:0, libraryFavorite:false};
  const layers = game.user.getFlag(MODULE_ID, "ambientBackgroundAnimations") || {};
  // Copy effect layers, never share mutable settings between expressions.
  const related = layers[parent.id] ? {ambientBackgroundAnimations: {[copy.id]: structuredClone(layers[parent.id])}} : {};
  await saveProfiles([...getProfiles(), copy], related);
  return copy;
}
function installExpressionEditor(panel) {
  const editor = panel.querySelector('.rp-profile-editor'); if (!editor) return;
  editor.querySelector('.rp-editor-tabs').insertAdjacentHTML('beforeend', `<button type="button" data-editor-tab="expressions" aria-selected="false">Expressions</button>`);
  editor.insertAdjacentHTML('beforeend', `<div class="rp-editor-tab-panel rp-expression-panel" data-editor-tab-panel="expressions" hidden></div>`);
  const section = editor.querySelector('.rp-expression-panel');
  editor.querySelector('.rp-profile-actions')?.before(section);
  const render = () => {
    const id = editor.querySelector('[name="id"]').value;
    const selected = getProfiles().find(p => p.id === id);
    const root = expressionRoot(getProfiles(), selected);
    const narratorField = editor.querySelector('[name="isNarrator"]');
    if (narratorField && id !== TEMPORARY_TEMPLATE_ID) narratorField.disabled = Boolean(selected?.parentProfileId);
    if (!root) { section.innerHTML = `<p>${L("Save a character profile first. Expressions are unavailable for the temporary avatar template.", "Enregistre d’abord un profil de personnage. Les expressions ne sont pas disponibles pour le modèle d’avatar temporaire.")}</p>`; return; }
    section.innerHTML = `<h4>${L("Expressions of", "Expressions de")} ${esc(root.profileName)}</h4><p>${L("Create an expression, then edit its images, animations and halo in the other tabs. Each expression has independent settings. Save the current edits before switching.", "Crée une expression, puis règle ses images, animations et halo dans les autres onglets. Chaque expression possède ses propres réglages. Enregistre tes modifications avant de changer d’expression.")}</p>
      <div class="rp-expression-create"><input data-expression-name placeholder="${L("Expression name", "Nom de l’expression")}" maxlength="120"><button type="button" data-expression-create="${esc(root.id)}">${L("Create expression", "Créer une expression")}</button></div>
      <div class="rp-expression-list">${expressionFamily(getProfiles(), root).map((p,index,family)=>`<div class="rp-expression-row"><img src="${esc(p.idleImage || MYSTERY)}" alt=""><span>${esc(p.id === root.id ? L("Default", "Par défaut") : p.profileName)}</span>
      ${index ? [-1,1].map(delta => {
        const label = delta < 0 ? L("Move up","Monter") : L("Move down","Descendre");
        return `<button type="button" data-expression-move="${delta}" data-id="${esc(p.id)}" title="${label}" aria-label="${label}" ${index+delta<1 || index+delta>=family.length ? "disabled" : ""}>${delta<0?"↑":"↓"}</button>`;
      }).join("") : ""}
      <button type="button" data-expression-edit="${esc(p.id)}">${L("Edit", "Modifier")}</button></div>`).join("")}</div>`;
  };
  editor.addEventListener('maskyma:profile-editor-selected', render);
  section.addEventListener('click', async event => {
    const button = event.target.closest('button'); if (!button) return;
    if (button.dataset.expressionMove) {
      if (section.ariaBusy === "true") return;
      const list = [...getProfiles()];
      const item = list.find(p => p.id === button.dataset.id);
      if (!item?.parentProfileId) return;
      const siblings = list.filter(p => p.parentProfileId === item.parentProfileId);
      const other = siblings[siblings.indexOf(item)+Number(button.dataset.expressionMove)];
      if (!other) return;
      const a=list.indexOf(item), b=list.indexOf(other);
      [list[a],list[b]] = [other,item];
      section.ariaBusy = "true";
      try {
        await saveProfiles(list);
        const input = section.querySelector("[data-expression-name]");
        const draft = input.value, scroll = section.scrollTop;
        render();
        const restored = section.querySelector("[data-expression-name]");
        if (restored) restored.value = draft;
        section.scrollTop = scroll;
        renderExpressionShortcuts();
      } catch(error) {
        console.error(error);
        ui.notifications.error(L("Could not reorder expressions.","Impossible de réordonner les expressions."));
      } finally { section.ariaBusy = "false"; }
      return;
    }
    const edit = button.dataset.expressionEdit;
    if (edit) { showConfigPanel(edit); return; }
    if (button.dataset.expressionCreate) {
      const name = section.querySelector('[data-expression-name]').value.trim();
      if (!name) return ui.notifications.warn(L("Enter an expression name.", "Indique un nom d’expression."));
      button.disabled = true;
      try { const copy = await createExpression(button.dataset.expressionCreate, name); if (copy) showConfigPanel(copy.id); }
      catch(error) { console.error(error); ui.notifications.error(L("Could not create expression.", "Impossible de créer l’expression.")); }
      finally { button.disabled = false; }
    }
  });
  render();
}

function temporaryTemplate() {
  const saved = game.user.getFlag(MODULE_ID, "temporaryAvatarTemplate") || {};
  return {id: TEMPORARY_TEMPLATE_ID, profileName: L("Temporary avatar", "Avatar temporaire"), displayName: "",
    idleImage: state.temporaryProfile?.idleImage || MYSTERY, speakingImage: state.temporaryProfile?.speakingImage || MYSTERY,
    haloColor: saved.haloColor ?? game.settings.get(MODULE_ID, "temporaryHaloColor"),
    haloIntensity: saved.haloIntensity ?? game.settings.get(MODULE_ID, "temporaryHaloIntensity"),
    haloSize: saved.haloSize ?? game.settings.get(MODULE_ID, "temporaryHaloSize"),
    animations: saved.animations ?? emptyProfileAnimations(), categories: [], favoriteSlot: 0, isNarrator: false};
}
function editorProfiles() { const roots = getProfiles().filter(p => !p.parentProfileId); return game.user.isGM ? [temporaryTemplate(), ...roots] : roots; }
function configureTemporaryEditor(panel, enabled) {
  panel.querySelector('.rp-profile-editor')?.classList.toggle('rp-temporary-template', enabled);
  for (const name of ['profileName','displayName','idleImage','speakingImage','isNarrator','favoriteSlot','libraryFavorite']) {
    const input = panel.querySelector(`[name="${name}"]`); if (input) input.disabled = enabled;
  }
  if (enabled) panel.querySelector('[data-editor-tab="animations"]')?.click();
  for (const action of ['deleteProfile','duplicateProfile']) { const button = panel.querySelector(`[data-action="${action}"]`); if (button) button.disabled = enabled; }
}
function temporarySettings(profile) {
  return {haloColor:profile.haloColor,haloIntensity:profile.haloIntensity,haloSize:profile.haloSize,animations:profile.animations};
}
async function saveTemporaryTemplate(profile, persisted = false) {
  if (!game.user.isGM) return;
  const template = temporarySettings(profile);
  if (!persisted) await game.user.setFlag(MODULE_ID, "temporaryAvatarTemplate", template);
  if (state.temporaryProfile) {
    Object.assign(state.temporaryProfile, template);
    await applyProfileAnimations(state.temporaryProfile);
    await prepareAndAnnounceConfig();
  }
}

function getProfiles() { return Array.isArray(state.profiles) ? state.profiles : []; }
function getActiveProfileId() { return state.activeProfileId || ""; }

// A single User document update keeps dependent flags together. Do not publish
// local changes or notify listeners before Foundry accepts the write.
async function commitProfileFlags(flags) {
  const saved = await game.user.update({flags: {[MODULE_ID]: flags}});
  // Foundry may return no document when the diff is empty. Confirm every
  // requested value, including partial layer updates, before accepting a no-op.
  if (!saved) {
    const matches = (stored, expected) => {
      if (expected === null || typeof expected !== "object") return stored === expected;
      if (!stored || typeof stored !== "object" || Array.isArray(stored) !== Array.isArray(expected)) return false;
      if (Array.isArray(expected) && stored.length !== expected.length) return false;
      return Object.entries(expected).every(([key, value]) => key.startsWith("-=")
        ? !Object.hasOwn(stored, key.slice(2))
        : Object.hasOwn(stored, key) && matches(stored[key], value));
    };
    if (!Object.entries(flags).every(([key, value]) => matches(game.user.getFlag(MODULE_ID, key), value))) {
      throw new Error("Profile update cancelled");
    }
  }
  for (const key of ["profiles", "categories", "shortcutPages", "activeProfileId"]) {
    if (Object.hasOwn(flags, key)) state[key] = flags[key];
  }
  if (flags.profiles) emitPublicHook("profilesChanged", { userId: game.user.id, profiles: state.profiles });
  if (flags.shortcutPages) {
    renderShortcutBar();
    emitPublicHook("shortcutsChanged", { userId: game.user.id, pages: state.shortcutPages });
  }
}

async function saveProfiles(profiles, related = {}) {
  await commitProfileFlags({ ...related, profiles: Array.isArray(profiles) ? profiles : [] });
}

async function saveEditorProfile(panel, profile, profiles) {
  const temporary = profile.id === TEMPORARY_TEMPLATE_ID;
  if (temporary && !game.user.isGM) return false;
  const flags = {categories: dedupeCategories([...getCategories(), ...profile.categories])};
  if (temporary) flags.temporaryAvatarTemplate = temporarySettings(profile);
  else {
    flags.profiles = profiles;
    if (profile.isNarrator) flags.activeProfileId = profile.id;
  }
  // The animation editor supplies a snapshot on its own save queue. The
  // standalone event remains usable by callers without a profile transaction.
  const detail = {
    profileId: profile.id,
    commit: layers => commitProfileFlags({...flags, ambientBackgroundAnimations: {[profile.id]: layers}})
  };
  panel.dispatchEvent(new CustomEvent("maskyma:save-background-animations", {detail}));
  await (detail.promise ?? commitProfileFlags(flags));
  return true;
}

async function saveCategories(categories) {
  await commitProfileFlags({categories: dedupeCategories(categories)});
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
  await commitProfileFlags({activeProfileId: profileId || ""});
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
  await commitProfileFlags({shortcutPages: normalizeShortcutPages(pages)});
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
function avatarProfileExcluded(profile) {
  if (!game.user?.isGM || !profile || profile.isNarrator || profile.id === NARRATOR_ID) return false;
  return profile.temporary ? excludedActorIds(game, MODULE_ID).includes(profile.sourceActorId) : profileExcluded(profile.parentProfileId || profile.id, game, MODULE_ID);
}
function narratorLocked() { return Boolean(game.user?.isGM && game.settings.get(MODULE_ID, "narratorLocked")); }
function getActiveProfile() {
  if (narratorLocked()) {
    const active = getProfiles().find(p => p.id === getActiveProfileId());
    const root = expressionRoot(getProfiles(), active);
    if (root?.isNarrator || root?.id === NARRATOR_ID) return active;
    return getProfiles().find(p => p.isNarrator || p.id === NARRATOR_ID) ?? null;
  }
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
    characterId: profile?.parentProfileId || profile?.id || "",
    haloColor: validHex(profile?.haloColor) ? profile.haloColor.toLowerCase() : defaultHaloColor(),
    haloIntensity: normalizeHaloIntensity(profile?.haloIntensity),
    haloSize: normalizeHaloSize(profile?.haloSize),
    haloEnabled: Boolean(game.settings.get(MODULE_ID, "glowEnabled")),
    animations: sanitizeImportedAnimations(profileAnimations(profile)),
    glowPulseColor: profileAnimations(profile).glowPulseColor,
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
    characterId: sanitizeSocketText(config.characterId ?? config.profileId ?? "", 128),
    haloColor: validHex(config.haloColor) ? String(config.haloColor).toLowerCase() : "#50beff",
    haloIntensity: normalizeHaloIntensity(config.haloIntensity),
    haloSize: normalizeHaloSize(config.haloSize),
    haloEnabled: Boolean(config.haloEnabled),
    animations: sanitizeImportedAnimations(config.animations ?? {glowEnabled:config.haloEnabled}),
    glowPulseColor: validHex(config.glowPulseColor) ? String(config.glowPulseColor).toLowerCase() : "#50beff",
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
  const forget = () => {
    if (state.imageCache.get(url) === promise) state.imageCache.delete(url);
  };
  promise.then(result => { if (!result.ok) forget(); }, forget);
  return promise;
}

async function resolveImages(config, previous = {}) {
  const requestedIdle = config.idleImage || "";
  const requestedSpeaking = config.speakingImage || requestedIdle;
  const [idleResult,speakingResult] = await Promise.all([
    preloadImage(requestedIdle),preloadImage(requestedSpeaking)
  ]);
  let idle = idleResult.ok ? requestedIdle : (previous.idleImage || state.lastGoodImages.get(config.userId)?.idle || MYSTERY);
  const fallbackCheck = await preloadImage(idle);
  if (!fallbackCheck.ok) idle = MYSTERY;


  const speaking = speakingResult.ok ? requestedSpeaking : idle;
  return { idleImage: idle, speakingImage: speaking, speakingFallback: !speakingResult.ok };
}

async function prepareConfig(config, previous = {}) {
  const normalized = normalizeUserConfig(config);
  const resolved = await resolveImages(normalized, previous);
  return { ...normalized, ...resolved };
}

async function prepareAndAnnounceConfig() {
  const sourceProfile = getActiveProfile();
  const raw = localConfig();
  const previous = state.users.get(game.user.id) ?? {};
  const prepared = await prepareConfig(raw, previous);
  if (avatarProfileExcluded(sourceProfile)) return activateNarrator({ notify: false });
  // A token preload may finish after the GM enabled the narrator lock.
  if (narratorLocked() && raw.profileId !== getActiveProfile()?.id) return prepareAndAnnounceConfig();
  if (sourceProfile?.id !== getActiveProfile()?.id) return false;
  state.lastGoodImages.set(game.user.id, {idle: prepared.idleImage, speaking: prepared.speakingImage});
  state.users.set(game.user.id, { ...previous, ...prepared, isSpeaking: state.speaking || state.previewSpeaking });
  markSync("syncing");
  // Older universal clients reject unknown fields inside config.
  const {animations, ...config} = raw;
  game.socket.emit(SOCKET, { type: "config", config, animations });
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
    const allowedConfigFields = new Set(["userId", "name", "idleImage", "idle", "speakingImage", "speaking", "profileId", "characterId", "haloColor", "haloIntensity", "haloSize", "haloEnabled", "glowPulseColor", "temporary", "active"]);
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
    const request = {};
    state.pendingPortraits.set(claimedUserId, request);
    try {
      const prepared = await prepareConfig({ ...message.config, animations:message.animations, userId: claimedUserId, name: claimedUser.name }, previous);
      if (state.pendingPortraits.get(claimedUserId) !== request || !game.users.get(claimedUserId)?.active) return;
      const latest = state.users.get(claimedUserId) ?? previous;
      const next = { ...latest, ...prepared, name: claimedUser.name, isSpeaking: Boolean(latest.isSpeaking) };
      state.lastGoodImages.set(claimedUserId, {idle: prepared.idleImage, speaking: prepared.speakingImage});
      state.users.set(claimedUserId, next);
      state.sync.peers.add(claimedUserId);
      renderHUDWithGMCrossfade(claimedUserId, latest, next);
    } finally {
      if (state.pendingPortraits.get(claimedUserId) === request) state.pendingPortraits.delete(claimedUserId);
    }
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
    syncing: L("Maskyma: synchronizing…", "Maskyma : synchronisation…"),
    ok: (CURRENT_LANGUAGE === "fr" ? `Maskyma : synchronisé${peerCount ? ` avec ${peerCount} autre client${peerCount > 1 ? "s" : ""}` : ""}` : `Maskyma: synchronized${peerCount ? ` with ${peerCount} other client${peerCount > 1 ? "s" : ""}` : ""}`),
    warning: L("Maskyma: no recent response from other clients", "Maskyma : aucune réponse récente des autres clients")
  };
  dot.title = labels[status] ?? labels.local;
}

const PROFILE_ANIMATION_KEYS = ["zoom","bounce","shake","pop","tilt","slide","breathing","float","glowPulse"];
function emptyProfileAnimations() {
  const out = { transitionEnabled: false, glowEnabled: false, glowPulseColor: "#50beff" };
  for (const key of PROFILE_ANIMATION_KEYS) {
    out[`${key}Enabled`] = false;
    out[`${key}Intensity`] = 50;
    out[`${key}Speed`] = 100;
  }
  return out;
}
function profileAnimations(profile) {
  const values = { ...emptyProfileAnimations(), ...(profile?.animations && typeof profile.animations === "object" ? profile.animations : {}) };
  values.glowPulseColor = validHex(values.glowPulseColor) ? values.glowPulseColor.toLowerCase() : "#50beff";
  return values;
}
async function applyProfileAnimations(profile) {
  const animations = profileAnimations(profile);
  for (const [key, value] of Object.entries(animations)) {
    if (!game.settings.settings.has(`${MODULE_ID}.${key}`)) continue;
    if (game.settings.get(MODULE_ID, key) !== value) await game.settings.set(MODULE_ID, key, value);
  }
}

async function activateProfile(profileId, { notify = true, isCurrent = () => true } = {}) {
  const request = ++portraitActivationRevision;
  const current = () => request === portraitActivationRevision && isCurrent();
  const profile = getProfiles().find(p => p.id === profileId);
  if (!profile) { if (notify) ui.notifications.warn(L("Maskyma profile not found.", "Profil Maskyma introuvable.")); return false; }
  if (narratorLocked() && !expressionRoot(getProfiles(), profile)?.isNarrator && (profile.parentProfileId || profile.id) !== NARRATOR_ID) return false;
  if (avatarProfileExcluded(profile)) { if (notify) ui.notifications.warn(L("This profile is associated with an excluded actor.", "Ce profil est associé à un acteur exclu des avatars MJ.")); return false; }
  state.temporaryProfile = null;
  if (game.settings.get(MODULE_ID, "preloadPortraits")) await preloadProfileImages(profile);
  if (narratorLocked() && !expressionRoot(getProfiles(), profile)?.isNarrator && (profile.parentProfileId || profile.id) !== NARRATOR_ID) return false;
  if (avatarProfileExcluded(profile)) return false;
  if (!current()) return false;
  await applyProfileAnimations(profile);
  if (!current()) return false;
  if (avatarProfileExcluded(profile)) return false;
  if (narratorLocked() && !expressionRoot(getProfiles(), profile)?.isNarrator && (profile.parentProfileId || profile.id) !== NARRATOR_ID) return false;
  await setActiveProfileId(profile.id);
  if (!current()) return false;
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
  const request = ++portraitActivationRevision;
  if (!game.user.isGM) { if (notify) ui.notifications.warn(L("This function is GM only.", "Cette fonction est réservée au MJ.")); return false; }
  if (narratorLocked()) return false;
  if (tokenExcluded(token, game, MODULE_ID)) { if (notify) ui.notifications.warn(L("This actor is excluded from GM avatars.", "Cet acteur est exclu des avatars MJ.")); return false; }
  const document = token?.document ?? token;
  // A token can use a video or an unavailable sprite. Prefer its own art,
  // then the synthetic actor's portrait and finally the world actor's portrait.
  const candidates = new Set([document?.texture?.src, document?.actor?.img,
    token?.actor?.img, sourceActor(token, game.actors)?.img].map(sanitizePortraitSource).filter(Boolean));
  if (!candidates.size) { if (notify) ui.notifications.warn(L("This token has no usable image.", "Ce token ne possède pas d’image utilisable.")); return false; }

  // Preload before switching so the previous portrait remains visible until the token art is ready.
  let image;
  for (const src of candidates) {
    if ((await preloadImage(src)).ok) { image = src; break; }
    if (request !== portraitActivationRevision) return false;
  }
  if (!image) { if (notify) ui.notifications.warn(L("This token image could not be loaded.", "L’image de ce token n’a pas pu être chargée.")); return false; }

  if (request !== portraitActivationRevision || narratorLocked() || tokenExcluded(token, game, MODULE_ID)) return false;
  const template = temporaryTemplate();
  await applyProfileAnimations(template);
  if (request !== portraitActivationRevision || narratorLocked() || tokenExcluded(token, game, MODULE_ID)) return false;
  await setActiveProfileId(TEMPORARY_TEMPLATE_ID);
  if (request !== portraitActivationRevision || narratorLocked() || tokenExcluded(token, game, MODULE_ID)) return false;
  state.temporaryProfile = {
    ...template,
    id: TEMPORARY_TEMPLATE_ID,
    profileName: (CURRENT_LANGUAGE === "fr" ? `Token : ${document.name || document.actor?.name || "PNJ"}` : `Token: ${document.name || document.actor?.name || "NPC"}`),
    displayName: document.name || document.actor?.name || L("NPC", "PNJ"),
    idleImage: image,
    speakingImage: image,
    haloColor: template.haloColor,
    haloIntensity: normalizeHaloIntensity(template.haloIntensity),
    haloSize: normalizeHaloSize(template.haloSize),
    temporary: true,
    sourceActorId: document.actorId || document.actor?.id || "",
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
async function useHoveredToken({ notify = true } = {}) {
  if (!game.user.isGM) return false;
  const hovered = canvas?.tokens?.hover;
  if (!hovered) {
    if (notify) ui.notifications.warn(L("Hover over a token with the mouse first.", "Survole d’abord un token avec la souris."));
    return false;
  }
  return activateTokenAvatar(hovered, { notify });
}

function rebuildUI() {
  removeUI(true);
  createHUD();
  createControls();
  createShortcutBar();
  applySavedPositions();
  updateControlButton(Boolean(state.stream));
  updateActiveProfileUI();
  markSync(state.sync.status);
}
function removeUI(preserveWindows = false) {
  expressionBarState.cleanup?.(); expressionBarState.cleanup = null;
  clearExpressionCrossfades();
  for (const id of ["rp-narrator-control", "rp-hud", "rp-gm-detached", "rp-controls", "rp-shortcuts", "rp-expression-shortcuts", "rp-config", "rp-profiles-menu"]) { if (!preserveWindows || !["rp-config", "rp-profiles-menu"].includes(id)) document.getElementById(id)?.remove(); }
  cleanupDragging(preserveWindows);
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
  const refresh = () => {
    // Rebuilding the whole rail restarts ongoing animations on unrelated cards.
    const user = state.users.get(userId);
    if (!user || hiddenPortraits.has(userId)) return;
    if (!game.settings.get(MODULE_ID, isGMUser(userId) ? "showGMPortrait" : "showPlayerPortraits")) return;
    const card = document.querySelector(`:is(#rp-hud,#rp-gm-detached) .rp-card[data-user-id="${CSS.escape(userId)}"]`);
    if (!card || user.active === false || !(user.idleImage || user.speakingImage) ||
        game.settings.get(MODULE_ID,"placementMode")) return renderHUD();
    const template = document.createElement("template");
    template.innerHTML = portraitHTML(user, {detached:!!card.closest("#rp-gm-detached")});
    applyCardMotion(template.content);
    card.replaceWith(template.content);
    applySavedPositions();
  };
  if (isExpressionChange(previousConfig, nextConfig)) return renderExpressionCrossfade(userId, refresh, 450);
  clearExpressionCrossfades(userId);
  const changed = Boolean(isGMUser(userId) && previousConfig && (
    String(previousConfig.profileId || "") !== String(nextConfig?.profileId || "") ||
    String(previousConfig.idleImage || "") !== String(nextConfig?.idleImage || "") ||
    String(previousConfig.speakingImage || "") !== String(nextConfig?.speakingImage || "")
  ));
  if (!changed) return refresh();
  const selector = `.rp-card[data-user-id="${CSS.escape(String(userId))}"]`;
  const oldCard = document.querySelector(selector);
  const oldRect = oldCard?.getBoundingClientRect?.();
  const ghost = oldCard?.cloneNode(true);
  refresh();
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
    ghost.removeAttribute("data-user-id");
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

function applyCardMotion(container) {
  for (const card of container.querySelectorAll(".rp-card[data-user-id]")) {
    const user=state.users.get(card.dataset.userId);
    card.dataset.profile=user?.profileId || "";
    card.dataset.character=user?.characterId || "";
    if (card.classList.contains("rp-player-card")) card.addEventListener("dblclick",openPlayerSheet);
    if(user?.isSpeaking) {
      card.classList.remove("rp-speaking");
      void showSpeech(card,true,false);
    }
    const animations = user?.animations ?? {};
    for (const [key,value] of Object.entries(motionVariables(animations))) card.style.setProperty(key, String(value));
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
  const showGMPortrait = Boolean(game.settings.get(MODULE_ID, "showGMPortrait"));
  const showPlayerPortraits = Boolean(game.settings.get(MODULE_ID, "showPlayerPortraits"));
  const users = [...state.users.values()].filter(u => !hiddenPortraits.has(u.userId) && u.active !== false && (u.idleImage || u.speakingImage) && (isGMUser(u.userId) ? showGMPortrait : showPlayerPortraits));
  const gmUser = getVisibleGM(users);
  const railUsers = gmDetached() && gmUser ? users.filter(u => u.userId !== gmUser.userId) : users;
  const orderedUsers = sortPortraitUsers(railUsers);
  list.innerHTML = orderedUsers.map(user => portraitHTML(user, { detached: false })).join("");
  applyCardMotion(list);
  setupPortraitReordering(list);
  setupGMDetachButtons(list);
  bindTokenAutoButtons(list);
  renderDetachedGM(gmUser);
  if (gmUser && gmDetached()) applyCardMotion(document.getElementById("rp-gm-detached"));
  applySavedPositions();
}

function setupGMDetachButtons(root) {
  if (!root || !game.settings.get(MODULE_ID, "placementMode")) return;
  root.querySelectorAll("[data-rp-gm-eject]").forEach(button => button.addEventListener("click", event => {
    event.preventDefault(); event.stopPropagation(); detachGMFromRail();
  }));
}

async function detachGMFromRail() {
  const users = [...state.users.values()].filter(u => !hiddenPortraits.has(u.userId) && u.active !== false && (u.idleImage || u.speakingImage));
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
  const users = [...state.users.values()].filter(u => !hiddenPortraits.has(u.userId) && u.active !== false && (u.idleImage || u.speakingImage));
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
  floating.innerHTML = CURRENT_LANGUAGE === "fr" ? `${placementMode ? '<button type="button" class="rp-drag-handle rp-gm-drag" title="Déplacer le portrait MJ"><i class="fas fa-grip"></i></button>' : ''}${portraitHTML(gmUser, { detached: true })}${placementMode ? '<button type="button" class="rp-gm-attach" data-rp-gm-attach title="Rattacher automatiquement le MJ au rail"><i class="fas fa-link"></i> Rattacher</button>' : ''}` : `${placementMode ? '<button type="button" class="rp-drag-handle rp-gm-drag" title="Move GM portrait"><i class="fas fa-grip"></i></button>' : ''}${portraitHTML(gmUser, { detached: true })}${placementMode ? '<button type="button" class="rp-gm-attach" data-rp-gm-attach title="Automatically reattach the GM to the portrait rail"><i class="fas fa-link"></i> Reattach</button>' : ''}`;
  bindTokenAutoButtons(floating);
  const attach = floating.querySelector("[data-rp-gm-attach]");
  attach?.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); attachGMToRail(); });
  if (placementMode) makeDraggable(floating, floating.querySelector(".rp-gm-drag"), "gmPortraitCoords");
  positionDetachedPortrait(floating);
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


function replayAppearance() {
  document.dispatchEvent(new Event("maskyma:replay"));
}

function openPlayerSheet(event) {
  if (event.target.closest("button") || game.settings.get(MODULE_ID,"placementMode")) return;
  const id=event.currentTarget.dataset.userId;
  const portrait=state.users.get(id);
  if (!portrait || portrait.temporary) return;
  const actor=linkedActor(game,globalThis.canvas,id,portrait.characterId);
  if (!actor) return;
  event.stopPropagation();
  actor.sheet?.render(true);
}

// Editor-only animation sandbox. No profile writes, sockets, OBS or Stream Deck calls.
// Local editor preview: isolated from HUD, saved profiles and all bridge traffic.
// Visibility belongs to the viewer, not to the user whose portrait is hidden.
const hiddenPortraits = new Set();
const visibilityKey = () => MODULE_ID+".hidden."+game.world.id+"."+game.user.id;
function loadPortraitVisibility() {
  hiddenPortraits.clear();
  try {
    const ids = JSON.parse(localStorage.getItem(visibilityKey()) || "[]");
    if (Array.isArray(ids)) for (const id of ids) hiddenPortraits.add(id);
  } catch { /* Storage may be disabled. Keep session choices available. */ }
}
function refreshPortraitVisibility(user, connected) {
  const box = document.querySelector("#rp-config .rp-portrait-users");
  if (!box) return;
  const online = [...game.users.values()].filter(u => u.id === user?.id ? connected : u.active);
  box.innerHTML = online.map(u => `<label class="rp-checkbox">
    <input type="checkbox" data-visible-user="${esc(u.id)}" ${hiddenPortraits.has(u.id) ? "" : "checked"}>
    <span>${esc(u.name)}${u.isGM ? L(" (GM)", " (MJ)") : ""}</span></label>`).join("");
}
function installPortraitAnimationPreview(panel) {
  const visibility = panel.querySelector(".rp-portrait-users");
  refreshPortraitVisibility();
  visibility?.addEventListener("change", event => {
    const id = event.target.dataset.visibleUser;
    if (!id) return;
    if (event.target.checked) hiddenPortraits.delete(id);
    else hiddenPortraits.add(id);
    try { localStorage.setItem(visibilityKey(),JSON.stringify([...hiddenPortraits])); }
    catch { ui.notifications.warn(L("Visibility saved for this session only.", "Visibilité conservée pour cette session seulement.")); }
    renderHUD();
    previewAppearance(panel);
  });
  installExpressionEditor(panel);
  bindMotionTabs(panel);
  const editor = panel.querySelector(".rp-profile-editor");
  for (const tab of editor?.querySelectorAll("[data-editor-tab]") || []) {
    tab.addEventListener("click", () => {
      const next = tab.dataset.editorTab;
      for (const button of editor.querySelectorAll("[data-editor-tab]")) {
        const active = button.dataset.editorTab === next;
        button.classList.toggle("active",active);
        button.setAttribute("aria-selected",String(active));
      }
      for (const section of editor.querySelectorAll("[data-editor-tab-panel]")) {
        const active = section.dataset.editorTabPanel === next;
        section.hidden = !active;
        section.classList.toggle("active",active);
      }
    });
  }
  // UI-only decorative halo tint; never persisted or broadcast.
  const updateHaloTheme = () => {
    const value = editor?.querySelector('[name="profileHaloColor"]')?.value?.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(value || "")) {
      const hex = value.slice(1);
      editor.style.setProperty("--rp-editor-halo-rgb", [0,2,4].map(n => parseInt(hex.slice(n,n+2),16)).join(","));
    }
  };
  editor?.addEventListener("input", updateHaloTheme);
  editor?.addEventListener("change", updateHaloTheme);
  editor?.addEventListener("rp-profile-animation-values-loaded", updateHaloTheme);
  updateHaloTheme();
  const refreshAnimationLabels = () => {
    for (const slider of editor?.querySelectorAll(".rp-animation-intensity input") || []) {
      slider.style.setProperty("--fill", (slider.valueAsNumber - Number(slider.min)) / (Number(slider.max) - Number(slider.min)) * 100 + "%");
    }
    for (const output of editor?.querySelectorAll("[data-intensity-for]") || []) {
      const input = editor.querySelector('[name="' + output.dataset.intensityFor + '"]');
      if (input) output.textContent = Math.round(Number(input.value) * 2) + "%";
    }
    for (const output of editor?.querySelectorAll("[data-speed-for]") || []) {
      const input = editor.querySelector('[name="' + output.dataset.speedFor + '"]');
      if (input) output.textContent = "×" + (Number(input.value) / 100).toLocaleString(CURRENT_LANGUAGE === "fr" ? "fr-FR" : "en-US", {maximumFractionDigits:2});
    }
  };
  editor?.addEventListener("input", refreshAnimationLabels);
  editor?.addEventListener("change", refreshAnimationLabels);
  // Loading another profile updates input values programmatically.
  editor?.addEventListener("rp-profile-animation-values-loaded", refreshAnimationLabels);
  refreshAnimationLabels();
  const testButton = editor?.querySelector('[data-action="testAnimations"]');
  if (!editor || !testButton) return;
  const controller = new AbortController(), {signal} = controller;
  let speaking = false, pointer = null;
  const setSpeaking = value => {
    speaking = value;
    testButton.classList.toggle("rp-testing", value);
    testButton.setAttribute("aria-pressed",String(value));
    panel.dispatchEvent(new CustomEvent("maskyma:preview-speaking",{detail:{speaking:value}}));
  };
  const stop = () => {pointer=null;if(speaking)setSpeaking(false);};
  testButton.addEventListener("pointerdown",event=>{
    if(event.button!==0)return;
    event.preventDefault();pointer=event.pointerId;setSpeaking(true);
    try{testButton.setPointerCapture(event.pointerId);}catch{}
  },{signal});
  for(const type of ["pointerup","pointercancel","lostpointercapture"])
    testButton.addEventListener(type,event=>{if(pointer===null||pointer===event.pointerId)stop();},{signal});
  testButton.addEventListener("keydown",event=>{if([" ","Enter"].includes(event.key)){event.preventDefault();if(!event.repeat)setSpeaking(true);}},{signal});
  testButton.addEventListener("keyup",event=>{if([" ","Enter"].includes(event.key)){event.preventDefault();stop();}},{signal});
  testButton.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();},{signal});
  panel.addEventListener("maskyma:stop-preview-test",stop,{signal});
  editor.addEventListener("click",event=>{
    const button=event.target.closest("[data-preview-animation]");
    if(!button)return;
    event.preventDefault();event.stopPropagation();
    panel.dispatchEvent(new CustomEvent("maskyma:preview-effect",{detail:{effect:button.dataset.previewAnimation}}));
  },{capture:true,signal});
  panel.addEventListener("click",event=>{
    if(event.target.closest("[data-edit-id],[data-config-tab],[data-editor-tab],[data-action='new'],[data-action='close'],[data-action='saveProfile'],[data-action='duplicateProfile'],[data-action='deleteProfile']"))stop();
  },{capture:true,signal});
  window.addEventListener("blur",stop,{signal});
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();},{signal});
  const observer=new MutationObserver(()=>{if(!panel.isConnected){stop();controller.abort();observer.disconnect();}});
  observer.observe(document.body,{childList:true,subtree:true});
}

// Localized renderer: behavior remains shared; only presentation markup is duplicated.
function portraitHTMLEN(user, options = {}) {
  const idle = esc(user.idleImage || MYSTERY);
  const speaking = esc(user.speakingImage || user.idleImage || MYSTERY);
  const halo = validHex(user.haloColor) ? user.haloColor : "#50beff";
  const pulseColor = validHex(user.glowPulseColor) ? user.glowPulseColor : "#50beff";
  const haloIntensity = normalizeHaloIntensity(user.haloIntensity);
  const haloSize = normalizeHaloSize(user.haloSize);
  const activeScale = (1.16 * haloSize / 100).toFixed(3);
  const idleScale = (0.80 * haloSize / 100).toFixed(3);
  const placementMode = Boolean(game.settings.get(MODULE_ID, "placementMode"));
  const isGM = isGMUser(user.userId);
  const detached = Boolean(options.detached);
  const cardSize = isGM ? getGMSize() : clamp(game.settings.get(MODULE_ID, "portraitSize") || 190, 80, 400);
  const showName = isGM ? Boolean(game.settings.get(MODULE_ID, "showGMName")) : Boolean(game.settings.get(MODULE_ID, "showPlayerNames"));
  return `<div class="rp-card ${isGM ? "rp-gm-card" : "rp-player-card"} ${detached ? "rp-gm-card-detached" : ""} ${user.isSpeaking ? "rp-speaking" : ""}" data-user-id="${esc(user.userId)}" style="--rp-card-size:${cardSize}px;--rp-halo:${esc(halo)};--rp-glow-pulse-color:${esc(pulseColor)};--rp-halo-mix:${haloIntensity}%;--rp-halo-opacity:${(haloIntensity / 100).toFixed(2)};--rp-halo-scale-idle:${idleScale};--rp-halo-scale-active:${activeScale}">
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
  const pulseColor = validHex(user.glowPulseColor) ? user.glowPulseColor : "#50beff";
  const haloIntensity = normalizeHaloIntensity(user.haloIntensity);
  const haloSize = normalizeHaloSize(user.haloSize);
  const activeScale = (1.16 * haloSize / 100).toFixed(3);
  const idleScale = (0.80 * haloSize / 100).toFixed(3);
  const placementMode = Boolean(game.settings.get(MODULE_ID, "placementMode"));
  const isGM = isGMUser(user.userId);
  const detached = Boolean(options.detached);
  const cardSize = isGM ? getGMSize() : clamp(game.settings.get(MODULE_ID, "portraitSize") || 190, 80, 400);
  const showName = isGM ? Boolean(game.settings.get(MODULE_ID, "showGMName")) : Boolean(game.settings.get(MODULE_ID, "showPlayerNames"));
  return `<div class="rp-card ${isGM ? "rp-gm-card" : "rp-player-card"} ${detached ? "rp-gm-card-detached" : ""} ${user.isSpeaking ? "rp-speaking" : ""}" data-user-id="${esc(user.userId)}" style="--rp-card-size:${cardSize}px;--rp-halo:${esc(halo)};--rp-glow-pulse-color:${esc(pulseColor)};--rp-halo-mix:${haloIntensity}%;--rp-halo-opacity:${(haloIntensity / 100).toFixed(2)};--rp-halo-scale-idle:${idleScale};--rp-halo-scale-active:${activeScale}">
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
  if (!user || !card) return; // Hidden users must not restart other portraits when speaking.
  const restart = game.settings.get(MODULE_ID,"restartSpeech") &&
    isAnimatedImageCandidate(user.speakingImage || user.idleImage);
  void showSpeech(card,Boolean(user.isSpeaking),restart);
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

  controls.innerHTML = `
    <button type="button" data-action="profiles" data-rp-tooltip="Quickly choose one of my profiles"><i class="fas fa-masks-theater"></i></button>
    <button type="button" data-action="config" data-rp-tooltip="Configure my portraits and HUD"><i class="fas fa-user-gear"></i></button>
    <button type="button" data-action="replay" data-rp-tooltip="${L("Replay appearance","Rejouer l’apparition")}"><i class="fas fa-wand-magic-sparkles"></i></button>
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
    else if (action === "replay") replayAppearance();
    else if (action === "toggle") await toggleMicrophone();
    else if (action === "config") showConfigPanel();
    else if (action === "profiles") toggleProfilesMenu();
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

  controls.innerHTML = `
    <button type="button" data-action="profiles" data-rp-tooltip="Choisir rapidement un de mes profils"><i class="fas fa-masks-theater"></i></button>
    <button type="button" data-action="config" data-rp-tooltip="Configurer mes portraits et mon HUD"><i class="fas fa-user-gear"></i></button>
    <button type="button" data-action="replay" data-rp-tooltip="${L("Replay appearance","Rejouer l’apparition")}"><i class="fas fa-wand-magic-sparkles"></i></button>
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
    else if (action === "replay") replayAppearance();
    else if (action === "toggle") await toggleMicrophone();
    else if (action === "config") showConfigPanel();
    else if (action === "profiles") toggleProfilesMenu();
  });
  document.body.appendChild(controls);
  if (placementMode) makeDraggable(controls, controls.querySelector(".rp-controls-drag"), "controlsCoords");
  updateActiveProfileUI();
  markSync(state.sync.status);
}
function createControls(...args) { return (CURRENT_LANGUAGE === "fr" ? createControlsFR : createControlsEN)(...args); }

const expressionBarState = {page:1, characterId:"", cleanup:null};
function positionExpressionShortcuts() {
  const bar=document.getElementById("rp-expression-shortcuts"); if(!bar)return;
  const coords=readCoords("expressionCoords");
  if(coords)setFixedCoords(bar,clamp(coords.left,0,Math.max(0,innerWidth-bar.offsetWidth)),clamp(coords.top,0,Math.max(0,innerHeight-bar.offsetHeight)));
  else {bar.style.left="50%";bar.style.top="auto";bar.style.right="auto";bar.style.bottom="140px";bar.style.transform="translateX(-50%)";}
  fitHudElement(bar);
}
function renderExpressionShortcuts() {
  const context = getExpressionContext();
  refreshPlayerDeck(document.getElementById("rp-config"), context);
  prioritizeExpressions(context.expressions);
  renderExpressionBar({context,state:expressionBarState,
    visible:Boolean(game.settings.get(MODULE_ID,"expressionBarVisible")),
    layout:game.settings.get(MODULE_ID,"shortcutBarLayout")==="vertical"?"vertical":"horizontal",
    size:clamp(game.settings.get(MODULE_ID,"shortcutBarSize")||58,36,100),gap:clamp(game.settings.get(MODULE_ID,"shortcutBarGap")||3,0,30),
    placement:Boolean(game.settings.get(MODULE_ID,"placementMode")),esc,L,
    activate:activateExpression,drag:(bar,handle)=>makeDraggable(bar,handle,"expressionCoords",false),
    position:positionExpressionShortcuts,rerender:renderExpressionShortcuts});
}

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
function renderShortcutBar() {
  renderExpressionShortcuts();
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
    return `<button type="button" class="rp-shortcut-slot ${profile ? "filled" : "empty"} ${active ? "active" : ""}" data-shortcut-slot="${index + 1}" title="${esc(profile ? `${index + 1}. ${label}` : `${index + 1}. ${L("Drop a profile here", "Déposer un profil ici")}`)}" draggable="${profile ? "true" : "false"}"><span class="rp-shortcut-number">${index + 1}</span>${profile ? `<img src="${esc(img)}" alt=""><span class="rp-shortcut-name">${esc(label)}</span>` : '<i class="fas fa-plus rp-shortcut-empty-icon"></i>'}</button>`;
  }).join("");
  const handle = placementMode ? `<button type="button" class="rp-drag-handle rp-shortcuts-drag" title="${L("Move shortcut bar", "Déplacer la barre de raccourcis")}"><i class="fas fa-grip"></i></button>` : "";
  bar.innerHTML = `${handle}<div class="rp-shortcut-slots">${slotsHtml}</div><div class="rp-shortcut-pages"><button type="button" data-shortcut-page="next" title="${L("Next page (+1)", "Page suivante (+1)")}"><i class="fas fa-caret-up"></i></button><span title="${L("Shortcut page", "Page de raccourcis")}">${page}</span><button type="button" data-shortcut-page="prev" title="${L("Previous page (-1)", "Page précédente (-1)")}"><i class="fas fa-caret-down"></i></button></div>`;
  bar.onclick = async event => {
    const pageAction = event.target.closest("[data-shortcut-page]")?.dataset.shortcutPage;
    if (pageAction) {
      const next = pageAction === "prev" ? (page <= 1 ? 10 : page - 1) : (page >= 10 ? 1 : page + 1);
      return setShortcutPage(next);
    }
    const slot = Number(event.target.closest("[data-shortcut-slot]")?.dataset.shortcutSlot || 0);
    if (slot) return activateShortcutSlot(slot, page, { notify: false });
  };
  bar.oncontextmenu = async event => {
    const slotEl = event.target.closest("[data-shortcut-slot]");
    if (!slotEl) return;
    event.preventDefault();
    const slot = Number(slotEl.dataset.shortcutSlot);
    if (state.shortcutPages?.[page - 1]?.[slot - 1]) {
      await clearShortcutSlot(page, slot);
      ui.notifications.info(L(`Shortcut ${slot} removed from page ${page}.`, `Raccourci ${slot} retiré de la page ${page}.`));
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
async function togglePlacementMode() {
  const next = !Boolean(game.settings.get(MODULE_ID, "placementMode"));
  await game.settings.set(MODULE_ID, "placementMode", next);
  ui.notifications.info(next ? L("Maskyma: placement mode enabled.", "Maskyma : mode placement activé.") : L("Maskyma: positions locked.", "Maskyma : positions verrouillées."));
}

function updateActiveProfileUI() {
  const profileButton = document.querySelector('#rp-controls [data-action="profiles"]');
  const active = getActiveProfile();
  if (profileButton) {
    profileButton.title = CURRENT_LANGUAGE === "fr" ? `Profil actif : ${active?.profileName || active?.displayName || "aucun"}` : `Active profile: ${active?.profileName || active?.displayName || "none"}`;
    profileButton.classList.toggle("rp-active-profile", Boolean(active));
    profileButton.classList.toggle("temporary", Boolean(state.temporaryProfile));
  }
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
    <button class="rp-library-activate" data-profile-id="${esc(p.id)}" title=L("Activate ${esc(p.profileName || p.displayName)}", "Activer ${esc(p.profileName || p.displayName)}")><img src="${esc(p.idleImage || MYSTERY)}" alt="" style="${libraryFramingStyle(p)}"><span>${esc(p.profileName || p.displayName)}</span></button>
    <div class="rp-library-meta"><i class="rp-halo-swatch" style="--rp-profile-halo:${esc(validHex(p.haloColor) ? p.haloColor : defaultHaloColor())}"></i>${p.libraryFavorite ? L("<i class=\"fas fa-star\" title=\"Favorite\"></i>", "<i class=\"fas fa-star\" title=\"Favori\"></i>") : ""}${game.user.isGM && p.isNarrator ? L("<i class=\"fas fa-book-open\" title=\"Narrator\"></i>", "<i class=\"fas fa-book-open\" title=\"Narrateur\"></i>") : ""}</div>
  </article>`;
}
// Localized renderer: behavior remains shared; only presentation markup is duplicated.
function showProfilesMenuEN() {
  // Only one Maskyma management window may be open at a time.
  document.getElementById("rp-config")?.remove();
  closeProfilesMenu();
  const profiles = getProfiles().filter(p => !p.parentProfileId).sort(profileSort);
  const active = getActiveProfile();
  const categories = getCategories();
  const menu = document.createElement("div");
  menu.id = "rp-profiles-menu";
  menu.classList.add("rp-library");
  menu.innerHTML = `<button class="rp-window-close" data-action="close" title="Close"><i class="fas fa-xmark"></i></button><button type="button" class="rp-resize-handle" title="Resize window" aria-label="Resize window"><i class="fas fa-up-right-and-down-left-from-center"></i></button>${maskymaBrandHTML()}<div class="rp-menu-header"><strong>Profile Library</strong></div>
    <div class="rp-library-toolbar"><input type="search" data-library-search placeholder="Search profiles…"><select data-library-category><option value="">All categories</option>${categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select></div>
    <div class="rp-library-scroll"><div class="rp-library-subtitle"><button type="button" class="rp-library-collapse" data-collapse-target="favorites" aria-expanded="true" title="Collapse favorites"><i class="fas fa-chevron-down"></i></button><i class="fas fa-star"></i> Favoris</div><div class="rp-library-favorites" data-library-section="favorites">${profiles.filter(p => p.libraryFavorite).map(p => profileCardHTML(p, active?.id)).join("") || '<span class="rp-library-empty">Aucun favori.</span>'}</div>
    <div class="rp-library-subtitle rp-library-current-title"><button type="button" class="rp-library-collapse" data-collapse-target="profiles" aria-expanded="true" title="Collapse profiles"><i class="fas fa-chevron-down"></i></button><span data-library-current-title>All profiles</span> <small>— drag and drop to reorder</small></div><div class="rp-library-grid" data-library-section="profiles">${profiles.map(p => profileCardHTML(p, active?.id)).join("")}</div>
    </div>
    <div class="rp-library-footer"><button data-action="new"><i class="fas fa-plus"></i> New</button>${game.user.isGM && state.temporaryProfile ? '<button data-action="save-temp"><i class="fas fa-floppy-disk"></i> Save temporary avatar</button>' : ""}<button data-action="export"><i class="fas fa-file-export"></i> Export</button><button data-action="import"><i class="fas fa-file-import"></i> Import</button><input data-import-file type="file" accept="application/json,.json" hidden></div>`;
  mountProfileLibrary(menu);
}
function showProfilesMenuFR() {
  // Only one Maskyma management window may be open at a time.
  document.getElementById("rp-config")?.remove();
  closeProfilesMenu();
  const profiles = getProfiles().filter(p => !p.parentProfileId).sort(profileSort);
  const active = getActiveProfile();
  const categories = getCategories();
  const menu = document.createElement("div");
  menu.id = "rp-profiles-menu";
  menu.classList.add("rp-library");
  menu.innerHTML = `<button class="rp-window-close" data-action="close" title="Fermer"><i class="fas fa-xmark"></i></button><button type="button" class="rp-resize-handle" title="Redimensionner la fenêtre" aria-label="Redimensionner la fenêtre"><i class="fas fa-up-right-and-down-left-from-center"></i></button>${maskymaBrandHTML()}<div class="rp-menu-header"><strong>Bibliothèque de profils</strong></div>
    <div class="rp-library-toolbar"><input type="search" data-library-search placeholder="Rechercher un profil…"><select data-library-category><option value="">Toutes les catégories</option>${categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select></div>
    <div class="rp-library-scroll"><div class="rp-library-subtitle"><button type="button" class="rp-library-collapse" data-collapse-target="favorites" aria-expanded="true" title="Replier les favoris"><i class="fas fa-chevron-down"></i></button><i class="fas fa-star"></i> Favoris</div><div class="rp-library-favorites" data-library-section="favorites">${profiles.filter(p => p.libraryFavorite).map(p => profileCardHTML(p, active?.id)).join("") || '<span class="rp-library-empty">Aucun favori.</span>'}</div>
    <div class="rp-library-subtitle rp-library-current-title"><button type="button" class="rp-library-collapse" data-collapse-target="profiles" aria-expanded="true" title="Replier les profils"><i class="fas fa-chevron-down"></i></button><span data-library-current-title>Tous les profils</span> <small>— glisser-déposer pour réordonner</small></div><div class="rp-library-grid" data-library-section="profiles">${profiles.map(p => profileCardHTML(p, active?.id)).join("")}</div>
    </div>
    <div class="rp-library-footer"><button data-action="new"><i class="fas fa-plus"></i> Nouveau</button>${game.user.isGM && state.temporaryProfile ? '<button data-action="save-temp"><i class="fas fa-floppy-disk"></i> Enregistrer l’avatar temporaire</button>' : ""}<button data-action="export"><i class="fas fa-file-export"></i> Exporter</button><button data-action="import"><i class="fas fa-file-import"></i> Importer</button><input data-import-file type="file" accept="application/json,.json" hidden></div>`;
  mountProfileLibrary(menu);
}

function mountProfileLibrary(menu) {
  const applyFilter = () => {
    const q = (menu.querySelector("[data-library-search]")?.value || "").trim().toLowerCase();
    const category = menu.querySelector("[data-library-category]")?.value || "";
    const title = menu.querySelector("[data-library-current-title]");
    if (title) title.textContent = category || L("All profiles", "Tous les profils");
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
    const collapse = event.target.closest("[data-collapse-target]");
    if (collapse) {
      const target = collapse.dataset.collapseTarget;
      const section = menu.querySelector(`[data-library-section="${target}"]`);
      const collapsed = !section?.classList.contains("rp-collapsed");
      section?.classList.toggle("rp-collapsed", collapsed);
      collapse.setAttribute("aria-expanded", String(!collapsed));
      collapse.querySelector("i")?.classList.toggle("fa-chevron-down", !collapsed);
      collapse.querySelector("i")?.classList.toggle("fa-chevron-right", collapsed);
      collapse.title = collapsed ? L("Expand this section", "Déplier cette section") : L("Collapse this section", "Replier cette section");
      return;
    }
    if (profile) return activateProfile(profile);
    if (action === "close") return closeProfilesMenu();
    if (action === "new") return showConfigPanel("", null, null, null, {newProfile:true});
    if (action === "save-temp") return saveTemporaryAsProfile();
    if (action === "export") return exportProfileLibrary();
    if (action === "import") return menu.querySelector("[data-import-file]").click();
  });
  menu.querySelector("[data-import-file]").addEventListener("change", async event => {
    const file = event.target.files?.[0];
    if (file) await importProfileLibrary(file);
  });
  bindLibraryDrag(menu);
  document.body.appendChild(menu);
  applySavedWindowSize(menu, "profilesWindowSize", { minWidth: 430, minHeight: 360 });
  makeResizableWindow(menu, menu.querySelector(".rp-resize-handle"), "profilesWindowSize", { minWidth: 430, minHeight: 360 });
}

function bindLibraryDrag(menu) {
  let draggedId = null;
  menu.addEventListener("dragstart", event => {
    const card = event.target.closest("[data-profile-card]");
    if (!card) return;
    const profileId = card.dataset.profileCard;
    event.dataTransfer?.setData("text/plain", JSON.stringify({ type: "MaskymaProfile", profileId }));
    event.dataTransfer.effectAllowed = "copyMove";
    // Favorites can be dragged to shortcuts without reordering the library.
    if (card.closest(".rp-library-grid")) draggedId = profileId;
    card.classList.add("dragging");
  });
  menu.addEventListener("dragend", event => {
    event.target.closest("[data-profile-card]")?.classList.remove("dragging");
    draggedId = null;
  });
  menu.addEventListener("dragover", event => {
    if (draggedId && event.target.closest(".rp-library-grid")) event.preventDefault();
  });
  menu.addEventListener("drop", async event => {
    const target = event.target.closest(".rp-library-grid [data-profile-card]");
    if (!draggedId || !target || target.dataset.profileCard === draggedId) return;
    event.preventDefault();
    const ordered = getProfiles().filter(p => !p.parentProfileId).sort(profileSort);
    const from = ordered.findIndex(p => p.id === draggedId);
    const to = ordered.findIndex(p => p.id === target.dataset.profileCard);
    const [moved] = ordered.splice(from, 1);
    ordered.splice(to, 0, moved);
    // Keep the relative order of each character’s expression slots.
    await saveProfiles([...ordered.map((profile, order) => ({...profile, order})),
      ...getProfiles().filter(p => p.parentProfileId)]);
    showProfilesMenu();
  });
}
async function showProfilesMenu(...args) { const current = document.getElementById("rp-config"); if (current?.maskymaConfirmDiscard && !await current.maskymaConfirmDiscard()) return; return (CURRENT_LANGUAGE === "fr" ? showProfilesMenuFR : showProfilesMenuEN)(...args); }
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
  await saveProfiles([...getProfiles(), profile]);
  ui.notifications.info(L(`Temporary avatar saved: ${profile.profileName}`, `Avatar temporaire enregistré : ${profile.profileName}`));
  showProfilesMenu();
  return true;
}

// Profile library files (schema 1)
function exportProfileLibrary() {
  const payload = {
    schema: 1, module: MODULE_ID, version: getModuleVersion(), exportedAt: new Date().toISOString(),
    profiles: getProfiles(), categories: getCategories()
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {type: "application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `maskyma-${game.user.name.replace(/[^a-z0-9_-]+/gi, "-")}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  ui.notifications.info(L("Maskyma library exported.", "Bibliothèque Maskyma exportée."));
}
function sanitizeImportedAnimations(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const clean = {};
  for (const key of PROFILE_ANIMATION_KEYS) {
    clean[`${key}Enabled`] = Boolean(source[`${key}Enabled`]);
    clean[`${key}Intensity`] = clamp(source[`${key}Intensity`] ?? 50, 0, 150);
    clean[`${key}Speed`] = clamp(source[`${key}Speed`] ?? 100, 5, 1500);
  }
  clean.glowPulseColor = validHex(source.glowPulseColor) ? String(source.glowPulseColor).toLowerCase() : "#50beff";
  clean.glowEnabled = Boolean(source.glowEnabled);
  clean.transitionEnabled = source.transitionEnabled !== false;
  return clean;
}
function sanitizeImportedProfile(value, order, usedIds) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  let id = sanitizeSocketText(value.id, 128).trim();
  if (!id || usedIds.has(id) || id.includes(".") || id.startsWith("-=") || ["__proto__", "prototype", "constructor", TEMPORARY_TEMPLATE_ID].includes(id)) id = uid();
  usedIds.add(id);
  const profileName = sanitizeSocketText(value.profileName || value.displayName, 120).trim();
  if (!profileName) return null;
  const displayName = sanitizeSocketText(value.displayName || profileName, 120).trim() || profileName;
  const idleImage = sanitizePortraitSource(value.idleImage);
  const speakingImage = sanitizePortraitSource(value.speakingImage) || idleImage;
  const categories = dedupeCategories((Array.isArray(value.categories) ? value.categories : []).slice(0, 20).map(v => canonicalCategory(sanitizeSocketText(v, 80))).filter(Boolean));
  return {
    id, parentProfileId: sanitizeSocketText(value.parentProfileId || "", 128), profileName, displayName, idleImage, speakingImage,
    haloColor: validHex(value.haloColor) ? String(value.haloColor).toLowerCase() : defaultHaloColor(),
    haloIntensity: normalizeHaloIntensity(value.haloIntensity), haloSize: normalizeHaloSize(value.haloSize),
    categories, libraryFavorite: Boolean(value.libraryFavorite), order,
    ...(value.libraryFraming && typeof value.libraryFraming === "object" ? {libraryFraming: libraryFraming(value)} : {}),
    favoriteSlot: clamp(value.favoriteSlot || 0, 0, 100), isNarrator: false,
    animations: sanitizeImportedAnimations(value.animations)
  };
}
async function importProfileLibrary(file = undefined) {
  const tooLarge = L("Maskyma file is too large", "Fichier Maskyma trop volumineux");
  const invalid = L("Invalid Maskyma format", "Format Maskyma invalide");
  try {
    if (!file || Number(file.size || 0) > 2 * 1024 * 1024) throw new Error(tooLarge);
    const data = JSON.parse(await file.text());
    if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.profiles)) throw new Error(invalid);
    if (data.schema != null && Number(data.schema) !== 1) throw new Error(invalid);
    if (data.module != null && data.module !== MODULE_ID) throw new Error(invalid);
    if (data.profiles.length > 500) throw new Error(tooLarge);
    const existing = [...getProfiles()];
    const usedIds = new Set(existing.map(p => p.id));
    // Resolve parent links only after all imported IDs have been assigned.
    const pairs = data.profiles.map((p, i) => ({
      old: p.id,
      profile: sanitizeImportedProfile(p, existing.length + i, usedIds)
    })).filter(x => x.profile);
    const imported = pairs.map(x=>x.profile);
    const ids = new Map(pairs.map(x=>[x.old,x.profile.id]));
    for (const profile of imported) {
      profile.parentProfileId = ids.get(profile.parentProfileId) || "";
      if (!imported.some(p=>p.id===profile.parentProfileId && !p.parentProfileId)) profile.parentProfileId = "";
    }
    const importedCategories = (Array.isArray(data.categories) ? data.categories : []).slice(0, 200).map(v => canonicalCategory(sanitizeSocketText(v, 80))).filter(Boolean);
    const categories = dedupeCategories([...getCategories(), ...imported.flatMap(p => p.categories), ...importedCategories]);
    await saveProfiles([...existing, ...imported], {categories});
    ui.notifications.info(L(`${imported.length} profile(s) imported.`, `${imported.length} profil(s) importé(s).`));
    showProfilesMenu();
    return true;
  } catch(err) {
    console.error(`${MODULE_ID} | import`, err);
    ui.notifications.error(L("Unable to import this Maskyma file.", "Impossible d’importer ce fichier Maskyma."));
    return false;
  }
}

async function toggleMicrophone({ silent = false } = {}) {
  return state.stream || state.microphoneRequest ? disableMicrophone({ silent }) : enableMicrophone({ silent });
}
async function enableMicrophone({ silent = false } = {}) {
  const revision = ++state.microphoneRevision;
  await game.settings.set(MODULE_ID, "microphoneEnabled", true);
  if (revision !== state.microphoneRevision || state.destroyed) return false;
  return startMicrophone({ silent });
}
async function disableMicrophone({ silent = false } = {}) {
  stopMicrophone(!silent);
  await game.settings.set(MODULE_ID, "microphoneEnabled", false);
  return true;
}
async function startMicrophone({ silent = false } = {}) {
  if (state.destroyed) return false;
  if (state.microphoneRequest) return state.microphoneRequest.promise;
  if (state.stream) return true;
  const request = {};
  state.microphoneRequest = request;
  request.promise = openMicrophone(request, silent).finally(() => {
    if (state.microphoneRequest === request) state.microphoneRequest = null;
  });
  return request.promise;
}

async function openMicrophone(request, silent) {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      video: false
    });
    // Permission may arrive after Stop, or after a newer request has started.
    if (state.microphoneRequest !== request) {
      stream.getTracks().forEach(track => track.stop());
      return false;
    }
    state.stream = stream;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    state.context = new AudioCtx();
    await state.context.resume();
    if (state.microphoneRequest !== request) return false;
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
    if (state.microphoneRequest !== request) return false;
    console.error(`${MODULE_ID} | microphone`, error?.name);
    stopMicrophone(false);
    if (!silent) ui.notifications.error(L("Unable to access the microphone.", "Impossible d’accéder au microphone."));
    return false;
  }
}
function stopMicrophone(show = true) {
  state.microphoneRevision++;
  state.microphoneRequest = null;
  if (state.raf) cancelAnimationFrame(state.raf);
  state.raf = null;
  state.stream?.getTracks().forEach(track => track.stop());
  if (state.context && state.context.state !== "closed") state.context.close().catch(() => {});
  state.stream = null;
  state.context = null;
  state.analyser = null;
  state.voiceSamples = null;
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
  return thresholdForNoise(sensitivityParams(percent), noiseFloor);
}
function thresholdForNoise(params, noiseFloor) {
  return Math.max(params.base, noiseFloor * params.noiseMultiplier + params.noiseMargin);
}
function detectVoice() {
  if (!state.analyser) return;
  if (state.voiceSamples?.length !== state.analyser.fftSize) {
    state.voiceSamples = new Float32Array(state.analyser.fftSize);
  }
  const samples = state.voiceSamples;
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
  const provisional = thresholdForNoise(params, state.noiseFloor);
  // Learn ambient sound only while clearly below the current speech threshold.
  if (!state.speaking && level < provisional * 0.72) {
    const learningRate = 0.008 + (1 - params.sensitivity) * 0.012;
    state.noiseFloor = state.noiseFloor * (1 - learningRate) + level * learningRate;
  }
  const threshold = thresholdForNoise(params, state.noiseFloor);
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
  if (!fill) return;
  const marker = document.querySelector("#rp-meter-threshold");
  if (!marker) return;
  const value = document.querySelector("#rp-meter-value");
  const thresholdValue = document.querySelector("#rp-meter-threshold-value");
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
    if (element.id === "rp-config") {
      await game.settings.set(MODULE_ID, "configWindowCoords", JSON.stringify({left:Math.round(rect.left), top:Math.round(rect.top)}));
    }
    await game.settings.set(MODULE_ID, settingKey, JSON.stringify({ width: Math.round(rect.width), height: Math.round(rect.height) }));
  };
  handle.addEventListener("pointerdown", onPointerDown);
  handle.addEventListener("pointermove", onPointerMove);
  handle.addEventListener("pointerup", onPointerUp);
  handle.addEventListener("pointercancel", onPointerUp);
  const cleanup = () => {
    handle.removeEventListener("pointerdown", onPointerDown);
    handle.removeEventListener("pointermove", onPointerMove);
    handle.removeEventListener("pointerup", onPointerUp);
    handle.removeEventListener("pointercancel", onPointerUp);
  };
  cleanup.owner = element;
  state.dragCleanup.push(cleanup);
}

function bindConfigWindow(panel) {
  const size = { minWidth: 760, minHeight: 560 };
  applySavedWindowSize(panel, "configWindowSize", size);
  makeResizableWindow(panel, panel.querySelector(".rp-resize-handle"), "configWindowSize", size);
  const coords = readCoords("configWindowCoords");
  if (coords) fitConfigWindow(panel, coords);
  // Only the frame and banner initiate a move. Keep all controls interactive.
  makeDraggable(panel, panel, "configWindowCoords", false, target =>
    target === panel || (target.closest(".rp-config-header") && !target.closest("button,a,input")));
}

function makeDraggable(element, handle, settingKey, tracked = true, canStart = null) {
  if (!element || !handle) return;
  let drag = null;
  const onPointerDown = event => {
    if (event.button !== 0 || (canStart && !canStart(event.target))) return;
    event.preventDefault();
    const rect = element.getBoundingClientRect();
    drag = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    element.classList.add("rp-dragging");
    handle.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = event => {
    if (!drag) return;
    const box = portraitBox(element);
    const maxX = Math.max(0, window.innerWidth - box.width);
    const maxY = Math.max(0, window.innerHeight - box.height);
    // External grips can reach the viewport edge before their owner.
    const left = dragAxis(event.clientX, drag.dx - box.x, box.width, maxX) - box.x;
    const top = dragAxis(event.clientY, drag.dy - box.y, box.height, maxY) - box.y;
    setFixedCoords(element, left, top);
    if (element.id !== "rp-config") positionPlacementTools(element);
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
  const cleanup = () => {
    handle.removeEventListener("pointerdown", onPointerDown);
    handle.removeEventListener("pointermove", onPointerMove);
    handle.removeEventListener("pointerup", onPointerUp);
    handle.removeEventListener("pointercancel", onPointerUp);
  };
  cleanup.owner = element;
  if (tracked) {
    // Rebuilding a bar can replace its handle without removing the owning element.
    cleanup.handle = handle;
    for (let i = state.dragCleanup.length - 1; i >= 0; i--) {
      const previous = state.dragCleanup[i];
      if (previous.handle?.isConnected !== false) continue;
      previous();
      state.dragCleanup.splice(i, 1);
    }
    state.dragCleanup.push(cleanup);
  }
  return cleanup;
}
function cleanupDragging(preserveWindows = false) {
  for (const fn of state.dragCleanup.splice(0)) {
    if (preserveWindows && fn.owner?.isConnected && ["rp-config", "rp-profiles-menu"].includes(fn.owner.id)) { state.dragCleanup.push(fn); continue; }
    try { fn(); } catch {}
  }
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
function fitConfigWindow(panel, coords) {
  if (!panel) return;
  const {left, top} = coords ?? panel.getBoundingClientRect();
  setFixedCoords(panel, clamp(left, 0, Math.max(0, innerWidth - panel.offsetWidth)),
    clamp(top, 0, Math.max(0, innerHeight - panel.offsetHeight)));
}

function dragAxis(pointer, offset, size, limit) {
  let value = pointer - offset;
  if (offset < 0) value = Math.min(value, 2 * pointer);
  if (offset > size) value = Math.max(value, limit - 2 * (limit + size - 1 - pointer));
  return clamp(value, 0, limit);
}

// Keep only the normalized extent after the shared effect mask is evicted.
const imageExtents = new WeakMap();
const recentExtents = new Map();
function alphaExtent(mask) {
  const {alpha,width,height,padding:p} = mask;
  const w = width-2*p, h = height-2*p;
  let left=w, top=h, right=0, bottom=0;
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    if (!alpha[(y+p)*width+x+p]) continue;
    left=Math.min(left,x); top=Math.min(top,y);
    right=Math.max(right,x+1); bottom=Math.max(bottom,y+1);
  }
  const extent = right ? [left/w,top/h,right/w,bottom/h] : null;
  return extent;
}

// Keep the card square for the halo, name and background layers. Position
// the artwork around its visible bottom centre, also the pivot for speech.
function fitPlayerImage(img, data) {
  const card = img.parentElement;
  if (!card?.classList.contains("rp-player-card") || !data.width || !data.height) return;
  const [left, top, right, bottom] = data.extent ?? [0,0,1,1];
  const idle = img.classList.contains("rp-image-idle");
  const height = 1 / ((bottom-top) * (idle ? .96 : 1));
  const width = height * data.width / data.height;
  const center = (left+right)/2;
  // Avoid enormous compositor surfaces for pathological files (e.g. one opaque pixel).
  if (Math.max(width,height) > 16) return;
  const ratio = width * (right-left);
  img.style.setProperty("--rp-art-width", width*100+"%");
  img.style.setProperty("--rp-art-height", height*100+"%");
  img.style.setProperty("--rp-art-left", (0.5-center*width)*100+"%");
  img.style.setProperty("--rp-art-top", (1-bottom*height)*100+"%");
  img.style.setProperty("--rp-art-pivot", center*100+"% "+bottom*100+"%");
  img.dataset.visibleRatio = String(ratio);
  // Reserve the wider pose once so the neighbours stay put during speech.
  const key = idle ? "--rp-idle-ratio" : "--rp-talk-ratio";
  card.style.setProperty(key, String(ratio*(idle ? .96 : 1)));
}

function watchPortrait(img,element) {
  if (imageExtents.has(img)) return;
  // Rebuilding the HUD on lock must not reset positions while images decode.
  const key = img.currentSrc || img.src;
  const cached = recentExtents.get(key);
  imageExtents.set(img,cached || null);
  if (cached) { fitPlayerImage(img,cached); return; }
  const prepare = () => {
    if (!img.isConnected) return;
    // Cross-origin hosts may allow display but deny alpha reads.
    const fallback = {width:img.naturalWidth,height:img.naturalHeight,extent:null};
    imageExtents.set(img,fallback);
    fitPlayerImage(img,fallback);
    let synchronous = true;
    preparePortraitMask(img,mask=>{
      if (!img.isConnected) return;
      const data = recentExtents.get(key) || {
        extent:alphaExtent(mask), width:img.naturalWidth, height:img.naturalHeight
      };
      imageExtents.set(img,data);
      fitPlayerImage(img,data);
      recentExtents.set(key,data);
      if (recentExtents.size>64) recentExtents.delete(recentExtents.keys().next().value);
      // Restore saved negative coordinates once the image is readable.
      if (!synchronous && !element.classList.contains("rp-dragging")) {
        if (element.id==="rp-gm-detached") positionDetachedPortrait(element);
        else positionPortraitRail(element);
        positionNarratorControl();
      }
    });
    synchronous = false;
  };
  if (img.complete) prepare();
  else img.addEventListener("load",prepare,{once:true});
}

function portraitBox(element) {
  const full = {x:0,y:0,width:element.offsetWidth,height:element.offsetHeight};
  if (!["rp-hud","rp-gm-detached"].includes(element.id)) return full;
  let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity, pending=false;
  // Union of resting and talking images. Ignore transient speaking/float transforms.
  for (const img of element.querySelectorAll(".rp-card:not(.rp-gm-crossfade-ghost,.rp-expression-fade-snapshot) > img.rp-image")) {
    watchPortrait(img,element);
    const data=imageExtents.get(img);
    if (img.dataset.visibleRatio && img.clientWidth) {
      const card = img.parentElement;
      const zoom = img.classList.contains("rp-image-idle") ? .96 : (Number(card.style.getPropertyValue("--rp-zoom")) || 1);
      const half = card.clientHeight * Number(img.dataset.visibleRatio) * zoom / 2;
      const center = card.offsetLeft + card.clientWidth/2;
      x=Math.min(x, Math.floor(center-half));
      right=Math.max(right, Math.ceil(center+half));
      y=Math.min(y, Math.floor(card.offsetTop + card.clientHeight*(1-Math.max(1,zoom))));
      bottom=Math.max(bottom,card.offsetTop+card.clientHeight);
      continue;
    }
    if (!data?.extent || !img.clientWidth) { pending=true; continue; }
    const {extent,width,height}=data;
    const card=img.parentElement;
    // .rp-image uses object-fit:contain and object-position:center bottom.
    const scale=Math.min(img.clientWidth/width,img.clientHeight/height);
    const zoom=img.classList.contains("rp-image-idle") ? .96 : (Number(card.style.getPropertyValue("--rp-zoom")) || 1);
    const w=width*scale*zoom, h=height*scale*zoom;
    const ox=card.offsetLeft+img.offsetLeft+(img.clientWidth-w)/2;
    const oy=card.offsetTop+img.offsetTop+img.clientHeight-h;
    x=Math.min(x,Math.floor(ox+extent[0]*w));
    y=Math.min(y,Math.floor(oy+extent[1]*h));
    right=Math.max(right,Math.ceil(ox+extent[2]*w));
    bottom=Math.max(bottom,Math.ceil(oy+extent[3]*h));
  }
  return pending || !Number.isFinite(x) ? full : {x,y,width:right-x,height:bottom-y};
}

function keepCardToolsVisible(element,frame) {
  if (!["rp-hud","rp-gm-detached"].includes(element.id)) return;
  for (const item of element.querySelectorAll(".rp-name,.rp-gm-eject,.rp-portrait-reorder-handle")) {
    const card=item.parentElement;
    const x=frame.left+card.offsetLeft+item.offsetLeft;
    const y=frame.top+card.offsetTop+item.offsetTop;
    const dx=clamp(x,0,Math.max(0,innerWidth-item.offsetWidth))-x;
    const dy=clamp(y,0,Math.max(0,innerHeight-item.offsetHeight))-y;
    item.style.translate=dx||dy ? dx+"px "+dy+"px" : "";
  }
}

function positionPlacementTools(element) {
  const frame = element.getBoundingClientRect();
  keepCardToolsVisible(element,frame);
  const grip = element.querySelector(":scope > :is(.rp-drag-handle,.rp-narrator-drag)");
  if (!grip) return;
  const box = portraitBox(element);
  const r = new DOMRect(frame.left+box.x,frame.top+box.y,box.width,box.height);
  const place = (button, x, y) => {
    const left = clamp(x, 0, Math.max(0, innerWidth - button.offsetWidth));
    const top = clamp(y, 0, Math.max(0, innerHeight - button.offsetHeight));
    button.style.left = (left - frame.left - element.clientLeft) + "px";
    button.style.top = (top - frame.top - element.clientTop) + "px";
  };
  const attach = element.querySelector("[data-rp-gm-attach]");
  if (attach) {
    place(grip, r.right - grip.offsetWidth, r.top);
    const below = r.bottom + 4;
    const above = r.top - attach.offsetHeight - 4;
    const y = below + attach.offsetHeight <= innerHeight ? below :
      above >= 0 ? above : r.bottom - attach.offsetHeight;
    place(attach, r.left + (r.width - attach.offsetWidth) / 2, y);
    return;
  }
  const w = grip.offsetWidth, h = grip.offsetHeight;
  const x = r.left + (r.width - w) / 2, y = r.top + (r.height - h) / 2;
  const horizontal = [[x,r.top-h-4],[x,r.bottom+4]];
  const vertical = [[r.left-w-4,y],[r.right+4,y]];
  const options = r.width >= r.height ? horizontal.concat(vertical) : vertical.concat(horizontal);
  const target = options.find(([a,b]) => a >= 0 && b >= 0 && a+w <= innerWidth && b+h <= innerHeight);
  place(grip, ...(target || options[0]));
}

function fitHudElement(element) {
  const r = element.getBoundingClientRect();
  const box = portraitBox(element);
  const x = clamp(r.left+box.x, 0, Math.max(0, innerWidth-box.width))-box.x;
  const y = clamp(r.top+box.y, 0, Math.max(0, innerHeight-box.height))-box.y;
  if (x !== r.left || y !== r.top) setFixedCoords(element, x, y);
  positionPlacementTools(element);
}

function positionDetachedPortrait(element) {
  const coords = readCoords("gmPortraitCoords");
  setFixedCoords(element, coords?.left ?? (innerWidth - element.offsetWidth) / 2,
    coords?.top ?? (innerHeight - element.offsetHeight) / 2);
  fitHudElement(element);
}

function positionPortraitRail(hud) {
  const coords = readCoords("portraitsCoords");
  if (coords) setFixedCoords(hud, coords.left, coords.top);
  else applyLegacyHudPosition(hud);
  fitHudElement(hud);
}

function applySavedPositions(event) {
  if (event?.type === "resize") fitConfigWindow(document.getElementById("rp-config"));
  positionExpressionShortcuts();
  const hud = document.getElementById("rp-hud");
  const controls = document.getElementById("rp-controls");
  const shortcuts = document.getElementById("rp-shortcuts");
  if (hud) positionPortraitRail(hud);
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
  for (const element of [controls, shortcuts]) if (element) fitHudElement(element);
  if (gmFloating && gmDetached()) positionDetachedPortrait(gmFloating);
  positionNarratorControl();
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
  await game.settings.set(MODULE_ID, "expressionCoords", "");
  await game.settings.set(MODULE_ID, "portraitsCoords", "");
  await game.settings.set(MODULE_ID, "controlsCoords", "");
  await game.settings.set(MODULE_ID, "shortcutCoords", "");
  await game.settings.set(MODULE_ID, "gmPortraitCoords", "");
  await game.settings.set(MODULE_ID, "narratorButtonCoords", "");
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
  // Preserve the stored amplitude: historical 50 now displays as 100%.
  const intensity = clamp(game.settings.get(MODULE_ID, `${key}Intensity`) ?? 50, 0, 150);
  const speed = clamp(game.settings.get(MODULE_ID, `${key}Speed`) ?? 100, 5, 1500);
  const fr = CURRENT_LANGUAGE === "fr";
  const speedText = (speed / 100).toLocaleString(fr ? "fr-FR" : "en-US", {maximumFractionDigits:2});
  return `<div class="rp-animation-control rp-animation-control-dual">
    <label class="rp-checkbox"><input name="${enabledKey}" type="checkbox" ${enabled ? "checked" : ""}> ${label}</label>
    <div class="rp-animation-dual-settings">
      <label class="rp-animation-intensity"><span>${fr ? "Intensité" : "Intensity"}</span><input name="${key}Intensity" type="range" min="0" max="150" step="0.5" value="${intensity}"><output class="rp-animation-intensity-value" data-intensity-for="${key}Intensity">${intensity * 2}%</output></label>
      <label class="rp-animation-intensity"><span>${fr ? "Vitesse" : "Speed"}</span><input name="${key}Speed" type="range" min="5" max="1500" step="1" value="${speed}"><output class="rp-animation-intensity-value" data-speed-for="${key}Speed">×${speedText}</output></label>
    </div>
    <button type="button" class="rp-preview-animation-button" data-preview-animation="${key}" aria-pressed="false" title="${fr ? "Aperçu" : "Preview"} ${label}"><i class="fas fa-eye"></i></button>
  </div>`;
}

function motionSettingsHTML() {
  const columns = `<div class="rp-motion-columns"><span>${L("Effect","Effet")}</span><span>${L("Intensity","Intensité")}</span><span>${L("Speed","Vitesse")}</span></div>`;
  return `<div class="rp-profile-animation-section rp-compact-card">
    <div class="rp-motion-heading"></div>
    <div class="rp-motion-tabs" role="group" aria-label="Animations">
      <button type="button" data-motion="speech" aria-pressed="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 9v6M6 4v16M10 8v8M14 2v20M18 7v10M22 10v4"/></svg> ${L("Speech","Parole")}</button>
      <button type="button" data-motion="continuous" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12C9 8 7 6 5 7C0 8 0 16 5 17C9 18 15 6 19 7C24 8 24 16 19 17C17 18 15 16 12 12Z"/></svg> ${L("Continuous","Continu")}</button>
      <button type="button" data-motion="background" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 7 12 2 23 7 12 12Z M1 12 12 17 23 12 M1 17 12 22 23 17"/></svg> ${L("Background","Arrière-plan")}</button>
    </div>
    <div class="rp-animation-controls" data-motion-panel="speech">${columns}
      ${animationControlHTML("zoom", "Zoom", true)}
      ${animationControlHTML("bounce", L("Bounce", "Rebond"), true)}
      ${animationControlHTML("shake", L("Shake", "Secousse"))}
      ${animationControlHTML("pop", L("Pop", "Impulsion"))}
      ${animationControlHTML("tilt", L("Tilt", "Inclinaison"))}
      ${animationControlHTML("slide", L("Slide", "Glissement"))}<div class="rp-animation-control rp-transition-control"><label class="rp-checkbox"><input name="transitionEnabled" type="checkbox" ${game.settings.get(MODULE_ID, "transitionEnabled") ? "checked" : ""}> Transition</label><span class="rp-transition-description"></span><button type="button" class="rp-preview-animation-button" data-preview-animation="transition" aria-pressed="false" title="${L("Preview transition", "Aperçu de la transition")}"><i class="fas fa-eye"></i></button></div></div>

    <div class="rp-animation-controls" data-motion-panel="continuous" hidden>${columns}
      ${animationControlHTML("breathing", L("Breathing", "Respiration"))}
      ${animationControlHTML("float", L("Float", "Flottement"))}
      ${animationControlHTML("glowPulse", L("Glow pulse", "Pulsation lumineuse"))}
    <div class="rp-glow-pulse-color-settings">
      <label class="rp-glow-pulse-color-title">${CURRENT_LANGUAGE === "fr" ? "Couleur de la pulsation lumineuse" : "Glow Pulse color"}</label>
      <div class="rp-color-row"><input name="glowPulsePicker" type="color" value="#50beff" aria-label="${L("Glow pulse color", "Couleur de la pulsation lumineuse")}"><input name="glowPulseColor" type="text" value="#50beff" maxlength="7" placeholder="#50beff" aria-label="${L("Glow pulse HEX color", "Couleur HEX de la pulsation lumineuse")}"></div>
      <div class="rp-color-favorites-wrap"><span class="rp-color-favorites-label">${CURRENT_LANGUAGE === "fr" ? "Couleurs déjà utilisées" : "Previously used colors"}</span>${renderHaloColorFavorites().replaceAll('data-halo-favorite=', 'data-glow-pulse-color=')}</div>
    </div></div>
    <div data-motion-panel="background" hidden></div></div>`;
}

function bindMotionTabs(panel) {
  const tabs = panel.querySelector(".rp-motion-tabs");
  tabs.addEventListener("click", event => {
    const button = event.target.closest("[data-motion]");
    if (!button) return;
    for (const item of tabs.children) item.setAttribute("aria-pressed", String(item === button));
    for (const section of panel.querySelectorAll("[data-motion-panel]")) {
      section.hidden = section.dataset.motionPanel !== button.dataset.motion;
    }
    panel.dispatchEvent(new Event("maskyma:stop-preview-test"));
  });
}

function haloSettingsHTML() {
  return `<div class="rp-halo-layout">
    <section class="rp-editor-themed-card rp-halo-heading">
      <h4><i class="fas fa-power-off"></i> Activation</h4>
      <label class="rp-checkbox"><input name="glowEnabled" type="checkbox" ${game.settings.get(MODULE_ID, "glowEnabled") ? "checked" : ""}> ${L("Enable halo", "Activer le halo")}</label>
      <button type="button" class="rp-preview-animation-button" data-preview-animation="halo" aria-pressed="false" title="${L("Preview halo", "Aperçu du halo")}"><i class="fas fa-eye"></i> ${L("Preview", "Aperçu")}</button>
    </section>
    <section class="rp-editor-themed-card">
      <h4><i class="fas fa-palette"></i> ${L("Halo color", "Couleur du halo")}</h4>
      <div class="rp-color-row">
        <input name="profileHaloPicker" type="color" value="#50beff" aria-label="${L("Halo color", "Couleur du halo")}">
        <input name="profileHaloColor" type="text" value="#50beff" maxlength="7" placeholder="#50beff" aria-label="${L("Halo HEX color", "Couleur HEX du halo")}">
      </div>
      <div class="rp-color-favorites-wrap"><span class="rp-color-favorites-label">${L("Previously used colors", "Couleurs déjà utilisées")}</span>${renderHaloColorFavorites()}</div>
    </section>
    <section class="rp-editor-themed-card">
      <h4><i class="fas fa-sliders"></i> ${L("Settings", "Réglages")}</h4>
      <div class="rp-range-grid">
        <label>${L("Intensity:", "Intensité :")} <span id="rp-profile-halo-intensity-value">${DEFAULT_HALO_INTENSITY}</span>%<input name="profileHaloIntensity" type="range" min="0" max="100" step="1" value="${DEFAULT_HALO_INTENSITY}"></label>
        <label>${L("Size:", "Taille :")} <span id="rp-profile-halo-size-value">${DEFAULT_HALO_SIZE}</span>%<input name="profileHaloSize" type="range" min="50" max="200" step="5" value="${DEFAULT_HALO_SIZE}"></label>
      </div>
    </section>
  </div>`;
}

// Localized renderer: behavior remains shared; only presentation markup is duplicated.
function positionNarratorControl() {
  if (!game.user.isGM) { document.getElementById("rp-narrator-control")?.remove(); return; }
  let control = document.getElementById("rp-narrator-control");
  if (!control) {
    control = document.createElement("div");
    control.id = "rp-narrator-control";
    const placement = Boolean(game.settings.get(MODULE_ID, "placementMode"));
    control.innerHTML = `${placement ? `<button type="button" class="rp-narrator-drag" title="${L("Move Narrator button", "Déplacer le bouton Narrateur")}" aria-label="${L("Move Narrator button", "Déplacer le bouton Narrateur")}"><i class="fas fa-grip" aria-hidden="true"></i></button>` : ""}${tokenAutoButtonHTML({userId: game.user.id})}`;
    document.body.appendChild(control);
    bindTokenAutoButtons(control);
    if (placement) makeDraggable(control, control.querySelector('.rp-narrator-drag'), "narratorButtonCoords");
  }
  if (control.classList.contains("rp-dragging")) return;
  const coords = readCoords("narratorButtonCoords");
  const card = document.querySelector(`.rp-card[data-user-id="${CSS.escape(String(game.user.id))}"]:not(.rp-gm-crossfade-ghost)`);
  const rect = card?.getBoundingClientRect();
  // Keep the automatic narrator control beside the portrait at either edge.
  const beside = rect && rect.right + 8 + control.offsetWidth > innerWidth
    ? rect.left - 8 - control.offsetWidth : rect?.right + 8;
  const left = coords?.left ?? (rect ? beside : innerWidth - 110);
  const top = coords?.top ?? (rect ? rect.bottom - control.offsetHeight - 12 : innerHeight - control.offsetHeight - 100);
  setFixedCoords(control, clamp(left, 0, Math.max(0, innerWidth - control.offsetWidth)), clamp(top, 0, Math.max(0, innerHeight - control.offsetHeight)));
  positionPlacementTools(control);
}

function tokenAutoButtonHTML(user) {
  if (!game.user.isGM || user.userId !== game.user.id) return "";
  const enabled = Boolean(game.settings.get(MODULE_ID, "narratorLocked"));
  return `<button type="button" class="rp-token-auto-button" data-token-auto-toggle aria-pressed="${enabled}" title="${L("Keep Narrator visible despite token selection", "Maintenir le narrateur visible malgré la sélection des tokens")}"><i class="fas fa-lock" aria-hidden="true"></i><span>${enabled ? L("Narrator ON", "Narrateur verrouillé") : L("Narrator OFF", "Narrateur automatique")}</span></button>`;
}
function refreshTokenAutoButtons() {
  if (!game.user.isGM) return;
  const enabled = Boolean(game.settings.get(MODULE_ID, "narratorLocked"));
  document.querySelectorAll('[data-token-auto-toggle]').forEach(button => {
    button.setAttribute('aria-pressed', String(enabled));
    button.querySelector('span').textContent = enabled ? L("Narrator ON", "Narrateur verrouillé") : L("Narrator OFF", "Narrateur automatique");
  });
  document.querySelectorAll('[data-token-auto]').forEach(input => { input.checked = Boolean(game.settings.get(MODULE_ID, "autoTokenPortrait")); });
}
function bindTokenAutoButtons(root) {
  root?.querySelectorAll('[data-token-auto-toggle]').forEach(button => {
    button.addEventListener('pointerdown', event => event.stopPropagation());
    button.addEventListener('click', async event => {
      event.preventDefault(); event.stopPropagation();
      if (!game.user.isGM) return;
      button.disabled = true;
      try { await game.settings.set(MODULE_ID, "narratorLocked", !game.settings.get(MODULE_ID, "narratorLocked")); }
      finally { button.disabled = false; }
    });
  });
}

function avatarExclusionsHTML() {
  if (!game.user.isGM) return "";
  return `<section class="rp-section rp-compact-card"><h3>${L("Excluded GM portraits", "Portraits interdits au MJ")}</h3>
    <p>${L("Shared by all GMs. Excludes every token of these actors on every scene, and their linked Maskyma profiles. Selecting an excluded token returns to Narrator.", "Liste commune aux MJ. Exclut tous les tokens de ces acteurs sur toutes les cartes et leurs profils Maskyma associés. Sélectionner un token exclu revient au narrateur.")}</p>
    <label>${L("Actor", "Acteur")}<select data-avatar-exclusion-actor>${Array.from(game.actors).sort((a,b)=>a.name.localeCompare(b.name)).map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select></label>
    <button type="button" data-avatar-exclusion-add>${L("Add actor", "Ajouter l’acteur")}</button>
    <h4>${L("Excluded actors", "Acteurs exclus")}</h4>
    <div data-avatar-exclusion-list></div><p data-avatar-exclusion-status aria-live="polite"></p>
  </section>`;
}
function refreshAvatarExclusions(root = document) {
  if (!game.user?.isGM) return;
  root.querySelectorAll('[data-avatar-exclusion-list]').forEach(list => {
    const ids = excludedActorIds(game, MODULE_ID);
    list.innerHTML = ids.length ? ids.map(id => `<div class="rp-exclusion-row"><span>${esc(game.actors.get(id)?.name || L("Deleted actor", "Acteur supprimé"))}</span><button type="button" data-avatar-exclusion-remove="${esc(id)}">${L("Remove", "Retirer")}</button></div>`).join("") : `<p>${L("No excluded actors.", "Aucun acteur exclu.")}</p>`;
  });
}
function bindAvatarExclusions(panel) {
  if (!game.user.isGM) return;
  refreshAvatarExclusions(panel);
  panel.addEventListener('click', async event => {
    const button = event.target.closest('[data-avatar-exclusion-add],[data-avatar-exclusion-remove]');
    if (!button || !game.user.isGM) return;
    const status = panel.querySelector('[data-avatar-exclusion-status]');
    const ids = new Set(excludedActorIds(game, MODULE_ID));
    if (button.hasAttribute('data-avatar-exclusion-remove')) ids.delete(button.dataset.avatarExclusionRemove);
    else {
      const additions = [panel.querySelector('[data-avatar-exclusion-actor]').value].filter(id => game.actors.has(id));
      if (!additions.length) { status.textContent = L("Choose an actor from the list.", "Choisis un acteur dans la liste."); return; }
      additions.forEach(id => ids.add(id));
    }
    button.disabled = true;
    try {
      await game.settings.set(MODULE_ID, 'excludedAvatarActors', [...ids]);
      refreshAvatarExclusions(panel);
      status.textContent = L("Exclusions saved.", "Exclusions enregistrées.");
    } catch (error) { console.error(error); status.textContent = L("Could not save exclusions.", "Impossible d’enregistrer les exclusions."); }
    finally { button.disabled = false; }
  });
}

function tokenSelectionHTML() {
  if (!game.user.isGM) return `<section class="rp-section rp-compact-card"><h3>${L("Token expressions","Expressions des tokens")}</h3>
    <p>${L("Select one owned token. Its actor’s name matches a unique profile automatically. Link a profile here to override that match for the bar and Stream Deck.","Sélectionnez un token que vous contrôlez. Si son acteur porte le nom d’un seul profil, ses expressions apparaissent automatiquement. Vous pouvez aussi choisir le profil à utiliser pour la barre et le Stream Deck.")}</p>
    <label>${L("Profile","Profil")}<select data-token-profile><option value="">${L("Automatic","Automatique")}</option>${tokenProfileOptions()}</select></label>
    <button type="button" data-token-associate>${L("Link to selected actor","Associer à l’acteur sélectionné")}</button>
    <p data-token-status aria-live="polite"></p>
    <p data-player-deck aria-live="polite"></p>
    <button type="button" data-deck-resync>${L("Resync Stream Deck","Resynchroniser le Stream Deck")}</button></section>`;
  return `<section class="rp-section rp-compact-card"><h3>${L("Token portraits (GM)", "Portraits des tokens (MJ)")}</h3>
    <label class="rp-checkbox"><input type="checkbox" data-token-auto ${game.settings.get(MODULE_ID, "autoTokenPortrait") ? "checked" : ""}> ${L("Activate portrait when selecting a token", "Activer le portrait en sélectionnant un token")}</label>
    <p>${L("One selected token activates its linked profile, or its token artwork. Deselecting returns to Narrator; multiple selection does not switch it.", "Un token sélectionné active son profil associé ou son illustration. Désélectionner revient au narrateur ; une sélection multiple ne le change pas.")}</p>
    <label>${L("Profile to associate", "Profil à associer")}<select data-token-profile><option value="">${L("Token artwork (no association)", "Illustration du token (sans association)")}</option>${tokenProfileOptions()}</select></label>
    <button type="button" data-token-associate>${L("Associate with the selected token’s actor", "Associer à l’acteur du token sélectionné")}</button>
    <p>${L("Saved immediately on the actor for this GM, across all scenes and future token drops. Choose no association to remove the link. The original profile and all its effects are used.", "Enregistrement immédiat sur l’acteur pour ce MJ, sur toutes les cartes et les futurs tokens déposés. Choisir sans association pour retirer le lien. Le profil original et tous ses effets sont utilisés.")}</p>
    <p data-token-status aria-live="polite"></p>
  </section>`;
}
function tokenProfileOptions() {
  return getProfiles().filter(p => !p.parentProfileId)
    .map(p => `<option value="${esc(p.id)}">${esc(p.profileName || p.displayName)}</option>`).join("");
}

function refreshTokenProfiles(panel) {
  const select = panel.querySelector("[data-token-profile]");
  if (!select) return;
  const previous = select.value;
  select.replaceChildren(select.options[0]);
  select.insertAdjacentHTML("beforeend", tokenProfileOptions());
  select.value = previous;
  if (select.selectedIndex < 0) select.selectedIndex = 0;
}

function refreshPlayerDeck(panel, context) {
  const info = panel?.querySelector("[data-player-deck]");
  if (!info || game.user.isGM) return;
  const selected = canvas.tokens?.controlled ?? [];
  const token = selected.length === 1 ? selected[0] : null;
  const actor = token && tokenSelection?.actorFor(token);
  const linked = actor?.isOwner && token.isOwner !== false ? tokenSelection.profileFor(token) : null;
  const select = panel.querySelector("[data-token-profile]");
  const key = JSON.stringify([actor?.id,linked?.id]);
  if (select.dataset.link !== key) {
    select.dataset.link = key;
    select.value = linked?.id || "";
    panel.querySelector("[data-token-status]").textContent = "";
  }
  const root = context.expressions[0];
  const feedback = globalThis.MaskymaStream?.deckFeedback?.(context);
  info.textContent = [root?.profileName || root?.displayName || L("No profile","Aucun profil"),
    context.expressions.length + L(" keys (including default)"," touches (portrait par défaut inclus)"),
    feedback && "Stream Deck · " + feedback].filter(Boolean).join(" · ");
}

function bindTokenSelectionUI(panel) {
  if (!game.user.isGM) {
    const update = () => refreshPlayerDeck(panel,getExpressionContext());
    panel.addEventListener("maskyma-deck-status",update);
    panel.querySelector("[data-deck-resync]")?.addEventListener("click", async () => {
      await globalThis.MaskymaStream?.resyncDeck?.();
      update();
    });
    update();
  }
  const status = panel.querySelector('[data-token-status]');
  panel.querySelector('[data-token-auto]')?.addEventListener('change', async event => {
    await game.settings.set(MODULE_ID, "autoTokenPortrait", event.target.checked);
  });
  panel.querySelector('[data-token-associate]')?.addEventListener('click', async () => {
    const selected = canvas.tokens?.controlled ?? [];
    if (selected.length !== 1) { status.textContent = L("Select exactly one token first.", "Sélectionne d’abord un seul token."); return; }
    const token = selected[0], actor = tokenSelection?.actorFor(token);
    if (!actor) { status.textContent = L("This token has no world actor to store the association.", "Ce token n’a pas d’acteur dans le monde pour conserver l’association."); return; }
    try {
      const ok = await tokenSelection.associate(token, panel.querySelector('[data-token-profile]').value);
      status.textContent = ok ? L("Association saved: ", "Association enregistrée : ") + actor.name : L("Could not confirm the link. Check actor permissions.", "Association non confirmée. Vérifie les droits sur l’acteur.");
    } catch (error) { console.error(error); status.textContent = L("Could not save the association.", "Impossible d’enregistrer l’association."); }
  });
}

async function pickProfileImage(input, isCurrent) {
  try {
    await showImagePicker(input.value.trim(), path => {
      if (!input.isConnected || !isCurrent() || !path) return;
      const source = sanitizePortraitSource(path);
      if (!source) return;
      input.value = source;
      for (const type of ["input", "change"]) input.dispatchEvent(new Event(type, {bubbles:true}));
    });
  } catch {
    ui.notifications.warn(L("Cannot open the image browser. Check your file permissions.", "Impossible d’ouvrir le sélecteur d’images. Vérifie tes droits d’accès aux fichiers."));
  }
}

function bindProfileImageThumbs(panel, fields) {
  let selection = 0;
  panel.querySelector(".rp-profile-editor")?.addEventListener("maskyma:profile-editor-selected", () => selection++);
  for (const name of ["idleImage", "speakingImage"]) {
    const input = fields[name];
    if (!input) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "rp-import-image";
    button.innerHTML = '<i class="fas fa-folder-open" aria-hidden="true"></i> ' + L("Import", "Importer");
    button.setAttribute("aria-label", L("Import ", "Importer ") + (name === "idleImage" ? L("idle image", "l’image neutre") : L("speaking image", "l’image parlante")));
    button.addEventListener("click", () => {
      const current = selection;
      pickProfileImage(input, () => selection === current && !input.disabled);
    });
    input.after(button);
  }
  // Miniatures locales des URL : mises à jour à la saisie et au changement de profil.
  // Aucune sauvegarde, aucun message réseau et aucun changement des images du HUD.
  const refreshImageUrlThumbs = () => {
    for (const name of ["idleImage", "speakingImage"]) {
      const input = fields[name];
      const thumb = panel.querySelector(`[data-image-thumb="${name}"]`);
      const img = thumb?.querySelector("img");
      if (!input || !thumb || !img) continue;
      const raw = input.value.trim();
      const safe = raw ? sanitizePortraitSource(raw) : "";
      thumb.classList.toggle("rp-image-url-thumb-empty", !safe);
      img.hidden = !safe;
      if (safe) {
        if (img.getAttribute("src") !== safe) img.setAttribute("src", safe);
      } else img.removeAttribute("src");
    }
  };
  for (const name of ["idleImage", "speakingImage"]) {
    fields[name]?.addEventListener("input", refreshImageUrlThumbs);
    fields[name]?.addEventListener("change", refreshImageUrlThumbs);
  }
  panel.querySelector(".rp-profile-editor")?.addEventListener("rp-profile-animation-values-loaded", refreshImageUrlThumbs);
  refreshImageUrlThumbs();
}

function bindProfileFilters(panel, fields) {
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
    if (count) {
      const total = editorProfiles().length;
      count.textContent = L(
        `${total} profile${total !== 1 ? "s" : ""} — ${visible} shown`,
        `${total} profil${total > 1 ? "s" : ""} — ${visible} affiché${visible > 1 ? "s" : ""}`
      );
    }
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
    wrap.innerHTML = items.length ? items.map(c => `<div class="rp-category-manager-row" data-category-row="${esc(c)}"><input type="text" value="${esc(c)}" aria-label="${L("Category name", "Nom de la catégorie")} ${esc(c)}"><button type="button" data-action="renameCategory" data-category="${esc(c)}" title="${L("Rename", "Renommer")}"><i class="fas fa-pen"></i></button><button type="button" data-action="deleteCategory" data-category="${esc(c)}" title="${L("Delete", "Supprimer")}"><i class="fas fa-trash"></i></button></div>`).join("") : `<span class="rp-category-empty">${L("No categories created.", "Aucune catégorie créée.")}</span>`;
  };
  const refreshCategoryControls = () => {
    const items = getCategories();
    const selectedCategory = fields.categorySelect.value;
    const filterCategory = configCategory?.value || "";
    fields.categorySelect.innerHTML = `<option value="">${L("Choose an existing category…", "Choisir une catégorie existante…")}</option>${items.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}`;
    if (selectedCategory && items.some(c => categoryKey(c) === categoryKey(selectedCategory))) fields.categorySelect.value = items.find(c => categoryKey(c) === categoryKey(selectedCategory));
    if (configCategory) {
      configCategory.innerHTML = `<option value="">${L("All categories", "Toutes les catégories")}</option>${items.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}`;
      if (filterCategory && items.some(c => categoryKey(c) === categoryKey(filterCategory))) configCategory.value = items.find(c => categoryKey(c) === categoryKey(filterCategory));
    }
    renderCategoryManager();
    refreshProfileSearchMetadata();
    applyConfigProfileFilter();
  };
  renderCategoryManager();
  return { configSearch, configCategory, applyConfigProfileFilter, refreshCategoryControls };
}

function showConfigPanelEN(initialProfileId = "", profileScrollTop = null, editorScrollTop = null, systemScrollTop = null, {newProfile = false} = {}) {
  // Close the profile library before opening configuration.
  closeProfilesMenu();
  state.sensitivityPreview = null;
  document.getElementById("rp-config")?.remove();
  const profiles = editorProfiles();
  const categories = getCategories();
  const panel = document.createElement("div");
  panel.id = "rp-config";
  const narratorField = game.user.isGM ? '<label class="rp-checkbox"><input name="isNarrator" type="checkbox"> Set as Narrator</label>' : "";
  const allowedConfigTabs = ["profiles", "hud", "system"];
  const lastTab = game.settings.get(MODULE_ID, "configActiveTab");
  const rememberedTab = lastTab === "shortcuts" ? "hud" : lastTab;
  const initialTab = newProfile || initialProfileId ? "profiles" : (allowedConfigTabs.includes(rememberedTab) ? rememberedTab : "profiles");
  panel.innerHTML = `<button type="button" class="rp-resize-handle" title="Resize window" aria-label="Resize window"><i class="fas fa-up-right-and-down-left-from-center"></i></button><div class="rp-config-header rp-branded-header">${maskymaBrandHTML()}<button data-action="close" title="Close"><i class="fas fa-xmark"></i></button></div>
    <nav class="rp-config-tabs" role="tablist" aria-label="Maskyma control panel">
      <button type="button" data-config-tab="profiles" role="tab"><i class="fas fa-user"></i><span>Profiles</span></button>
      <button type="button" data-config-tab="hud" role="tab"><i class="fas fa-display"></i><span>HUD</span></button>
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
              <div class="rp-config-profile-count" data-config-profile-count>${editorProfiles().length} profile${editorProfiles().length !== 1 ? "s" : ""} — ${profiles.length} shown</div>
              <div class="rp-profile-list rp-profile-list-scroll">${profiles.map(p => `<button data-edit-id="${esc(p.id)}" data-profile-search="${esc(`${p.profileName || ""} ${p.displayName || ""} ${(p.categories || []).join(" ")}`.toLowerCase())}"><img src="${esc(p.idleImage || MYSTERY)}" alt="" style="${libraryFramingStyle(p)}"><span>${esc(p.profileName)}</span>${game.user.isGM && p.isNarrator ? '<i class="fas fa-book-open" title="Narrator"></i>' : ""}</button>`).join("")}</div>
            </div>
          </aside>
          <main class="rp-config-column rp-config-column-profile">
            <div class="rp-column-title"><h3>Create / edit profile</h3></div>
            <div class="rp-profile-editor"><p class="rp-temporary-template-note">${L("Temporary avatar: the selected token supplies the image and name. Configure its animations and halo here.", "Avatar temporaire : le token sélectionné fournit l’image et le nom. Configure ici ses animations et son halo.")}</p><input type="hidden" name="id"><nav class="rp-editor-tabs" role="tablist" aria-label="Profile sections"><button type="button" data-editor-tab="profile" class="active" aria-selected="true">Profile</button><button type="button" data-editor-tab="animations" aria-selected="false">Animations</button><button type="button" data-editor-tab="halo" aria-selected="false">Halo</button></nav><div class="rp-editor-tab-panel active" data-editor-tab-panel="profile">
              <div class="rp-form-grid rp-form-grid-2">
                <div class="rp-editor-identity rp-editor-themed-card"><h4><i class="fas fa-id-card"></i> Identification</h4><label>Profile name<input name="profileName" type="text" placeholder="e.g. Merchant"></label>
                <label>Display name<input name="displayName" type="text"></label>
              </div></div>
              <div class="rp-profile-media">
              <div class="rp-editor-images rp-editor-themed-card"><h4><i class="fas fa-images"></i> Profile images</h4><label><span>Idle image <small class="rp-field-hint">PNG, WebP, GIF or animated WebP</small></span><span class="rp-image-url-row"><span class="rp-image-url-thumb" data-image-thumb="idleImage" aria-label="Image preview"><i class="fas fa-image" aria-hidden="true"></i><img alt="" loading="lazy" hidden></span><input name="idleImage" type="text" placeholder="worlds/.../idle.png, idle.webp or idle.gif"></span></label>
              <label><span>Speaking image <small class="rp-field-hint">PNG, WebP, GIF or animated WebP</small></span><span class="rp-image-url-row"><span class="rp-image-url-thumb" data-image-thumb="speakingImage" aria-label="Image preview"><i class="fas fa-image" aria-hidden="true"></i><img alt="" loading="lazy" hidden></span><input name="speakingImage" type="text" placeholder="worlds/.../talking.png, talking.webp or talking.gif"></span></label>
              </div><div class="rp-category-section rp-compact-card rp-editor-themed-card">
                <h4><i class="fas fa-layer-group"></i> Categories</h4>
                <div class="rp-category-picker"><select name="categorySelect"><option value="">Choose an existing category…</option>${categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select><button type="button" data-action="addCategoryToProfile"><i class="fas fa-plus"></i> Add</button></div>
                <div class="rp-selected-categories" data-selected-categories></div>
                <div class="rp-category-create"><input name="newCategory" type="text" placeholder="E.g. Guild, Army, Merchants"><button type="button" data-action="createCategory"><i class="fas fa-folder-plus"></i> Create</button></div>
                <details class="rp-category-manager-wrap"><summary>Manage categories</summary><div class="rp-category-manager" data-category-manager></div></details>
              </div>
              </div>
              <div class="rp-editor-options rp-editor-themed-card"><h4><i class="fas fa-cog"></i> Options</h4><div class="rp-form-grid rp-form-grid-2 rp-profile-meta">
                <label class="rp-checkbox"><input name="libraryFavorite" type="checkbox"> Library favorite</label>
                <label>Favorite<select name="favoriteSlot"><option value="0">None</option></select></label>
              </div>
              ${narratorField}</div>
              </div><div class="rp-editor-tab-panel" data-editor-tab-panel="animations" hidden>${motionSettingsHTML()}</div><div class="rp-editor-tab-panel" data-editor-tab-panel="halo" hidden>${haloSettingsHTML()}</div><div class="rp-config-actions rp-profile-actions"><button data-action="saveProfile"><i class="fas fa-floppy-disk"></i> Save</button><button type="button" class="rp-animation-test-button" data-action="testAnimations" title="Hold to preview animations"><i class="fas fa-play"></i> Test</button><button data-action="duplicateProfile"><i class="fas fa-copy"></i> Duplicate</button><button data-action="deleteProfile"><i class="fas fa-trash"></i> Delete</button></div>
            </div>
          </main>
        </div>
      </section>

      <section class="rp-config-tab-panel" data-config-tab-panel="hud" role="tabpanel">
        <div class="rp-tab-scroll rp-card-grid"><div class="rp-hud-stack">
          <section class="rp-section rp-compact-card rp-hud-settings"><h3>HUD portraits</h3>
            <div class="rp-form-grid rp-form-grid-3"><label title="Shared visible height of player portraits before animations">Player size (px)<input name="portraitSize" type="number" min="80" max="400" step="10" value="${game.settings.get(MODULE_ID, "portraitSize")}"></label><label>GM size (px)<input name="gmPortraitSize" type="number" min="80" max="400" step="10" value="${game.settings.get(MODULE_ID, "gmPortraitSize")}"></label><label>Spacing (px)<input name="portraitGap" type="number" min="0" max="80" step="1" value="${game.settings.get(MODULE_ID, "portraitGap")}"></label></div>
            <label>Orientation<select name="layout"><option value="horizontal" ${game.settings.get(MODULE_ID, "layout") === "horizontal" ? "selected" : ""}>Horizontal</option><option value="vertical" ${game.settings.get(MODULE_ID, "layout") === "vertical" ? "selected" : ""}>Vertical</option></select></label>
            <label>GM/NPC switch fade (ms)<input name="gmCrossfadeDuration" type="number" min="100" max="1500" step="50" value="${game.settings.get(MODULE_ID, "gmCrossfadeDuration")}"></label>
            <div class="rp-form-grid rp-form-grid-2"><label class="rp-checkbox"><input name="showPlayerPortraits" type="checkbox" ${game.settings.get(MODULE_ID, "showPlayerPortraits") ? "checked" : ""}> Show player portraits</label><label class="rp-checkbox"><input name="showGMPortrait" type="checkbox" ${game.settings.get(MODULE_ID, "showGMPortrait") ? "checked" : ""}> Show GM portrait</label><label class="rp-checkbox"><input name="showPlayerNames" type="checkbox" ${game.settings.get(MODULE_ID, "showPlayerNames") ? "checked" : ""}> Show player names</label><label class="rp-checkbox"><input name="showGMName" type="checkbox" ${game.settings.get(MODULE_ID, "showGMName") ? "checked" : ""}> Show GM name</label></div>
            <details open class="rp-portrait-visibility"><summary>Connected users · visible on my HUD</summary><div class="rp-portrait-users"></div></details>
          </section>
          <section class="rp-section rp-compact-card"><h3>Control Bar</h3>
            <div class="rp-form-grid rp-form-grid-3"><label>Orientation<select name="controlsLayout"><option value="horizontal" ${game.settings.get(MODULE_ID, "controlsLayout") === "horizontal" ? "selected" : ""}>Horizontal</option><option value="vertical" ${game.settings.get(MODULE_ID, "controlsLayout") === "vertical" ? "selected" : ""}>Vertical</option></select></label><label>Size<input name="controlsSize" type="number" min="28" max="72" step="2" value="${game.settings.get(MODULE_ID, "controlsSize")}"></label><label>Spacing<input name="controlsGap" type="number" min="0" max="30" step="1" value="${game.settings.get(MODULE_ID, "controlsGap")}"></label></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Save HUD</button><button data-action="resetPositions"><i class="fas fa-arrows-to-dot"></i> Reset positions</button></div>
          </section>
          <section class="rp-section rp-compact-card"><h3>Shortcut bar</h3>
            <label class="rp-checkbox"><input name="shortcutBarVisible" type="checkbox" ${game.settings.get(MODULE_ID, "shortcutBarVisible") ? "checked" : ""}> Show shortcut bar</label>
            <label class="rp-checkbox"><input name="expressionBarVisible" type="checkbox" ${game.settings.get(MODULE_ID,"expressionBarVisible") ? "checked" : ""}> ${L("Show automatic expression bar","Afficher la barre automatique d’expressions")}</label><p class="rp-help">${L("10 slots per page, at least 3 pages. Follows the active character like Stream Deck. Uses the orientation, size and spacing below. Unlock the HUD padlock to move it.","10 emplacements par page, au moins 3 pages. Suit le personnage actif comme le Stream Deck. Utilise l’orientation, la taille et l’espacement ci-dessous. Déverrouillez le cadenas du HUD pour la déplacer.")}</p>
            <div class="rp-form-grid rp-form-grid-3"><label>Orientation<select name="shortcutBarLayout"><option value="horizontal" ${game.settings.get(MODULE_ID, "shortcutBarLayout") === "horizontal" ? "selected" : ""}>Horizontal</option><option value="vertical" ${game.settings.get(MODULE_ID, "shortcutBarLayout") === "vertical" ? "selected" : ""}>Vertical</option></select></label><label>Size<input name="shortcutBarSize" type="number" min="36" max="100" step="2" value="${game.settings.get(MODULE_ID, "shortcutBarSize")}"></label><label>Spacing<input name="shortcutBarGap" type="number" min="0" max="30" step="1" value="${game.settings.get(MODULE_ID, "shortcutBarGap")}"></label></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Save shortcuts</button></div>
          </section>
          </div><div class="rp-hud-stack">${tokenSelectionHTML()}${avatarExclusionsHTML()}</div>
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
            <label class="rp-checkbox"><input name="restartSpeech" type="checkbox" ${game.settings.get(MODULE_ID,"restartSpeech") ? "checked" : ""}> ${L("Restart GIF/WebP when speech begins","Relancer les GIF/WebP au début de la parole")}</label>
            <label class="rp-checkbox"><input name="preloadPortraits" type="checkbox" ${game.settings.get(MODULE_ID, "preloadPortraits") ? "checked" : ""}> Preload portraits and expressions <small class="rp-field-hint">Loads and decodes images before their first activation.</small></label><div class="rp-preload-progress" data-rp-preload-progress></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Save</button></div>
          </section>
        </div>
      </section>
    </div>`;

  const activateConfigTab = async (tab, { persist = true } = {}) => {
    const next = allowedConfigTabs.includes(tab) ? tab : "profiles";
    if (next === "hud") refreshTokenProfiles(panel);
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
  bindProfileImageThumbs(panel, fields);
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
    panel.dispatchEvent(new CustomEvent("maskyma:draft-changed"));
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
    configureTemporaryEditor(panel, false);
    fields.id.value = ""; fields.profileName.value = ""; fields.displayName.value = ""; fields.idleImage.value = ""; fields.speakingImage.value = ""; fields.haloColor.value = defaultHaloColor(); fields.haloPicker.value = defaultHaloColor(); fields.haloIntensity.value = String(defaultHaloIntensity()); fields.haloSize.value = String(defaultHaloSize()); panel.querySelector("#rp-profile-halo-intensity-value").textContent = String(defaultHaloIntensity()); panel.querySelector("#rp-profile-halo-size-value").textContent = String(defaultHaloSize()); selectedCategories = []; renderSelectedCategories(); fields.categorySelect.value = ""; fields.newCategory.value = ""; fields.libraryFavorite.checked = false; refreshFavoriteOptions("", 0);
    if (fields.isNarrator) fields.isNarrator.checked = false;
    const defaults = emptyProfileAnimations();
    for (const [key, value] of Object.entries(defaults)) { const input = panel.querySelector(`[name="${key}"]`); if (!input) continue; if (input.type === "checkbox") input.checked = Boolean(value); else input.value = String(value); } panel.querySelector(".rp-profile-editor")?.dispatchEvent(new Event("rp-profile-animation-values-loaded")); panel.querySelector(".rp-profile-editor")?.dispatchEvent(new CustomEvent("maskyma:profile-editor-selected", {detail:{profileId:String(fields.id.value || "")}}));
  };
  const load = id => {
    const profile = (id === TEMPORARY_TEMPLATE_ID && game.user.isGM) ? temporaryTemplate() : getProfiles().find(p => p.id === id); if (!profile) return;
    configureTemporaryEditor(panel, id === TEMPORARY_TEMPLATE_ID);
    fields.id.value = profile.id; fields.profileName.value = profile.profileName || ""; fields.displayName.value = profile.displayName || ""; fields.idleImage.value = profile.idleImage || ""; fields.speakingImage.value = profile.speakingImage || ""; fields.haloColor.value = validHex(profile.haloColor) ? profile.haloColor : defaultHaloColor(); fields.haloPicker.value = fields.haloColor.value; fields.haloIntensity.value = String(normalizeHaloIntensity(profile.haloIntensity)); fields.haloSize.value = String(normalizeHaloSize(profile.haloSize)); panel.querySelector("#rp-profile-halo-intensity-value").textContent = fields.haloIntensity.value; panel.querySelector("#rp-profile-halo-size-value").textContent = fields.haloSize.value; selectedCategories = dedupeCategories(Array.isArray(profile.categories) ? profile.categories.map(canonicalCategory) : []); renderSelectedCategories(); fields.categorySelect.value = ""; fields.newCategory.value = ""; fields.libraryFavorite.checked = Boolean(profile.libraryFavorite); refreshFavoriteOptions(profile.id, Number(profile.favoriteSlot || 0));
    if (fields.isNarrator) fields.isNarrator.checked = Boolean(profile.isNarrator);
    const animations = profileAnimations(profile);
    for (const [key, value] of Object.entries(animations)) { const input = panel.querySelector(`[name="${key}"]`); if (!input) continue; if (input.type === "checkbox") input.checked = Boolean(value); else input.value = String(value); } panel.querySelector(".rp-profile-editor")?.dispatchEvent(new Event("rp-profile-animation-values-loaded")); panel.querySelector(".rp-profile-editor")?.dispatchEvent(new CustomEvent("maskyma:profile-editor-selected", {detail:{profileId:String(fields.id.value || "")}}));
  };

  const { configSearch, configCategory, applyConfigProfileFilter, refreshCategoryControls } =
    bindProfileFilters(panel, fields);

  const sensitivityInput = panel.querySelector('[name="sensitivity"]');
  sensitivityInput.addEventListener("input", event => {
    const value = Number(event.target.value);
    state.sensitivityPreview = value;
    panel.querySelector("#rp-sensitivity-value").textContent = event.target.value;
    const previewThreshold = voiceThreshold(value, state.noiseFloor);
    state.lastThreshold = previewThreshold;
    updateMeter(state.lastLevel, previewThreshold);
  });
  const glowPulsePicker = panel.querySelector('[name="glowPulsePicker"]');
  const glowPulseColor = panel.querySelector('[name="glowPulseColor"]');
  glowPulsePicker?.addEventListener("input", () => { glowPulseColor.value = glowPulsePicker.value.toLowerCase(); panel.querySelector(".rp-profile-editor")?.dispatchEvent(new Event("input")); });
  glowPulseColor?.addEventListener("input", () => { if (validHex(glowPulseColor.value)) glowPulsePicker.value = glowPulseColor.value; });
  panel.querySelector(".rp-profile-editor")?.addEventListener("rp-profile-animation-values-loaded", () => { if (validHex(glowPulseColor?.value)) glowPulsePicker.value = glowPulseColor.value; });
  panel.querySelectorAll("[data-glow-pulse-color]").forEach(button => button.addEventListener("click", () => {
    const chosen = button.dataset.glowPulseColor;
    if (!validHex(chosen)) return;
    glowPulseColor.value = chosen.toLowerCase(); glowPulsePicker.value = chosen.toLowerCase();
    panel.querySelector(".rp-profile-editor")?.dispatchEvent(new Event("input"));
  }));
  fields.haloPicker.addEventListener("input", () => { fields.haloColor.value = fields.haloPicker.value; });
  fields.haloColor.addEventListener("input", () => { if (validHex(fields.haloColor.value)) fields.haloPicker.value = fields.haloColor.value; });
  fields.haloIntensity.addEventListener("input", () => { panel.querySelector("#rp-profile-halo-intensity-value").textContent = fields.haloIntensity.value; });
  fields.haloSize.addEventListener("input", () => { panel.querySelector("#rp-profile-halo-size-value").textContent = fields.haloSize.value; });
  bindTokenSelectionUI(panel);
  watchImageSize(panel,L);
  bindAvatarExclusions(panel);
  for (const input of panel.querySelectorAll('[name="portraitSize"],[name="gmPortraitSize"],[name="portraitGap"],[name="layout"],[name="showGMPortrait"],[name="showPlayerPortraits"],[name="showGMName"],[name="showPlayerNames"],[name="controlsLayout"],[name="controlsSize"],[name="controlsGap"],[name="shortcutBarVisible"],[name="shortcutBarLayout"],[name="shortcutBarSize"],[name="shortcutBarGap"]')) input.addEventListener("input", () => previewAppearance(panel));

  panel.addEventListener("click", async event => {
    const requestedTab = event.target.closest("[data-config-tab]")?.dataset.configTab;
    if (requestedTab) { await activateConfigTab(requestedTab); return; }
    const favoriteColor = event.target.closest("[data-halo-favorite]")?.dataset.haloFavorite;
    if (favoriteColor && validHex(favoriteColor)) {
      fields.haloColor.value = favoriteColor.toLowerCase();
      fields.haloPicker.value = favoriteColor.toLowerCase();
      panel.dispatchEvent(new CustomEvent("maskyma:draft-changed"));
      return;
    }
    const removeCategory = event.target.closest("[data-remove-category]")?.dataset.removeCategory;
    if (removeCategory) {
      selectedCategories = selectedCategories.filter(c => c.toLocaleLowerCase() !== removeCategory.toLocaleLowerCase());
      renderSelectedCategories();
      panel.dispatchEvent(new CustomEvent("maskyma:draft-changed"));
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
      const nextStored = dedupeCategories((state.categories || []).filter(c => categoryKey(c) !== oldKey).concat(target));
      await saveProfiles(updatedProfiles, {categories: dedupeCategories(nextStored)});
      selectedCategories = dedupeCategories(selectedCategories.map(c => categoryKey(c) === oldKey ? target : c));
      renderSelectedCategories();
      refreshCategoryControls();
      panel.maskymaSavedCategories?.(updatedProfiles.find(p=>p.id===fields.id.value)?.categories || []);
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
      await saveProfiles(updatedProfiles, {categories: (state.categories || []).filter(c => categoryKey(c) !== oldKey)});
      selectedCategories = selectedCategories.filter(c => categoryKey(c) !== oldKey);
      renderSelectedCategories();
      refreshCategoryControls();
      panel.maskymaSavedCategories?.(updatedProfiles.find(p=>p.id===fields.id.value)?.categories || []);
      ui.notifications.info(`Category “${oldName}” deleted.`);
      return;
    }
    if (action === "close") { if (panel.maskymaConfirmDiscard && !await panel.maskymaConfirmDiscard()) return; state.sensitivityPreview = null; renderHUD(); return panel.remove(); }
    if (action === "new") { await activateConfigTab("profiles"); return clear(); }
    if (action === "duplicateProfile") {
      if (fields.id.value === TEMPORARY_TEMPLATE_ID) return;
      const id = fields.id.value;
      if (!id) return ui.notifications.warn("Select a saved profile to duplicate first.");
      const copy = await duplicateProfile(id);
      if (!copy) return ui.notifications.warn("Could not find the profile to duplicate.");
      panel.remove();
      showConfigPanel();
      return setTimeout(() => document.querySelector(`[data-edit-id="${CSS.escape(copy.id)}"]`)?.click(), 0);
    }
    if (action === "toggleMicro") { await toggleMicrophone(); await game.settings.set(MODULE_ID, "configActiveTab", "system"); panel.remove(); return showConfigPanel(); }
    if (action === "saveSensitivity") {
      const revision = panel.maskymaBeginSave?.("sensitivity");
      const sensitivity = Number(panel.querySelector('[name="sensitivity"]').value);
      await game.settings.set(MODULE_ID, "sensitivity", sensitivity);
      state.sensitivityPreview = null;
      panel.dispatchEvent(new CustomEvent("maskyma:settings-saved", {detail:{scope:"sensitivity",revision}}));
      state.lastThreshold = voiceThreshold(sensitivity, state.noiseFloor);
      updateMeter(state.lastLevel, state.lastThreshold);
      return ui.notifications.info("Sensitivity saved.");
    }
    if (action === "saveAppearance") return saveAppearance(panel);
    if (action === "resetPositions") return resetHudPositions();
    if (action === "saveProfile") {
      if (panel.maskymaSaving) return;
      const saveRevision = panel.maskymaBeginSave?.("profile");
      const list = getProfiles().map(p => ({...p}));
      const originalId = fields.id.value;
      const id = originalId || uid();
      const slot = Number(fields.favoriteSlot.value || 0);
      if (!fields.profileName.value.trim()) return ui.notifications.warn("Enter a profile name.");
      const profileHalo = fields.haloColor.value.trim();
      if (!validHex(profileHalo)) return ui.notifications.warn("Halo color must use HEX format, for example #50BEFF.");
      const favoriteConflict = slot ? list.find(profile => profile.id !== id && Number(profile.favoriteSlot) === slot) : null;
      if (favoriteConflict) return ui.notifications.warn(`Favorite ${slot} is already used by “${favoriteConflict.profileName || favoriteConflict.displayName}”.`);
      if (game.user.isGM && fields.isNarrator?.checked) for (const profile of list) profile.isNarrator = false;
      const existingIndex = list.findIndex(p => p.id === id);
      const profile = {
        parentProfileId: list[existingIndex]?.parentProfileId || "",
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
          glowPulseColor: validHex(panel.querySelector('[name="glowPulseColor"]')?.value) ? panel.querySelector('[name="glowPulseColor"]').value.toLowerCase() : "#50beff",
          zoomEnabled: panel.querySelector('[name="zoomEnabled"]')?.checked ?? false, bounceEnabled: panel.querySelector('[name="bounceEnabled"]')?.checked ?? false, glowEnabled: panel.querySelector('[name="glowEnabled"]')?.checked ?? false, transitionEnabled: panel.querySelector('[name="transitionEnabled"]')?.checked ?? false,
          shakeEnabled: panel.querySelector('[name="shakeEnabled"]')?.checked ?? false, popEnabled: panel.querySelector('[name="popEnabled"]')?.checked ?? false, tiltEnabled: panel.querySelector('[name="tiltEnabled"]')?.checked ?? false, slideEnabled: panel.querySelector('[name="slideEnabled"]')?.checked ?? false, breathingEnabled: panel.querySelector('[name="breathingEnabled"]')?.checked ?? false, floatEnabled: panel.querySelector('[name="floatEnabled"]')?.checked ?? false, glowPulseEnabled: panel.querySelector('[name="glowPulseEnabled"]')?.checked ?? false,
          ...Object.fromEntries(PROFILE_ANIMATION_KEYS.flatMap(a => [[`${a}Intensity`, clamp(panel.querySelector(`[name="${a}Intensity"]`)?.value ?? 50, 0, 150)], [`${a}Speed`, clamp(panel.querySelector(`[name="${a}Speed"]`)?.value ?? 100, 5, 1500)]]))
        }
      };
      const framing = list[existingIndex]?.libraryFraming;
      if (framing) profile.libraryFraming = {...framing};
      if (profile.parentProfileId) { profile.isNarrator = false; profile.favoriteSlot = 0; }
      if (existingIndex >= 0) list[existingIndex] = profile; else list.push(profile);
      panel.maskymaSaving = true;
      try {
        if (!await saveEditorProfile(panel, profile, list)) return;
      } catch {
        return ui.notifications.error(L("Profile save failed. Your editor remains open.", "Échec de l’enregistrement du profil. L’éditeur reste ouvert."));
      } finally {
        panel.maskymaSaving = false;
      }
      if (id === TEMPORARY_TEMPLATE_ID) {
        await saveTemporaryTemplate(profile, true);
        panel.dispatchEvent(new CustomEvent("maskyma:settings-saved", {detail:{scope:"profile", revision:saveRevision}}));
        return ui.notifications.info(L("Temporary avatar settings saved.", "Réglages de l’avatar temporaire enregistrés."));
      }
      if (profile.id === getActiveProfileId() || profile.isNarrator) await applyProfileAnimations(profile);
      await prepareAndAnnounceConfig();
      if (game.settings.get(MODULE_ID, "preloadPortraits")) preloadProfileImages(profile).catch(() => {});
      if (fields.id.value !== originalId || panel.isConnected === false) return;
      // Keep the current editor, active tab, expanded sections, and scroll positions intact.
      // A newly created profile receives its persistent id without rebuilding the panel.
      fields.id.value = profile.id;
      refreshConfigProfileList(panel);
      if (existingIndex < 0) {
        if (configSearch) configSearch.value = "";
        if (configCategory) configCategory.value = "";
      }
      applyConfigProfileFilter();
      if (existingIndex < 0) panel.querySelector(".rp-profile-list-scroll")?.lastElementChild?.scrollIntoView({block:"nearest"});
      panel.dispatchEvent(new CustomEvent("maskyma:settings-saved", {detail:{scope:"profile", revision:saveRevision}}));
      panel.querySelector('.rp-profile-editor')?.dispatchEvent(new CustomEvent('maskyma:profile-editor-selected', {detail:{profileId:profile.id,preserveDraft:saveRevision!==panel.maskymaDraftRevision?.("profile")}}));
      // No panel.remove()/showConfigPanel(): reopening resets the animation workspace.
      return ui.notifications.info("Profile saved.");
    }
    if (action === "deleteProfile") {
      if (fields.id.value === TEMPORARY_TEMPLATE_ID) return;
      const id = fields.id.value; if (!id) return;
      let list = [...getProfiles()];
      const profile = list.find(p => p.id === id);
      if (game.user.isGM && profile?.isNarrator) return ui.notifications.warn("Set another Narrator profile first.");
      if (!profile || !await panel.maskymaConfirmDelete(profile.profileName || profile.displayName || id, list.some(p=>p.parentProfileId===id))) return;
      if (!panel.isConnected || fields.id.value !== id) return;
      list = [...getProfiles()];
      const removedIds = new Set(list.filter(p => p.id === id || p.parentProfileId === id).map(p => p.id));
      list = list.filter(p => !removedIds.has(p.id));
      const cleanedPages = normalizeShortcutPages(state.shortcutPages).map(page => page.map(profileId => removedIds.has(profileId) ? null : profileId));
      const changes = {shortcutPages: cleanedPages};
      const activeRemoved = removedIds.has(getActiveProfileId());
      if (activeRemoved) changes.activeProfileId = "";
      const stored = game.user.getFlag(MODULE_ID, "ambientBackgroundAnimations") || {};
      const keys = [...removedIds].filter(key => Object.hasOwn(stored, key));
      if (keys.length) changes.ambientBackgroundAnimations = Object.fromEntries(keys.map(key => [`-=${key}`, null]));
      if (panel.maskymaSaving) return;
      panel.maskymaSaving = true;
      try {
        await saveProfiles(list, changes);
      } catch {
        return ui.notifications.error(L("Could not delete the profile.", "Impossible de supprimer le profil."));
      } finally {
        panel.maskymaSaving = false;
      }
      if (activeRemoved) {
        const fallback = list.find(p => p.id === profile.parentProfileId) || (game.user.isGM ? list.find(p => p.isNarrator) : null) || list.find(p => !p.parentProfileId);
        if (fallback) await activateProfile(fallback.id, {notify:false});
      }
      await prepareAndAnnounceConfig();
      panel.remove(); showConfigPanel();
    }
  });
  document.body.appendChild(panel);
  installPortraitAnimationPreview(panel);
  installConfigSession(panel);
  if (profileScrollTop !== null || editorScrollTop !== null || systemScrollTop !== null) {
    requestAnimationFrame(() => {
      const list = panel.querySelector(".rp-profile-list-scroll"); if (list && profileScrollTop !== null) list.scrollTop = Number(profileScrollTop) || 0;
      const editor = panel.querySelector(".rp-profile-editor"); if (editor && editorScrollTop !== null) editor.scrollTop = Number(editorScrollTop) || 0;
      const systemGrid = panel.querySelector('[data-config-tab-panel="system"] .rp-tab-scroll'); if (systemGrid && systemScrollTop !== null) systemGrid.scrollTop = Number(systemScrollTop) || 0;
    });
  }
  updatePortraitPreloadProgress();
  bindConfigWindow(panel);
  renderSelectedCategories();
  applyConfigProfileFilter();
  updateMeter(state.lastLevel, voiceThreshold(Number(panel.querySelector('[name="sensitivity"]').value), state.noiseFloor));
  // Opening the menu starts on a clean new profile, unless we intentionally reopen a just-saved profile.
  if (initialProfileId) load(initialProfileId); else clear();
}
function showConfigPanelFR(initialProfileId = "", profileScrollTop = null, editorScrollTop = null, systemScrollTop = null, {newProfile = false} = {}) {
  // Close the profile library before opening configuration.
  closeProfilesMenu();
  state.sensitivityPreview = null;
  document.getElementById("rp-config")?.remove();
  const profiles = editorProfiles();
  const categories = getCategories();
  const panel = document.createElement("div");
  panel.id = "rp-config";
  const narratorField = game.user.isGM ? '<label class="rp-checkbox"><input name="isNarrator" type="checkbox"> Définir comme Narrateur</label>' : "";
  const allowedConfigTabs = ["profiles", "hud", "system"];
  const lastTab = game.settings.get(MODULE_ID, "configActiveTab");
  const rememberedTab = lastTab === "shortcuts" ? "hud" : lastTab;
  const initialTab = newProfile || initialProfileId ? "profiles" : (allowedConfigTabs.includes(rememberedTab) ? rememberedTab : "profiles");
  panel.innerHTML = `<button type="button" class="rp-resize-handle" title="Redimensionner la fenêtre" aria-label="Redimensionner la fenêtre"><i class="fas fa-up-right-and-down-left-from-center"></i></button><div class="rp-config-header rp-branded-header">${maskymaBrandHTML()}<button data-action="close" title="Fermer"><i class="fas fa-xmark"></i></button></div>
    <nav class="rp-config-tabs" role="tablist" aria-label="Panneau de contrôle Maskyma">
      <button type="button" data-config-tab="profiles" role="tab"><i class="fas fa-user"></i><span>Profils</span></button>
      <button type="button" data-config-tab="hud" role="tab"><i class="fas fa-display"></i><span>HUD</span></button>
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
              <div class="rp-config-profile-count" data-config-profile-count>${editorProfiles().length} profil${editorProfiles().length > 1 ? "s" : ""} — ${profiles.length} affiché${profiles.length > 1 ? "s" : ""}</div>
              <div class="rp-profile-list rp-profile-list-scroll">${profiles.map(p => `<button data-edit-id="${esc(p.id)}" data-profile-search="${esc(`${p.profileName || ""} ${p.displayName || ""} ${(p.categories || []).join(" ")}`.toLowerCase())}"><img src="${esc(p.idleImage || MYSTERY)}" alt="" style="${libraryFramingStyle(p)}"><span>${esc(p.profileName)}</span>${game.user.isGM && p.isNarrator ? '<i class="fas fa-book-open" title="Narrateur"></i>' : ""}</button>`).join("")}</div>
            </div>
          </aside>
          <main class="rp-config-column rp-config-column-profile">
            <div class="rp-column-title"><h3>Création / modification du profil</h3></div>
            <div class="rp-profile-editor"><p class="rp-temporary-template-note">${L("Temporary avatar: the selected token supplies the image and name. Configure its animations and halo here.", "Avatar temporaire : le token sélectionné fournit l’image et le nom. Configure ici ses animations et son halo.")}</p><input type="hidden" name="id"><nav class="rp-editor-tabs" role="tablist" aria-label="Sections du profil"><button type="button" data-editor-tab="profile" class="active" aria-selected="true">Profil</button><button type="button" data-editor-tab="animations" aria-selected="false">Animations</button><button type="button" data-editor-tab="halo" aria-selected="false">Halo</button></nav><div class="rp-editor-tab-panel active" data-editor-tab-panel="profile">
              <div class="rp-form-grid rp-form-grid-2">
                <div class="rp-editor-identity rp-editor-themed-card"><h4><i class="fas fa-id-card"></i> Identification</h4><label>Nom du profil<input name="profileName" type="text" placeholder="Ex. Marchand"></label>
                <label>Nom affiché<input name="displayName" type="text"></label>
              </div></div>
              <div class="rp-profile-media">
              <div class="rp-editor-images rp-editor-themed-card"><h4><i class="fas fa-images"></i> Images du profil</h4><label><span>Image neutre <small class="rp-field-hint">PNG, WebP, GIF ou WebP animé</small></span><span class="rp-image-url-row"><span class="rp-image-url-thumb" data-image-thumb="idleImage" aria-label="Aperçu de l’image"><i class="fas fa-image" aria-hidden="true"></i><img alt="" loading="lazy" hidden></span><input name="idleImage" type="text" placeholder="worlds/.../idle.png, idle.webp ou idle.gif"></span></label>
              <label><span>Image parlante <small class="rp-field-hint">PNG, WebP, GIF ou WebP animé</small></span><span class="rp-image-url-row"><span class="rp-image-url-thumb" data-image-thumb="speakingImage" aria-label="Aperçu de l’image"><i class="fas fa-image" aria-hidden="true"></i><img alt="" loading="lazy" hidden></span><input name="speakingImage" type="text" placeholder="worlds/.../talking.png, talking.webp ou talking.gif"></span></label>
              </div><div class="rp-category-section rp-compact-card rp-editor-themed-card">
                <h4><i class="fas fa-layer-group"></i> Catégories</h4>
                <div class="rp-category-picker"><select name="categorySelect"><option value="">Choisir une catégorie existante…</option>${categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select><button type="button" data-action="addCategoryToProfile"><i class="fas fa-plus"></i> Ajouter</button></div>
                <div class="rp-selected-categories" data-selected-categories></div>
                <div class="rp-category-create"><input name="newCategory" type="text" placeholder="Ex. Guilde, Armée, Marchands"><button type="button" data-action="createCategory"><i class="fas fa-folder-plus"></i> Créer</button></div>
                <details class="rp-category-manager-wrap"><summary>Gérer les catégories</summary><div class="rp-category-manager" data-category-manager></div></details>
              </div>
              </div>
              <div class="rp-editor-options rp-editor-themed-card"><h4><i class="fas fa-cog"></i> Options</h4><div class="rp-form-grid rp-form-grid-2 rp-profile-meta">
                <label class="rp-checkbox"><input name="libraryFavorite" type="checkbox"> Favori bibliothèque</label>
                <label>Favori<select name="favoriteSlot"><option value="0">Aucun</option></select></label>
              </div>
              ${narratorField}<div class="rp-framing-entry"><button type="button" data-action="openFraming" class="rp-framing-open"><i class="fas fa-crop-simple"></i> Ajuster l’affichage du portrait <i class="fas fa-up-right-from-square"></i></button><span>Applique le même cadrage dans « Mes profils » et la bibliothèque.</span></div></div>
              </div><div class="rp-editor-tab-panel" data-editor-tab-panel="animations" hidden>${motionSettingsHTML()}</div><div class="rp-editor-tab-panel" data-editor-tab-panel="halo" hidden>${haloSettingsHTML()}</div><div class="rp-config-actions rp-profile-actions"><button data-action="saveProfile"><i class="fas fa-floppy-disk"></i> Enregistrer</button><button type="button" class="rp-animation-test-button" data-action="testAnimations" title="Maintenir pour tester les animations"><i class="fas fa-play"></i> Tester</button><button data-action="duplicateProfile"><i class="fas fa-copy"></i> Dupliquer</button><button data-action="deleteProfile"><i class="fas fa-trash"></i> Supprimer</button></div>
            </div>
          </main>
        </div>
      </section>

      <section class="rp-config-tab-panel" data-config-tab-panel="hud" role="tabpanel">
        <div class="rp-tab-scroll rp-card-grid"><div class="rp-hud-stack">
          <section class="rp-section rp-compact-card rp-hud-settings"><h3>Portraits du HUD</h3>
            <div class="rp-form-grid rp-form-grid-3"><label title="Hauteur visible commune des portraits joueurs, hors animations">Taille joueurs (px)<input name="portraitSize" type="number" min="80" max="400" step="10" value="${game.settings.get(MODULE_ID, "portraitSize")}"></label><label>Taille MJ (px)<input name="gmPortraitSize" type="number" min="80" max="400" step="10" value="${game.settings.get(MODULE_ID, "gmPortraitSize")}"></label><label>Espacement (px)<input name="portraitGap" type="number" min="0" max="80" step="1" value="${game.settings.get(MODULE_ID, "portraitGap")}"></label></div>
            <label>Orientation<select name="layout"><option value="horizontal" ${game.settings.get(MODULE_ID, "layout") === "horizontal" ? "selected" : ""}>Horizontale</option><option value="vertical" ${game.settings.get(MODULE_ID, "layout") === "vertical" ? "selected" : ""}>Verticale</option></select></label>
            <label>Fondu changement MJ/PNJ (ms)<input name="gmCrossfadeDuration" type="number" min="100" max="1500" step="50" value="${game.settings.get(MODULE_ID, "gmCrossfadeDuration")}"></label>
            <div class="rp-form-grid rp-form-grid-2"><label class="rp-checkbox"><input name="showPlayerPortraits" type="checkbox" ${game.settings.get(MODULE_ID, "showPlayerPortraits") ? "checked" : ""}> Afficher les portraits joueurs</label><label class="rp-checkbox"><input name="showGMPortrait" type="checkbox" ${game.settings.get(MODULE_ID, "showGMPortrait") ? "checked" : ""}> Afficher le portrait MJ</label><label class="rp-checkbox"><input name="showPlayerNames" type="checkbox" ${game.settings.get(MODULE_ID, "showPlayerNames") ? "checked" : ""}> Afficher les noms des joueurs</label><label class="rp-checkbox"><input name="showGMName" type="checkbox" ${game.settings.get(MODULE_ID, "showGMName") ? "checked" : ""}> Afficher le nom du MJ</label></div>
            <details open class="rp-portrait-visibility"><summary>Utilisateurs connectés · visibles sur mon HUD</summary><div class="rp-portrait-users"></div></details>
          </section>
          <section class="rp-section rp-compact-card"><h3>Barre de commandes</h3>
            <div class="rp-form-grid rp-form-grid-3"><label>Orientation<select name="controlsLayout"><option value="horizontal" ${game.settings.get(MODULE_ID, "controlsLayout") === "horizontal" ? "selected" : ""}>Horizontale</option><option value="vertical" ${game.settings.get(MODULE_ID, "controlsLayout") === "vertical" ? "selected" : ""}>Verticale</option></select></label><label>Taille<input name="controlsSize" type="number" min="28" max="72" step="2" value="${game.settings.get(MODULE_ID, "controlsSize")}"></label><label>Espacement<input name="controlsGap" type="number" min="0" max="30" step="1" value="${game.settings.get(MODULE_ID, "controlsGap")}"></label></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Enregistrer HUD</button><button data-action="resetPositions"><i class="fas fa-arrows-to-dot"></i> Réinitialiser positions</button></div>
          </section>
          <section class="rp-section rp-compact-card"><h3>Barre de raccourcis</h3>
            <label class="rp-checkbox"><input name="shortcutBarVisible" type="checkbox" ${game.settings.get(MODULE_ID, "shortcutBarVisible") ? "checked" : ""}> Afficher la barre de raccourcis</label>
            <label class="rp-checkbox"><input name="expressionBarVisible" type="checkbox" ${game.settings.get(MODULE_ID,"expressionBarVisible") ? "checked" : ""}> ${L("Show automatic expression bar","Afficher la barre automatique d’expressions")}</label><p class="rp-help">${L("10 slots per page, at least 3 pages. Follows the active character like Stream Deck. Uses the orientation, size and spacing below. Unlock the HUD padlock to move it.","10 emplacements par page, au moins 3 pages. Suit le personnage actif comme le Stream Deck. Utilise l’orientation, la taille et l’espacement ci-dessous. Déverrouillez le cadenas du HUD pour la déplacer.")}</p>
            <div class="rp-form-grid rp-form-grid-3"><label>Orientation<select name="shortcutBarLayout"><option value="horizontal" ${game.settings.get(MODULE_ID, "shortcutBarLayout") === "horizontal" ? "selected" : ""}>Horizontale</option><option value="vertical" ${game.settings.get(MODULE_ID, "shortcutBarLayout") === "vertical" ? "selected" : ""}>Verticale</option></select></label><label>Taille<input name="shortcutBarSize" type="number" min="36" max="100" step="2" value="${game.settings.get(MODULE_ID, "shortcutBarSize")}"></label><label>Espacement<input name="shortcutBarGap" type="number" min="0" max="30" step="1" value="${game.settings.get(MODULE_ID, "shortcutBarGap")}"></label></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Enregistrer les raccourcis</button></div>
          </section>
          </div><div class="rp-hud-stack">${tokenSelectionHTML()}${avatarExclusionsHTML()}</div>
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
            <label class="rp-checkbox"><input name="restartSpeech" type="checkbox" ${game.settings.get(MODULE_ID,"restartSpeech") ? "checked" : ""}> ${L("Restart GIF/WebP when speech begins","Relancer les GIF/WebP au début de la parole")}</label>
            <label class="rp-checkbox"><input name="preloadPortraits" type="checkbox" ${game.settings.get(MODULE_ID, "preloadPortraits") ? "checked" : ""}> Précharger les portraits et expressions <small class="rp-field-hint">Charge et décode les images avant leur première activation.</small></label><div class="rp-preload-progress" data-rp-preload-progress></div>
            <div class="rp-config-actions"><button data-action="saveAppearance"><i class="fas fa-floppy-disk"></i> Enregistrer</button></div>
          </section>
        </div>
      </section>
    </div>`;

  const activateConfigTab = async (tab, { persist = true } = {}) => {
    const next = allowedConfigTabs.includes(tab) ? tab : "profiles";
    if (next === "hud") refreshTokenProfiles(panel);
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
  let framingDraft = { zoom: 100, x: 50, y: 32 };
  function openFramingDialog() {
    const src = fields.idleImage.value.trim() || MYSTERY;
    const initial = { ...framingDraft };
    const overlay = document.createElement("div");
    overlay.className = "rp-framing-overlay";
    overlay.innerHTML = `<div class="rp-framing-dialog" role="dialog" aria-modal="true" aria-label="Ajuster l’affichage du portrait">
      <header><h3><i class="fas fa-crop-simple"></i> Ajuster l’affichage du portrait</h3><button type="button" data-framing-close aria-label="Fermer">×</button></header>
      <div class="rp-framing-content"><div class="rp-framing-source"><div class="rp-framing-stage" title="Glisser pour déplacer le portrait"><img alt="Portrait à cadrer"><div class="rp-framing-guides"></div></div><p>Glisse l’image pour choisir son cadrage.</p></div>
      <div class="rp-framing-controls"><h4><i class="fas fa-eye"></i> Aperçu du résultat</h4><div class="rp-framing-result"><img alt="Aperçu de la vignette"><span></span></div><label>Zoom : <output data-framing-value>100 %</output><input data-framing-zoom type="range" min="100" max="300" step="5" value="100"></label><button type="button" data-framing-reset><i class="fas fa-rotate-left"></i> Réinitialiser</button></div></div>
      <footer><button type="button" data-framing-cancel>Annuler</button><button type="button" data-framing-apply><i class="fas fa-check"></i> Appliquer</button></footer></div>`;
    document.body.appendChild(overlay);
    const stage = overlay.querySelector(".rp-framing-stage");
    const imgs = overlay.querySelectorAll("img");
    imgs.forEach(img => { img.src = src; });
    overlay.querySelector(".rp-framing-result span").textContent = fields.profileName.value || "Portrait";
    const slider = overlay.querySelector("[data-framing-zoom]");
    const value = overlay.querySelector("[data-framing-value]");
    let draft = { ...initial };
    function render() {
      slider.value = String(draft.zoom); value.textContent = `${draft.zoom} %`;
      imgs.forEach(img => { img.style.objectPosition = `${draft.x}% ${draft.y}%`; img.style.transform = `scale(${draft.zoom / 100})`; img.style.transformOrigin = `${draft.x}% ${draft.y}%`; });
    }
    function close() { overlay.remove(); document.removeEventListener("keydown", escape); }
    function escape(event) { if (event.key === "Escape") close(); }
    document.addEventListener("keydown", escape);
    overlay.addEventListener("click", e => { if (e.target === overlay || e.target.closest("[data-framing-close],[data-framing-cancel]")) close(); });
    overlay.querySelector("[data-framing-apply]").addEventListener("click", async () => {
      const button = overlay.querySelector("[data-framing-apply]");
      if (button.disabled) return;
      button.disabled = true;
      const nextFraming = { ...draft };
      const profileId = fields.id.value;
      const existingProfile = getProfiles().find(profile => profile.id === profileId);
      try {
        // Save ONLY the library framing immediately. Other unsaved editor fields
        // must not be committed by this action.
        if (existingProfile) {
          const updatedProfiles = getProfiles().map(profile => profile.id === profileId
            ? { ...profile, libraryFraming: nextFraming }
            : profile);
          await saveProfiles(updatedProfiles);
        }
        framingDraft = nextFraming;
        // Update the visible card without rebuilding the editor or losing unsaved changes.
        const card = [...panel.querySelectorAll(".rp-profile-list-scroll [data-edit-id]")]
          .find(element => element.dataset.editId === profileId);
        const cardImage = card?.querySelector("img");
        if (cardImage) cardImage.style.cssText = libraryFramingStyle({ libraryFraming: nextFraming });
        // Keep both library sections in sync without closing or rebuilding the editor.
        for (const libraryImage of document.querySelectorAll('#rp-profiles-menu [data-profile-card]')) {
          if (libraryImage.dataset.profileCard !== profileId) continue;
          const img = libraryImage.querySelector('.rp-library-activate img');
          if (img) img.style.cssText = libraryFramingStyle({ libraryFraming: nextFraming });
        }
        close();
        if (existingProfile) ui.notifications.info("Cadrage du portrait enregistré.");
        else ui.notifications.info("Cadrage appliqué. Enregistre le nouveau profil pour le conserver.");
      } catch (error) {
        console.error("Maskyma: impossible d’enregistrer le cadrage du portrait", error);
        ui.notifications.error("Impossible d’enregistrer le cadrage. Réessaie.");
        button.disabled = false;
      }
    });
    overlay.querySelector("[data-framing-reset]").addEventListener("click", () => { draft = { zoom: 100, x: 50, y: 32 }; render(); });
    slider.addEventListener("input", () => { draft.zoom = Number(slider.value); render(); });
    let drag = null;
    stage.addEventListener("pointerdown", e => { if (e.button !== 0) return; drag = { px: e.clientX, py: e.clientY, x: draft.x, y: draft.y }; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener("pointermove", e => { if (!drag) return; const r = stage.getBoundingClientRect(); draft.x = clamp(drag.x - (e.clientX - drag.px) / r.width * 100 / (draft.zoom / 100), 0, 100); draft.y = clamp(drag.y - (e.clientY - drag.py) / r.height * 100 / (draft.zoom / 100), 0, 100); render(); });
    stage.addEventListener("pointerup", () => { drag = null; });
    stage.addEventListener("pointercancel", () => { drag = null; });
    render();
  }
  panel.querySelector('[data-action="openFraming"]')?.addEventListener("click", openFramingDialog);
  bindProfileImageThumbs(panel, fields);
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
    panel.dispatchEvent(new CustomEvent("maskyma:draft-changed"));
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
    configureTemporaryEditor(panel, false);
    framingDraft = { zoom: 100, x: 50, y: 32 };
    fields.id.value = ""; fields.profileName.value = ""; fields.displayName.value = ""; fields.idleImage.value = ""; fields.speakingImage.value = ""; fields.haloColor.value = defaultHaloColor(); fields.haloPicker.value = defaultHaloColor(); fields.haloIntensity.value = String(defaultHaloIntensity()); fields.haloSize.value = String(defaultHaloSize()); panel.querySelector("#rp-profile-halo-intensity-value").textContent = String(defaultHaloIntensity()); panel.querySelector("#rp-profile-halo-size-value").textContent = String(defaultHaloSize()); selectedCategories = []; renderSelectedCategories(); fields.categorySelect.value = ""; fields.newCategory.value = ""; fields.libraryFavorite.checked = false; refreshFavoriteOptions("", 0);
    if (fields.isNarrator) fields.isNarrator.checked = false;
    const defaults = emptyProfileAnimations();
    for (const [key, value] of Object.entries(defaults)) { const input = panel.querySelector(`[name="${key}"]`); if (!input) continue; if (input.type === "checkbox") input.checked = Boolean(value); else input.value = String(value); } panel.querySelector(".rp-profile-editor")?.dispatchEvent(new Event("rp-profile-animation-values-loaded")); panel.querySelector(".rp-profile-editor")?.dispatchEvent(new CustomEvent("maskyma:profile-editor-selected", {detail:{profileId:String(fields.id.value || "")}}));
  };
  const load = id => {
    const profile = (id === TEMPORARY_TEMPLATE_ID && game.user.isGM) ? temporaryTemplate() : getProfiles().find(p => p.id === id); if (!profile) return;
    configureTemporaryEditor(panel, id === TEMPORARY_TEMPLATE_ID);
    framingDraft = libraryFraming(profile);
    fields.id.value = profile.id; fields.profileName.value = profile.profileName || ""; fields.displayName.value = profile.displayName || ""; fields.idleImage.value = profile.idleImage || ""; fields.speakingImage.value = profile.speakingImage || ""; fields.haloColor.value = validHex(profile.haloColor) ? profile.haloColor : defaultHaloColor(); fields.haloPicker.value = fields.haloColor.value; fields.haloIntensity.value = String(normalizeHaloIntensity(profile.haloIntensity)); fields.haloSize.value = String(normalizeHaloSize(profile.haloSize)); panel.querySelector("#rp-profile-halo-intensity-value").textContent = fields.haloIntensity.value; panel.querySelector("#rp-profile-halo-size-value").textContent = fields.haloSize.value; selectedCategories = dedupeCategories(Array.isArray(profile.categories) ? profile.categories.map(canonicalCategory) : []); renderSelectedCategories(); fields.categorySelect.value = ""; fields.newCategory.value = ""; fields.libraryFavorite.checked = Boolean(profile.libraryFavorite); refreshFavoriteOptions(profile.id, Number(profile.favoriteSlot || 0));
    if (fields.isNarrator) fields.isNarrator.checked = Boolean(profile.isNarrator);
    const animations = profileAnimations(profile);
    for (const [key, value] of Object.entries(animations)) { const input = panel.querySelector(`[name="${key}"]`); if (!input) continue; if (input.type === "checkbox") input.checked = Boolean(value); else input.value = String(value); } panel.querySelector(".rp-profile-editor")?.dispatchEvent(new Event("rp-profile-animation-values-loaded")); panel.querySelector(".rp-profile-editor")?.dispatchEvent(new CustomEvent("maskyma:profile-editor-selected", {detail:{profileId:String(fields.id.value || "")}}));
  };

  const { configSearch, configCategory, applyConfigProfileFilter, refreshCategoryControls } =
    bindProfileFilters(panel, fields);

  const sensitivityInput = panel.querySelector('[name="sensitivity"]');
  sensitivityInput.addEventListener("input", event => {
    const value = Number(event.target.value);
    state.sensitivityPreview = value;
    panel.querySelector("#rp-sensitivity-value").textContent = event.target.value;
    const previewThreshold = voiceThreshold(value, state.noiseFloor);
    state.lastThreshold = previewThreshold;
    updateMeter(state.lastLevel, previewThreshold);
  });
  const glowPulsePicker = panel.querySelector('[name="glowPulsePicker"]');
  const glowPulseColor = panel.querySelector('[name="glowPulseColor"]');
  glowPulsePicker?.addEventListener("input", () => { glowPulseColor.value = glowPulsePicker.value.toLowerCase(); panel.querySelector(".rp-profile-editor")?.dispatchEvent(new Event("input")); });
  glowPulseColor?.addEventListener("input", () => { if (validHex(glowPulseColor.value)) glowPulsePicker.value = glowPulseColor.value; });
  panel.querySelector(".rp-profile-editor")?.addEventListener("rp-profile-animation-values-loaded", () => { if (validHex(glowPulseColor?.value)) glowPulsePicker.value = glowPulseColor.value; });
  panel.querySelectorAll("[data-glow-pulse-color]").forEach(button => button.addEventListener("click", () => {
    const chosen = button.dataset.glowPulseColor;
    if (!validHex(chosen)) return;
    glowPulseColor.value = chosen.toLowerCase(); glowPulsePicker.value = chosen.toLowerCase();
    panel.querySelector(".rp-profile-editor")?.dispatchEvent(new Event("input"));
  }));
  fields.haloPicker.addEventListener("input", () => { fields.haloColor.value = fields.haloPicker.value; });
  fields.haloColor.addEventListener("input", () => { if (validHex(fields.haloColor.value)) fields.haloPicker.value = fields.haloColor.value; });
  fields.haloIntensity.addEventListener("input", () => { panel.querySelector("#rp-profile-halo-intensity-value").textContent = fields.haloIntensity.value; });
  fields.haloSize.addEventListener("input", () => { panel.querySelector("#rp-profile-halo-size-value").textContent = fields.haloSize.value; });
  bindTokenSelectionUI(panel);
  watchImageSize(panel,L);
  bindAvatarExclusions(panel);
  for (const input of panel.querySelectorAll('[name="portraitSize"],[name="gmPortraitSize"],[name="portraitGap"],[name="layout"],[name="showGMPortrait"],[name="showPlayerPortraits"],[name="showGMName"],[name="showPlayerNames"],[name="controlsLayout"],[name="controlsSize"],[name="controlsGap"],[name="shortcutBarVisible"],[name="shortcutBarLayout"],[name="shortcutBarSize"],[name="shortcutBarGap"]')) input.addEventListener("input", () => previewAppearance(panel));

  panel.addEventListener("click", async event => {
    const requestedTab = event.target.closest("[data-config-tab]")?.dataset.configTab;
    if (requestedTab) { await activateConfigTab(requestedTab); return; }
    const favoriteColor = event.target.closest("[data-halo-favorite]")?.dataset.haloFavorite;
    if (favoriteColor && validHex(favoriteColor)) {
      fields.haloColor.value = favoriteColor.toLowerCase();
      fields.haloPicker.value = favoriteColor.toLowerCase();
      panel.dispatchEvent(new CustomEvent("maskyma:draft-changed"));
      return;
    }
    const removeCategory = event.target.closest("[data-remove-category]")?.dataset.removeCategory;
    if (removeCategory) {
      selectedCategories = selectedCategories.filter(c => c.toLocaleLowerCase() !== removeCategory.toLocaleLowerCase());
      renderSelectedCategories();
      panel.dispatchEvent(new CustomEvent("maskyma:draft-changed"));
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
      const nextStored = dedupeCategories((state.categories || []).filter(c => categoryKey(c) !== oldKey).concat(target));
      await saveProfiles(updatedProfiles, {categories: dedupeCategories(nextStored)});
      selectedCategories = dedupeCategories(selectedCategories.map(c => categoryKey(c) === oldKey ? target : c));
      renderSelectedCategories();
      refreshCategoryControls();
      panel.maskymaSavedCategories?.(updatedProfiles.find(p=>p.id===fields.id.value)?.categories || []);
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
      await saveProfiles(updatedProfiles, {categories: (state.categories || []).filter(c => categoryKey(c) !== oldKey)});
      selectedCategories = selectedCategories.filter(c => categoryKey(c) !== oldKey);
      renderSelectedCategories();
      refreshCategoryControls();
      panel.maskymaSavedCategories?.(updatedProfiles.find(p=>p.id===fields.id.value)?.categories || []);
      ui.notifications.info(`Catégorie « ${oldName} » supprimée.`);
      return;
    }
    if (action === "close") { if (panel.maskymaConfirmDiscard && !await panel.maskymaConfirmDiscard()) return; state.sensitivityPreview = null; renderHUD(); return panel.remove(); }
    if (action === "new") { await activateConfigTab("profiles"); return clear(); }
    if (action === "duplicateProfile") {
      if (fields.id.value === TEMPORARY_TEMPLATE_ID) return;
      const id = fields.id.value;
      if (!id) return ui.notifications.warn("Sélectionne d’abord un profil enregistré à dupliquer.");
      const copy = await duplicateProfile(id);
      if (!copy) return ui.notifications.warn("Impossible de trouver le profil à dupliquer.");
      panel.remove();
      showConfigPanel();
      return setTimeout(() => document.querySelector(`[data-edit-id="${CSS.escape(copy.id)}"]`)?.click(), 0);
    }
    if (action === "toggleMicro") { await toggleMicrophone(); await game.settings.set(MODULE_ID, "configActiveTab", "system"); panel.remove(); return showConfigPanel(); }
    if (action === "saveSensitivity") {
      const revision = panel.maskymaBeginSave?.("sensitivity");
      const sensitivity = Number(panel.querySelector('[name="sensitivity"]').value);
      await game.settings.set(MODULE_ID, "sensitivity", sensitivity);
      state.sensitivityPreview = null;
      panel.dispatchEvent(new CustomEvent("maskyma:settings-saved", {detail:{scope:"sensitivity",revision}}));
      state.lastThreshold = voiceThreshold(sensitivity, state.noiseFloor);
      updateMeter(state.lastLevel, state.lastThreshold);
      return ui.notifications.info("Sensibilité enregistrée.");
    }
    if (action === "saveAppearance") return saveAppearance(panel);
    if (action === "resetPositions") return resetHudPositions();
    if (action === "saveProfile") {
      if (panel.maskymaSaving) return;
      const saveRevision = panel.maskymaBeginSave?.("profile");
      const list = getProfiles().map(p => ({...p}));
      const originalId = fields.id.value;
      const id = originalId || uid();
      const slot = Number(fields.favoriteSlot.value || 0);
      if (!fields.profileName.value.trim()) return ui.notifications.warn("Indique un nom de profil.");
      const profileHalo = fields.haloColor.value.trim();
      if (!validHex(profileHalo)) return ui.notifications.warn("La couleur du halo doit être au format HEX, par exemple #50BEFF.");
      const favoriteConflict = slot ? list.find(profile => profile.id !== id && Number(profile.favoriteSlot) === slot) : null;
      if (favoriteConflict) return ui.notifications.warn(`Le Favori ${slot} est déjà utilisé par « ${favoriteConflict.profileName || favoriteConflict.displayName} ».`);
      if (game.user.isGM && fields.isNarrator?.checked) for (const profile of list) profile.isNarrator = false;
      const existingIndex = list.findIndex(p => p.id === id);
      const profile = {
        parentProfileId: list[existingIndex]?.parentProfileId || "",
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
        libraryFraming: { ...framingDraft },
        order: existingIndex >= 0 ? (Number(list[existingIndex].order) || existingIndex) : list.length,
        favoriteSlot: slot,
        isNarrator: Boolean(game.user.isGM && fields.isNarrator?.checked),
        animations: {
          glowPulseColor: validHex(panel.querySelector('[name="glowPulseColor"]')?.value) ? panel.querySelector('[name="glowPulseColor"]').value.toLowerCase() : "#50beff",
          zoomEnabled: panel.querySelector('[name="zoomEnabled"]')?.checked ?? false, bounceEnabled: panel.querySelector('[name="bounceEnabled"]')?.checked ?? false, glowEnabled: panel.querySelector('[name="glowEnabled"]')?.checked ?? false, transitionEnabled: panel.querySelector('[name="transitionEnabled"]')?.checked ?? false,
          shakeEnabled: panel.querySelector('[name="shakeEnabled"]')?.checked ?? false, popEnabled: panel.querySelector('[name="popEnabled"]')?.checked ?? false, tiltEnabled: panel.querySelector('[name="tiltEnabled"]')?.checked ?? false, slideEnabled: panel.querySelector('[name="slideEnabled"]')?.checked ?? false, breathingEnabled: panel.querySelector('[name="breathingEnabled"]')?.checked ?? false, floatEnabled: panel.querySelector('[name="floatEnabled"]')?.checked ?? false, glowPulseEnabled: panel.querySelector('[name="glowPulseEnabled"]')?.checked ?? false,
          ...Object.fromEntries(PROFILE_ANIMATION_KEYS.flatMap(a => [[`${a}Intensity`, clamp(panel.querySelector(`[name="${a}Intensity"]`)?.value ?? 50, 0, 150)], [`${a}Speed`, clamp(panel.querySelector(`[name="${a}Speed"]`)?.value ?? 100, 5, 1500)]]))
        }
      };
      if (profile.parentProfileId) { profile.isNarrator = false; profile.favoriteSlot = 0; }
      if (existingIndex >= 0) list[existingIndex] = profile; else list.push(profile);
      panel.maskymaSaving = true;
      try {
        if (!await saveEditorProfile(panel, profile, list)) return;
      } catch {
        return ui.notifications.error(L("Profile save failed. Your editor remains open.", "Échec de l’enregistrement du profil. L’éditeur reste ouvert."));
      } finally {
        panel.maskymaSaving = false;
      }
      if (id === TEMPORARY_TEMPLATE_ID) {
        await saveTemporaryTemplate(profile, true);
        panel.dispatchEvent(new CustomEvent("maskyma:settings-saved", {detail:{scope:"profile", revision:saveRevision}}));
        return ui.notifications.info(L("Temporary avatar settings saved.", "Réglages de l’avatar temporaire enregistrés."));
      }
      if (profile.id === getActiveProfileId() || profile.isNarrator) await applyProfileAnimations(profile);
      await prepareAndAnnounceConfig();
      if (game.settings.get(MODULE_ID, "preloadPortraits")) preloadProfileImages(profile).catch(() => {});
      if (fields.id.value !== originalId || panel.isConnected === false) return;
      // Keep the current editor, active tab, expanded sections, and scroll positions intact.
      // A newly created profile receives its persistent id without rebuilding the panel.
      fields.id.value = profile.id;
      refreshConfigProfileList(panel);
      if (existingIndex < 0) {
        if (configSearch) configSearch.value = "";
        if (configCategory) configCategory.value = "";
      }
      applyConfigProfileFilter();
      if (existingIndex < 0) panel.querySelector(".rp-profile-list-scroll")?.lastElementChild?.scrollIntoView({block:"nearest"});
      panel.dispatchEvent(new CustomEvent("maskyma:settings-saved", {detail:{scope:"profile", revision:saveRevision}}));
      panel.querySelector('.rp-profile-editor')?.dispatchEvent(new CustomEvent('maskyma:profile-editor-selected', {detail:{profileId:profile.id,preserveDraft:saveRevision!==panel.maskymaDraftRevision?.("profile")}}));
      // No panel.remove()/showConfigPanel(): reopening resets the animation workspace.
      return ui.notifications.info("Profil enregistré.");
    }
    if (action === "deleteProfile") {
      if (fields.id.value === TEMPORARY_TEMPLATE_ID) return;
      const id = fields.id.value; if (!id) return;
      let list = [...getProfiles()];
      const profile = list.find(p => p.id === id);
      if (game.user.isGM && profile?.isNarrator) return ui.notifications.warn("Définis d’abord un autre profil Narrateur.");
      if (!profile || !await panel.maskymaConfirmDelete(profile.profileName || profile.displayName || id, list.some(p=>p.parentProfileId===id))) return;
      if (!panel.isConnected || fields.id.value !== id) return;
      list = [...getProfiles()];
      const removedIds = new Set(list.filter(p => p.id === id || p.parentProfileId === id).map(p => p.id));
      list = list.filter(p => !removedIds.has(p.id));
      const cleanedPages = normalizeShortcutPages(state.shortcutPages).map(page => page.map(profileId => removedIds.has(profileId) ? null : profileId));
      const changes = {shortcutPages: cleanedPages};
      const activeRemoved = removedIds.has(getActiveProfileId());
      if (activeRemoved) changes.activeProfileId = "";
      const stored = game.user.getFlag(MODULE_ID, "ambientBackgroundAnimations") || {};
      const keys = [...removedIds].filter(key => Object.hasOwn(stored, key));
      if (keys.length) changes.ambientBackgroundAnimations = Object.fromEntries(keys.map(key => [`-=${key}`, null]));
      if (panel.maskymaSaving) return;
      panel.maskymaSaving = true;
      try {
        await saveProfiles(list, changes);
      } catch {
        return ui.notifications.error(L("Could not delete the profile.", "Impossible de supprimer le profil."));
      } finally {
        panel.maskymaSaving = false;
      }
      if (activeRemoved) {
        const fallback = list.find(p => p.id === profile.parentProfileId) || (game.user.isGM ? list.find(p => p.isNarrator) : null) || list.find(p => !p.parentProfileId);
        if (fallback) await activateProfile(fallback.id, {notify:false});
      }
      await prepareAndAnnounceConfig();
      panel.remove(); showConfigPanel();
    }
  });
  document.body.appendChild(panel);
  installPortraitAnimationPreview(panel);
  installConfigSession(panel);
  if (profileScrollTop !== null || editorScrollTop !== null || systemScrollTop !== null) {
    requestAnimationFrame(() => {
      const list = panel.querySelector(".rp-profile-list-scroll"); if (list && profileScrollTop !== null) list.scrollTop = Number(profileScrollTop) || 0;
      const editor = panel.querySelector(".rp-profile-editor"); if (editor && editorScrollTop !== null) editor.scrollTop = Number(editorScrollTop) || 0;
      const systemGrid = panel.querySelector('[data-config-tab-panel="system"] .rp-tab-scroll'); if (systemGrid && systemScrollTop !== null) systemGrid.scrollTop = Number(systemScrollTop) || 0;
    });
  }
  updatePortraitPreloadProgress();
  bindConfigWindow(panel);
  renderSelectedCategories();
  applyConfigProfileFilter();
  updateMeter(state.lastLevel, voiceThreshold(Number(panel.querySelector('[name="sensitivity"]').value), state.noiseFloor));
  // Opening the menu starts on a clean new profile, unless we intentionally reopen a just-saved profile.
  if (initialProfileId) load(initialProfileId); else clear();
}
async function showConfigPanel(...args) { const current = document.getElementById("rp-config"); if (current?.maskymaConfirmDiscard && !await current.maskymaConfirmDiscard()) return; return (CURRENT_LANGUAGE === "fr" ? showConfigPanelFR : showConfigPanelEN)(...args); }

function installConfigSession(panel) {
  const live = createLivePortraitDraft(panel, {userId:game.user.id, activeId:()=>getActiveProfile()?.id});
  installConfigDraft(panel, {fr:CURRENT_LANGUAGE === "fr", onPreview:live.update, onReset:live.reset});
}
// Only the list contents are rebuilt. Keep the current scroll position even
// if the user moved the list while the profile was being saved.
function refreshConfigProfileList(panel) {
  const list = panel.querySelector(".rp-profile-list-scroll");
  if (!list) return;
  const scroll = list.scrollTop;
  list.innerHTML = editorProfiles().map(p => `<button data-edit-id="${esc(p.id)}" data-profile-search="${esc(`${p.profileName || ""} ${p.displayName || ""} ${(p.categories || []).join(" ")}`.toLowerCase())}"><img src="${esc(p.idleImage || MYSTERY)}" alt="" style="${libraryFramingStyle(p)}"><span>${esc(p.profileName)}</span>${game.user.isGM && p.isNarrator ? `<i class="fas fa-book-open" title="${L("Narrator","Narrateur")}"></i>` : ""}</button>`).join("");
  const badge = panel.querySelector(".rp-config-column-profiles .rp-column-title span");
  if (badge) badge.textContent = String(list.childElementCount);
  list.scrollTop = scroll;
}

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
  const revision = panel.maskymaBeginSave?.("appearance");
  const values = {
    portraitSize: clamp(panel.querySelector('[name="portraitSize"]').value, 80, 400),
    gmPortraitSize: clamp(panel.querySelector('[name="gmPortraitSize"]')?.value || panel.querySelector('[name="portraitSize"]').value, 80, 400),
    showGMPortrait: panel.querySelector('[name="showGMPortrait"]')?.checked ?? true,
    showPlayerPortraits: panel.querySelector('[name="showPlayerPortraits"]')?.checked ?? true,
    showGMName: panel.querySelector('[name="showGMName"]')?.checked ?? true,
    showPlayerNames: panel.querySelector('[name="showPlayerNames"]')?.checked ?? true,
    portraitGap: clamp(panel.querySelector('[name="portraitGap"]').value, 0, 80),
    gmCrossfadeDuration: clamp(panel.querySelector('[name="gmCrossfadeDuration"]')?.value ?? 350, 100, 1500),
    restartSpeech: panel.querySelector('[name="restartSpeech"]')?.checked ?? true,
    preloadPortraits: panel.querySelector('[name="preloadPortraits"]')?.checked ?? true,
    layout: panel.querySelector('[name="layout"]').value === "vertical" ? "vertical" : "horizontal",
    controlsLayout: panel.querySelector('[name="controlsLayout"]').value === "vertical" ? "vertical" : "horizontal",
    controlsSize: clamp(panel.querySelector('[name="controlsSize"]').value, 28, 72),
    controlsGap: clamp(panel.querySelector('[name="controlsGap"]').value, 0, 30),
    expressionBarVisible: panel.querySelector('[name="expressionBarVisible"]')?.checked ?? false,
    shortcutBarVisible: panel.querySelector('[name="shortcutBarVisible"]').checked,
    shortcutBarLayout: panel.querySelector('[name="shortcutBarLayout"]').value === "vertical" ? "vertical" : "horizontal",
    shortcutBarSize: clamp(panel.querySelector('[name="shortcutBarSize"]').value, 36, 100),
    shortcutBarGap: clamp(panel.querySelector('[name="shortcutBarGap"]').value, 0, 30),

  };
  for (const [key, value] of Object.entries(values)) await game.settings.set(MODULE_ID, key, value);
  panel.dispatchEvent(new CustomEvent("maskyma:settings-saved", {detail:{scope:"appearance",revision}}));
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
    // Foundry may finish rebuilding the interface after canvasReady.
    // Ensure the shortcut bar survives that final DOM pass.
    setTimeout(() => {
      if (game.settings.get(MODULE_ID, "shortcutBarVisible") && !document.getElementById("rp-shortcuts")) createShortcutBar();
    }, 1000);
  });
  add("updateUser", (_user, changes) => {
    if ("name" in changes || "role" in changes || "active" in changes) refreshPortraitVisibility();
  });
  add("userConnected", (user, connected) => {
    refreshPortraitVisibility(user, connected);
    if (!connected) {
      state.pendingPortraits.delete(user.id);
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
  state.pendingPortraits.clear();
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
