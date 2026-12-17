import { NextRequest, NextResponse } from "next/server";
import { clearTodoistOAuthCookie, getTodoistOAuthCookie, savePersistentTodoistSession, setTodoistSessionCookie, TODOIST_CLIENT_ID, TODOIST_REDIRECT_URI, type TodoistSession } from "@/lib/todoist-auth";
import { getGoogleSession, unseal } from "@/lib/google-auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const savedValue = getTodoistOAuthCookie(request);
  const saved = savedValue ? unseal<{ state: string; verifier: string; createdAt: number }>(savedValue) : null;
  const fail = (message: string) => {
    const response = NextResponse.redirect(new URL("/?todoist_error=" + encodeURIComponent(message), request.url));
    clearTodoistOAuthCookie(response);
    return response;
  };

  if (url.searchParams.get("error")) return fail("A autorização do Todoist foi cancelada.");
  if (!getGoogleSession(request)) return fail("Liga primeiro a conta Google proprietária do ALEX neste navegador.");
  if (!code || code.length > 4096 || !state || !saved || state !== saved.state ||
      !Number.isFinite(saved.createdAt) || Date.now() - saved.createdAt > 10 * 60 * 1000 ||
      saved.createdAt > Date.now() + 30_000) {
    return fail("Não foi possível validar a autorização do Todoist. Inicia novamente a ligação.");
  }

  let responseToken: Response;
  try {
    responseToken = await fetch("https://api.todoist.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: TODOIST_CLIENT_ID, code, grant_type: "authorization_code",
        redirect_uri: TODOIST_REDIRECT_URI, code_verifier: saved.verifier,
      }),
      cache: "no-store",
    });
  } catch {
    return fail("Não foi possível contactar o Todoist para concluir a autorização.");
  }

  const tokens = await responseToken.json().catch(() => ({}));
  if (!responseToken.ok || !tokens.access_token) return fail("O Todoist não concluiu a autorização. Verifica a ligação e tenta novamente.");

  const session: TodoistSession = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + Number(tokens.expires_in || 3600) * 1000,
    scope: tokens.scope || "",
  };
  try {
    await savePersistentTodoistSession(session);
  } catch {
    return fail("Não foi possível guardar a ligação segura ao Todoist. Tenta novamente.");
  }

  const response = NextResponse.redirect(new URL("/?todoist=connected", request.url));
  setTodoistSessionCookie(response, session);
  clearTodoistOAuthCookie(response);
  return response;
}
