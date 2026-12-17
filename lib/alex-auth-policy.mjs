export function normalizeAlexOwnerEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function hasAlexOwnerSession({ googleSession, ownerEmail } = {}) {
  const expectedEmail = normalizeAlexOwnerEmail(ownerEmail);
  const actualEmail = normalizeAlexOwnerEmail(googleSession?.owner_email);
  return Boolean(expectedEmail && actualEmail && actualEmail === expectedEmail &&
    typeof googleSession?.access_token === "string" && googleSession.access_token.length > 0 &&
    typeof googleSession?.refresh_token === "string" && googleSession.refresh_token.length > 0);
}
