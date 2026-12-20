import { escapeMarkup } from "./maskyma-compatibility.mjs";
// Maskyma Core stateless utilities — Phase 2 safe extraction 1

function uid() { return foundry.utils.randomID?.() ?? crypto.randomUUID(); }

function esc(value = "") { return escapeMarkup(value); }

function clamp(value, min, max) { const n = Number(value); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min; }

function cloneData(value) { return value == null ? value : structuredClone(value); }

function validHex(value) { return /^#[0-9a-f]{6}$/i.test(String(value || "")); }

function normalizeCategoryLabel(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ");
}

function categoryKey(value) {
  return normalizeCategoryLabel(value).localeCompare ? normalizeCategoryLabel(value).toLocaleLowerCase() : normalizeCategoryLabel(value).toLowerCase();
}

function dedupeCategories(categories) {
  const map = new Map();
  for (const raw of Array.isArray(categories) ? categories : []) {
    const label = normalizeCategoryLabel(raw);
    if (!label) continue;
    const key = label.toLocaleLowerCase();
    if (!map.has(key)) map.set(key, label);
  }
  return [...map.values()].sort((a,b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

function sanitizeSocketText(value, max = 200) { return String(value ?? "").slice(0, max); }

function sanitizePortraitSource(value) {
  const src = sanitizeSocketText(value, 2048).trim();
  if (!src) return "";
  // Portraits may be Foundry-relative paths or normal web/data image URLs. Block executable schemes.
  if (/^(?:javascript|vbscript):/i.test(src)) return "";
  if (/^data:/i.test(src) && !/^data:image\/(?:png|jpeg|jpg|webp|gif);/i.test(src)) return "";
  return src;
}

function isAnimatedImageCandidate(url) {
  const clean = String(url || "").split(/[?#]/, 1)[0].toLowerCase();
  return clean.endsWith(".gif") || clean.endsWith(".webp");
}

export { uid, esc, clamp, cloneData, validHex, normalizeCategoryLabel, categoryKey, dedupeCategories, sanitizeSocketText, sanitizePortraitSource, isAnimatedImageCandidate };
