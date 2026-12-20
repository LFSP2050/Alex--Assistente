import test from "node:test";
import { consumeActionConfirmationWithStore, issueActionConfirmation } from "../lib/action-confirmation.ts";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  isAllowedMetricoolMediaUrl,
  isMetricoolMediaCompatible,
  normalizeMetricoolNetworks,
  normalizeMetricoolProfiles,
  selectMetricoolProfile,
  parseMetricoolLocalDateTime,
} from "../lib/metricool.ts";

test("Metricool brand discovery normalizes brands and connected networks", () => {
  const brands = normalizeMetricoolProfiles({ brands: [{ id: 8979655, label: "Luis2050", networksData: { facebookData: "123", tiktokData: "name", youtubeData: "channel" } }] });
  assert.equal(brands.length, 1);
  assert.deepEqual(normalizeMetricoolNetworks(brands[0]), ["Facebook", "TikTok", "YouTube"]);
  assert.deepEqual(normalizeMetricoolNetworks({
    networksData: { facebookData: "123", instagramData: "", linkedinData: null, threadsData: false },
  }), ["Facebook"]);
});

test("Metricool status and command APIs share the same primary brand selection", async () => {
  const brands = normalizeMetricoolProfiles({ brands: [
    { id: 111, label: "Primeira marca" },
    { id: 8979655, label: "Marca antiga preferida" },
  ] });
  assert.equal(selectMetricoolProfile(brands), brands[0]);
  assert.equal(selectMetricoolProfile([]), null);

  const status = await readFile(new URL("../app/api/metricool/status/route.ts", import.meta.url), "utf8");
  const commands = await readFile(new URL("../app/api/commands/route.ts", import.meta.url), "utf8");
  assert.match(status, /selectMetricoolProfile\(brands\)/);
  assert.match(commands, /selectMetricoolProfile\(brands\)/);
  assert.doesNotMatch(status, /8979655/);
});

test("Metricool local publication times reject invalid, skipped and ambiguous Lisbon times", () => {
  assert.equal(parseMetricoolLocalDateTime("2026-12-20T12:00"), Date.parse("2026-12-20T12:00:00Z"));
  assert.equal(parseMetricoolLocalDateTime("2027-07-20T12:00"), Date.parse("2027-07-20T11:00:00Z"));
  assert.ok(Number.isNaN(parseMetricoolLocalDateTime("2027-03-28T01:30")));
  assert.ok(Number.isNaN(parseMetricoolLocalDateTime("2027-10-31T01:30")));
  assert.ok(Number.isNaN(parseMetricoolLocalDateTime("2027-02-30T12:00")));
  assert.ok(Number.isNaN(parseMetricoolLocalDateTime("not-a-date")));
});

test("Metricool media URLs require HTTPS public hostnames without credentials or custom ports", () => {
  assert.equal(isAllowedMetricoolMediaUrl("https://cdn.example.com/media/photo.jpg"), true);
  assert.equal(isAllowedMetricoolMediaUrl("http://cdn.example.com/photo.jpg"), false);
  assert.equal(isAllowedMetricoolMediaUrl("https://localhost/photo.jpg"), false);
  assert.equal(isAllowedMetricoolMediaUrl("https://printer.local/photo.jpg"), false);
  assert.equal(isAllowedMetricoolMediaUrl("https://127.0.0.1/photo.jpg"), false);
  assert.equal(isAllowedMetricoolMediaUrl("https://127.1/photo.jpg"), false);
  assert.equal(isAllowedMetricoolMediaUrl("https://localhost./photo.jpg"), false);
  assert.equal(isAllowedMetricoolMediaUrl("https://user:pass@cdn.example.com/photo.jpg"), false);
  assert.equal(isAllowedMetricoolMediaUrl("https://cdn.example.com:8443/photo.jpg"), false);
});


test("Metricool media extensions are checked against every selected network", () => {
  assert.equal(isMetricoolMediaCompatible("https://cdn.example.com/photo.jpg", ["instagram", "facebook"]), true);
  assert.equal(isMetricoolMediaCompatible("https://cdn.example.com/photo.webp", ["tiktok"]), true);
  assert.equal(isMetricoolMediaCompatible("https://cdn.example.com/photo.webp", ["instagram"]), false);
  assert.equal(isMetricoolMediaCompatible("https://cdn.example.com/video.mov", ["youtube", "instagram"]), true);
  assert.equal(isMetricoolMediaCompatible("https://cdn.example.com/video.webm", ["youtube"]), false);
  assert.equal(isMetricoolMediaCompatible("https://cdn.example.com/file", ["facebook"]), false);
  assert.equal(isMetricoolMediaCompatible("https://cdn.example.com/photo.jpg", []), false);
});

test("Metricool MCP uses OAuth, PKCE, private encrypted storage and official endpoint", async () => {
  const client = await readFile(new URL("../lib/metricool-mcp.ts", import.meta.url), "utf8");
  assert.match(client, /https:\/\/ai\.metricool\.com\/mcp/);
  assert.match(client, /code_challenge_method: "S256"/);
  assert.match(client, /scope: "mcp:read mcp:write"/);
  assert.match(client, /scope: "mcp:read mcp:write"/);
  assert.match(client, /registration_endpoint/);
  assert.match(client, /client_id_metadata_document_supported/);
  assert.match(client, /application_type: "web"/);
  assert.match(client, /client-metadata/);
  assert.match(client, /tools\/list/);
  assert.match(client, /tools\/call/);
  assert.match(client, /MCP-Protocol-Version/);
  assert.match(client, /access: "private"/);
  assert.match(client, /seal\(session\)/);
  assert.doesNotMatch(client, /METRICOOL_API_TOKEN|X-Mc-Auth/);
});

