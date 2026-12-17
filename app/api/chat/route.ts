import { NextRequest, NextResponse } from "next/server";
import { requireAlexRequest } from "@/lib/alex-auth";
export const runtime = "nodejs";

// Best-effort per-instance throttle; not a shared/global quota.
const chatBuckets = new Map<string, { count: number; resetAt: number }>();
function enforceChatRateLimit(request: NextRequest): NextResponse | null {
  const now = Date.now();
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const key = "chat:" + ip;
  let bucket = chatBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + 60_000 };
  bucket.count += 1;
  chatBuckets.set(key, bucket);
  if (chatBuckets.size > 2000) {
    for (const [entry, value] of chatBuckets) if (value.resetAt <= now) chatBuckets.delete(entry);
  }
  if (bucket.count > 20) {
    return NextResponse.json({ error: "Demasiadas mensagens. Aguarda um minuto e tenta novamente." }, {
      status: 429,
      headers: { "Retry-After": String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))), "Cache-Control": "no-store" },
    });
  }
  return null;
}
export async function POST(request: NextRequest) {
  const authError = await requireAlexRequest(request);
  if (authError) return authError;
  const limited = enforceChatRateLimit(request);
  if (limited) return limited;
  try {
  const apiKey=process.env.GEMINI_API_KEY;
  if(!apiKey)return NextResponse.json({error:"A chave Gemini não está configurada no servidor."},{status:500});
  const body=await request.json();
  const messages=Array.isArray(body.messages)?body.messages:[];
  const safe=messages.filter((m:any)=>["user","assistant"].includes(m?.role)&&typeof m?.content==="string").slice(-12);
  if(!safe.length||safe[safe.length-1].role!=="user")return NextResponse.json({error:"Escreve uma mensagem para o ALEX."},{status:400});
  const transcript=safe.map((m:any)=>(m.role==="assistant"?"ALEX":"UTILIZADOR")+": "+m.content.slice(0,4000)).join("\n\n");
  const upstream=await fetch("https://generativelanguage.googleapis.com/v1beta/interactions",{method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":apiKey},body:JSON.stringify({model:"gemini-3.5-flash-lite",input:transcript,system_instruction:"És o ALEX, assistente pessoal do utilizador. Responde sempre em português de Portugal, de forma clara, prática e concisa. Não afirmes que executaste ações ou consultaste contas e calendários sem ferramentas ligadas.",store:false,generation_config:{temperature:0.7,max_output_tokens:1024}})});
  const data=await upstream.json();
  if(!upstream.ok)return NextResponse.json({error:data?.error?.message||"Erro ao contactar o Gemini."},{status:upstream.status});
  const reply=(data?.output_text||data?.steps?.filter((s:any)=>s.type==="model_output").flatMap((s:any)=>s.content||[]).map((c:any)=>c.text||"").join("")||"").trim();
  if(!reply)return NextResponse.json({error:data?.message||"O Gemini não devolveu uma resposta."},{status:502});
  return NextResponse.json({reply});
 } catch(e) {return NextResponse.json({error:e instanceof Error?e.message:"Erro interno do servidor."},{status:500});}
}