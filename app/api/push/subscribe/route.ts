import { NextRequest, NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json.mjs";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";
import { savePushSubscription } from "@/lib/push-notifications";
import { isAllowedPushEndpoint } from "@/lib/push-endpoint-policy.mjs";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
  if (!getGoogleSession(request) && !getTodoistSession(request)) {
    return NextResponse.json({ error: "Liga primeiro uma conta ao ALEX." }, { status: 401 });
  }
  try {
    const parsedBody = await readBoundedJson(request, 16384);
    if (!parsedBody.ok) return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
    const subscription = parsedBody.data as any;
    if (typeof subscription?.endpoint !== "string" || subscription.endpoint.length > 4096 || !isAllowedPushEndpoint(subscription.endpoint) || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      return NextResponse.json({ error: "Subscrição de notificações inválida." }, { status: 400 });
    }
    const count = await savePushSubscription(subscription);
    return NextResponse.json({ ok: true, subscriptions: count });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível guardar a subscrição." }, { status: 500 });
  }
}
