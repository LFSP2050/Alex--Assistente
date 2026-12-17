export function hasAlexProviderSession({
  googleSession,
  persistentGoogleSession,
  todoistSession,
  persistentTodoistSession,
} = {}) {
  return Boolean(googleSession || persistentGoogleSession || todoistSession || persistentTodoistSession);
}
