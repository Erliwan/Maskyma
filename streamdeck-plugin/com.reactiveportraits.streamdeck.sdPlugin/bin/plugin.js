"use strict";

const http = require("node:http");
const crypto = require("node:crypto");
const { URL } = require("node:url");
const BRIDGE_PORT = Number(process.env.MASKYMA_BRIDGE_PORT || 17890);
const HOST = "127.0.0.1";
const MAX_BODY = 2 * 1024 * 1024;
const MAX_COMMANDS = 500;
const MAX_REQUESTS_PER_SECOND = 60;
const PROTOCOL = 2;
const BRIDGE_VERSION = "1.2.4";
const OBS_HOST = "127.0.0.1";
const OBS_PORT = 17891;

const SD = { socket: null, pluginUUID: "", contexts: new Map(), connected: false };
const bridge = { state: null, foundryLastSeen: 0, commands: [], seq: 0, secret: "", trustedOrigin: "", serverStarted: false, rate: new Map(), obsConnected: false, obsLastSeen: 0, obsTimer: null, imageCache: new Map() };

function arg(name, fallback = "") {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] != null ? process.argv[i + 1] : fallback;
}
function sendSD(event, context, payload = {}) {
  if (!SD.socket || SD.socket.readyState !== 1) return;
  SD.socket.send(JSON.stringify({ event, context, payload }));
}
function setTitle(context, title) { sendSD("setTitle", context, { title: String(title || ""), target: 0 }); }
function setImage(context, image = "") { sendSD("setImage", context, { image: String(image || ""), target: 0 }); }
function showOk(context) { sendSD("showOk", context, {}); }
function showAlert(context) { sendSD("showAlert", context, {}); }
function getSettings(context) { sendSD("getSettings", context, {}); }


