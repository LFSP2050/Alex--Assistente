import { NextResponse } from "next/server";
import { ALEX_AGENTS } from "@/lib/agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Returns safe agent metadata only; no tokens, credentials or execution controls. */
export async function GET() {
  return NextResponse.json({
    version: 1,
    agents: ALEX_AGENTS,
    policy: {
      defaultMode: "read_only",
      requireConfirmationForWrites: true,
      allowUnregisteredAgents: false
    }
  }, {
    headers: { "Cache-Control": "no-store" }
  });
}
