export function hasAlexProviderSession({
  googleSession,
  todoistSession,
  persistentTodoistSession,
} = {}) {
  return Boolean(googleSession || todoistSession || persistentTodoistSession);
}
