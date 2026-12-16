import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";
import { isValidPushSubscription, savePushSubscription } from "@/lib/push-notifications";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const limited = enforceRateLimit(request, "push-subscribe", 5, 60_000); if (limited) return limited;
  // Browser routes must never treat a server-side persistent session as browser authentication.
  if (!getGoogleSession(request) && !getTodoistSession(request)) {
    return NextResponse.json({ error: "Liga primeiro uma conta ao ALEX." }, { status: 401 });
  }
  try {
    const subscription = await readBoundedJson(request, 16_384) as any;
    if (!isValidPushSubscription(subscription)) {
      return NextResponse.json({ error: "Subscrição de notificações inválida ou não suportada." }, { status: 400 });
    }
    const count = await savePushSubscription(subscription);
    return NextResponse.json({ ok: true, subscriptions: count });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível guardar a subscrição." }, { status: 500 });
  }
}
