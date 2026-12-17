import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { enforceRateLimit } from "@/lib/api-security";
import { getMetricoolConfig, getMetricoolConfigurationStatus, metricoolRequest, normalizeMetricoolNetworks, normalizeMetricoolProfiles } from "@/lib/metricool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "metricool-status", 20, 60_000);
  if (limited) return limited;
  if (!getGoogleSession(request)) return NextResponse.json({ error: "Liga primeiro a conta Google autorizada ao ALEX." }, { status: 401 });
  const configuration = getMetricoolConfigurationStatus();
  if (!configuration.configured) {
    return NextResponse.json({ connected: false, configured: false, missing: configuration.missing }, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const config = getMetricoolConfig()!;
    const profiles = normalizeMetricoolProfiles(await metricoolRequest("/admin/simpleProfiles", { query: { blogId: "" } }));
    const profile = profiles.find(item => String(item.id ?? item.blogId) === config.brandId);
    if (!profile) return NextResponse.json({ connected: false, configured: true, error: "A marca configurada não foi encontrada nesta conta Metricool." }, { status: 502 });
    return NextResponse.json({
      connected: true,
      configured: true,
      brand: {
        id: config.brandId,
        name: typeof profile.label === "string" ? profile.label : "Marca Metricool",
        timezone: typeof profile.timezone === "string" ? profile.timezone : "Europe/Lisbon",
        networks: normalizeMetricoolNetworks(profile),
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ connected: false, configured: true, error: error instanceof Error ? error.message : "Não foi possível validar a ligação Metricool." }, { status: 502 });
  }
}
