export type AlexAuthSessions = {
  googleSession?: unknown;
  persistentGoogleSession?: unknown;
  todoistSession?: unknown;
  persistentTodoistSession?: unknown;
};

export function hasAlexProviderSession(sessions?: AlexAuthSessions): boolean;

export function resolveAlexProviderSessions(options?: {
  googleSession?: unknown;
  todoistSession?: unknown;
  loadPersistentGoogleSession?: () => Promise<unknown>;
  loadPersistentTodoistSession?: () => Promise<unknown>;
}): Promise<AlexAuthSessions>;

export function selectGoogleSession<T>(browserSession: T | null | undefined, persistentSession: T | null | undefined): T | null;
