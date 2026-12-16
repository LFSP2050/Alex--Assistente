export function decodePersistentSession<T>(
  raw: string,
  unseal: (value: string) => unknown,
  isValid: (value: unknown) => value is T,
): T {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("O registo da sessão persistente não contém JSON válido.");
  }
  if (!data || typeof data !== "object" || typeof (data as { sealed?: unknown }).sealed !== "string") {
    throw new Error("O registo da sessão persistente não contém um valor cifrado válido.");
  }
  const session = unseal((data as { sealed: string }).sealed);
  if (!isValid(session)) {
    throw new Error("A sessão persistente está inválida, corrompida ou não pertence à conta autorizada.");
  }
  return session;
}
