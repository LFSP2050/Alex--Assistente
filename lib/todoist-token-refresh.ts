export type TodoistRefreshSession = {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scope: string;
  owner_email: string;
};

type TodoistRefreshResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number | string;
  scope?: string;
};

/**
 * Todoist rotates refresh tokens. During its 60-second retry grace window,
 * a concurrent request may receive the replacement access token without the
 * replacement refresh token. Never persist the consumed token in that case:
 * doing so could overwrite the newly rotated token written by the first call.
 */
export async function persistTodoistRefresh(
  session: TodoistRefreshSession,
  data: TodoistRefreshResponse,
  persist: (session: TodoistRefreshSession) => Promise<void>,
  now = Date.now(),
): Promise<TodoistRefreshSession> {
  const hasRotatedRefreshToken =
    typeof data.refresh_token === "string" && data.refresh_token.length > 0;
  const next: TodoistRefreshSession = {
    access_token: data.access_token,
    refresh_token: hasRotatedRefreshToken ? data.refresh_token : session.refresh_token,
    expires_at: now + Number(data.expires_in || 3600) * 1000,
    scope: data.scope || session.scope,
    owner_email: session.owner_email,
  };

  if (hasRotatedRefreshToken) {
    await persist(next);
  }

  return next;
}
