import { createSign, randomBytes } from "node:crypto";

const API = "https://api.enablebanking.com";
const APP_ID = process.env.ENABLE_BANKING_APP_ID;
const PRIVATE_KEY = process.env.ENABLE_BANKING_PRIVATE_KEY?.replace(/\\n/g, "\n");

const LEGACY_APP_URL = "https://alex-assistente.vercel.app";
export const ENABLE_BANKING_REDIRECT_URI =
  process.env.ENABLE_BANKING_REDIRECT_URI?.trim() ||
  `${(process.env.ALEX_APP_URL || LEGACY_APP_URL).trim().replace(/\/+$/, "")}/api/banking/enable/callback`;

export function enableBankingConfigured() {
  return Boolean(APP_ID && PRIVATE_KEY);
}

export function createEnableBankingJwt() {
  if (!APP_ID || !PRIVATE_KEY) throw new Error("Enable Banking ainda não está configurado na Vercel.");
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ typ: "JWT", alg: "RS256", kid: APP_ID });
  const payload = encode({ iss: "enablebanking.com", aud: "api.enablebanking.com", iat: now, exp: now + 300 });
  const input = header + "." + payload;
  const signer = createSign("RSA-SHA256");
  signer.update(input);
  signer.end();
  return input + "." + signer.sign(PRIVATE_KEY).toString("base64url");
}

export async function enableBankingFetch(path: string, init?: RequestInit) {
  const response = await fetch(API + path, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      Authorization: "Bearer " + createEnableBankingJwt(),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof data?.message === "string" ? data.message : "Erro na comunicação com Enable Banking.";
    throw new Error(message);
  }
  return data;
}

export function newBankingState() {
  return randomBytes(32).toString("base64url");
}
