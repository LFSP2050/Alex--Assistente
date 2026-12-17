export type AlexAuthSessions = {
  googleSession?: unknown;
  todoistSession?: unknown;
};

export function hasAlexProviderSession(sessions?: AlexAuthSessions): boolean;
