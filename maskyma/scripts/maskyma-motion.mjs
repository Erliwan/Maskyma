// One set of variables per portrait. Drafts override these temporarily, never the rail.
export function motionVariables(settings) {
  const amount = k => Number(settings[k+"Intensity"] ?? 50)/100;
  const seconds = (k, base) => base * 100 / Number(settings[k+"Speed"] ?? 100);
  const speech = [];
  for (const [key, duration, timing] of [
    ["bounce",1,"ease-in-out infinite alternate"], ["shake",.18,"linear infinite"],
    ["tilt",1,"ease-in-out infinite alternate"], ["slide",1,"ease-in-out infinite alternate"],
    ["pop",.42,"ease-in-out both"]
  ]) {
    if (settings[key+"Enabled"]) speech.push(`rp-motion-${key} ${seconds(key,duration)}s ${timing}`);
  }
  return {
    "--rp-speech": speech.join(", ") || "none",
    "--rp-zoom": settings.zoomEnabled ? 1+.16*amount("zoom") : 1,
    "--rp-zoom-time": settings.zoomEnabled ? seconds("zoom",.15)+"s" : "0s",
    "--rp-bounce-y": -12*amount("bounce")+"px",
    "--rp-shake-x": 8*amount("shake")+"px",
    "--rp-slide-x": 12*amount("slide")+"px",
    "--rp-tilt-deg": 10*amount("tilt")+"deg",
    "--rp-pop-min": 1-.18*amount("pop"),
    "--rp-pop-max": 1+.12*amount("pop"),
    "--rp-breathing-max": .96+.045*amount("breathing"),
    "--rp-float-y": -12*amount("float")+"px",
    "--rp-glow-pulse-low": Math.max(0, .6-.66*amount("glowPulse")),
    "--rp-idle": settings.breathingEnabled ? `rp-breathing ${seconds("breathing",3.6)}s ease-in-out infinite` : "none",
    "--rp-drift": settings.floatEnabled ? `rp-float ${seconds("float",2)}s ease-in-out infinite` : "none",
    "--rp-pulse": settings.glowPulseEnabled ? `rp-glow-pulse ${seconds("glowPulse",2)}s ease-in-out infinite` : "none",
    "--rp-light": settings.glowPulseEnabled ? "var(--rp-glow-pulse-color)" : "var(--rp-halo)",
    "--rp-glow-display": settings.glowEnabled ? "block" : "none",
    "--rp-transition": settings.transitionEnabled ? "opacity 120ms ease, filter 150ms ease, transform var(--rp-zoom-time) ease" : "none"
  };
}
