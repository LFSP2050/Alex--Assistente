export type AlexOwnerGoogleSession = {
  owner_email?: unknown;
  access_token?: unknown;
  refresh_token?: unknown;
};

export type AlexAuthSessions = {
  googleSession?: AlexOwnerGoogleSession | null;
  ownerEmail?: unknown;
};

export function normalizeAlexOwnerEmail(value: unknown): string;
export function hasAlexOwnerSession(sessions?: AlexAuthSessions): boolean;
