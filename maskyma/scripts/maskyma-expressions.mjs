// Expressions are ordinary independently rendered profiles with a stable parent ID.
export function expressionRoot(profiles, profile) {
  if (!profile || profile.temporary) return null;
  return profile.parentProfileId ? profiles.find(p => p.id === profile.parentProfileId && !p.parentProfileId) ?? null : profile;
}
export function expressionFamily(profiles, profile) {
  const root = expressionRoot(profiles, profile);
  return root ? [root, ...profiles.filter(p => p.parentProfileId === root.id)] : [];
}
export function expressionAllowed(profiles, active, targetId, characterId) {
  const root = expressionRoot(profiles, active);
  return Boolean(root && root.id === characterId && expressionFamily(profiles, active).some(p => p.id === targetId));
}
