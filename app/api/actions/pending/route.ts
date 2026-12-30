import { NextRequest, NextResponse } from "next/server";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { getTodoistSessionOrPersistent } from "@/lib/todoist-auth";
import { listPendingActionProposals } from "@/lib/action-proposals";
import { enforceRateLimit, requireSameOrigin } from "@/lib/api-security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "action-proposals-read", 20, 60_000);
  if (limited) return limited;
  const google = await getGoogleSessionOrPersistent(request);
  if (!google) return NextResponse.json({ error: "Inicia sessão na conta proprietária do ALEX." }, { status: 401 });
  try {
    const proposals = await listPendingActionProposals(google.sub);
    const todoist = await getTodoistSessionOrPersistent(request);
    if (todoist && todoist.owner_email.trim().toLowerCase() === google.email.trim().toLowerCase()) {
      proposals.push(...await listPendingActionProposals(todoist.owner_email.toLowerCase()));
    }
    return NextResponse.json({ proposals: proposals.sort((a, b) => b.expiresAt - a.expiresAt) }, {
      headers: { "Cache-Control": "no-store, private", "Pragma": "no-cache" },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível recuperar as confirmações pendentes." }, { status: 503 });
  }
}
