import { NextRequest, NextResponse } from "next/server";
import { getGoogleSession } from "@/lib/google-auth";
import { enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { consumeActionConfirmation } from "@/lib/action-confirmation";
import { getMetricoolConfig, metricoolRequest, type MetricoolNetwork } from "@/lib/metricool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const allowedNetworks = new Set<MetricoolNetwork>([
  "facebook", "instagram", "tiktok", "youtube", "linkedin", "twitter", "pinterest", "threads", "bluesky", "gmb",
]);

function validDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) && Date.parse(value) > Date.now();
}

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "metricool-posts-read", 20, 60_000);
  if (limited) return limited;
  if (!getGoogleSession(request)) return NextResponse.json({ error: "Liga primeiro a conta Google autorizada ao ALEX." }, { status: 401 });
  const from = request.nextUrl.searchParams.get("from");
  const to = request.nextUrl.searchParams.get("to");
  if (!from || !to || !Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) || Date.parse(to) <= Date.parse(from) || Date.parse(to) - Date.parse(from) > 93 * 24 * 60 * 60 * 1000) {
    return NextResponse.json({ error: "Indica um intervalo válido até 93 dias." }, { status: 400 });
  }
  try {
    const result = await metricoolRequest("/v2/scheduler/posts", { query: { from, to } });
    return NextResponse.json({ posts: result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível consultar o planeador Metricool." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = enforceRateLimit(request, "metricool-posts-write", 5, 60_000);
  if (limited) return limited;
  const session = getGoogleSession(request);
  if (!session) return NextResponse.json({ error: "Liga primeiro a conta Google autorizada ao ALEX." }, { status: 401 });
  if (!getMetricoolConfig()) return NextResponse.json({ error: "Metricool ainda não está configurado no servidor do ALEX." }, { status: 503 });

  try {
    const body = await readBoundedJson(request, 16_384) as Record<string, unknown>;
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const dateTime = body.dateTime;
    const providers = Array.isArray(body.providers) ? body.providers : [];
    const media = Array.isArray(body.media) ? body.media : [];
    if (!text || text.length > 5_000 || !validDate(dateTime) || providers.length < 1 || providers.length > 5 ||
      !providers.every(value => typeof value === "string" && allowedNetworks.has(value as MetricoolNetwork)) ||
      media.length > 10 || !media.every(value => {
        if (typeof value !== "string" || value.length > 2_048) return false;
        try { return new URL(value).protocol === "https:"; } catch { return false; }
      })) {
      return NextResponse.json({ error: "Publicação inválida. Confirma texto, data futura, redes suportadas e URLs HTTPS." }, { status: 400 });
    }
    const uniqueProviders = [...new Set(providers as MetricoolNetwork[])];
    if (uniqueProviders.length !== providers.length) return NextResponse.json({ error: "Não repitas a mesma rede na publicação." }, { status: 400 });
    const payload = {
      text,
      dateTime,
      providers: uniqueProviders,
      media: media as string[],
    };
    let confirmed = false;
    try {
      confirmed = await consumeActionConfirmation(body.confirmationToken, "metricool.post.create", payload, session.sub);
    } catch {
      return NextResponse.json({ error: "O serviço de confirmação está indisponível. A publicação não foi agendada." }, { status: 503 });
    }
    if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a publicação e confirma novamente." }, { status: 403 });

    const config = getMetricoolConfig()!;
    const result = await metricoolRequest("/v2/scheduler/posts", {
      method: "POST",
      body: {
        publicationDate: { dateTime: dateTime.slice(0, 19), timezone: "Europe/Lisbon" },
        text,
        providers: uniqueProviders.map(network => ({ network })),
        ...(media.length ? { media, saveExternalMediaFiles: true } : {}),
        autoPublish: true,
      },
    });
    return NextResponse.json({ ok: true, result, brandId: config.brandId }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível agendar a publicação." }, { status: 502 });
  }
}
