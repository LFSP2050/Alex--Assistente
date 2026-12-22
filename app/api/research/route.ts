import { NextResponse } from "next/server";
import { searchFirecrawl } from "@/lib/firecrawl";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (query.length < 3 || query.length > 500) {
      return NextResponse.json({ error: "A pesquisa deve ter entre 3 e 500 caracteres." }, { status: 400 });
    }

    const result = await searchFirecrawl(query);
    return NextResponse.json({
      ...result,
      resultCount: result.resultCount,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro interno ao pesquisar com Firecrawl.";
    const status = message.includes("não está configurado") ? 503 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
