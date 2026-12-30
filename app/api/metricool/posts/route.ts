import { NextRequest, NextResponse } from "next/server";
import { getGoogleSessionOrPersistent } from "@/lib/google-auth";
import { enforceDistributedRateLimit, enforceRateLimit, readBoundedJson, requireSameOrigin } from "@/lib/api-security";
import { consumeActionConfirmation } from "@/lib/action-confirmation";
import { consumeStoredActionProposal } from "@/lib/action-proposals";
import { callMetricoolToolByAliases, extractMetricoolToolContent } from "@/lib/metricool-mcp";
import {
  isAllowedMetricoolMediaUrl,
  isMetricoolMediaCompatible,
  normalizeMetricoolNetworks,
  normalizeMetricoolProfiles,
  parseMetricoolLocalDateTime,
  type MetricoolNetwork,
} from "@/lib/metricool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const allowedNetworks = new Set<MetricoolNetwork>([
  "facebook", "instagram", "tiktok", "youtube", "linkedin", "twitter", "threads", "bluesky",
]);
const networkSlugByLabel: Record<string, MetricoolNetwork> = {
  Facebook: "facebook", Instagram: "instagram", TikTok: "tiktok", YouTube: "youtube", LinkedIn: "linkedin",
  X: "twitter", Threads: "threads", Bluesky: "bluesky",
};

