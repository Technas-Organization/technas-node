// One secret for every product: TECHNAS_SECRET, then the older TECHNAS_PAY_SECRET.
export function resolveSecret(secret) {
  if (secret !== undefined) return secret;
  const env = typeof process !== "undefined" && process.env ? process.env : {};
  return env.TECHNAS_SECRET || env.TECHNAS_PAY_SECRET;
}
