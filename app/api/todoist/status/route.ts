import { NextRequest, NextResponse } from "next/server";
import { getTodoistSessionOrPersistent } from "@/lib/todoist-auth";
import { enforceRateLimit } from "@/lib/api-security";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "todoist-auth-status", 30, 60_000); if (limited) return limited;
  try {
    const session = await getTodoistSessionOrPersistent(request);
    if (!session) return NextResponse.json({ connected: false, persistent: false }, { status: 401, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ connected: Boolean(session.access_token), persistent: Boolean(session.refresh_token), scope: session.scope || "" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ connected: false, persistent: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
