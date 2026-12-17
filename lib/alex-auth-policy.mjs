export function hasAlexProviderSession({
  googleSession,
  persistentGoogleSession,
  todoistSession,
  persistentTodoistSession,
} = {}) {
  return Boolean(googleSession || persistentGoogleSession || todoistSession || persistentTodoistSession);
}

export async function resolveAlexProviderSessions({
  googleSession = null,
  todoistSession = null,
  loadPersistentGoogleSession,
  loadPersistentTodoistSession,
} = {}) {
  if (googleSession || todoistSession) {
    return { googleSession, todoistSession, persistentGoogleSession: null, persistentTodoistSession: null };
  }

  let persistentGoogleSession = null;
  let persistentTodoistSession = null;

  try {
    persistentGoogleSession = await loadPersistentGoogleSession?.() ?? null;
  } catch {
    // Continue: the other provider may still have a valid persistent session.
  }

  try {
    persistentTodoistSession = await loadPersistentTodoistSession?.() ?? null;
  } catch {
    // A provider storage failure must not block the other provider.
  }

  return { googleSession, todoistSession, persistentGoogleSession, persistentTodoistSession };
}


export function selectGoogleSession(browserSession, persistentSession) {
  return browserSession || persistentSession || null;
}
