/** A standalone confirmation is never a new task; it must resolve a persisted approval. */
export function isExplicitJarvisApproval(value: string): boolean {
  return /^(?:aprovo|confirmo)[.!]?$/i.test(value.trim());
}
