// All Maskyma UI follows its own language preference, independently of Foundry.
export function getMaskymaLanguage() {
  try { return globalThis.localStorage?.getItem("maskyma.language") === "fr" ? "fr" : "en"; }
  catch { return "en"; }
}
export function isMaskymaFrench() { return getMaskymaLanguage() === "fr"; }
