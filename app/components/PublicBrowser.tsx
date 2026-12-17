"use client";

import { FormEvent, useState } from "react";

type BrowserResult = { title: string; url: string; text: string; characters: number; notice: string };

export default function PublicBrowser() {
  const [url, setUrl] = useState("");
  const [result, setResult] = useState<BrowserResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function readPage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/browser", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível ler a página.");
      setResult(data as BrowserResult);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Erro ao ler a página.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="calendar" id="alex-browser">
      <div className="eyebrow">NAVEGAÇÃO WEB SEGURA · APENAS LEITURA</div>
      <div className="calendar-heading"><h2>ALEX Browser</h2><span className="connected">● Ativo · HTTPS público</span></div>
      <p className="footnote">Introduz um endereço público HTTPS para o ALEX extrair o texto da página. Não suporta início de sessão, formulários ou páginas que dependam de JavaScript.</p>
      <form className="event-form alex-browser-form" onSubmit={readPage}>
        <input type="url" inputMode="url" autoComplete="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://exemplo.pt" aria-label="Endereço HTTPS público" required />
        <button type="submit" disabled={busy || !url.trim()}>{busy ? "A ler página…" : "Ler página ↗"}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {result && <article className="event alex-browser-result">
        <div className="alex-browser-result-heading">
          <div><h3>{result.title}</h3><p><a href={result.url} target="_blank" rel="noreferrer">{result.url}</a> · {result.characters.toLocaleString("pt-PT")} caracteres</p></div>
          <span className="connected">Leitura concluída</span>
        </div>
        <pre>{result.text || "A página não contém texto legível."}</pre>
        <p className="footnote">{result.notice}</p>
      </article>}
    </section>
  );
}
