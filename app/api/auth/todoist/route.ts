import { NextRequest, NextResponse } from "next/server";
import { createTodoistAuthorization, setTodoistOAuthCookie } from "@/lib/todoist-auth";
import { getGoogleSession, seal } from "@/lib/google-auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!getGoogleSession(request)) {
    return NextResponse.json({ error: "Liga primeiro a conta Google proprietária do ALEX." }, { status: 401 });
  }
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) {
    return NextResponse.json({ error: "O armazenamento seguro do ALEX não está configurado." }, { status: 500 });
  }
  const { url, state, verifier } = createTodoistAuthorization();
  const response = NextResponse.redirect(url);
  setTodoistOAuthCookie(response, seal({ state, verifier, createdAt: Date.now() }));
  return response;
}