export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, "metricool-posts-read", 20, 60_000);
  if (limited) return limited;
  const google = await getGoogleSessionOrPersistent(request);
  if (!google) return NextResponse.json({ error: "Liga primeiro a conta Google autorizada ao ALEX." }, { status: 401 });
  const from = request.nextUrl.searchParams.get("from");
  const to = request.nextUrl.searchParams.get("to");
  const brandId = request.nextUrl.searchParams.get("brandId") || "8979655";
  if (!from || !to || !Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to)) || Date.parse(to) <= Date.parse(from) || Date.parse(to) - Date.parse(from) > 93 * 24 * 60 * 60 * 1000 || !/^\d+$/.test(brandId)) {
    return NextResponse.json({ error: "Indica um intervalo válido até 93 dias e uma marca Metricool válida." }, { status: 400 });
  }
  try {
    const { result } = await callMetricoolToolByAliases(google.sub, ["get_scheduled_posts", "getScheduledPosts"], {
      brandId, blogId: brandId, from: new Date(from).toISOString(), fromDate: new Date(from).toISOString(),
      to: new Date(to).toISOString(), toDate: new Date(to).toISOString(), timezone: "Europe/Lisbon", extendedRange: false,
    });
    return NextResponse.json({ posts: extractMetricoolToolContent(result) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível consultar o planeador Metricool." }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const limited = await enforceDistributedRateLimit(request, "metricool-posts-write", 5, 60_000);
  if (limited) return limited;
  const google = await getGoogleSessionOrPersistent(request);
  if (!google) return NextResponse.json({ error: "Liga primeiro a conta Google autorizada ao ALEX." }, { status: 401 });

  try {
    const body = await readBoundedJson(request, 16_384) as Record<string, unknown>;
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const dateTime = typeof body.dateTime === "string" ? body.dateTime : "";
    const providers = Array.isArray(body.providers) ? body.providers : [];
    const media = Array.isArray(body.media) ? body.media : [];
    const youtubeTitle = typeof body.youtubeTitle === "string" ? body.youtubeTitle.trim() : "";
    const youtubeType = body.youtubeType === "short" ? "short" : "video";
    const youtubeMadeForKids = body.youtubeMadeForKids === true;
    const brandId = typeof body.brandId === "string" ? body.brandId : "";
    const timestamp = parseMetricoolLocalDateTime(dateTime);
    if (!text || text.length > 5_000 || !Number.isFinite(timestamp) || timestamp <= Date.now() ||
      typeof body.brandId !== "string" || !body.brandId || !/^\d+$/.test(brandId) || providers.length < 1 || providers.length > 5 ||
      !providers.every(value => typeof value === "string" && allowedNetworks.has(value as MetricoolNetwork)) ||
      media.length > 10 || !media.every(value => isAllowedMetricoolMediaUrl(value) && isMetricoolMediaCompatible(value, providers as string[]))) {
      return NextResponse.json({ error: "Publicação inválida. Indica texto, data futura não ambígua em hora de Lisboa, redes suportadas e URLs HTTPS públicas válidas." }, { status: 400 });
    }
    const uniqueProviders = [...new Set(providers as MetricoolNetwork[])];
    if (uniqueProviders.length !== providers.length) return NextResponse.json({ error: "Não repitas a mesma rede na publicação." }, { status: 400 });
    if (uniqueProviders.some(network => network === "instagram" || network === "tiktok" || network === "youtube") && media.length === 0) {
      return NextResponse.json({ error: "Instagram, TikTok e YouTube exigem pelo menos um ficheiro multimédia." }, { status: 400 });
    }
    if (uniqueProviders.includes("youtube") && (typeof body.youtubeMadeForKids !== "boolean" || !youtubeTitle || youtubeTitle.length > 100 || (body.youtubeType !== undefined && !["video", "short"].includes(String(body.youtubeType))) || !media.some(value => /\.(mp4|mov)(\?|#|$)/i.test(String(value))))) return NextResponse.json({ error: "YouTube exige uma escolha explícita de público, título e URL HTTPS de vídeo (MP4 ou MOV)." }, { status: 400 });
    if (uniqueProviders.includes("bluesky") && text.length > 300) return NextResponse.json({ error: "Bluesky permite no máximo 300 caracteres." }, { status: 400 });

    // Re-check the brand and connected networks against Metricool at write time.
    // UI state and a client-supplied brandId are never authorization evidence.
    const { result: brandsResult } = await callMetricoolToolByAliases(google.sub, ["get_brands", "getBrands", "getBrandSettings"]);
    const brands = normalizeMetricoolProfiles(extractMetricoolToolContent(brandsResult));
    const brand = brands.find(item => String(item.id ?? item.blogId ?? item.brandId) === brandId);
    if (!brand) return NextResponse.json({ error: "A marca selecionada não pertence à conta Metricool ligada." }, { status: 403 });
    const connectedNetworks = new Set(
      normalizeMetricoolNetworks(brand)
        .map(label => networkSlugByLabel[label])
        .filter((network): network is MetricoolNetwork => Boolean(network)),
    );
    if (uniqueProviders.some(network => !connectedNetworks.has(network))) {
      return NextResponse.json({ error: "Uma ou mais redes selecionadas não estão ligadas à marca Metricool escolhida. Atualiza o estado da marca e tenta novamente." }, { status: 400 });
    }

    const payload = { text, dateTime, providers: uniqueProviders, media: media as string[], brandId, ...(uniqueProviders.includes("youtube") ? { youtubeTitle, youtubeType, youtubeMadeForKids } : {}) };
    let confirmed = false;
    try {
      confirmed = await (await consumeStoredActionProposal(body.proposalId, "metricool.post.create", payload, body.confirmationToken, google.sub)) && await consumeActionConfirmation(body.confirmationToken, "metricool.post.create", payload, google.sub);
    } catch {
      return NextResponse.json({ error: "O serviço de confirmação está indisponível. A publicação não foi agendada." }, { status: 503 });
    }
    if (!confirmed) return NextResponse.json({ error: "Confirmação inválida, expirada ou já utilizada. Prepara a publicação e confirma novamente." }, { status: 403 });

    const networkData = {
      ...(uniqueProviders.includes("facebook") ? { facebookData: { type: "POST" } } : {}),
      ...(uniqueProviders.includes("instagram") ? { instagramData: { type: "POST" } } : {}),
      ...(uniqueProviders.includes("tiktok") ? { tiktokData: { title: text.slice(0, 150) } } : {}),
      ...(uniqueProviders.includes("youtube") ? { youtubeData: { title: youtubeTitle, type: youtubeType, privacy: "public", madeForKids: youtubeMadeForKids } } : {}),
      ...(uniqueProviders.includes("linkedin") ? { linkedinData: { type: "post" } } : {}),
      ...(uniqueProviders.includes("twitter") ? { twitterData: {} } : {}),
      ...(uniqueProviders.includes("threads") ? { threadsData: {} } : {}),
      ...(uniqueProviders.includes("bluesky") ? { blueskyData: {} } : {}),
    };
    const info = JSON.stringify({
      autoPublish: true,
      text,
      providers: uniqueProviders.map(network => ({ network })),
      media,
      publicationDate: { dateTime: dateTime + ":00", timezone: "Europe/Lisbon" },
      ...networkData,
    });
    const { result } = await callMetricoolToolByAliases(google.sub, ["create_scheduled_post", "schedule_post", "create_schedule_post", "createScheduledPost"], {
      blogId: brandId, brandId, date: new Date(timestamp).toISOString(), info,
    });
    return NextResponse.json({ ok: true, result: extractMetricoolToolContent(result), brandId }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível agendar a publicação." }, { status: 502 });
  }
}
