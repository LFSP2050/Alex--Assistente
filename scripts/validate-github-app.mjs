import { createPrivateKey, createSign } from "node:crypto";

const appId = process.env.ALEX_GITHUB_APP_ID?.trim();
const installationId = process.env.ALEX_GITHUB_APP_INSTALLATION_ID?.trim();
let pem = process.env.ALEX_GITHUB_APP_PRIVATE_KEY?.trim();

if (!appId || !installationId || !pem) throw new Error("GitHub App credentials are incomplete.");
if (pem.charCodeAt(0) === 0xfeff) pem = pem.slice(1).trim();
if ((pem.startsWith('"') && pem.endsWith('"')) || (pem.startsWith("'") && pem.endsWith("'"))) pem = pem.slice(1, -1).trim();
const slash = String.fromCharCode(92);
pem = pem.replaceAll(slash + "r" + slash + "n", "\n").replaceAll(slash + "n", "\n").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();

if (!pem.includes("-----BEGIN") && /^[A-Za-z0-9+/=\s]+$/.test(pem)) {
  const decoded = Buffer.from(pem.replace(/\s/g, ""), "base64").toString("utf8");
  if (decoded.includes("-----BEGIN") && decoded.includes("PRIVATE KEY-----")) pem = decoded.trim();
}
let privateKey;
try { privateKey = createPrivateKey(pem); }
catch { throw new Error("GitHub App private key is not a valid PEM key. Secret contents were not logged."); }

const b64url = value => Buffer.from(value).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const unsigned = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." +
  b64url(JSON.stringify({ iat: now - 30, exp: now + 540, iss: appId }));
const signer = createSign("RSA-SHA256");
signer.update(unsigned);
signer.end();
const jwt = unsigned + "." + signer.sign(privateKey).toString("base64url");

const issued = await fetch("https://api.github.com/app/installations/" + encodeURIComponent(installationId) + "/access_tokens", {
  method: "POST",
  headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + jwt, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "ALEX-Autoevolution" },
  signal: AbortSignal.timeout(15000)
});
const raw = await issued.text();
let data;
try { data = raw ? JSON.parse(raw) : null; }
catch { throw new Error("GitHub token endpoint returned non-JSON (HTTP " + issued.status + ", content-type " + (issued.headers.get("content-type") || "unknown") + ")."); }
if (!issued.ok || typeof data?.token !== "string" || typeof data?.expires_at !== "string") {
  throw new Error("GitHub App token issuance failed (HTTP " + issued.status + "): " + String(data?.message || "invalid response").slice(0, 180));
}
const permissions = data.permissions || {};
if (permissions.contents !== "write" || permissions.pull_requests !== "write") {
  throw new Error("GitHub App token lacks required contents:write and pull_requests:write permissions.");
}
const repository = await fetch("https://api.github.com/repos/LFSP2050/Alex--Assistente", {
  headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + data.token, "X-GitHub-Api-Version": "2022-11-28" },
  signal: AbortSignal.timeout(15000)
});
if (!repository.ok) throw new Error("Installation token cannot read the target repository (HTTP " + repository.status + ").");
console.log("GitHub App JWT signature, installation token issuance, repository access and required write permissions passed. Token value was not logged.");
