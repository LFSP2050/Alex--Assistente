import { NextRequest, NextResponse } from "next/server";
import { getTodoistSessionOrPersistent } from "@/lib/todoist-auth";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { enforceRateLimit } from "@/lib/api-security";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "todoist-auth-status", 30, 60_000); if (limited) return limited;
  try {
    const google = await getGoogleSessionOrPersistent(request);
    if (!google) return NextResponse.json({ connected: false, persistent: false }, { status: 401, headers: { "Cache-Control": "no-store" } });
    const session = await getTodoistSessionOrPersistent(request);
    if (!session || session.owner_email.trim().toLowerCase() !== google.email.trim().toLowerCase()) return NextResponse.json({ connected: false, persistent: false }, { status: 401, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ connected: Boolean(session.access_token), persistent: Boolean(session.refresh_token), scope: session.scope || "" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ connected: false, persistent: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
