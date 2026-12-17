import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";
import { sendPushNotification } from "@/lib/push-notifications";
import { requireAlexRequest } from "@/lib/alex-auth";
import { consumeChatRateLimit } from "@/lib/chat-rate-limit.mjs";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) return NextResponse.json({ error: "Origem não autorizada." }, { status: 403 });
  const authError = await requireAlexRequest(request);
  if (authError) return authError;
  if (!getGoogleSession(request) && !getTodoistSession(request)) {
    return NextResponse.json({ error: "Liga primeiro uma conta ao ALEX." }, { status: 401 });
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rate = consumeChatRateLimit("push-test:" + ip, Date.now(), 2, 5 * 60_000);
  if (!rate.allowed) return NextResponse.json({ error: "Limite de notificações de teste atingido. Tenta novamente mais tarde." }, { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds), "Cache-Control": "no-store" } });
  try {
    const result = await sendPushNotification({
      title: "ALEX — Notificações ativadas",
      body: "Esta é uma notificação de teste. O ALEX já consegue contactar este dispositivo.",
      url: "/",
    });
    if (!result.sent) return NextResponse.json({ error: "Não foi possível enviar a notificação. Confirma que ativaste as notificações neste iPhone." }, { status: 502 });
    return NextResponse.json({ ok: true, sent: result.sent });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Falha ao enviar notificação." }, { status: 500 });
  }
}