function randomSecret() { return crypto.randomBytes(32).toString("hex"); }
function safeString(value, max = 200) { return String(value ?? "").slice(0, max); }
function constantTimeEqual(a, b) {
  const aa = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return aa.length === bb.length && aa.length > 0 && crypto.timingSafeEqual(aa, bb);
}
function sendGlobalSettings(settings) {
  if (!SD.socket || SD.socket.readyState !== 1 || !SD.pluginUUID) return;
  SD.socket.send(JSON.stringify({ event: "setGlobalSettings", context: SD.pluginUUID, payload: settings }));
}
function getGlobalSettings() {
  if (!SD.socket || SD.socket.readyState !== 1 || !SD.pluginUUID) return;
  SD.socket.send(JSON.stringify({ event: "getGlobalSettings", context: SD.pluginUUID, id: "rp-security" }));
}
function applyGlobalSettings(settings = {}) {
  const secret = /^[0-9a-f]{64}$/i.test(String(settings.bridgeSecret || "")) ? String(settings.bridgeSecret).toLowerCase() : randomSecret();
  bridge.secret = secret;
  bridge.trustedOrigin = safeString(settings.trustedOrigin || "", 512);
  if (secret !== settings.bridgeSecret) {
    sendGlobalSettings({ ...settings, bridgeSecret: secret, trustedOrigin: bridge.trustedOrigin });
  }
  startBridgeServer();
  updateAllContexts();
}
function validCommand(command) {
  if (!command || typeof command !== "object" || Array.isArray(command)) return null;
  const type = safeString(command.type, 64);
  const noArgs = new Set(["activateNarrator","nextShortcutPage","previousShortcutPage","toggleMicrophone","enableMicrophone","disableMicrophone","requestState"]);
  if (noArgs.has(type)) return { type };
  if (type === "activateExpression") {
    const profileId=safeString(command.profileId,128),characterId=safeString(command.characterId,128),revision=Number(command.revision);
    return profileId && characterId && Number.isSafeInteger(revision) && revision>=0 ? {type,profileId,characterId,revision} : null;
  }
  if (type === "activateProfile") {
    const profileId = safeString(command.profileId, 128); return profileId ? { type, profileId } : null;
  }
  if (type === "activateFavorite") {
    const slot = Number(command.slot); return Number.isInteger(slot) && slot >= 1 && slot <= 100 ? { type, slot } : null;
  }
  if (type === "activateShortcut") {
    const slot = Number(command.slot), page = command.page == null ? undefined : Number(command.page);
    if (!Number.isInteger(slot) || slot < 1 || slot > 10) return null;
    if (page !== undefined && (!Number.isInteger(page) || page < 1 || page > 10)) return null;
    return page === undefined ? { type, slot } : { type, slot, page };
  }
  if (type === "setShortcutPage") {
    const page = Number(command.page); return Number.isInteger(page) && page >= 1 && page <= 10 ? { type, page } : null;
  }
  return null;
}
function sanitizeIcon(value) {
  const v = String(value || "");
  if (!v) return "";
  if (!/^data:image\/(png|jpeg|webp);base64,/i.test(v)) return "";
  return v.length <= 512 * 1024 ? v : "";
}
function sanitizeProfile(p) {
  if (!p || typeof p !== "object") return null;
  const id = safeString(p.id, 128); if (!id) return null;
  return {
    id,
    name: safeString(p.name, 200),
    displayName: safeString(p.displayName, 200),
    favoriteSlot: Math.max(0, Math.min(100, Number(p.favoriteSlot) || 0)),
    isNarrator: Boolean(p.isNarrator),
    temporary: Boolean(p.temporary),
    imageUrl: safeString(p.imageUrl, 2048),
    icon: sanitizeIcon(p.icon)
  };
}
function sanitizeState(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) || Number(body.protocol) !== PROTOCOL) throw new Error("protocol mismatch");
  const profiles = Array.isArray(body.profiles) ? body.profiles.slice(0, 500).map(sanitizeProfile).filter(Boolean) : [];
  const byId = new Map(profiles.map(p => [p.id, p]));
  const activeProfile = body.activeProfile ? sanitizeProfile(body.activeProfile) : null;
  const shortcuts = Array.isArray(body.shortcuts) ? body.shortcuts.slice(0,10).map((x,i)=>({slot:i+1, profile:x?.profile ? (sanitizeProfile(x.profile) || byId.get(x.profile.id) || null) : null})) : [];
  while (shortcuts.length < 10) shortcuts.push({slot: shortcuts.length+1, profile:null});
  const favorites = Array.isArray(body.favorites) ? body.favorites.slice(0,100).map((x,i)=>({slot:i+1, profile:x?.profile ? (sanitizeProfile(x.profile) || byId.get(x.profile.id) || null) : null})) : [];
  while (favorites.length < 100) favorites.push({slot:favorites.length+1, profile:null});
  return {
    protocol: PROTOCOL,
    moduleVersion: safeString(body.moduleVersion, 32), foundryVersion: safeString(body.foundryVersion, 32),
    userId: safeString(body.userId, 128), userName: safeString(body.userName, 128), isGM:Boolean(body.isGM),
    expressionContext: {characterId:safeString(body.expressionContext?.characterId,128), revision:Math.max(0,Number(body.expressionContext?.revision)||0), expressions:Array.isArray(body.expressionContext?.expressions)?body.expressionContext.expressions.slice(0,100).map(sanitizeProfile).filter(Boolean):[]},
    activeProfile, shortcutPage: Math.max(1, Math.min(10, Number(body.shortcutPage)||1)), shortcuts, favorites, profiles,
    microphoneEnabled:Boolean(body.microphoneEnabled), temporaryAvatarActive:Boolean(body.temporaryAvatarActive), timestamp:Number(body.timestamp)||Date.now()
  };
}
function isLoopback(req) {
  const addr = req.socket?.remoteAddress || "";
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}
function rateLimited(req) {
  const key = req.socket?.remoteAddress || "local"; const now = Date.now();
  const item = bridge.rate.get(key) || { start: now, count: 0 };
  if (now - item.start >= 1000) { item.start = now; item.count = 0; }
  item.count++; bridge.rate.set(key, item); return item.count > MAX_REQUESTS_PER_SECOND;
}
function bearer(req) {
  const h = String(req.headers.authorization || "");
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}
function authorized(req) { return constantTimeEqual(bearer(req), bridge.secret); }
function requestOrigin(req) { return safeString(req.headers.origin || "", 512); }
function validWebOrigin(origin) {
  if (!origin || origin === "null") return true;
  try {
    const u = new URL(origin);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch { return false; }
}
function originAllowed(req) {
  // The bearer secret authenticates Foundry. Origins can legitimately change on hosted
  // Foundry services (The Forge), so do not pin forever to the first hostname seen.
  return validWebOrigin(requestOrigin(req));
}
function rememberOrigin(req) {
  const origin = requestOrigin(req);
  if (origin && origin !== "null" && validWebOrigin(origin) && origin !== bridge.trustedOrigin) {
    bridge.trustedOrigin = origin;
    sendGlobalSettings({ bridgeSecret: bridge.secret, trustedOrigin: bridge.trustedOrigin });
  }
}
function enqueue(command) {
  const clean = validCommand(command);
  if (!clean) return null;
  const item = { seq: ++bridge.seq, command: clean, at: Date.now() };
  bridge.commands.push(item);
  if (bridge.commands.length > MAX_COMMANDS) bridge.commands.splice(0, bridge.commands.length - MAX_COMMANDS);
  return item;
}
function profileLabel(p) { return p?.name || p?.displayName || "Profile"; }
function activeId() { return bridge.state?.activeProfile?.id || ""; }

function getSlot(slot) { return bridge.state?.shortcuts?.find(x => Number(x.slot) === Number(slot))?.profile || null; }
function getFavorite(slot) { return bridge.state?.favorites?.find(x => Number(x.slot) === Number(slot))?.profile || null; }
function getProfile(id) { return bridge.state?.profiles?.find(x => x.id === id) || null; }


async function imageDataForProfile(p) {
  if (!p) return "";
  if (p.icon) return p.icon;
  const url = String(p.imageUrl || "");
  if (!/^https?:\/\//i.test(url)) return "";
  if (bridge.imageCache.has(url)) return bridge.imageCache.get(url);
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return "";
    const type = String(response.headers.get("content-type") || "image/png").split(";")[0];
    if (!/^image\/(png|jpeg|webp)$/i.test(type)) return "";
    const buf = Buffer.from(await response.arrayBuffer());
    if (!buf.length || buf.length > 1024 * 1024) return "";
    const data = `data:${type};base64,${buf.toString("base64")}`;
    bridge.imageCache.set(url, data);
    if (bridge.imageCache.size > 200) bridge.imageCache.delete(bridge.imageCache.keys().next().value);
    return data;
  } catch { return ""; }
}

function expressionFor(ctx) { return bridge.state?.expressionContext?.expressions?.[Math.min(100,Math.max(1,Number(actionSettings(ctx).slot||1)))-1] || null; }
function actionSettings(ctx) { return ctx.settings || {}; }
function updateContext(context) {
  const ctx = SD.contexts.get(context); if (!ctx) return;
  const action = ctx.action;
  const settings = actionSettings(ctx);
  const page = Number(bridge.state?.shortcutPage || 1);
  const mic = Boolean(bridge.state?.microphoneEnabled);
  let title = "", image = "";
  if (action.endsWith(".expression")) {
    const p=expressionFor(ctx),c=bridge.state?.expressionContext;
    title=p?`${p.id===activeId()?"● ":""}${profileLabel(p)}`:"—";
    image=p?.icon||"";
    ctx.expressionCommand=p?{type:"activateExpression",profileId:p.id,characterId:c.characterId,revision:c.revision}:null;
  } else if (action.endsWith(".slot")) {
    const slot = Math.min(10, Math.max(1, Number(settings.slot || 1)));
    const p = getSlot(slot); const active = p && p.id === activeId();
    title = p ? `${active ? "● " : ""}${profileLabel(p)}` : `Slot ${slot}`;
    image = p?.icon || "";

  } else if (action.endsWith(".favorite")) {
    const slot = Math.min(100, Math.max(1, Number(settings.slot || 1)));
    const p = getFavorite(slot); const active = p && p.id === activeId();
    title = p ? `${active ? "● " : ""}${profileLabel(p)}` : `Favorite ${slot}`;
    image = p?.icon || "";
  } else if (action.endsWith(".profile")) {
    const p = getProfile(settings.profileId); const active = p && p.id === activeId();
    title = p ? `${active ? "● " : ""}${profileLabel(p)}` : "Profile";
    image = p?.icon || "";
  } else if (action.endsWith(".narrator")) {
    const p = bridge.state?.profiles?.find(x => x.isNarrator);
    title = `${p && p.id === activeId() ? "● " : ""}Narrateur`;
    image = p?.icon || "";
  }
  else if (action.endsWith(".next-page")) title = `Page ${page}\n▲`;
  else if (action.endsWith(".previous-page")) title = `▼\nPage ${page}`;
  else if (action.endsWith(".microphone")) title = `Micro\n${mic ? "ON" : "OFF"}`;
  setTitle(context, title);

  const profile = action.endsWith(".expression") ? expressionFor(ctx) : action.endsWith(".slot") ? getSlot(Math.min(10, Math.max(1, Number(settings.slot || 1)))) : action.endsWith(".favorite") ? getFavorite(Math.min(100, Math.max(1, Number(settings.slot || 1)))) : action.endsWith(".profile") ? getProfile(settings.profileId) : action.endsWith(".narrator") ? bridge.state?.profiles?.find(x => x.isNarrator) : null;
  const desiredImageKey = image ? `icon:${image}` : profile?.imageUrl ? `url:${profile.imageUrl}` : "default";

  // Differential image updates: keep the currently rendered portrait while a
  // replacement is loading, and do nothing when the desired image is unchanged.
  // This prevents the brief empty/default frame that used to appear on state pushes.
  if (ctx.imageKey !== desiredImageKey) {
    if (action.endsWith(".expression")) setImage(context, "");
    const requestKey = desiredImageKey;
    ctx.imageKey = requestKey;
    if (image) {
      setImage(context, image);
    } else if (profile?.imageUrl) {
      imageDataForProfile(profile).then(data => {
        const current = SD.contexts.get(context);
        if (data && current && current.imageKey === requestKey) setImage(context, data);
      });
    } else {
      setImage(context, "");
    }
  }
}
function updateAllContexts() { for (const context of SD.contexts.keys()) updateContext(context); }

function commandFor(ctx) {
  const a = ctx.action, s = actionSettings(ctx);
  if (a.endsWith(".expression")) return ctx.expressionCommand || null;
  if (a.endsWith(".slot")) return { type: "activateShortcut", slot: Math.min(10, Math.max(1, Number(s.slot || 1))) };
  if (a.endsWith(".favorite")) return { type: "activateFavorite", slot: Math.min(100, Math.max(1, Number(s.slot || 1))) };
  if (a.endsWith(".profile")) return s.profileId ? { type: "activateProfile", profileId: s.profileId } : null;
  if (a.endsWith(".narrator")) return { type: "activateNarrator" };
  if (a.endsWith(".next-page")) return { type: "nextShortcutPage" };
  if (a.endsWith(".previous-page")) return { type: "previousShortcutPage" };
  if (a.endsWith(".microphone")) {
    const mode = s.mode || "toggle";
    return mode === "on" ? { type: "enableMicrophone" } : mode === "off" ? { type: "disableMicrophone" } : { type: "toggleMicrophone" };
  }
  return null;
}

function handleSDMessage(raw) {
  let msg; try { msg = JSON.parse(String(raw)); } catch { return; }
  if (msg.event === "didReceiveGlobalSettings") { applyGlobalSettings(msg.payload?.settings || {}); return; }
  const context = msg.context;
  if (msg.event === "willAppear") {
    SD.contexts.set(context, { action: msg.action, settings: msg.payload?.settings || {} });
    updateContext(context); getSettings(context); return;
  }
  if (msg.event === "willDisappear") { SD.contexts.delete(context); return; }
  if (msg.event === "didReceiveSettings") {
    const ctx = SD.contexts.get(context) || { action: msg.action, settings: {} };
    ctx.settings = msg.payload?.settings || {}; ctx.action = msg.action || ctx.action; SD.contexts.set(context, ctx); updateContext(context); return;
  }
  if (msg.event === "keyDown") {
    const ctx = SD.contexts.get(context) || { action: msg.action, settings: msg.payload?.settings || {} };
    ctx.settings = msg.payload?.settings || ctx.settings || {}; ctx.action = msg.action || ctx.action; SD.contexts.set(context, ctx);
    const command = commandFor(ctx);
    if (!command) { showAlert(context); return; }
    enqueue(command); showOk(context); return;
  }
}

function connectStreamDeck() {
  const port = arg("-port");
  SD.pluginUUID = arg("-pluginUUID");
  const registerEvent = arg("-registerEvent", "registerPlugin");
  if (!port || !SD.pluginUUID) { console.error("Maskyma: missing Stream Deck arguments."); return; }
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  SD.socket = ws;
  ws.onopen = () => { SD.connected = true; ws.send(JSON.stringify({ event: registerEvent, uuid: SD.pluginUUID })); getGlobalSettings(); updateAllContexts(); };
  ws.onmessage = ev => handleSDMessage(ev.data);
  ws.onerror = err => console.error("Maskyma Stream Deck WebSocket", err);
  ws.onclose = () => { SD.connected = false; setTimeout(connectStreamDeck, 1500); };
}


function cors(req, res) {
  const origin = requestOrigin(req);
  // Reflect valid browser origins so CORS preflight can complete. Actual API calls still require the bearer secret.
  if (origin && origin !== "null" && validWebOrigin(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Maskyma-Protocol");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
}
function json(req, res, status, value) { cors(req,res); res.statusCode = status; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(value)); }
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size=0, chunks=[];
    req.on("data", chunk => { size += chunk.length; if (size > MAX_BODY) { reject(new Error("body too large")); req.destroy(); return; } chunks.push(chunk); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch(e) { reject(e); } });
    req.on("error", reject);
  });
}
function statusPayload() {
  return { ok: true, protocol: PROTOCOL, bridgeVersion: BRIDGE_VERSION, streamDeckConnected: SD.connected, foundryConnected: Date.now() - bridge.foundryLastSeen < 5000, foundryLastSeen: bridge.foundryLastSeen, obsConnected: bridge.obsConnected && Date.now() - bridge.obsLastSeen < 6000, obsLastSeen: bridge.obsLastSeen, obsPort: OBS_PORT, latestSeq: bridge.seq, trustedOrigin: bridge.trustedOrigin || "", state: bridge.state };
}
function probeObs() {
  const req = http.get({ host: OBS_HOST, port: OBS_PORT, path: "/status", timeout: 1200 }, res => {
    let body = "";
    res.setEncoding("utf8");
    res.on("data", chunk => { if (body.length < 8192) body += chunk; });
    res.on("end", () => {
      let ok = false;
      if (res.statusCode === 200) {
        try { const parsed = JSON.parse(body || "{}"); ok = parsed?.ok === true && Number(parsed?.port) === OBS_PORT; } catch {}
      }
      bridge.obsConnected = ok;
      if (ok) bridge.obsLastSeen = Date.now();
    });
  });
  req.on("timeout", () => req.destroy());
  req.on("error", () => { bridge.obsConnected = false; });
}
function startObsProbe() {
  if (bridge.obsTimer) return;
  probeObs();
  bridge.obsTimer = setInterval(probeObs, 2000);
  bridge.obsTimer.unref?.();
}
function startBridgeServer() {
  if (bridge.serverStarted || !bridge.secret) return;
  bridge.serverStarted = true;
  const server = http.createServer(async (req,res) => {
    cors(req,res);
    if (!isLoopback(req)) return json(req,res,403,{ok:false,error:"loopback only"});
    if (rateLimited(req)) return json(req,res,429,{ok:false,error:"rate limit"});
    if (req.method === "OPTIONS") {
      if (!originAllowed(req)) return json(req,res,403,{ok:false,error:"origin not allowed"});
      res.statusCode=204; return res.end();
    }
    let url; try { url = new URL(req.url, `http://${HOST}:${BRIDGE_PORT}`); } catch { return json(req,res,400,{ok:false,error:"bad request"}); }
    if (req.method === "GET" && url.pathname === "/health") return json(req,res,200,{ok:true,authRequired:true,protocol:PROTOCOL,bridgeVersion:BRIDGE_VERSION});
    if (!authorized(req)) return json(req,res,401,{ok:false,error:"unauthorized"});
    if (!originAllowed(req)) return json(req,res,403,{ok:false,error:"origin not trusted"});
    rememberOrigin(req);
    try {
      if (req.method === "GET" && (url.pathname === "/status" || url.pathname === "/catalog")) return json(req,res,200,statusPayload());
      if (req.method === "POST" && url.pathname === "/foundry/state") {
        bridge.state = sanitizeState(await readBody(req)); bridge.foundryLastSeen = Date.now(); updateAllContexts();
        return json(req,res,200,{ok:true,protocol:PROTOCOL,streamDeckConnected:SD.connected,latestSeq:bridge.seq});
      }
      if (req.method === "GET" && url.pathname === "/foundry/commands") {
        bridge.foundryLastSeen = Date.now();
        const afterRaw = Number(url.searchParams.get("after") || 0); const after = Number.isFinite(afterRaw) ? Math.max(0, Math.floor(afterRaw)) : 0;
        const commands = bridge.commands.filter(x => x.seq > after).slice(0,100);
        return json(req,res,200,{ok:true,protocol:PROTOCOL,streamDeckConnected:SD.connected,latestSeq:bridge.seq,commands});
      }
      return json(req,res,404,{ok:false,error:"not found"});
    } catch(e) { return json(req,res,400,{ok:false,error:safeString(e?.message || "invalid request",160)}); }
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 3000;
  server.keepAliveTimeout = 2000;
  server.maxHeadersCount = 64;
  server.listen(BRIDGE_PORT, HOST, () => { console.log(`Maskyma secure bridge http://${HOST}:${BRIDGE_PORT}`); startObsProbe(); });
  server.on("error", err => console.error("Maskyma bridge", err));
}
connectStreamDeck();
