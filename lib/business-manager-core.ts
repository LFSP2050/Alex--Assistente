export type BusinessSettings = {
  autonomyMode: "full";
  capitalMode: "revenue";
  initialCapitalCents: 0;
  reinvestmentSource: "realized_net_profit_only";
  externalSpendApproval: "required";
  publishingApproval: "required";
  legalCommitmentApproval: "required";
};

export function defaultBusinessSettings(): BusinessSettings {
  return {
    autonomyMode: "full",
    capitalMode: "revenue",
    initialCapitalCents: 0,
    reinvestmentSource: "realized_net_profit_only",
    externalSpendApproval: "required",
    publishingApproval: "required",
    legalCommitmentApproval: "required",
  };
}

export function validateBusinessSettings(value: unknown): BusinessSettings {
  if (!value || typeof value !== "object") throw new Error("As definições do Business Manager são inválidas.");
  const item = value as Record<string, unknown>;
  const expected = defaultBusinessSettings();
  for (const [key, expectedValue] of Object.entries(expected)) {
    if (item[key] !== expectedValue) throw new Error("A política de autonomia/capital não passou a validação: " + key + ".");
  }
  return expected;
}

/** All amounts are integer euro cents. Only received cash and paid costs count. */
export function calculateAvailableReinvestment(input: {
  receivedRevenueCents: number;
  paidCostsCents: number;
  refundsPaidCents: number;
  taxReserveCents: number;
  operatingReserveCents: number;
}): number {
  const values = Object.values(input);
  if (values.some(value => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error("Os valores financeiros têm de ser cêntimos inteiros não negativos.");
  }
  return Math.max(
    0,
    input.receivedRevenueCents -
      input.paidCostsCents -
      input.refundsPaidCents -
      input.taxReserveCents -
      input.operatingReserveCents,
  );
}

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
