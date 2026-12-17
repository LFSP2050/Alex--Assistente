import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";
import { savePushSubscription } from "@/lib/push-notifications";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
  if (!getGoogleSession(request) && !getTodoistSession(request)) {
    return NextResponse.json({ error: "Liga primeiro uma conta ao ALEX." }, { status: 401 });
  }
  try {
    const subscription = await request.json();
    if (typeof subscription?.endpoint !== "string" || subscription.endpoint.length > 4096 || !subscription.endpoint.startsWith("https://") || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      return NextResponse.json({ error: "Subscrição de notificações inválida." }, { status: 400 });
    }
    const count = await savePushSubscription(subscription);
    return NextResponse.json({ ok: true, subscriptions: count });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível guardar a subscrição." }, { status: 500 });
  }
}
