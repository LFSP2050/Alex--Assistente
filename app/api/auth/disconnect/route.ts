import { NextResponse } from "next/server";
import { clearSessionCookie, removePersistentGoogleSession } from "@/lib/google-auth";

export async function POST() {
  try { await removePersistentGoogleSession(); } catch { /* Continue to clear the browser session. */ }
  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
