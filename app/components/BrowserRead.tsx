"use client";

import { FormEvent, useState } from "react";

type BrowserResult = {
  title: string;
  url: string;
  status: number | null;
  text: string;
  truncated: boolean;
  links: Array<{ text: string; url: string }>;
  mode: "read_only";
  provider: string;
};

export default function BrowserRead() {
  const [url, setUrl] = useState("");
  const [result, setResult] = useState<BrowserResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function read(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !url.trim()) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/browser/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível ler esta página.");
      setResult(data as BrowserResult);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha na navegação.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="calendar" id="browser-read">
    <div className="eyebrow">NAVEGAÇÃO WEB · SOMENTE LEITURA</div>
    <div className="calendar-heading"><h2>Cloudflare Browser Run</h2><span className="connected">Plano Free · 10 min/dia</span></div>
    <p className="footnote">Abre uma página pública e lê o texto apresentado, sem clicar, iniciar sessão em sites, preencher formulários, descarregar ficheiros ou executar ações externas. Por segurança, o navegador fica limitado ao domínio indicado e aos seus subdomínios; alguns elementos externos da página podem não carregar. Requer sessão Google ativa no ALEX. O limite diário é partilhado com a conta Cloudflare.</p>
    <form className="event-form" onSubmit={read}>
      <input type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://exemplo.pt/pagina" aria-label="Endereço da página pública" required maxLength={2048} />
      <button disabled={busy || !url.trim()}>{busy ? "A abrir página…" : "Ler página ↗"}</button>
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    {result && <div className="event-list">
      <article className="event"><div><h3>{result.title || "Página sem título"}</h3><p>{result.url} · HTTP {result.status ?? "sem estado"}</p></div><span className="connected">Leitura concluída</span></article>
      <article className="event"><div><p style={{whiteSpace:"pre-wrap"}}>{result.text || "A página não devolveu texto legível."}</p>{result.truncated && <small>Conteúdo limitado aos primeiros 24 000 caracteres.</small>}</div></article>
      {result.links.length > 0 && <article className="event"><div><h3>Ligações encontradas</h3>{result.links.map((link,index)=><p key={link.url+index}><a className="connect" href={link.url} target="_blank" rel="noreferrer">{link.text} ↗</a></p>)}</div></article>}
    </div>}
  </section>;
}
