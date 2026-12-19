export function validateProductDraft(input: { title: unknown; description: unknown }): { title: string; description: string } {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (title.length < 3 || title.length > 120) throw new Error("O título deve ter entre 3 e 120 caracteres.");
  if (description.length < 10 || description.length > 2000) throw new Error("A descrição deve ter entre 10 e 2.000 caracteres.");
  return { title, description };
}

export function validateBusinessIdea(value: unknown): string {
  const idea = typeof value === "string" ? value.trim() : "";
  if (idea.length < 10 || idea.length > 500) throw new Error("A ideia deve ter entre 10 e 500 caracteres.");
  return idea;
}
