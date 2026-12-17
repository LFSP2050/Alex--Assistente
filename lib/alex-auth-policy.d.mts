export type AlexAuthSessions = {
  googleSession?: unknown;
  persistentGoogleSession?: unknown;
  todoistSession?: unknown;
  persistentTodoistSession?: unknown;
};

export function hasAlexProviderSession(sessions?: AlexAuthSessions): boolean;