test("Metricool token refresh coalesces concurrent requests and recovers Blob write conflicts", async () => {
  const client = await readFile(new URL("../lib/metricool-mcp.ts", import.meta.url), "utf8");
  assert.match(client, /refreshesInFlight/);
  assert.match(client, /refreshesInFlight\.get\(owner\)/);
  assert.match(client, /readFreshSessionAfterConflict/);
  assert.match(client, /\[0, 100, 250, 500, 900\]/);
  assert.match(client, /latest\.accessToken !== current\.accessToken/);
  assert.match(client, /Another serverless instance may have rotated/);
  assert.match(client, /não é necessário desligar a conta/);
});

test("Metricool publishing remains owner-confirmed, same-origin and restricted to connected brand networks", async () => {
  const confirmation = await readFile(new URL("../lib/action-confirmation.ts", import.meta.url), "utf8");
  const prepare = await readFile(new URL("../app/api/actions/prepare/route.ts", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/metricool/posts/route.ts", import.meta.url), "utf8");
  const oauthStart = await readFile(new URL("../app/api/auth/metricool/route.ts", import.meta.url), "utf8");
  const oauthCallback = await readFile(new URL("../app/api/auth/callback/metricool/route.ts", import.meta.url), "utf8");
  const clientMetadata = await readFile(new URL("../app/api/oauth/metricool/client-metadata/route.ts", import.meta.url), "utf8");
  const metricoolClient = await readFile(new URL("../lib/metricool-mcp.ts", import.meta.url), "utf8");
  assert.match(metricoolClient, /VERCEL_BRANCH_URL/);
  assert.doesNotMatch(metricoolClient, /process\.env\.VERCEL_URL/);
  assert.match(clientMetadata, /VERCEL_BRANCH_URL/);
  assert.doesNotMatch(clientMetadata, /process\.env\.VERCEL_URL/);
  assert.match(confirmation, /"metricool\.post\.create"/);
  assert.match(prepare, /"metricool\.post\.create"/);
  assert.match(route, /consumeActionConfirmation\(body\.confirmationToken, "metricool\.post\.create"/);
  assert.match(route, /requireSameOrigin\(request\)/);
  assert.match(route, /allowedNetworks/);
  assert.match(route, /parseMetricoolLocalDateTime/);
  assert.match(route, /isAllowedMetricoolMediaUrl/);
  assert.match(route, /get_brands/);
  assert.match(route, /normalizeMetricoolNetworks/);
  assert.match(route, /connectedNetworks\.has\(network\)/);
  assert.match(route, /create_scheduled_post/);
  assert.match(route, /get_scheduled_posts/);
  assert.match(oauthStart, /beginMetricoolOAuth/);
  const dashboard = await readFile(new URL("../app/components/MetricoolManager.tsx", import.meta.url), "utf8");
  assert.match(dashboard, /acesso amplo à tua conta Metricool/);
  assert.match(dashboard, /Inbox, comentários, Smartlinks/);
  assert.match(clientMetadata, /client_id:/);
  assert.match(clientMetadata, /redirect_uris:/);
  assert.match(oauthCallback, /state !== start.state/);
  assert.match(oauthCallback, /clearMetricoolOAuthCookie/);
});


test("Metricool confirmation tokens are owner-bound, payload-bound and single-use", async () => {
  const previousSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "test-only-confirmation-secret-with-more-than-32-characters";
  try {
    const payload = {
      text: "TESTE ALEX — NÃO PUBLICAR",
      dateTime: "2026-12-30T12:00",
      providers: ["facebook"],
      media: [],
      brandId: "8979655",
    };
    const used = new Set();
    const createOnly = async (path) => {
      if (used.has(path)) throw new Error("confirmation already consumed");
      used.add(path);
    };

    const token = issueActionConfirmation("metricool.post.create", payload, "google-owner-1");
    assert.equal(
      await consumeActionConfirmationWithStore(token, "metricool.post.create", payload, "google-owner-1", createOnly),
      true,
    );
    await assert.rejects(
      consumeActionConfirmationWithStore(token, "metricool.post.create", payload, "google-owner-1", createOnly),
      /already consumed/,
    );

    const ownerBound = issueActionConfirmation("metricool.post.create", payload, "google-owner-1");
    assert.equal(
      await consumeActionConfirmationWithStore(ownerBound, "metricool.post.create", payload, "google-owner-2", createOnly),
      false,
    );

    const payloadBound = issueActionConfirmation("metricool.post.create", payload, "google-owner-1");
    assert.equal(
      await consumeActionConfirmationWithStore(
        payloadBound,
        "metricool.post.create",
        { ...payload, text: "different content" },
        "google-owner-1",
        createOnly,
      ),
      false,
    );

    const actionBound = issueActionConfirmation("metricool.post.create", payload, "google-owner-1");
    assert.equal(
      await consumeActionConfirmationWithStore(actionBound, "calendar.create", payload, "google-owner-1", createOnly),
      false,
    );
  } finally {
    if (previousSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previousSecret;
  }
});
