import { NextRequest, NextResponse } from "next/server";
import { getTodoistSessionOrPersistent } from "@/lib/todoist-auth";
import { getNoSlotAlerts } from "@/lib/reschedule-alerts";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!await getTodoistSessionOrPersistent(request)) {
    return NextResponse.json({ error: "Liga primeiro o Todoist ao ALEX." }, { status: 401 });
  }
  try {
    const alerts = await getNoSlotAlerts();
    return NextResponse.json({ alerts }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Não foi possível consultar os avisos de reagendamento." }, { status: 502 });
  }
}
