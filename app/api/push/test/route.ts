import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { getTodoistSession } from "@/lib/todoist-auth";
import { sendPushNotification } from "@/lib/push-notifications";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!getGoogleSession(request) && !getTodoistSession(request)) {
    return NextResponse.json({ error: "Liga primeiro uma conta ao ALEX." }, { status: 401 });
  }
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
