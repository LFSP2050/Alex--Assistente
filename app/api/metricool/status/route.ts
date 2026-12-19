import { NextRequest, NextResponse } from "next/server";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { enforceRateLimit } from "@/lib/api-security";
import { callMetricoolToolByAliases, extractMetricoolToolContent, getMetricoolMcpSession } from "@/lib/metricool-mcp";
import { normalizeMetricoolNetworks, normalizeMetricoolProfiles } from "@/lib/metricool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "metricool-status", 20, 60_000);
  if (limited) return limited;
  const google = await getGoogleSessionOrPersistent(request);
  if (!google) return NextResponse.json({ error: "Liga primeiro a conta Google autorizada ao ALEX." }, { status: 401 });
  try {
    const session = await getMetricoolMcpSession(google.sub);
    if (!session) return NextResponse.json({ connected: false, configured: false, brand: null }, { headers: { "Cache-Control": "no-store" } });
    const { result } = await callMetricoolToolByAliases(google.sub, ["get_brands", "getBrands", "getBrandSettings"]);
    const brands = normalizeMetricoolProfiles(extractMetricoolToolContent(result));
    const brand = brands.find(item => String(item.id ?? item.blogId ?? item.brandId) === "8979655") ?? brands[0];
    if (!brand) return NextResponse.json({ connected: true, configured: true, brand: null, brands: [] }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({
      connected: true, configured: true,
      brand: {
        id: String(brand.id ?? brand.blogId ?? brand.brandId ?? ""),
        name: typeof brand.label === "string" ? brand.label : typeof brand.name === "string" ? brand.name : "Marca Metricool",
        timezone: typeof brand.timezone === "string" ? brand.timezone : "Europe/Lisbon",
        networks: normalizeMetricoolNetworks(brand),
      },
      brands: brands.map(item => ({ id: String(item.id ?? item.blogId ?? item.brandId ?? ""), name: String(item.label ?? item.name ?? "Marca Metricool") })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ connected: false, configured: true, error: error instanceof Error ? error.message : "Não foi possível validar a ligação Metricool." }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
