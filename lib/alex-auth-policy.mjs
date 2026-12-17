export function hasAlexProviderSession({ googleSession, todoistSession } = {}) {
  return Boolean(googleSession || todoistSession);
}
