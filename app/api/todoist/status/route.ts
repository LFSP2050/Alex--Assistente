import { NextRequest, NextResponse } from "next/server";
import { getTodoistSession, getPersistentTodoistSession } from "@/lib/todoist-auth";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!getTodoistSession(request)) return NextResponse.json({ connected: false }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const session = await getPersistentTodoistSession();
    return NextResponse.json({ connected: Boolean(session?.access_token), persistent: Boolean(session?.refresh_token), scope: session?.scope || "" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ connected: false, persistent: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
