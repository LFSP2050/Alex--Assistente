export type AlexAuthSessions = {
  googleSession?: unknown;
  todoistSession?: unknown;
  persistentTodoistSession?: unknown;
};

export function hasAlexProviderSession(sessions?: AlexAuthSessions): boolean;
