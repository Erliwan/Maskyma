// Prefer host overrides (including The Forge) before the legacy V12 global.
export async function showImagePicker(current, callback) {
  const Picker = globalThis.CONFIG?.ux?.FilePicker
    ?? globalThis.foundry?.applications?.apps?.FilePicker
    ?? globalThis.FilePicker;
  const picker = new Picker({ type: "image", current, callback });
  const css = "rp-profile-image-picker";
  // V12 Application.render returns the application before the DOM exists.
  // Pass the class through its instance options, preserving the host's classes.
  if (Number(globalThis.game?.release?.generation) === 12 && Array.isArray(picker.options?.classes)) {
    picker.options.classes = [...new Set([...picker.options.classes, css])];
  }
  await picker.render(true);
  const element = picker.element;
  const root = element?.classList ? element : element?.[0];
  if (!root) return;
  picker.bringToFront?.();
  root.classList.add(css);
}

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function escapeMarkup(value) {
  const text = String(value);
  return globalThis.foundry?.utils?.escapeHTML?.(text)
    ?? text.replace(/[&<>"']/g, char => entities[char]);
}
