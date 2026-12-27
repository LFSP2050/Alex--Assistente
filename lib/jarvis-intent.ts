const DEVELOPMENT_PATTERN = /\b(desenvolv|implement|program|codific|corrig|depur|debug|refator|pull request|\bpr\b|branch|commit|deploy|deployment|build|reposit[oó]rio|ficheiro|c[oó]digo|teste[s]? automat|erro[s]? no alex|altera[cç][aã]o no alex|nova funcionalidade)\b/i;
const CONTINUATION_PATTERN = /^(continua(?:r)?|faz isso|avança|avancar|prossegue|segue|corrige|resolve|termina|acaba|já está\??|ja esta\??|e agora\??|sim|volta a tentar)\s*[.!?]*$/i;

/**
 * Classifies the user's current instruction, not quoted payloads such as task
 * titles, event names, post copy, or filenames. This prevents a word like
 * "workflow" inside a Todoist task title from switching the whole request
 * into repository-development mode.
 */
export function isJarvisDevelopmentIntent(
  text: string,
  contextualContinuation: boolean,
  lastDurableAssistantAgent: string
): boolean {
  const instruction = text
    .replace(/«[^»]*»|“[^”]*”|"[^"]*"|'[^']*'/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (DEVELOPMENT_PATTERN.test(instruction)) return true;
  return CONTINUATION_PATTERN.test(text.trim()) &&
    contextualContinuation &&
    lastDurableAssistantAgent === "ALEX · Desenvolvimento";
}
