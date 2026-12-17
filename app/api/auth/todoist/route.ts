import { NextRequest, NextResponse } from "next/server";
import { createTodoistAuthorization, getPersistentTodoistGeneration, setTodoistOAuthCookie } from "@/lib/todoist-auth";
import { getGoogleSession, seal } from "@/lib/google-auth";
import { enforceRateLimit } from "@/lib/api-security";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "todoist-oauth-start", 5, 60_000); if (limited) return limited;
  const owner = getGoogleSession(request);
  if (!owner) return NextResponse.json({ error: "É necessária a sessão da conta proprietária do ALEX." }, { status: 401 });
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) {
    return NextResponse.json({ error: "O armazenamento seguro do ALEX não está configurado." }, { status: 500 });
  }
  let generation: number;
  try { generation = await getPersistentTodoistGeneration(); }
  catch {
    return NextResponse.json({ error: "Não foi possível validar o estado atual da ligação Todoist. Tenta novamente." }, { status: 503 });
  }
  const { url, state, verifier } = createTodoistAuthorization();
  const response = NextResponse.redirect(url);
  setTodoistOAuthCookie(response, seal({ state, verifier, ownerEmail: owner.email, generation }));
  return response;
}
