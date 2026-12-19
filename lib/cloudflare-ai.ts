import { getCloudflareContext } from "@opennextjs/cloudflare";
import { runCloudflareAiWithBinding, type CloudflareAiBinding } from "./cloudflare-ai-core.ts";

export async function callCloudflareAi(input: { transcript: string; system: string }): Promise<string> {
  const context = getCloudflareContext();
  const env = context.env as unknown as { AI?: CloudflareAiBinding };
  const model = process.env.CLOUDFLARE_AI_MODEL || "@cf/zai-org/glm-4.7-flash";
  return runCloudflareAiWithBinding(env.AI, model, input);
}
